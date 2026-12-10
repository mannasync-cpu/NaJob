import { z } from "zod";
import {
  CompanySizeSchema,
  CurrencySchema,
  EmploymentTypeSchema,
  ExperienceLevelSchema,
  PG_INT32_MAX,
  SalaryPeriodSchema,
  WorkModeSchema,
  coercedNonNegativeInt32Schema,
  httpUrlSchema,
  rejectBooleanCoercion,
} from "./common.js";
import { ApplicationStatusSchema, JobStatusSchema } from "./jobs-candidate.js";

export const EmployerVerificationStatusSchema = z.enum([
  "UNSUBMITTED",
  "PENDING",
  "VERIFIED",
  "REJECTED",
]);
export type EmployerVerificationStatus = z.infer<typeof EmployerVerificationStatusSchema>;

export const EmployerProfileDtoSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid().nullable(),
  companyName: z.string(),
  slug: z.string(),
  industry: z.string(),
  companySize: CompanySizeSchema,
  website: z.string().nullable(),
  location: z.string(),
  description: z.string().nullable(),
  cacNumber: z.string().nullable(),
  tinNumber: z.string().nullable(),
  contactPersonName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  verificationStatus: EmployerVerificationStatusSchema,
  verificationNotes: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  subscriptionTier: z.string(),
  subscriptionStatus: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EmployerProfileDto = z.infer<typeof EmployerProfileDtoSchema>;

export const UpdateEmployerProfileSchema = z.object({
  companyName: z.string().trim().min(2).max(180),
  industry: z.string().trim().min(2).max(100),
  companySize: CompanySizeSchema,
  website: httpUrlSchema.optional().or(z.literal("")),
  location: z.string().trim().min(2).max(80),
  description: z.string().trim().max(4000).optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().trim().min(7).max(32).optional(),
});
export type UpdateEmployerProfile = z.infer<typeof UpdateEmployerProfileSchema>;

export const SubmitEmployerKybSchema = z.object({
  cacNumber: z.string().trim().min(4).max(40),
  tinNumber: z.string().trim().min(4).max(40).optional(),
  registrationDocRef: z.string().trim().max(255).optional(),
  contactPersonName: z.string().trim().min(2).max(140),
  contactPhone: z.string().trim().min(7).max(32),
  notes: z.string().trim().max(1000).optional(),
});
export type SubmitEmployerKyb = z.infer<typeof SubmitEmployerKybSchema>;

export const EmployerJobDtoSchema = z.object({
  id: z.string().uuid(),
  employerId: z.string().uuid(),
  employerName: z.string().optional(),
  title: z.string(),
  slug: z.string(),
  description: z.string(),
  requirements: z.string(),
  industry: z.string(),
  location: z.string(),
  salaryMin: z.number().int().nullable(),
  salaryMax: z.number().int().nullable(),
  salaryCurrency: CurrencySchema,
  salaryPeriod: SalaryPeriodSchema,
  experienceLevel: ExperienceLevelSchema,
  employmentType: EmploymentTypeSchema,
  workMode: WorkModeSchema,
  status: JobStatusSchema,
  moderationReason: z.string().nullable(),
  applicationDeadline: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EmployerJobDto = z.infer<typeof EmployerJobDtoSchema>;

export const CreateJobSchema = z.object({
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(20).max(12000),
  requirements: z.string().trim().min(10).max(8000),
  industry: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(80),
  salaryMin: coercedNonNegativeInt32Schema.optional(),
  salaryMax: coercedNonNegativeInt32Schema.optional(),
  salaryCurrency: CurrencySchema.default("NGN"),
  salaryPeriod: SalaryPeriodSchema.default("MONTHLY"),
  experienceLevel: ExperienceLevelSchema,
  employmentType: EmploymentTypeSchema,
  workMode: WorkModeSchema,
  applicationDeadline: z.string().optional(),
});
export type CreateJob = z.infer<typeof CreateJobSchema>;

const nullableSalarySchema = z.preprocess(
  (val) => {
    if (val === null || val === "") return null;
    if (typeof val === "string" && val.trim() === "") return null;
    if (typeof val === "boolean" || Array.isArray(val)) return Number.NaN;
    return val;
  },
  z.coerce.number().int().nonnegative().max(PG_INT32_MAX).nullable().optional(),
);

export const UpdateJobSchema = CreateJobSchema.partial().extend({
  salaryMin: nullableSalarySchema,
  salaryMax: nullableSalarySchema,
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "CLOSED"]).optional(),
});
export type UpdateJob = z.infer<typeof UpdateJobSchema>;

export const EmployerApplicationDtoSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid(),
  candidateId: z.string().uuid(),
  candidateName: z.string(),
  candidateEmail: z.string().email(),
  cvFileId: z.string().uuid().nullable(),
  coverNote: z.string().nullable(),
  expectedSalaryMinor: z.number().int().nullable(),
  currency: CurrencySchema,
  status: ApplicationStatusSchema,
  employerNotes: z.string().nullable(),
  appliedAt: z.string(),
  updatedAt: z.string(),
});
export type EmployerApplicationDto = z.infer<typeof EmployerApplicationDtoSchema>;

export const UpdateApplicationStatusSchema = z.object({
  status: z.enum(["SUBMITTED", "SHORTLISTED", "INTERVIEW", "OFFERED", "REJECTED"]),
  employerNotes: z.string().trim().max(2000).optional(),
});
export type UpdateApplicationStatus = z.infer<typeof UpdateApplicationStatusSchema>;

export const BulkRecruitmentRequestSchema = z.object({
  mode: z.enum(["BULK", "PROJECT"]),
  rolesCount: z.preprocess(rejectBooleanCoercion, z.coerce.number().int().min(2).max(5000)),
  targetIndustries: z.array(z.string().trim().min(2).max(100)).min(1),
  locations: z.array(z.string().trim().min(2).max(80)).min(1),
  timeline: z.string().trim().min(2).max(160),
  budgetRange: z.string().trim().max(160).optional(),
  brief: z.string().trim().min(10).max(5000),
});
export type BulkRecruitmentRequest = z.infer<typeof BulkRecruitmentRequestSchema>;

export const OnboardToHrisRequestSchema = z.object({
  startDate: z.string().trim().max(40).optional(),
  department: z.string().trim().min(2).max(120).optional(),
  designation: z.string().trim().min(2).max(120).optional(),
  grossMonthlySalaryMinor: coercedNonNegativeInt32Schema.optional(),
  currency: CurrencySchema.default("NGN"),
  workLocation: z.string().trim().min(2).max(100).optional(),
});
export type OnboardToHrisRequest = z.infer<typeof OnboardToHrisRequestSchema>;

export const OnboardToHrisResponseSchema = z.object({
  status: z.enum(["SYNCED", "QUEUED_SANDBOX"]),
  frappeReference: z.string(),
  applicationId: z.string().uuid(),
  employeeName: z.string(),
  designation: z.string(),
  message: z.string(),
});
export type OnboardToHrisResponse = z.infer<typeof OnboardToHrisResponseSchema>;
