import { randomBytes } from "node:crypto";
import { normalizeLocation } from "@xjobs/config";
import {
  AppIdParamSchema,
  BulkRecruitmentRequestSchema,
  CreateJobSchema,
  IdParamSchema,
  OnboardToHrisRequestSchema,
  SubmitEmployerKybSchema,
  UpdateApplicationStatusSchema,
  UpdateEmployerProfileSchema,
  UpdateJobSchema,
  type EmployerApplicationDto,
  type EmployerBillingResponse,
} from "@xjobs/contracts";
import {
  applications,
  auditLogs,
  employers,
  enquiriesBookings,
  invoices,
  jobs,
  paymentTransactions,
  users,
} from "@xjobs/db";
import {
  applicationStatusChangedEmail,
  employerVerificationEmail,
  enquiryConfirmationEmail,
} from "@xjobs/email";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import { dispatchToFrappeHr } from "../lib/frappe-bridge.js";
import {
  toEmployerJobDto,
  toEmployerProfileDto,
  toEnquiryBookingDto,
  toInvoiceDto,
  toPaymentTransactionDto,
} from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createRequirePermissionHook } from "../plugins/auth.js";

function slugifyJobTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return `${base || "job"}-${randomBytes(4).toString("hex")}`;
}

function parseOptionalDeadline(raw?: string): Date | null {
  if (!raw || raw.trim().length === 0) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiHttpError(400, "INVALID_DATE", "applicationDeadline must be a valid ISO date");
  }
  return parsed;
}

