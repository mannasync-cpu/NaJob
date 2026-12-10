import {
  AdminEnquiryQuerySchema,
  AdminPaymentsQuerySchema,
  AdminUpdateCareerOrderSchema,
  AdminUpdateEnquirySchema,
  AdminUpdateUserSchema,
  AdminUserListQuerySchema,
  coercedPositiveInt32Schema,
  CreateRefundSchema,
  CurrencySchema,
  hasPermission,
  IdParamSchema,
  isPrivilegedRole,
  ModerateCommunityPostSchema,
  ModerateJobDecisionSchema,
  UpdatePublicContentSchema,
  VerifyEmployerDecisionSchema,
  type AdminPaymentsResponse,
  type OwnerAnalyticsDto,
  type Role,
} from "@xjobs/contracts";
import {
  applications,
  auditLogs,
  careerOrders,
  careerServices,
  communityPosts,
  employers,
  enquiriesBookings,
  jobs,
  paymentTransactions,
  refundLogs,
  users,
} from "@xjobs/db";
import { careerOrderConfirmationEmail, employerVerificationEmail } from "@xjobs/email";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import {
  toAdminUserDto,
  toCareerOrderDto,
  toCommunityPostDto,
  toEmployerJobDto,
  toEmployerProfileDto,
  toEnquiryBookingDto,
  toPaymentTransactionDto,
  toRefundLogDto,
} from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createRequirePrivilegedMfaHook } from "../plugins/auth.js";

const AdminUpdateEnquiryBodySchema = AdminUpdateEnquirySchema.extend({
  quotedAmountMinor: coercedPositiveInt32Schema.optional(),
  currency: CurrencySchema.optional(),
});

