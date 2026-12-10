import { createHash, randomBytes } from "node:crypto";
import { BRAND_CONFIG } from "@xjobs/config";
import {
  AcademyCertificateRequestSchema,
  FutureBookingSchema,
  FutureEnquirySchema,
  type AcademyCertificateDto,
  type AcademyProgramDto,
  type HrPackageDto,
  type PartnershipTierDto,
} from "@xjobs/contracts";
import {
  academyPrograms,
  auditLogs,
  enquiriesBookings,
  hrPackages,
  partnershipTiers,
} from "@xjobs/db";
import { enquiryConfirmationEmail } from "@xjobs/email";
import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import { toEnquiryBookingDto } from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createOptionalAuthHook } from "../plugins/auth.js";

function toAcademyProgramDto(row: typeof academyPrograms.$inferSelect): AcademyProgramDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    trainingArea: row.trainingArea,
    deliveryModes: row.deliveryModes,
    durationWeeks: row.durationWeeks,
    certificateType: row.certificateType,
    accreditationNote: row.accreditationNote,
    description: row.description,
    priceMinor: row.priceMinor ?? null,
    currency: row.currency as AcademyProgramDto["currency"],
    isActive: row.isActive,
  };
}

function toHrPackageDto(row: typeof hrPackages.$inferSelect): HrPackageDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    targetSegment: row.targetSegment as HrPackageDto["targetSegment"],
    scopePillars: row.scopePillars,
    description: row.description,
    startingPriceMinor: row.startingPriceMinor ?? null,
    currency: row.currency as HrPackageDto["currency"],
    isActive: row.isActive,
  };
}

function toPartnershipTierDto(row: typeof partnershipTiers.$inferSelect): PartnershipTierDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    partnerType: row.partnerType,
    benefits: row.benefits,
    description: row.description,
    isActive: row.isActive,
  };
}

function parsePreferredDate(raw?: string): Date | null {
  if (!raw || raw.trim().length === 0) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiHttpError(400, "INVALID_DATE", "preferredDate must be a valid ISO date");
  }
  return parsed;
}

