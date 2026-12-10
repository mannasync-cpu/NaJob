import { normalizeLocation } from "@xjobs/config";
import {
  ContactEnquirySchema,
  CreateCommunityCommentSchema,
  CreateCommunityPostSchema,
  IdParamSchema,
  PaginationQuerySchema,
  TalentSearchQuerySchema,
  UpsertTalentProfileSchema,
  type CommunityCommentDto,
} from "@xjobs/contracts";
import {
  auditLogs,
  communityComments,
  communityPosts,
  enquiriesBookings,
  talentProfiles,
  userConsents,
} from "@xjobs/db";
import { enquiryConfirmationEmail } from "@xjobs/email";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import {
  toCommunityCommentDto,
  toCommunityPostDto,
  toEnquiryBookingDto,
  toTalentProfileDto,
} from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createOptionalAuthHook, createRequirePermissionHook } from "../plugins/auth.js";

export function registerCommunityRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const optionalAuth = createOptionalAuthHook(ctx);
  const requireTalent = createRequirePermissionHook(ctx, "talent_network:manage_own");
  const requireCommunityPost = createRequirePermissionHook(ctx, "community:post");

  app.get("/api/v1/talent-network", async (req, reply) => {
    const query = parseWithSchema(TalentSearchQuerySchema, req.query, "Talent search");
    const consentCheck = or(isNull(userConsents.id), eq(userConsents.granted, true));
    const conditions: SQL[] = [eq(talentProfiles.isVisible, true)];
    if (consentCheck) {
      conditions.push(consentCheck);
    }

    if (query.q) {
      const pattern = `%${query.q}%`;
      const searchCond = or(
        ilike(talentProfiles.displayName, pattern),
        ilike(talentProfiles.headline, pattern),
        ilike(talentProfiles.bio, pattern),
        ilike(talentProfiles.industry, pattern),
        ilike(talentProfiles.location, pattern),
      );
      if (searchCond) conditions.push(searchCond);
    }

    if (query.industry) {
      conditions.push(ilike(talentProfiles.industry, `%${query.industry}%`));
    }

    if (query.location) {
      const normalized = normalizeLocation(query.location) ?? query.location;
      conditions.push(ilike(talentProfiles.location, `%${normalized}%`));
    }

    if (query.experienceLevel) {
      conditions.push(eq(talentProfiles.experienceLevel, query.experienceLevel));
    }

    const whereClause = and(...conditions);

    const [countRow] = await ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(talentProfiles)
      .leftJoin(
        userConsents,
        and(
          eq(talentProfiles.userId, userConsents.userId),
          eq(userConsents.consentType, "TALENT_NETWORK"),
        ),
      )
      .where(whereClause);

    const total = Number(countRow?.total ?? 0);
    const offset = (query.page - 1) * query.limit;

    const rows = await ctx.db
      .select({ profile: talentProfiles })
      .from(talentProfiles)
      .leftJoin(
        userConsents,
        and(
          eq(talentProfiles.userId, userConsents.userId),
          eq(userConsents.consentType, "TALENT_NETWORK"),
        ),
      )
      .where(whereClause)
      .orderBy(desc(talentProfiles.updatedAt))
      .limit(query.limit)
      .offset(offset);

    return reply.code(200).send({
      items: rows.map((r) => toTalentProfileDto(r.profile)),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    });
  });

  app.put(
    "/api/v1/talent-network/profile",
    { preHandler: requireTalent },
    async (req, reply) => {
      const principal = req.authUser!;
      const body = parseWithSchema(
        UpsertTalentProfileSchema,
        req.body,
        "Talent network profile",
      );

      if (body.isVisible) {
        const [consent] = await ctx.db
          .select({ granted: userConsents.granted })
          .from(userConsents)
          .where(
            and(
              eq(userConsents.userId, principal.id),
              eq(userConsents.consentType, "TALENT_NETWORK"),
            ),
          )
          .limit(1);

        if (!consent || !consent.granted) {
          throw new ApiHttpError(
            403,
            "CONSENT_REQUIRED",
            "NDPA Talent Network consent must be granted before making your profile visible",
          );
        }
      }

      const now = new Date();
      const normalizedLoc = normalizeLocation(body.location) ?? body.location;
      const portfolioUrl = body.portfolioUrl === "" ? null : (body.portfolioUrl ?? null);

      const [profile] = await ctx.db
        .insert(talentProfiles)
        .values({
          userId: principal.id,
          displayName: principal.fullName,
          headline: body.headline,
          bio: body.bio ?? null,
          industry: body.industry,
          location: normalizedLoc,
          experienceLevel: body.experienceLevel,
          skills: body.skills,
          availability: body.availability,
          portfolioUrl,
          isVisible: body.isVisible,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: talentProfiles.userId,
          set: {
            displayName: principal.fullName,
            headline: body.headline,
            bio: body.bio ?? null,
            industry: body.industry,
            location: normalizedLoc,
            experienceLevel: body.experienceLevel,
            skills: body.skills,
            availability: body.availability,
            portfolioUrl,
            isVisible: body.isVisible,
            updatedAt: now,
          },
        })
        .returning();

      return reply.code(200).send({ profile: toTalentProfileDto(profile!) });
    },
  );

  app.get("/api/v1/community/posts", async (req, reply) => {
    const query = parseWithSchema(PaginationQuerySchema, req.query, "Community posts query");
    const [countRow] = await ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(communityPosts)
      .where(eq(communityPosts.status, "PUBLISHED"));

    const total = Number(countRow?.total ?? 0);
    const offset = (query.page - 1) * query.limit;

    const postsRows = await ctx.db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.status, "PUBLISHED"))
      .orderBy(desc(communityPosts.createdAt))
      .limit(query.limit)
      .offset(offset);

    const postIds = postsRows.map((p) => p.id);
    const commentsByPost = new Map<string, CommunityCommentDto[]>();

    if (postIds.length > 0) {
      const commentRows = await ctx.db
        .select()
        .from(communityComments)
        .where(
          and(
            inArray(communityComments.postId, postIds),
            eq(communityComments.status, "PUBLISHED"),
          ),
        )
        .orderBy(asc(communityComments.createdAt));

      for (const c of commentRows) {
        const list = commentsByPost.get(c.postId) ?? [];
        list.push(toCommunityCommentDto(c));
        commentsByPost.set(c.postId, list);
      }
    }

    return reply.code(200).send({
      items: postsRows.map((p) => toCommunityPostDto(p, commentsByPost.get(p.id) ?? [])),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    });
  });

  app.post(
    "/api/v1/community/posts",
    { preHandler: requireCommunityPost },
    async (req, reply) => {
      const principal = req.authUser!;
      const body = parseWithSchema(CreateCommunityPostSchema, req.body, "Community post");

      const [post] = await ctx.db
        .insert(communityPosts)
        .values({
          authorId: principal.id,
          authorNameSnapshot: principal.fullName,
          title: body.title,
          body: body.body,
          category: body.category,
          status: "PUBLISHED",
        })
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "COMMUNITY_POST_CREATED",
        resourceType: "community_post",
        resourceId: post!.id,
        ipAddress: req.ip,
      });

      return reply.code(201).send({ post: toCommunityPostDto(post!, []) });
    },
  );

  app.post(
    "/api/v1/community/posts/:id/comments",
    { preHandler: requireCommunityPost },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Community post ID");
      const body = parseWithSchema(CreateCommunityCommentSchema, req.body, "Community comment");
      const principal = req.authUser!;

      const [post] = await ctx.db
        .select({ id: communityPosts.id, status: communityPosts.status })
        .from(communityPosts)
        .where(and(eq(communityPosts.id, params.id), eq(communityPosts.status, "PUBLISHED")))
        .limit(1);

      if (!post) {
        throw new ApiHttpError(404, "POST_NOT_FOUND", "Published community post not found");
      }

      const [comment] = await ctx.db
        .insert(communityComments)
        .values({
          postId: post.id,
          authorId: principal.id,
          authorNameSnapshot: principal.fullName,
          body: body.body,
          status: "PUBLISHED",
        })
        .returning();

      return reply.code(201).send({ comment: toCommunityCommentDto(comment!) });
    },
  );

  app.post(
    "/api/v1/enquiries/contact",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(ContactEnquirySchema, req.body, "Contact enquiry");

      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "CONTACT",
          submissionType: "ENQUIRY",
          fullName: body.fullName,
          email: body.email.trim().toLowerCase(),
          phone: body.phone ?? null,
          organisation: body.company ?? null,
          subject: body.subject,
          message: body.message,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "CONTACT",
        submissionType: "ENQUIRY",
        referenceId: created!.id,
        subjectOrTopic: body.subject,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: body.email.trim().toLowerCase(),
        ...rendered,
        templateName: "contact_enquiry_confirmation",
        metadata: { userId: req.authUser?.id ?? null, enquiryId: created!.id },
      });

      return reply.code(201).send({ enquiry: toEnquiryBookingDto(created!) });
    },
  );

  app.get("/api/v1/content/public", async (_req, reply) => {
    const content = await ctx.publicContentStore.read();
    return reply.code(200).send(content);
  });
}
