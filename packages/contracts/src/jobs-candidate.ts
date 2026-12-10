import { z } from "zod";
import {
  CurrencySchema,
  EmploymentTypeSchema,
  ExperienceLevelSchema,
  PaginationQuerySchema,
  SalaryPeriodSchema,
  WorkModeSchema,
  coercedNonNegativeInt32Schema,
  rejectBooleanCoercion,
} from "./common.js";

export const JobStatusSchema = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CLOSED",
  "ARCHIVED",
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const ApplicationStatusSchema = z.enum([
  "SUBMITTED",
  "SHORTLISTED",
  "INTERVIEW",
  "OFFERED",
  "REJECTED",
  "WITHDRAWN",
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

export const AlertFrequencySchema = z.enum(["INSTANT", "DAILY", "WEEKLY"]);
export type AlertFrequency = z.infer<typeof AlertFrequencySchema>;

export const JobSearchQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(100).optional(),
  location: z.string().trim().max(80).optional(),
  salaryMin: coercedNonNegativeInt32Schema.optional(),
  salaryMax: coercedNonNegativeInt32Schema.optional(),
  currency: CurrencySchema.optional(),
  experienceLevel: ExperienceLevelSchema.optional(),
  employmentType: EmploymentTypeSchema.optional(),
  workMode: WorkModeSchema.optional(),
}).refine(
  (q) => q.salaryMin === undefined || q.salaryMax === undefined || q.salaryMin <= q.salaryMax,
  {
    message: "salaryMin cannot exceed salaryMax",
    path: ["salaryMax"],
  },
);
export type JobSearchQuery = z.infer<typeof JobSearchQuerySchema>;

export const JobSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  employerId: z.string().uuid(),
  employerName: z.string(),
  employerVerified: z.boolean(),
  title: z.string(),
  slug: z.string(),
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
  applicationDeadline: z.string().nullable(),
  publishedAt: z.string().nullable(),
});
export type JobSummaryDto = z.infer<typeof JobSummaryDtoSchema>;

export const JobDetailDtoSchema = JobSummaryDtoSchema.extend({
  description: z.string(),
  requirements: z.string(),
  employerIndustry: z.string(),
  employerLocation: z.string(),
  employerWebsite: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobDetailDto = z.infer<typeof JobDetailDtoSchema>;

export const PaginatedJobsResponseSchema = z.object({
  items: z.array(JobSummaryDtoSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalPages: z.number().int().nonnegative(),
});
export type PaginatedJobsResponse = z.infer<typeof PaginatedJobsResponseSchema>;

export const JobDetailResponseSchema = z.object({
  job: JobDetailDtoSchema,
});
export type JobDetailResponse = z.infer<typeof JobDetailResponseSchema>;

export const CandidateProfileDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  fullName: z.string(),
  email: z.string().email(),
  phone: z.string().nullable(),
  headline: z.string().nullable(),
  summary: z.string().nullable(),
  location: z.string().nullable(),
  skills: z.array(z.string()),
  yearsExperience: z.number().int().nonnegative().nullable(),
  currentRole: z.string().nullable(),
  preferredIndustries: z.array(z.string()),
  expectedSalaryMin: z.number().int().nonnegative().nullable(),
  expectedSalaryCurrency: CurrencySchema,
  updatedAt: z.string(),
});
export type CandidateProfileDto = z.infer<typeof CandidateProfileDtoSchema>;

export const UpsertCandidateProfileSchema = z.object({
  headline: z.string().trim().max(180).optional(),
  summary: z.string().trim().max(3000).optional(),
  location: z.string().trim().max(80).optional(),
  skills: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  yearsExperience: z
    .preprocess(rejectBooleanCoercion, z.coerce.number().int().min(0).max(60))
    .optional(),
  currentRole: z.string().trim().max(140).optional(),
  preferredIndustries: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
  expectedSalaryMin: coercedNonNegativeInt32Schema.optional(),
  expectedSalaryCurrency: CurrencySchema.default("NGN"),
  phone: z.string().trim().min(7).max(32).optional(),
});
export type UpsertCandidateProfile = z.infer<typeof UpsertCandidateProfileSchema>;

export const CvFileDtoSchema = z.object({
  id: z.string().uuid(),
  originalFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().positive(),
  isPrimary: z.boolean(),
  uploadedAt: z.string(),
});
export type CvFileDto = z.infer<typeof CvFileDtoSchema>;

export const SavedJobDtoSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid(),
  createdAt: z.string(),
  job: JobSummaryDtoSchema,
});
export type SavedJobDto = z.infer<typeof SavedJobDtoSchema>;

export const JobAlertDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  keywords: z.string().nullable(),
  industry: z.string().nullable(),
  location: z.string().nullable(),
  workMode: WorkModeSchema.nullable(),
  employmentType: EmploymentTypeSchema.nullable(),
  minSalaryNgn: z.number().int().nullable(),
  frequency: AlertFrequencySchema,
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type JobAlertDto = z.infer<typeof JobAlertDtoSchema>;

export const CreateJobAlertSchema = z.object({
  name: z.string().trim().min(2).max(120),
  keywords: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(100).optional(),
  location: z.string().trim().max(80).optional(),
  workMode: WorkModeSchema.optional(),
  employmentType: EmploymentTypeSchema.optional(),
  minSalaryNgn: coercedNonNegativeInt32Schema.optional(),
  frequency: AlertFrequencySchema.default("DAILY"),
});
export type CreateJobAlert = z.infer<typeof CreateJobAlertSchema>;

export const ApplyJobSchema = z.object({
  cvFileId: z.string().uuid().optional(),
  coverNote: z.string().trim().max(4000).optional(),
  expectedSalaryMinor: coercedNonNegativeInt32Schema.optional(),
  currency: CurrencySchema.optional(),
});
export type ApplyJob = z.infer<typeof ApplyJobSchema>;

export const ApplicationDtoSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid(),
  candidateId: z.string().uuid(),
  cvFileId: z.string().uuid().nullable(),
  coverNote: z.string().nullable(),
  expectedSalaryMinor: z.number().int().nullable(),
  currency: CurrencySchema,
  status: ApplicationStatusSchema,
  appliedAt: z.string(),
  updatedAt: z.string(),
});
export type ApplicationDto = z.infer<typeof ApplicationDtoSchema>;

export const CandidateApplicationDtoSchema = ApplicationDtoSchema.extend({
  jobTitle: z.string(),
  employerName: z.string(),
  location: z.string(),
  workMode: WorkModeSchema,
});
export type CandidateApplicationDto = z.infer<typeof CandidateApplicationDtoSchema>;