export function registerAdminRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.get(
    "/api/v1/admin/employers/pending",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:employers_verify") },
    async (_req, reply) => {
      const rows = await ctx.db
        .select()
        .from(employers)
        .where(eq(employers.verificationStatus, "PENDING"))
        .orderBy(desc(employers.updatedAt));

      return reply.code(200).send({ items: rows.map(toEmployerProfileDto) });
    },
  );

  app.patch(
    "/api/v1/admin/employers/:id/verify",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:employers_verify") },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Employer ID");
      const body = parseWithSchema(
        VerifyEmployerDecisionSchema,
        req.body,
        "Verify employer decision",
      );
      const principal = req.authUser!;

      const [existing] = await ctx.db
        .select()
        .from(employers)
        .where(eq(employers.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "EMPLOYER_NOT_FOUND", "Employer not found");
      }

      const now = new Date();
      const [updated] = await ctx.db
        .update(employers)
        .set({
          verificationStatus: body.decision,
          verificationNotes: body.notes ?? null,
          verifiedAt: body.decision === "VERIFIED" ? now : null,
          updatedAt: now,
        })
        .where(eq(employers.id, existing.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_EMPLOYER_VERIFIED",
        resourceType: "employer",
        resourceId: existing.id,
        ipAddress: req.ip,
        details: { decision: body.decision, notes: body.notes ?? null },
      });

      if (existing.ownerUserId) {
        const [owner] = await ctx.db
          .select({ email: users.email, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, existing.ownerUserId))
          .limit(1);

        if (owner) {
          const rendered = employerVerificationEmail({
            companyName: updated!.companyName,
            contactName: existing.contactPersonName ?? owner.fullName,
            status: body.decision,
            notes: body.notes,
            portalUrl: `${ctx.env.WEB_URL}/employer`,
          });
          await safeSendEmail(ctx.emailAdapter, {
            to: owner.email,
            ...rendered,
            templateName: "employer_verification_decision",
            metadata: { userId: existing.ownerUserId, employerId: existing.id },
          });
        }
      }

      return reply.code(200).send({ employer: toEmployerProfileDto(updated!) });
    },
  );

  app.get(
    "/api/v1/admin/jobs/pending",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:jobs_moderate") },
    async (_req, reply) => {
      const rows = await ctx.db
        .select({ job: jobs, companyName: employers.companyName })
        .from(jobs)
        .innerJoin(employers, eq(jobs.employerId, employers.id))
        .where(eq(jobs.status, "PENDING_APPROVAL"))
        .orderBy(desc(jobs.createdAt));

      return reply.code(200).send({
        items: rows.map((r) => toEmployerJobDto(r.job, r.companyName)),
      });
    },
  );

  app.patch(
    "/api/v1/admin/jobs/:id/moderate",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:jobs_moderate") },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Job ID");
      const body = parseWithSchema(ModerateJobDecisionSchema, req.body, "Moderate job decision");
      const principal = req.authUser!;

      const [existing] = await ctx.db
        .select({ job: jobs, companyName: employers.companyName })
        .from(jobs)
        .innerJoin(employers, eq(jobs.employerId, employers.id))
        .where(eq(jobs.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "JOB_NOT_FOUND", "Job listing not found");
      }

      const now = new Date();
      const [updated] = await ctx.db
        .update(jobs)
        .set({
          status: body.decision,
          moderationReason: body.reason ?? null,
          publishedAt:
            body.decision === "APPROVED"
              ? (existing.job.publishedAt ?? now)
              : existing.job.publishedAt,
          updatedAt: now,
        })
        .where(eq(jobs.id, existing.job.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_JOB_MODERATED",
        resourceType: "job",
        resourceId: existing.job.id,
        ipAddress: req.ip,
        details: { decision: body.decision, reason: body.reason ?? null },
      });

      return reply.code(200).send({
        job: toEmployerJobDto(updated!, existing.companyName),
      });
    },
  );

  app.get(
    "/api/v1/admin/career-orders",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:career_orders_read") },
    async (_req, reply) => {
      const rows = await ctx.db
        .select({ order: careerOrders, serviceTitle: careerServices.title })
        .from(careerOrders)
        .innerJoin(careerServices, eq(careerOrders.serviceId, careerServices.id))
        .orderBy(desc(careerOrders.createdAt));

      return reply.code(200).send({
        orders: rows.map((r) => toCareerOrderDto(r.order, r.serviceTitle)),
      });
    },
  );

  app.patch(
    "/api/v1/admin/career-orders/:id",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:career_orders_write") },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Career order ID");
      const body = parseWithSchema(
        AdminUpdateCareerOrderSchema,
        req.body,
        "Update career order",
      );
      const principal = req.authUser!;

      const [existing] = await ctx.db
        .select({
          order: careerOrders,
          serviceTitle: careerServices.title,
          turnaroundDays: careerServices.turnaroundDays,
        })
        .from(careerOrders)
        .innerJoin(careerServices, eq(careerOrders.serviceId, careerServices.id))
        .where(eq(careerOrders.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "CAREER_ORDER_NOT_FOUND", "Career order not found");
      }

      const [updated] = await ctx.db
        .update(careerOrders)
        .set({
          deliveryStatus: body.deliveryStatus,
          ...(body.deliveryNotes !== undefined ? { deliveryNotes: body.deliveryNotes } : {}),
          ...(body.deliverableUrl !== undefined
            ? { deliverableUrl: body.deliverableUrl === "" ? null : body.deliverableUrl }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(careerOrders.id, existing.order.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_CAREER_ORDER_UPDATED",
        resourceType: "career_order",
        resourceId: existing.order.id,
        ipAddress: req.ip,
        details: { deliveryStatus: body.deliveryStatus },
      });

      if (existing.order.userId) {
        const [customer] = await ctx.db
          .select({ email: users.email, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, existing.order.userId))
          .limit(1);

        if (customer) {
          const rendered = careerOrderConfirmationEmail({
            customerName: customer.fullName,
            orderNumber: updated!.orderNumber,
            serviceTitle: existing.serviceTitle,
            amountMinor: updated!.amountMinor,
            currency: updated!.currency as "NGN" | "USD" | "GBP",
            paymentStatus: updated!.paymentStatus,
            deliveryStatus: updated!.deliveryStatus,
            turnaroundDays: existing.turnaroundDays,
            orderUrl: updated!.deliverableUrl ?? `${ctx.env.WEB_URL}/career-services`,
          });
          await safeSendEmail(ctx.emailAdapter, {
            to: customer.email,
            ...rendered,
            templateName: "career_order_delivery_update",
            metadata: { userId: existing.order.userId, orderId: updated!.id },
          });
        }
      }

      return reply.code(200).send({
        order: toCareerOrderDto(updated!, existing.serviceTitle),
      });
    },
  );

  app.patch(
    "/api/v1/admin/community/posts/:id",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:community_moderate") },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Community post ID");
      const body = parseWithSchema(
        ModerateCommunityPostSchema,
        req.body,
        "Moderate community post",
      );
      const principal = req.authUser!;

      const [existing] = await ctx.db
        .select()
        .from(communityPosts)
        .where(eq(communityPosts.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "POST_NOT_FOUND", "Community post not found");
      }

      const [updated] = await ctx.db
        .update(communityPosts)
        .set({
          status: body.status,
          moderationReason: body.moderationReason ?? null,
          updatedAt: new Date(),
        })
        .where(eq(communityPosts.id, existing.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_COMMUNITY_POST_MODERATED",
        resourceType: "community_post",
        resourceId: existing.id,
        ipAddress: req.ip,
        details: { status: body.status, reason: body.moderationReason ?? null },
      });

      return reply.code(200).send({ post: toCommunityPostDto(updated!) });
    },
  );

  app.put(
    "/api/v1/admin/content/public",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:content_write") },
    async (req, reply) => {
      const body = parseWithSchema(UpdatePublicContentSchema, req.body, "Public content");
      const saved = await ctx.publicContentStore.write(body);
      const principal = req.authUser!;

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "PUBLIC_CONTENT_UPDATED",
        resourceType: "PUBLIC_CONTENT",
        resourceId: "public-content",
        ipAddress: req.ip,
        details: { termsVersion: saved.terms.version, faqCount: saved.faq.length },
      });

      return reply.code(200).send(saved);
    },
  );

  app.get(
    "/api/v1/admin/users",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:users_read") },
    async (req, reply) => {
      const query = parseWithSchema(AdminUserListQuerySchema, req.query, "Admin user list");
      const conditions: SQL[] = [];

      if (query.role) {
        conditions.push(eq(users.role, query.role));
      }
      if (query.status) {
        conditions.push(eq(users.status, query.status));
      }
      if (query.q) {
        const pattern = `%${query.q}%`;
        const cond = or(ilike(users.email, pattern), ilike(users.fullName, pattern));
        if (cond) conditions.push(cond);
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const [countRow] = await ctx.db
        .select({ total: sql<number>`count(*)::int` })
        .from(users)
        .where(whereClause);

      const total = Number(countRow?.total ?? 0);
      const offset = (query.page - 1) * query.limit;

      const rows = await ctx.db
        .select()
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(query.limit)
        .offset(offset);

      return reply.code(200).send({
        items: rows.map(toAdminUserDto),
        total,
        page: query.page,
        limit: query.limit,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      });
    },
  );

  app.patch(
    "/api/v1/admin/users/:id",
    { preHandler: createRequirePrivilegedMfaHook(ctx) },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "User ID");
      const body = parseWithSchema(AdminUpdateUserSchema, req.body, "Admin update user");
      const principal = req.authUser!;

      if (body.status === undefined && body.role === undefined) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "At least one of status or role must be provided",
        );
      }

      if (body.status !== undefined && !hasPermission(principal.role, "admin:users_status")) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Insufficient permissions to modify user account status",
        );
      }

      if (body.role !== undefined && !hasPermission(principal.role, "admin:users_role")) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only SUPER_ADMIN may modify user roles",
        );
      }

      const [existing] = await ctx.db
        .select()
        .from(users)
        .where(eq(users.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "USER_NOT_FOUND", "User not found");
      }

      if (existing.id === principal.id) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Administrators cannot modify their own account status or role",
        );
      }

      if (principal.role !== "SUPER_ADMIN" && isPrivilegedRole(existing.role as Role)) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only SUPER_ADMIN may modify privileged accounts",
        );
      }

      const shouldBumpSession =
        body.status === "SUSPENDED" ||
        (body.role !== undefined && body.role !== existing.role);

      const [updated] = await ctx.db
        .update(users)
        .set({
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(shouldBumpSession ? { sessionVersion: sql`${users.sessionVersion} + 1` } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_USER_UPDATED",
        resourceType: "user",
        resourceId: existing.id,
        ipAddress: req.ip,
        details: {
          previousStatus: existing.status,
          nextStatus: updated!.status,
          previousRole: existing.role,
          nextRole: updated!.role,
        },
      });

      return reply.code(200).send({ user: toAdminUserDto(updated!) });
    },
  );

  app.get(
    "/api/v1/admin/enquiries",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:enquiries_read") },
    async (req, reply) => {
      const query = parseWithSchema(AdminEnquiryQuerySchema, req.query, "Admin enquiries query");
      const conditions: SQL[] = [];
      if (query.domain) conditions.push(eq(enquiriesBookings.domain, query.domain));
      if (query.type) conditions.push(eq(enquiriesBookings.submissionType, query.type));
      if (query.status) conditions.push(eq(enquiriesBookings.status, query.status));

      const rows = await ctx.db
        .select()
        .from(enquiriesBookings)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(enquiriesBookings.createdAt));

      return reply.code(200).send({ items: rows.map(toEnquiryBookingDto) });
    },
  );

  app.patch(
    "/api/v1/admin/enquiries/:id",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "admin:enquiries_write") },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Enquiry ID");
      const body = parseWithSchema(AdminUpdateEnquiryBodySchema, req.body, "Update enquiry");
      const principal = req.authUser!;

      const [existing] = await ctx.db
        .select()
        .from(enquiriesBookings)
        .where(eq(enquiriesBookings.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "ENQUIRY_NOT_FOUND", "Enquiry or booking not found");
      }

      const prevMeta =
        existing.metadata && typeof existing.metadata === "object" ? existing.metadata : {};
      const nextMeta =
        body.quotedAmountMinor !== undefined
          ? {
              ...prevMeta,
              quotedAmountMinor: body.quotedAmountMinor,
              ...(body.currency ? { currency: body.currency } : {}),
            }
          : existing.metadata;

      const [updated] = await ctx.db
        .update(enquiriesBookings)
        .set({
          status: body.status,
          ...(body.adminNotes !== undefined ? { adminNotes: body.adminNotes } : {}),
          ...(nextMeta !== existing.metadata ? { metadata: nextMeta } : {}),
          updatedAt: new Date(),
        })
        .where(eq(enquiriesBookings.id, existing.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "ADMIN_ENQUIRY_UPDATED",
        resourceType: "enquiry_booking",
        resourceId: existing.id,
        ipAddress: req.ip,
        details: {
          status: body.status,
          ...(body.quotedAmountMinor !== undefined
            ? { quotedAmountMinor: body.quotedAmountMinor }
            : {}),
        },
      });

      return reply.code(200).send({ enquiry: toEnquiryBookingDto(updated!) });
    },
  );

  app.get(
    "/api/v1/admin/payments",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "finance:payments_read") },
    async (req, reply) => {
      const query = parseWithSchema(AdminPaymentsQuerySchema, req.query, "Admin payments query");
      const conditions: SQL[] = [];
      if (query.status) conditions.push(eq(paymentTransactions.status, query.status));
      if (query.provider) conditions.push(eq(paymentTransactions.provider, query.provider));

      const offset = (query.page - 1) * query.limit;
      const txRows = await ctx.db
        .select()
        .from(paymentTransactions)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(query.limit)
        .offset(offset);

      const refundRows = await ctx.db
        .select()
        .from(refundLogs)
        .orderBy(desc(refundLogs.createdAt))
        .limit(query.limit);

      const response: AdminPaymentsResponse = {
        transactions: txRows.map(toPaymentTransactionDto),
        refunds: refundRows.map(toRefundLogDto),
      };
      return reply.code(200).send(response);
    },
  );

  app.post(
    "/api/v1/admin/refunds",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "finance:refund_create") },
    async (req, reply) => {
      const body = parseWithSchema(CreateRefundSchema, req.body, "Create refund");
      const principal = req.authUser!;

      const result = await ctx.paymentService.issueRefund({
        paymentId: body.transactionId,
        amountKobo: body.amountMinor,
        reason: body.reason,
        actorUserId: principal.id,
        actorRole: principal.role,
      });

      return reply.code(200).send(result);
    },
  );

  app.get(
    "/api/v1/admin/analytics",
    { preHandler: createRequirePrivilegedMfaHook(ctx, "analytics:owner_read") },
    async (_req, reply) => {
      const userRoleRows = await ctx.db
        .select({ role: users.role, count: sql<number>`count(*)::int` })
        .from(users)
        .groupBy(users.role);

      const jobStatusRows = await ctx.db
        .select({ status: jobs.status, count: sql<number>`count(*)::int` })
        .from(jobs)
        .groupBy(jobs.status);

      const [appCountRow] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(applications);

      const empVerifyRows = await ctx.db
        .select({
          status: employers.verificationStatus,
          count: sql<number>`count(*)::int`,
        })
        .from(employers)
        .groupBy(employers.verificationStatus);

      const revenueRows = await ctx.db
        .select({
          currency: paymentTransactions.currency,
          total: sql<string>`COALESCE(SUM(${paymentTransactions.amountMinor}), 0)::bigint`,
          count: sql<number>`count(*)::int`,
        })
        .from(paymentTransactions)
        .where(inArray(paymentTransactions.status, ["PAID", "PARTIALLY_REFUNDED"]))
        .groupBy(paymentTransactions.currency);

      const processedRefundRows = await ctx.db
        .select({
          currency: paymentTransactions.currency,
          refundedTotal: sql<string>`COALESCE(SUM(${refundLogs.amountMinor}), 0)::bigint`,
        })
        .from(refundLogs)
        .innerJoin(paymentTransactions, eq(refundLogs.transactionId, paymentTransactions.id))
        .where(
          and(
            inArray(paymentTransactions.status, ["PAID", "PARTIALLY_REFUNDED"]),
            eq(refundLogs.status, "PROCESSED"),
          ),
        )
        .groupBy(paymentTransactions.currency);

      const [paidOrdersRow] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(careerOrders)
        .where(eq(careerOrders.paymentStatus, "PAID"));

      const [enquiriesCountRow] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(enquiriesBookings);

      const usersByRole: Record<string, number> = {};
      let totalRegisteredUsers = 0;
      for (const r of userRoleRows) {
        const count = Number(r.count);
        usersByRole[r.role] = count;
        totalRegisteredUsers += count;
      }

      const jobsByStatus: Record<string, number> = {};
      for (const r of jobStatusRows) {
        jobsByStatus[r.status] = Number(r.count);
      }

      const employersByVerification: Record<string, number> = {};
      for (const r of empVerifyRows) {
        employersByVerification[r.status] = Number(r.count);
      }

      const refundedByCurrency = new Map<string, bigint>();
      for (const rr of processedRefundRows) {
        refundedByCurrency.set(rr.currency, BigInt(rr.refundedTotal ?? 0));
      }

      const revenueByCurrencyMinor: Record<string, number> = {};
      let paidTransactions = 0;
      for (const r of revenueRows) {
        const grossMinor = BigInt(r.total ?? 0);
        const refundedMinor = refundedByCurrency.get(r.currency) ?? 0n;
        const netMinor = grossMinor > refundedMinor ? grossMinor - refundedMinor : 0n;
        revenueByCurrencyMinor[r.currency] = Number(netMinor);
        paidTransactions += Number(r.count);
      }

      const analytics: OwnerAnalyticsDto = {
        usersByRole,
        jobsByStatus,
        totalApplications: Number(appCountRow?.count ?? 0),
        employersByVerification,
        revenueByCurrencyMinor,
        paidOrdersCount: Number(paidOrdersRow?.count ?? 0),
        conversionEvents: {
          totalRegisteredUsers,
          publishedJobs: jobsByStatus.APPROVED ?? 0,
          submittedApplications: Number(appCountRow?.count ?? 0),
          paidTransactions,
          enquiriesAndBookings: Number(enquiriesCountRow?.count ?? 0),
        },
      };

      return reply.code(200).send(analytics);
    },
  );
}
