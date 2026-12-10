import { normalizeLocation } from "@xjobs/config";
import {
  ApplyJobSchema,
  CreateJobAlertSchema,
  IdParamSchema,
  isPrivilegedRole,
  hasPermission,
  JobIdParamSchema,
  JobSearchQuerySchema,
  UpsertCandidateProfileSchema,
  type ApplicationDto,
  type CandidateApplicationDto,
  type CandidateProfileDto,
  type CvFileDto,
  type JobAlertDto,
  type JobDetailResponse,
  type PaginatedJobsResponse,
  type SavedJobDto,
} from "@xjobs/contracts";
import {
  applications,
  auditLogs,
  candidateProfiles,
  cvFiles,
  employers,
  jobAlerts,
  jobs,
  savedJobs,
  users,
} from "@xjobs/db";
import { applicationSubmittedEmail } from "@xjobs/email";
import { and, desc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import { toApplicationDto, toJobDetailDto, toJobSummaryDto } from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { validateCvUpload } from "../lib/uploads.js";
import { createRequireAuthHook, createRequirePermissionHook } from "../plugins/auth.js";

const JobLookupParamSchema = z.object({
  id: z.string().trim().min(1).max(220),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toCandidateProfileDto(
  profile: typeof candidateProfiles.$inferSelect,
  user: { fullName: string; email: string; phone: string | null },
): CandidateProfileDto {
  return {
    id: profile.id,
    userId: profile.userId,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? null,
    headline: profile.headline ?? null,
    summary: profile.summary ?? null,
    location: profile.location ?? null,
    skills: profile.skills,
    yearsExperience: profile.yearsExperience ?? null,
    currentRole: profile.currentRole ?? null,
    preferredIndustries: profile.preferredIndustries,
    expectedSalaryMin: profile.expectedSalaryMin ?? null,
    expectedSalaryCurrency:
      profile.expectedSalaryCurrency as CandidateProfileDto["expectedSalaryCurrency"],
    updatedAt: profile.updatedAt.toISOString(),
  };
}

function toCvFileDto(row: typeof cvFiles.$inferSelect): CvFileDto {
  return {
    id: row.id,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    isPrimary: row.isPrimary,
    uploadedAt: row.uploadedAt.toISOString(),
  };
}

function toJobAlertDto(row: typeof jobAlerts.$inferSelect): JobAlertDto {
  return {
    id: row.id,
    name: row.name,
    keywords: row.keywords ?? null,
    industry: row.industry ?? null,
    location: row.location ?? null,
    workMode: (row.workMode as JobAlertDto["workMode"]) ?? null,
    employmentType: (row.employmentType as JobAlertDto["employmentType"]) ?? null,
    minSalaryNgn: row.minSalaryNgn ?? null,
    frequency: row.frequency as JobAlertDto["frequency"],
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

export function registerJobsCandidateRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const requireAuth = createRequireAuthHook(ctx);
  const requireCandidate = createRequirePermissionHook(ctx, "candidate:manage_own");
  const requireApply = createRequirePermissionHook(ctx, "jobs:apply");

  app.get("/api/v1/jobs", async (req, reply) => {
    const query = parseWithSchema(JobSearchQuerySchema, req.query, "Job search query");
    const conditions: SQL[] = [eq(jobs.status, "APPROVED"), isNotNull(employers.ownerUserId)];

    if (query.q) {
      const pattern = `%${query.q}%`;
      const searchCond = or(
        ilike(jobs.title, pattern),
        ilike(jobs.description, pattern),
        ilike(jobs.requirements, pattern),
        ilike(jobs.industry, pattern),
        ilike(jobs.location, pattern),
        ilike(employers.companyName, pattern),
      );
      if (searchCond) conditions.push(searchCond);
    }

    if (query.industry) {
      conditions.push(ilike(jobs.industry, `%${query.industry}%`));
    }

    if (query.location) {
      const normalized = normalizeLocation(query.location) ?? query.location;
      conditions.push(ilike(jobs.location, `%${normalized}%`));
    }

    if (query.currency) {
      conditions.push(eq(jobs.salaryCurrency, query.currency));
    }

    if (query.experienceLevel) {
      conditions.push(eq(jobs.experienceLevel, query.experienceLevel));
    }

    if (query.employmentType) {
      conditions.push(eq(jobs.employmentType, query.employmentType));
    }

    if (query.workMode) {
      conditions.push(eq(jobs.workMode, query.workMode));
    }

    if (query.salaryMin !== undefined) {
      conditions.push(sql`COALESCE(${jobs.salaryMax}, ${jobs.salaryMin}) >= ${query.salaryMin}`);
    }

    if (query.salaryMax !== undefined) {
      conditions.push(sql`COALESCE(${jobs.salaryMin}, ${jobs.salaryMax}) <= ${query.salaryMax}`);
    }

    const whereClause = and(...conditions);

    const [countRow] = await ctx.db
      .select({ total: sql<number>`count(*)::int` })
      .from(jobs)
      .innerJoin(employers, eq(jobs.employerId, employers.id))
      .where(whereClause);

    const total = Number(countRow?.total ?? 0);
    const offset = (query.page - 1) * query.limit;

    const rows = await ctx.db
      .select({ job: jobs, employer: employers })
      .from(jobs)
      .innerJoin(employers, eq(jobs.employerId, employers.id))
      .where(whereClause)
      .orderBy(desc(jobs.publishedAt), desc(jobs.createdAt))
      .limit(query.limit)
      .offset(offset);

    const response: PaginatedJobsResponse = {
      items: rows.map((r) => toJobSummaryDto(r.job, r.employer)),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
    };
    return reply.code(200).send(response);
  });

  app.get("/api/v1/jobs/:id", async (req, reply) => {
    const params = parseWithSchema(JobLookupParamSchema, req.params, "Job identifier");
    const lookupCond = UUID_RE.test(params.id)
      ? eq(jobs.id, params.id)
      : eq(jobs.slug, params.id);

    const [row] = await ctx.db
      .select({ job: jobs, employer: employers })
      .from(jobs)
      .innerJoin(employers, eq(jobs.employerId, employers.id))
      .where(and(lookupCond, eq(jobs.status, "APPROVED"), isNotNull(employers.ownerUserId)))
      .limit(1);

    if (!row) {
      throw new ApiHttpError(404, "JOB_NOT_FOUND", "Approved job listing not found");
    }

    const response: JobDetailResponse = {
      job: toJobDetailDto(row.job, row.employer),
    };
    return reply.code(200).send(response);
  });

  app.get("/api/v1/candidate/profile", { preHandler: requireCandidate }, async (req, reply) => {
    const principal = req.authUser!;
    let [profile] = await ctx.db
      .select()
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, principal.id))
      .limit(1);

    if (!profile) {
      const [created] = await ctx.db
        .insert(candidateProfiles)
        .values({ userId: principal.id })
        .returning();
      profile = created!;
    }

    return reply.code(200).send({
      profile: toCandidateProfileDto(profile, principal),
    });
  });

  app.put("/api/v1/candidate/profile", { preHandler: requireCandidate }, async (req, reply) => {
    const principal = req.authUser!;
    const body = parseWithSchema(UpsertCandidateProfileSchema, req.body, "Candidate profile");
    const now = new Date();
    const normalizedLocation = body.location
      ? (normalizeLocation(body.location) ?? body.location)
      : null;

    const updated = await ctx.db.transaction(async (trx) => {
      if (body.phone !== undefined) {
        await trx
          .update(users)
          .set({ phone: body.phone, updatedAt: now })
          .where(eq(users.id, principal.id));
      }

      const [profileRow] = await trx
        .insert(candidateProfiles)
        .values({
          userId: principal.id,
          headline: body.headline ?? null,
          summary: body.summary ?? null,
          location: normalizedLocation,
          skills: body.skills,
          yearsExperience: body.yearsExperience ?? 0,
          currentRole: body.currentRole ?? null,
          preferredIndustries: body.preferredIndustries,
          expectedSalaryMin: body.expectedSalaryMin ?? null,
          expectedSalaryCurrency: body.expectedSalaryCurrency,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: candidateProfiles.userId,
          set: {
            headline: body.headline ?? null,
            summary: body.summary ?? null,
            location: normalizedLocation,
            skills: body.skills,
            yearsExperience: body.yearsExperience ?? 0,
            currentRole: body.currentRole ?? null,
            preferredIndustries: body.preferredIndustries,
            expectedSalaryMin: body.expectedSalaryMin ?? null,
            expectedSalaryCurrency: body.expectedSalaryCurrency,
            updatedAt: now,
          },
        })
        .returning();

      return profileRow!;
    });

    return reply.code(200).send({
      profile: toCandidateProfileDto(updated, {
        fullName: principal.fullName,
        email: principal.email,
        phone: body.phone ?? principal.phone,
      }),
    });
  });

  app.post("/api/v1/candidate/cv", { preHandler: requireCandidate }, async (req, reply) => {
    const principal = req.authUser!;
    const part = await req.file();
    if (!part) {
      throw new ApiHttpError(400, "MISSING_FILE", "Multipart CV file field is required");
    }

    const buffer = await part.toBuffer();
    const validated = validateCvUpload({
      filename: part.filename || "",
      mimeType: part.mimetype || "",
      buffer,
      maxBytes: ctx.maxCvSizeBytes,
    });

    const storageKey = await ctx.cvStorage.save(validated.ext, buffer, validated.mimeType);

    const inserted = await ctx.db.transaction(async (trx) => {
      await trx
        .update(cvFiles)
        .set({ isPrimary: false })
        .where(eq(cvFiles.userId, principal.id));

      const [cvRow] = await trx
        .insert(cvFiles)
        .values({
          userId: principal.id,
          originalFilename: validated.safeOriginalFilename,
          storageKey,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          sha256: validated.sha256,
          isPrimary: true,
        })
        .returning();

      await trx.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "CANDIDATE_CV_UPLOADED",
        resourceType: "cv_file",
        resourceId: cvRow!.id,
        ipAddress: req.ip,
        details: { mimeType: validated.mimeType, sizeBytes: validated.sizeBytes },
      });

      return cvRow!;
    });

    return reply.code(201).send({ cv: toCvFileDto(inserted) });
  });

  app.get("/api/v1/candidate/cv/:id", { preHandler: requireAuth }, async (req, reply) => {
    const params = parseWithSchema(IdParamSchema, req.params, "CV ID");
    const principal = req.authUser!;

    const [cvRow] = await ctx.db
      .select()
      .from(cvFiles)
      .where(eq(cvFiles.id, params.id))
      .limit(1);

    if (!cvRow) {
      throw new ApiHttpError(404, "CV_NOT_FOUND", "CV file not found");
    }

    let authorized = cvRow.userId === principal.id;

    if (
      !authorized &&
      isPrivilegedRole(principal.role) &&
      principal.mfaVerified &&
      hasPermission(principal.role, "admin:users_read")
    ) {
      authorized = true;
    }

    if (!authorized && principal.role === "EMPLOYER") {
      const [appMatch] = await ctx.db
        .select({ id: applications.id })
        .from(applications)
        .innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(employers, eq(jobs.employerId, employers.id))
        .where(
          and(
            eq(applications.cvFileId, cvRow.id),
            eq(employers.ownerUserId, principal.id),
          ),
        )
        .limit(1);
      if (appMatch) {
        authorized = true;
      }
    }

    if (!authorized) {
      throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to access this CV file");
    }

    const fileBuf = await ctx.cvStorage.read(cvRow.storageKey);
    const safeDownloadName = cvRow.originalFilename.replace(/[^A-Za-z0-9._-]/g, "_");
    return reply
      .code(200)
      .header("content-type", cvRow.mimeType)
      .header("content-disposition", `attachment; filename="${safeDownloadName}"`)
      .header("x-content-type-options", "nosniff")
      .send(fileBuf);
  });

  app.get("/api/v1/candidate/saved-jobs", { preHandler: requireCandidate }, async (req, reply) => {
    const rows = await ctx.db
      .select({ saved: savedJobs, job: jobs, employer: employers })
      .from(savedJobs)
      .innerJoin(jobs, eq(savedJobs.jobId, jobs.id))
      .innerJoin(employers, eq(jobs.employerId, employers.id))
      .where(eq(savedJobs.candidateId, req.authUser!.id))
      .orderBy(desc(savedJobs.createdAt));

    const items: SavedJobDto[] = rows.map((r) => ({
      id: r.saved.id,
      jobId: r.saved.jobId,
      createdAt: r.saved.createdAt.toISOString(),
      job: toJobSummaryDto(r.job, r.employer),
    }));

    return reply.code(200).send({ items });
  });

  app.post(
    "/api/v1/candidate/saved-jobs/:jobId",
    { preHandler: requireCandidate },
    async (req, reply) => {
      const params = parseWithSchema(JobIdParamSchema, req.params, "Job ID");
      const [jobRow] = await ctx.db
        .select({ job: jobs, employer: employers })
        .from(jobs)
        .innerJoin(employers, eq(jobs.employerId, employers.id))
        .where(and(eq(jobs.id, params.jobId), eq(jobs.status, "APPROVED")))
        .limit(1);

      if (!jobRow) {
        throw new ApiHttpError(404, "JOB_NOT_FOUND", "Approved job listing not found");
      }

      await ctx.db
        .insert(savedJobs)
        .values({
          candidateId: req.authUser!.id,
          jobId: params.jobId,
        })
        .onConflictDoNothing({
          target: [savedJobs.candidateId, savedJobs.jobId],
        });

      const [savedRow] = await ctx.db
        .select()
        .from(savedJobs)
        .where(
          and(
            eq(savedJobs.candidateId, req.authUser!.id),
            eq(savedJobs.jobId, params.jobId),
          ),
        )
        .limit(1);

      const savedJob: SavedJobDto = {
        id: savedRow!.id,
        jobId: savedRow!.jobId,
        createdAt: savedRow!.createdAt.toISOString(),
        job: toJobSummaryDto(jobRow.job, jobRow.employer),
      };

      return reply.code(201).send({ savedJob });
    },
  );

  app.delete(
    "/api/v1/candidate/saved-jobs/:jobId",
    { preHandler: requireCandidate },
    async (req, reply) => {
      const params = parseWithSchema(JobIdParamSchema, req.params, "Job ID");
      await ctx.db
        .delete(savedJobs)
        .where(
          and(
            eq(savedJobs.candidateId, req.authUser!.id),
            eq(savedJobs.jobId, params.jobId),
          ),
        );

      return reply.code(200).send({ deleted: true, jobId: params.jobId });
    },
  );

  app.get("/api/v1/candidate/alerts", { preHandler: requireCandidate }, async (req, reply) => {
    const rows = await ctx.db
      .select()
      .from(jobAlerts)
      .where(eq(jobAlerts.candidateId, req.authUser!.id))
      .orderBy(desc(jobAlerts.createdAt));

    return reply.code(200).send({ items: rows.map(toJobAlertDto) });
  });

  app.post("/api/v1/candidate/alerts", { preHandler: requireCandidate }, async (req, reply) => {
    const body = parseWithSchema(CreateJobAlertSchema, req.body, "Job alert");
    const normalizedLocation = body.location
      ? (normalizeLocation(body.location) ?? body.location)
      : null;

    const [created] = await ctx.db
      .insert(jobAlerts)
      .values({
        candidateId: req.authUser!.id,
        name: body.name,
        keywords: body.keywords ?? null,
        industry: body.industry ?? null,
        location: normalizedLocation,
        workMode: body.workMode ?? null,
        employmentType: body.employmentType ?? null,
        minSalaryNgn: body.minSalaryNgn ?? null,
        frequency: body.frequency,
        isActive: true,
      })
      .returning();

    return reply.code(201).send({ alert: toJobAlertDto(created!) });
  });

  app.delete(
    "/api/v1/candidate/alerts/:id",
    { preHandler: requireCandidate },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Alert ID");
      const [existing] = await ctx.db
        .select()
        .from(jobAlerts)
        .where(eq(jobAlerts.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "ALERT_NOT_FOUND", "Job alert not found");
      }
      if (existing.candidateId !== req.authUser!.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot delete another candidate's job alert");
      }

      await ctx.db.delete(jobAlerts).where(eq(jobAlerts.id, params.id));
      return reply.code(200).send({ deleted: true, id: params.id });
    },
  );

  app.post("/api/v1/jobs/:id/apply", { preHandler: requireApply }, async (req, reply) => {
    const params = parseWithSchema(IdParamSchema, req.params, "Job ID");
    const body = parseWithSchema(ApplyJobSchema, req.body ?? {}, "Job application");
    const principal = req.authUser!;

    const [jobRow] = await ctx.db
      .select({ job: jobs, employer: employers })
      .from(jobs)
      .innerJoin(employers, eq(jobs.employerId, employers.id))
      .where(eq(jobs.id, params.id))
      .limit(1);

    if (!jobRow) {
      throw new ApiHttpError(404, "JOB_NOT_FOUND", "Job listing not found");
    }
    if (jobRow.job.status !== "APPROVED") {
      throw new ApiHttpError(409, "JOB_NOT_OPEN", "This job listing is not open for applications");
    }
    if (
      jobRow.job.applicationDeadline &&
      jobRow.job.applicationDeadline.getTime() < Date.now()
    ) {
      throw new ApiHttpError(
        400,
        "JOB_DEADLINE_PASSED",
        "The application deadline for this job listing has passed",
      );
    }

    if (body.cvFileId) {
      const [cvRow] = await ctx.db
        .select({ id: cvFiles.id, userId: cvFiles.userId })
        .from(cvFiles)
        .where(eq(cvFiles.id, body.cvFileId))
        .limit(1);

      if (!cvRow) {
        throw new ApiHttpError(404, "CV_NOT_FOUND", "Referenced CV file not found");
      }
      if (cvRow.userId !== principal.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot attach another candidate's CV file");
      }
    }

    const [duplicate] = await ctx.db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.jobId, jobRow.job.id),
          eq(applications.candidateId, principal.id),
        ),
      )
      .limit(1);

    if (duplicate) {
      throw new ApiHttpError(409, "ALREADY_APPLIED", "You have already applied to this job");
    }

    const [createdApp] = await ctx.db
      .insert(applications)
      .values({
        jobId: jobRow.job.id,
        candidateId: principal.id,
        cvFileId: body.cvFileId ?? null,
        coverNote: body.coverNote ?? null,
        expectedSalaryMinor: body.expectedSalaryMinor ?? null,
        currency: body.currency ?? jobRow.job.salaryCurrency,
        status: "SUBMITTED",
      })
      .returning();

    await ctx.db.insert(auditLogs).values({
      actorUserId: principal.id,
      actorRole: principal.role,
      action: "JOB_APPLICATION_SUBMITTED",
      resourceType: "application",
      resourceId: createdApp!.id,
      ipAddress: req.ip,
      details: { jobId: jobRow.job.id },
    });

    const rendered = applicationSubmittedEmail({
      candidateName: principal.fullName,
      jobTitle: jobRow.job.title,
      companyName: jobRow.employer.companyName,
      location: jobRow.job.location,
      applicationId: createdApp!.id,
      appliedAt: createdApp!.appliedAt.toISOString(),
      applicationsUrl: `${ctx.env.WEB_URL}/candidate/applications`,
    });
    await safeSendEmail(ctx.emailAdapter, {
      to: principal.email,
      ...rendered,
      templateName: "application_submitted",
      metadata: { userId: principal.id, applicationId: createdApp!.id },
    });

    const application: ApplicationDto = toApplicationDto(createdApp!);
    return reply.code(201).send({ application });
  });

  app.get(
    "/api/v1/candidate/applications",
    { preHandler: requireCandidate },
    async (req, reply) => {
      const rows = await ctx.db
        .select({ application: applications, job: jobs, employer: employers })
        .from(applications)
        .innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(employers, eq(jobs.employerId, employers.id))
        .where(eq(applications.candidateId, req.authUser!.id))
        .orderBy(desc(applications.appliedAt));

      const items: CandidateApplicationDto[] = rows.map((r) => ({
        ...toApplicationDto(r.application),
        jobTitle: r.job.title,
        employerName: r.employer.companyName,
        location: r.job.location,
        workMode: r.job.workMode as CandidateApplicationDto["workMode"],
      }));

      return reply.code(200).send({ items });
    },
  );
}