export function registerEmployersRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const requireEmployerManage = createRequirePermissionHook(ctx, "employer:manage_own");
  const requireEmployerJobs = createRequirePermissionHook(ctx, "employer:post_jobs");

  async function requireOwnedEmployer(ownerUserId: string) {
    const [employer] = await ctx.db
      .select()
      .from(employers)
      .where(eq(employers.ownerUserId, ownerUserId))
      .limit(1);

    if (!employer) {
      throw new ApiHttpError(404, "EMPLOYER_NOT_FOUND", "Employer profile not found");
    }
    return employer;
  }

  app.get(
    "/api/v1/employer/profile",
    { preHandler: requireEmployerManage },
    async (req, reply) => {
      const employer = await requireOwnedEmployer(req.authUser!.id);
      return reply.code(200).send({ profile: toEmployerProfileDto(employer) });
    },
  );

  app.put(
    "/api/v1/employer/profile",
    { preHandler: requireEmployerManage },
    async (req, reply) => {
      const employer = await requireOwnedEmployer(req.authUser!.id);
      const body = parseWithSchema(UpdateEmployerProfileSchema, req.body, "Employer profile");
      const normalizedLoc = normalizeLocation(body.location) ?? body.location;

      const [updated] = await ctx.db
        .update(employers)
        .set({
          companyName: body.companyName,
          industry: body.industry,
          companySize: body.companySize,
          website: body.website === "" ? null : (body.website ?? employer.website),
          location: normalizedLoc,
          description: body.description ?? employer.description,
          contactPhone: body.contactPhone ?? employer.contactPhone,
          updatedAt: new Date(),
        })
        .where(eq(employers.id, employer.id))
        .returning();

      return reply.code(200).send({ profile: toEmployerProfileDto(updated!) });
    },
  );

  app.post(
    "/api/v1/employer/verification",
    { preHandler: requireEmployerManage },
    async (req, reply) => {
      const principal = req.authUser!;
      const employer = await requireOwnedEmployer(principal.id);
      const body = parseWithSchema(SubmitEmployerKybSchema, req.body, "Employer KYB verification");
      const now = new Date();

      const [updated] = await ctx.db
        .update(employers)
        .set({
          cacNumber: body.cacNumber,
          tinNumber: body.tinNumber ?? null,
          registrationDocRef: body.registrationDocRef ?? null,
          contactPersonName: body.contactPersonName,
          contactPhone: body.contactPhone,
          verificationStatus: "PENDING",
          verificationNotes: body.notes ?? null,
          verifiedAt: null,
          updatedAt: now,
        })
        .where(eq(employers.id, employer.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "EMPLOYER_KYB_SUBMITTED",
        resourceType: "employer",
        resourceId: employer.id,
        ipAddress: req.ip,
        details: { cacNumber: body.cacNumber },
      });

      const rendered = employerVerificationEmail({
        companyName: updated!.companyName,
        contactName: body.contactPersonName,
        status: "PENDING",
        notes: body.notes,
        portalUrl: `${ctx.env.WEB_URL}/employer/verification`,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: principal.email,
        ...rendered,
        templateName: "employer_verification_pending",
        metadata: { userId: principal.id, employerId: employer.id },
      });

      return reply.code(200).send({ employer: toEmployerProfileDto(updated!) });
    },
  );

  app.get("/api/v1/employer/jobs", { preHandler: requireEmployerJobs }, async (req, reply) => {
    const employer = await requireOwnedEmployer(req.authUser!.id);
    const rows = await ctx.db
      .select()
      .from(jobs)
      .where(eq(jobs.employerId, employer.id))
      .orderBy(desc(jobs.createdAt));

    return reply.code(200).send({
      items: rows.map((j) => toEmployerJobDto(j, employer.companyName)),
    });
  });

  app.post("/api/v1/employer/jobs", { preHandler: requireEmployerJobs }, async (req, reply) => {
    const principal = req.authUser!;
    const employer = await requireOwnedEmployer(principal.id);

    if (employer.verificationStatus !== "VERIFIED") {
      throw new ApiHttpError(
        403,
        "EMPLOYER_NOT_VERIFIED",
        "Employer CAC/KYB verification must be approved before posting jobs",
      );
    }

    const body = parseWithSchema(CreateJobSchema, req.body, "Create job");
    if (
      body.salaryMin !== undefined &&
      body.salaryMax !== undefined &&
      body.salaryMin > body.salaryMax
    ) {
      throw new ApiHttpError(400, "VALIDATION_ERROR", "salaryMin cannot exceed salaryMax");
    }

    const deadline = parseOptionalDeadline(body.applicationDeadline);
    const normalizedLoc = normalizeLocation(body.location) ?? body.location;

    const [created] = await ctx.db
      .insert(jobs)
      .values({
        employerId: employer.id,
        title: body.title,
        slug: slugifyJobTitle(body.title),
        description: body.description,
        requirements: body.requirements,
        industry: body.industry,
        location: normalizedLoc,
        salaryMin: body.salaryMin ?? null,
        salaryMax: body.salaryMax ?? null,
        salaryCurrency: body.salaryCurrency,
        salaryPeriod: body.salaryPeriod,
        experienceLevel: body.experienceLevel,
        employmentType: body.employmentType,
        workMode: body.workMode,
        status: "PENDING_APPROVAL",
        applicationDeadline: deadline,
      })
      .returning();

    await ctx.db.insert(auditLogs).values({
      actorUserId: principal.id,
      actorRole: principal.role,
      action: "EMPLOYER_JOB_CREATED",
      resourceType: "job",
      resourceId: created!.id,
      ipAddress: req.ip,
      details: { employerId: employer.id, status: created!.status },
    });

    return reply.code(201).send({
      job: toEmployerJobDto(created!, employer.companyName),
    });
  });

  app.patch(
    "/api/v1/employer/jobs/:id",
    { preHandler: requireEmployerJobs },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Job ID");
      const employer = await requireOwnedEmployer(req.authUser!.id);
      const body = parseWithSchema(UpdateJobSchema, req.body, "Update job");

      const [existing] = await ctx.db
        .select()
        .from(jobs)
        .where(eq(jobs.id, params.id))
        .limit(1);

      if (!existing) {
        throw new ApiHttpError(404, "JOB_NOT_FOUND", "Job listing not found");
      }
      if (existing.employerId !== employer.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot modify another employer's job");
      }

      const nextSalaryMin = body.salaryMin !== undefined ? body.salaryMin : existing.salaryMin;
      const nextSalaryMax = body.salaryMax !== undefined ? body.salaryMax : existing.salaryMax;
      if (
        nextSalaryMin !== null &&
        nextSalaryMax !== null &&
        nextSalaryMin > nextSalaryMax
      ) {
        throw new ApiHttpError(400, "VALIDATION_ERROR", "salaryMin cannot exceed salaryMax");
      }

      const deadline =
        body.applicationDeadline !== undefined
          ? parseOptionalDeadline(body.applicationDeadline)
          : existing.applicationDeadline;

      const nextLocation =
        body.location !== undefined
          ? (normalizeLocation(body.location) ?? body.location)
          : existing.location;

      const hasSubstantiveChange =
        (body.title !== undefined && body.title !== existing.title) ||
        (body.description !== undefined && body.description !== existing.description) ||
        (body.requirements !== undefined && body.requirements !== existing.requirements) ||
        (body.industry !== undefined && body.industry !== existing.industry) ||
        (body.location !== undefined && nextLocation !== existing.location) ||
        (body.salaryMin !== undefined && body.salaryMin !== existing.salaryMin) ||
        (body.salaryMax !== undefined && body.salaryMax !== existing.salaryMax) ||
        (body.salaryCurrency !== undefined && body.salaryCurrency !== existing.salaryCurrency) ||
        (body.salaryPeriod !== undefined && body.salaryPeriod !== existing.salaryPeriod) ||
        (body.experienceLevel !== undefined &&
          body.experienceLevel !== existing.experienceLevel) ||
        (body.employmentType !== undefined && body.employmentType !== existing.employmentType) ||
        (body.workMode !== undefined && body.workMode !== existing.workMode) ||
        (body.applicationDeadline !== undefined &&
          (deadline?.getTime() ?? null) !== (existing.applicationDeadline?.getTime() ?? null));

      let nextStatus = body.status;
      if (
        existing.status === "APPROVED" &&
        hasSubstantiveChange &&
        body.status !== "CLOSED" &&
        body.status !== "DRAFT"
      ) {
        nextStatus = "PENDING_APPROVAL";
      }

      const [updated] = await ctx.db
        .update(jobs)
        .set({
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.requirements !== undefined ? { requirements: body.requirements } : {}),
          ...(body.industry !== undefined ? { industry: body.industry } : {}),
          ...(body.location !== undefined ? { location: nextLocation } : {}),
          ...(body.salaryMin !== undefined ? { salaryMin: body.salaryMin } : {}),
          ...(body.salaryMax !== undefined ? { salaryMax: body.salaryMax } : {}),
          ...(body.salaryCurrency !== undefined ? { salaryCurrency: body.salaryCurrency } : {}),
          ...(body.salaryPeriod !== undefined ? { salaryPeriod: body.salaryPeriod } : {}),
          ...(body.experienceLevel !== undefined ? { experienceLevel: body.experienceLevel } : {}),
          ...(body.employmentType !== undefined ? { employmentType: body.employmentType } : {}),
          ...(body.workMode !== undefined ? { workMode: body.workMode } : {}),
          ...(nextStatus !== undefined ? { status: nextStatus } : {}),
          applicationDeadline: deadline,
          updatedAt: new Date(),
        })
        .where(eq(jobs.id, existing.id))
        .returning();

      return reply.code(200).send({
        job: toEmployerJobDto(updated!, employer.companyName),
      });
    },
  );

  app.get(
    "/api/v1/employer/jobs/:id/applications",
    { preHandler: requireEmployerJobs },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Job ID");
      const employer = await requireOwnedEmployer(req.authUser!.id);

      const [jobRow] = await ctx.db
        .select()
        .from(jobs)
        .where(eq(jobs.id, params.id))
        .limit(1);

      if (!jobRow) {
        throw new ApiHttpError(404, "JOB_NOT_FOUND", "Job listing not found");
      }
      if (jobRow.employerId !== employer.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot view applications for another employer's job");
      }

      const rows = await ctx.db
        .select({
          application: applications,
          candidateName: users.fullName,
          candidateEmail: users.email,
        })
        .from(applications)
        .innerJoin(users, eq(applications.candidateId, users.id))
        .where(eq(applications.jobId, jobRow.id))
        .orderBy(desc(applications.appliedAt));

      const items: EmployerApplicationDto[] = rows.map((r) => ({
        id: r.application.id,
        jobId: r.application.jobId,
        candidateId: r.application.candidateId,
        candidateName: r.candidateName,
        candidateEmail: r.candidateEmail,
        cvFileId: r.application.cvFileId ?? null,
        coverNote: r.application.coverNote ?? null,
        expectedSalaryMinor: r.application.expectedSalaryMinor ?? null,
        currency: r.application.currency as EmployerApplicationDto["currency"],
        status: r.application.status as EmployerApplicationDto["status"],
        employerNotes: r.application.employerNotes ?? null,
        appliedAt: r.application.appliedAt.toISOString(),
        updatedAt: r.application.updatedAt.toISOString(),
      }));

      return reply.code(200).send({ items });
    },
  );

  app.patch(
    "/api/v1/employer/applications/:appId",
    { preHandler: requireEmployerJobs },
    async (req, reply) => {
      const params = parseWithSchema(AppIdParamSchema, req.params, "Application ID");
      const body = parseWithSchema(
        UpdateApplicationStatusSchema,
        req.body,
        "Update application status",
      );
      const principal = req.authUser!;
      const employer = await requireOwnedEmployer(principal.id);

      const [row] = await ctx.db
        .select({
          application: applications,
          job: jobs,
          candidateName: users.fullName,
          candidateEmail: users.email,
        })
        .from(applications)
        .innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(users, eq(applications.candidateId, users.id))
        .where(eq(applications.id, params.appId))
        .limit(1);

      if (!row) {
        throw new ApiHttpError(404, "APPLICATION_NOT_FOUND", "Job application not found");
      }
      if (row.job.employerId !== employer.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot update applications for another employer");
      }

      const [updated] = await ctx.db
        .update(applications)
        .set({
          status: body.status,
          ...(body.employerNotes !== undefined ? { employerNotes: body.employerNotes } : {}),
          updatedAt: new Date(),
        })
        .where(eq(applications.id, row.application.id))
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "EMPLOYER_APPLICATION_UPDATED",
        resourceType: "application",
        resourceId: updated!.id,
        ipAddress: req.ip,
        details: { status: body.status },
      });

      const rendered = applicationStatusChangedEmail({
        candidateName: row.candidateName,
        jobTitle: row.job.title,
        companyName: employer.companyName,
        newStatus: body.status,
        notes: body.employerNotes,
        applicationsUrl: `${ctx.env.WEB_URL}/candidate/applications`,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: row.candidateEmail,
        ...rendered,
        templateName: "application_status_changed",
        metadata: { userId: row.application.candidateId, applicationId: updated!.id },
      });

      const application: EmployerApplicationDto = {
        id: updated!.id,
        jobId: updated!.jobId,
        candidateId: updated!.candidateId,
        candidateName: row.candidateName,
        candidateEmail: row.candidateEmail,
        cvFileId: updated!.cvFileId ?? null,
        coverNote: updated!.coverNote ?? null,
        expectedSalaryMinor: updated!.expectedSalaryMinor ?? null,
        currency: updated!.currency as EmployerApplicationDto["currency"],
        status: updated!.status as EmployerApplicationDto["status"],
        employerNotes: updated!.employerNotes ?? null,
        appliedAt: updated!.appliedAt.toISOString(),
        updatedAt: updated!.updatedAt.toISOString(),
      };

      return reply.code(200).send({ application });
    },
  );

  app.post(
    "/api/v1/employer/applications/:appId/onboard-hris",
    { preHandler: requireEmployerJobs },
    async (req, reply) => {
      const params = parseWithSchema(AppIdParamSchema, req.params, "Application ID");
      const body = parseWithSchema(
        OnboardToHrisRequestSchema,
        req.body ?? {},
        "HRIS onboarding payload",
      );
      const principal = req.authUser!;
      const employer = await requireOwnedEmployer(principal.id);

      const [row] = await ctx.db
        .select({
          application: applications,
          job: jobs,
          candidateName: users.fullName,
          candidateEmail: users.email,
        })
        .from(applications)
        .innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(users, eq(applications.candidateId, users.id))
        .where(eq(applications.id, params.appId))
        .limit(1);

      if (!row) {
        throw new ApiHttpError(404, "APPLICATION_NOT_FOUND", "Job application not found");
      }
      if (row.job.employerId !== employer.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Cannot onboard applications for another employer");
      }
      if (row.application.status === "REJECTED" || row.application.status === "WITHDRAWN") {
        throw new ApiHttpError(
          400,
          "INVALID_APPLICATION_STATE",
          "Cannot onboard a rejected or withdrawn application",
        );
      }

      if (row.application.status !== "OFFERED") {
        await ctx.db
          .update(applications)
          .set({ status: "OFFERED", updatedAt: new Date() })
          .where(eq(applications.id, row.application.id));
      }

      const onboarding = await dispatchToFrappeHr(ctx.env, {
        applicationId: row.application.id,
        candidateName: row.candidateName,
        candidateEmail: row.candidateEmail,
        companyName: employer.companyName,
        jobTitle: row.job.title,
        cvUrl: row.application.cvFileId
          ? `${ctx.env.API_URL}/api/v1/candidate/cv/${row.application.cvFileId}`
          : null,
        onboarding: body,
      });

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "EMPLOYER_HRIS_ONBOARD_TRIGGERED",
        resourceType: "application",
        resourceId: row.application.id,
        ipAddress: req.ip,
        details: {
          status: onboarding.status,
          frappeReference: onboarding.frappeReference,
          designation: onboarding.designation,
        },
      });

      return reply.code(200).send({ onboarding });
    },
  );

  app.post(
    "/api/v1/employer/bulk-recruitment",
    { preHandler: requireEmployerManage },
    async (req, reply) => {
      const principal = req.authUser!;
      const employer = await requireOwnedEmployer(principal.id);
      const body = parseWithSchema(
        BulkRecruitmentRequestSchema,
        req.body,
        "Bulk recruitment request",
      );

      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: principal.id,
          domain: "BULK_RECRUITMENT",
          submissionType: "BOOKING",
          referenceEntityId: employer.id,
          fullName: employer.contactPersonName ?? principal.fullName,
          email: principal.email,
          phone: employer.contactPhone ?? principal.phone,
          organisation: employer.companyName,
          subject: `${body.mode} Recruitment (${body.rolesCount} roles)`,
          message: body.brief,
          participantCount: body.rolesCount,
          metadata: {
            mode: body.mode,
            rolesCount: body.rolesCount,
            targetIndustries: body.targetIndustries,
            locations: body.locations,
            timeline: body.timeline,
            budgetRange: body.budgetRange ?? null,
          },
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: principal.fullName,
        domain: "BULK_RECRUITMENT",
        submissionType: "BOOKING",
        referenceId: created!.id,
        subjectOrTopic: `${body.mode} Recruitment (${body.rolesCount} roles)`,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: principal.email,
        ...rendered,
        templateName: "bulk_recruitment_confirmation",
        metadata: { userId: principal.id, bookingId: created!.id },
      });

      return reply.code(201).send({ request: toEnquiryBookingDto(created!) });
    },
  );

  app.get(
    "/api/v1/employer/billing",
    { preHandler: requireEmployerManage },
    async (req, reply) => {
      const principal = req.authUser!;
      const employer = await requireOwnedEmployer(principal.id);

      const txRows = await ctx.db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.userId, principal.id))
        .orderBy(desc(paymentTransactions.createdAt));

      const invRows = await ctx.db
        .select()
        .from(invoices)
        .where(eq(invoices.userId, principal.id))
        .orderBy(desc(invoices.issuedAt));

      const response: EmployerBillingResponse = {
        subscriptionTier: employer.subscriptionTier,
        subscriptionStatus: employer.subscriptionStatus,
        transactions: txRows.map(toPaymentTransactionDto),
        invoices: invRows.map(toInvoiceDto),
      };

      return reply.code(200).send(response);
    },
  );
}
