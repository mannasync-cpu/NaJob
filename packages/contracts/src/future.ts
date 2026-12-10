import { z } from "zod";
import { CurrencySchema, rejectBooleanCoercion } from "./common.js";

export const EnquiryDomainSchema = z.enum([
  "CONTACT",
  "ACADEMY",
  "HR_SOLUTIONS",
  "PARTNERSHIPS",
  "BULK_RECRUITMENT",
]);
export type EnquiryDomain = z.infer<typeof EnquiryDomainSchema>;

export const EnquirySubmissionTypeSchema = z.enum(["ENQUIRY", "BOOKING"]);
export type EnquirySubmissionType = z.infer<typeof EnquirySubmissionTypeSchema>;

export const EnquiryStatusSchema = z.enum([
  "NEW",
  "IN_REVIEW",
  "SCHEDULED",
  "COMPLETED",
  "CLOSED",
]);
export type EnquiryStatus = z.infer<typeof EnquiryStatusSchema>;

export const AcademyProgramDtoSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  trainingArea: z.string(),
  deliveryModes: z.array(z.string()),
  durationWeeks: z.number().int().positive(),
  certificateType: z.string(),
  accreditationNote: z.string(),
  description: z.string(),
  priceMinor: z.number().int().nonnegative().nullable(),
  currency: CurrencySchema,
  isActive: z.boolean(),
});
export type AcademyProgramDto = z.infer<typeof AcademyProgramDtoSchema>;

export const HrPackageDtoSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  targetSegment: z.enum(["SME", "ENTERPRISE", "ALL"]),
  scopePillars: z.array(z.string()),
  description: z.string(),
  startingPriceMinor: z.number().int().nonnegative().nullable(),
  currency: CurrencySchema,
  isActive: z.boolean(),
});
export type HrPackageDto = z.infer<typeof HrPackageDtoSchema>;

export const PartnershipTierDtoSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  partnerType: z.string(),
  benefits: z.array(z.string()),
  description: z.string(),
  isActive: z.boolean(),
});
export type PartnershipTierDto = z.infer<typeof PartnershipTierDtoSchema>;

export const FutureEnquirySchema = z.object({
  programId: z.string().uuid().optional(),
  packageId: z.string().uuid().optional(),
  tierId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(160),
  email: z.string().email(),
  phone: z.string().trim().min(7).max(32).optional(),
  organisation: z.string().trim().max(180).optional(),
  message: z.string().trim().min(5).max(5000),
});
export type FutureEnquiry = z.infer<typeof FutureEnquirySchema>;

export const FutureBookingSchema = z.object({
  programId: z.string().uuid().optional(),
  packageId: z.string().uuid().optional(),
  tierId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(160),
  email: z.string().email(),
  phone: z.string().trim().min(7).max(32).optional(),
  organisation: z.string().trim().max(180).optional(),
  preferredDate: z.string().optional(),
  participantCount: z
    .preprocess(rejectBooleanCoercion, z.coerce.number().int().min(1).max(5000))
    .optional(),
  deliveryMode: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(5000).optional(),
});
export type FutureBooking = z.infer<typeof FutureBookingSchema>;

export const EnquiryBookingDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  domain: EnquiryDomainSchema,
  submissionType: EnquirySubmissionTypeSchema,
  referenceEntityId: z.string().uuid().nullable(),
  fullName: z.string(),
  email: z.string().email(),
  phone: z.string().nullable(),
  organisation: z.string().nullable(),
  subject: z.string().nullable(),
  message: z.string().nullable(),
  preferredDate: z.string().nullable(),
  participantCount: z.number().int().nullable(),
  deliveryMode: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  status: EnquiryStatusSchema,
  adminNotes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EnquiryBookingDto = z.infer<typeof EnquiryBookingDtoSchema>;

export const AcademyCertificateRequestSchema = z.object({
  programId: z.string().uuid(),
  participantName: z.string().trim().min(2).max(160),
  email: z.string().email(),
  completionDate: z.string().trim().max(40).optional(),
});
export type AcademyCertificateRequest = z.infer<typeof AcademyCertificateRequestSchema>;

export const AcademyCertificateDtoSchema = z.object({
  certificateCode: z.string(),
  programId: z.string().uuid(),
  programTitle: z.string(),
  trainingArea: z.string(),
  participantName: z.string(),
  certificateType: z.string(),
  accreditationNote: z.string(),
  issuedAt: z.string(),
  verificationHash: z.string(),
});
export type AcademyCertificateDto = z.infer<typeof AcademyCertificateDtoSchema>;