export function registerFutureRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const optionalAuth = createOptionalAuthHook(ctx);

  // --- Academy ---
  app.get("/api/v1/academy/programs", async (_req, reply) => {
    const rows = await ctx.db
      .select()
      .from(academyPrograms)
      .where(eq(academyPrograms.isActive, true))
      .orderBy(asc(academyPrograms.createdAt));

    return reply.code(200).send({ items: rows.map(toAcademyProgramDto) });
  });

  app.post(
    "/api/v1/academy/enquiries",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureEnquirySchema, req.body, "Academy enquiry");
      let subject = "Academy Enquiry";
      if (body.programId) {
        const [program] = await ctx.db
          .select()
          .from(academyPrograms)
          .where(and(eq(academyPrograms.id, body.programId), eq(academyPrograms.isActive, true)))
          .limit(1);
        if (!program) {
          throw new ApiHttpError(404, "PROGRAM_NOT_FOUND", "Academy program not found");
        }
        subject = `Academy Enquiry: ${program.title}`;
      }

      const email = body.email.trim().toLowerCase();
      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "ACADEMY",
          submissionType: "ENQUIRY",
          referenceEntityId: body.programId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.message,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "ACADEMY",
        submissionType: "ENQUIRY",
        referenceId: created!.id,
        subjectOrTopic: subject,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "academy_enquiry",
        metadata: { userId: req.authUser?.id ?? null, enquiryId: created!.id },
      });

      return reply.code(201).send({ enquiry: toEnquiryBookingDto(created!) });
    },
  );

  app.post(
    "/api/v1/academy/bookings",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureBookingSchema, req.body, "Academy booking");
      let subject = "Academy Training Booking";
      if (body.programId) {
        const [program] = await ctx.db
          .select()
          .from(academyPrograms)
          .where(and(eq(academyPrograms.id, body.programId), eq(academyPrograms.isActive, true)))
          .limit(1);
        if (!program) {
          throw new ApiHttpError(404, "PROGRAM_NOT_FOUND", "Academy program not found");
        }
        subject = `Academy Booking: ${program.title}`;
      }

      const preferredDate = parsePreferredDate(body.preferredDate);
      const email = body.email.trim().toLowerCase();

      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "ACADEMY",
          submissionType: "BOOKING",
          referenceEntityId: body.programId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.notes ?? null,
          preferredDate,
          participantCount: body.participantCount ?? null,
          deliveryMode: body.deliveryMode ?? null,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "ACADEMY",
        submissionType: "BOOKING",
        referenceId: created!.id,
        subjectOrTopic: subject,
        preferredDate: preferredDate?.toISOString(),
        deliveryMode: body.deliveryMode,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "academy_booking",
        metadata: { userId: req.authUser?.id ?? null, bookingId: created!.id },
      });

      return reply.code(201).send({ booking: toEnquiryBookingDto(created!) });
    },
  );

  app.post(
    "/api/v1/academy/certificates/issue",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(
        AcademyCertificateRequestSchema,
        req.body,
        "Academy certificate request",
      );
      const [program] = await ctx.db
        .select()
        .from(academyPrograms)
        .where(and(eq(academyPrograms.id, body.programId), eq(academyPrograms.isActive, true)))
        .limit(1);

      if (!program) {
        throw new ApiHttpError(404, "PROGRAM_NOT_FOUND", "Academy program not found");
      }

      const issuedAt = body.completionDate
        ? (parsePreferredDate(body.completionDate) ?? new Date()).toISOString()
        : new Date().toISOString();
      const year = issuedAt.slice(0, 4);
      const certificateCode = `${BRAND_CONFIG.certificatePrefix}-${year}-${randomBytes(4).toString("hex").toUpperCase()}`;
      const verificationHash = createHash("sha256")
        .update(`${certificateCode}|${program.id}|${body.participantName}|${issuedAt}`)
        .digest("hex");

      const certificate: AcademyCertificateDto = {
        certificateCode,
        programId: program.id,
        programTitle: program.title,
        trainingArea: program.trainingArea,
        participantName: body.participantName,
        certificateType: program.certificateType,
        accreditationNote: program.accreditationNote,
        issuedAt,
        verificationHash,
      };

      const email = body.email.trim().toLowerCase();
      await ctx.db.insert(enquiriesBookings).values({
        userId: req.authUser?.id ?? null,
        domain: "ACADEMY",
        submissionType: "BOOKING",
        referenceEntityId: program.id,
        fullName: body.participantName,
        email,
        subject: `Certificate Issued: ${certificateCode}`,
        message: `${program.certificateType} issued for ${program.title}`,
        preferredDate: new Date(issuedAt),
        deliveryMode: "CERTIFICATE",
        metadata: { certificateCode, certificate },
        status: "COMPLETED",
      });

      await ctx.db.insert(auditLogs).values({
        actorUserId: req.authUser?.id ?? null,
        actorRole: req.authUser?.role ?? "PUBLIC",
        action: "ACADEMY_CERTIFICATE_ISSUED",
        resourceType: "academy_certificate",
        resourceId: program.id,
        ipAddress: req.ip,
        details: { certificateCode, programSlug: program.slug },
      });

      return reply.code(201).send({ certificate });
    },
  );

  app.get("/api/v1/academy/certificates/:code", async (req, reply) => {
    const params = parseWithSchema(
      z.object({ code: z.string().trim().min(6).max(64) }),
      req.params,
      "Certificate code",
    );
    const codeUpper = params.code.toUpperCase();
    const [row] = await ctx.db
      .select()
      .from(enquiriesBookings)
      .where(
        and(
          eq(enquiriesBookings.domain, "ACADEMY"),
          sql`${enquiriesBookings.metadata}->>'certificateCode' = ${codeUpper}`,
        ),
      )
      .limit(1);

    const cert = (row?.metadata as { certificate?: AcademyCertificateDto } | null)?.certificate;
    if (!cert) {
      throw new ApiHttpError(404, "CERTIFICATE_NOT_FOUND", "Certificate code not found");
    }

    return reply.code(200).send({ certificate: cert });
  });

  // --- HR Solutions ---
  app.get("/api/v1/hr-solutions/packages", async (_req, reply) => {
    const rows = await ctx.db
      .select()
      .from(hrPackages)
      .where(eq(hrPackages.isActive, true))
      .orderBy(asc(hrPackages.createdAt));

    return reply.code(200).send({ items: rows.map(toHrPackageDto) });
  });

  app.post(
    "/api/v1/hr-solutions/enquiries",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureEnquirySchema, req.body, "HR Solutions enquiry");
      let subject = "HR Solutions Enquiry";
      if (body.packageId) {
        const [pkg] = await ctx.db
          .select()
          .from(hrPackages)
          .where(and(eq(hrPackages.id, body.packageId), eq(hrPackages.isActive, true)))
          .limit(1);
        if (!pkg) {
          throw new ApiHttpError(404, "PACKAGE_NOT_FOUND", "HR Solutions package not found");
        }
        subject = `HR Solutions Enquiry: ${pkg.title}`;
      }

      const email = body.email.trim().toLowerCase();
      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "HR_SOLUTIONS",
          submissionType: "ENQUIRY",
          referenceEntityId: body.packageId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.message,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "HR_SOLUTIONS",
        submissionType: "ENQUIRY",
        referenceId: created!.id,
        subjectOrTopic: subject,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "hr_solutions_enquiry",
        metadata: { userId: req.authUser?.id ?? null, enquiryId: created!.id },
      });

      return reply.code(201).send({ enquiry: toEnquiryBookingDto(created!) });
    },
  );

  app.post(
    "/api/v1/hr-solutions/bookings",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureBookingSchema, req.body, "HR Solutions booking");
      let subject = "HR Solutions Advisory Booking";
      if (body.packageId) {
        const [pkg] = await ctx.db
          .select()
          .from(hrPackages)
          .where(and(eq(hrPackages.id, body.packageId), eq(hrPackages.isActive, true)))
          .limit(1);
        if (!pkg) {
          throw new ApiHttpError(404, "PACKAGE_NOT_FOUND", "HR Solutions package not found");
        }
        subject = `HR Solutions Booking: ${pkg.title}`;
      }

      const preferredDate = parsePreferredDate(body.preferredDate);
      const email = body.email.trim().toLowerCase();

      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "HR_SOLUTIONS",
          submissionType: "BOOKING",
          referenceEntityId: body.packageId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.notes ?? null,
          preferredDate,
          participantCount: body.participantCount ?? null,
          deliveryMode: body.deliveryMode ?? null,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "HR_SOLUTIONS",
        submissionType: "BOOKING",
        referenceId: created!.id,
        subjectOrTopic: subject,
        preferredDate: preferredDate?.toISOString(),
        deliveryMode: body.deliveryMode,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "hr_solutions_booking",
        metadata: { userId: req.authUser?.id ?? null, bookingId: created!.id },
      });

      return reply.code(201).send({ booking: toEnquiryBookingDto(created!) });
    },
  );

  // --- Partnerships ---
  app.get("/api/v1/partnerships/tiers", async (_req, reply) => {
    const rows = await ctx.db
      .select()
      .from(partnershipTiers)
      .where(eq(partnershipTiers.isActive, true))
      .orderBy(asc(partnershipTiers.createdAt));

    return reply.code(200).send({ items: rows.map(toPartnershipTierDto) });
  });

  app.post(
    "/api/v1/partnerships/enquiries",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureEnquirySchema, req.body, "Partnerships enquiry");
      let subject = "Partnerships Enquiry";
      if (body.tierId) {
        const [tier] = await ctx.db
          .select()
          .from(partnershipTiers)
          .where(and(eq(partnershipTiers.id, body.tierId), eq(partnershipTiers.isActive, true)))
          .limit(1);
        if (!tier) {
          throw new ApiHttpError(404, "TIER_NOT_FOUND", "Partnership tier not found");
        }
        subject = `Partnerships Enquiry: ${tier.title}`;
      }

      const email = body.email.trim().toLowerCase();
      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "PARTNERSHIPS",
          submissionType: "ENQUIRY",
          referenceEntityId: body.tierId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.message,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "PARTNERSHIPS",
        submissionType: "ENQUIRY",
        referenceId: created!.id,
        subjectOrTopic: subject,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "partnerships_enquiry",
        metadata: { userId: req.authUser?.id ?? null, enquiryId: created!.id },
      });

      return reply.code(201).send({ enquiry: toEnquiryBookingDto(created!) });
    },
  );

  app.post(
    "/api/v1/partnerships/bookings",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(FutureBookingSchema, req.body, "Partnerships booking");
      let subject = "Partnerships Consultation Booking";
      if (body.tierId) {
        const [tier] = await ctx.db
          .select()
          .from(partnershipTiers)
          .where(and(eq(partnershipTiers.id, body.tierId), eq(partnershipTiers.isActive, true)))
          .limit(1);
        if (!tier) {
          throw new ApiHttpError(404, "TIER_NOT_FOUND", "Partnership tier not found");
        }
        subject = `Partnerships Booking: ${tier.title}`;
      }

      const preferredDate = parsePreferredDate(body.preferredDate);
      const email = body.email.trim().toLowerCase();

      const [created] = await ctx.db
        .insert(enquiriesBookings)
        .values({
          userId: req.authUser?.id ?? null,
          domain: "PARTNERSHIPS",
          submissionType: "BOOKING",
          referenceEntityId: body.tierId ?? null,
          fullName: body.fullName,
          email,
          phone: body.phone ?? null,
          organisation: body.organisation ?? null,
          subject,
          message: body.notes ?? null,
          preferredDate,
          participantCount: body.participantCount ?? null,
          deliveryMode: body.deliveryMode ?? null,
          status: "NEW",
        })
        .returning();

      const rendered = enquiryConfirmationEmail({
        fullName: body.fullName,
        domain: "PARTNERSHIPS",
        submissionType: "BOOKING",
        referenceId: created!.id,
        subjectOrTopic: subject,
        preferredDate: preferredDate?.toISOString(),
        deliveryMode: body.deliveryMode,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: email,
        ...rendered,
        templateName: "partnerships_booking",
        metadata: { userId: req.authUser?.id ?? null, bookingId: created!.id },
      });

      return reply.code(201).send({ booking: toEnquiryBookingDto(created!) });
    },
  );
}
