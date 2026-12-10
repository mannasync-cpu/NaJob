import { z } from "zod";
import { CurrencySchema, ExperienceLevelSchema } from "./common.js";

export const CareerServiceCategorySchema = z.enum([
  "CV_WRITING",
  "ATS_CV",
  "COVER_LETTER",
  "LINKEDIN",
  "INTERVIEW_COACHING",
  "CAREER_COUNSELLING",
  "CAREER_TRANSITION",
  "EXECUTIVE_CAREER",
]);
export type CareerServiceCategory = z.infer<typeof CareerServiceCategorySchema>;

export const CareerOrderPaymentStatusSchema = z.enum([
  "UNPAID",
  "PENDING",
  "PAID",
  "REFUNDED",
]);
export type CareerOrderPaymentStatus = z.infer<typeof CareerOrderPaymentStatusSchema>;

export const CareerOrderDeliveryStatusSchema = z.enum([
  "PENDING",
  "IN_PROGRESS",
  "DELIVERED",
  "CANCELLED",
]);
export type CareerOrderDeliveryStatus = z.infer<typeof CareerOrderDeliveryStatusSchema>;

export const CareerServiceDtoSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  category: CareerServiceCategorySchema,
  description: z.string(),
  deliverables: z.array(z.string()),
  priceMinor: z.number().int().positive(),
  currency: CurrencySchema,
  turnaroundDays: z.number().int().positive(),
  isActive: z.boolean(),
});
export type CareerServiceDto = z.infer<typeof CareerServiceDtoSchema>;

export const CreateCareerOrderSchema = z.object({
  serviceId: z.string().uuid(),
  notes: z.string().trim().max(2000).optional(),
  targetRole: z.string().trim().max(160).optional(),
  cvFileId: z.string().uuid().optional(),
  currency: CurrencySchema.optional(),
});
export type CreateCareerOrder = z.infer<typeof CreateCareerOrderSchema>;

export const CareerOrderDtoSchema = z.object({
  id: z.string().uuid(),
  orderNumber: z.string(),
  userId: z.string().uuid().nullable(),
  serviceId: z.string().uuid(),
  serviceTitle: z.string().optional(),
  cvFileId: z.string().uuid().nullable(),
  amountMinor: z.number().int().nonnegative(),
  currency: CurrencySchema,
  paymentStatus: CareerOrderPaymentStatusSchema,
  deliveryStatus: CareerOrderDeliveryStatusSchema,
  targetRole: z.string().nullable(),
  notes: z.string().nullable(),
  deliveryNotes: z.string().nullable(),
  deliverableUrl: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CareerOrderDto = z.infer<typeof CareerOrderDtoSchema>;

export const AtsScoreRequestSchema = z.object({
  resumeText: z.string().trim().min(50).max(30000),
  targetRole: z.string().trim().min(2).max(160),
  jobDescription: z.string().trim().max(15000).optional(),
  experienceLevel: ExperienceLevelSchema.optional(),
});
export type AtsScoreRequest = z.infer<typeof AtsScoreRequestSchema>;

export const AtsScoreBreakdownSchema = z.object({
  keywordMatch: z.number().int().min(0).max(100),
  formattingStructure: z.number().int().min(0).max(100),
  impactMetrics: z.number().int().min(0).max(100),
  roleReadiness: z.number().int().min(0).max(100),
});
export type AtsScoreBreakdown = z.infer<typeof AtsScoreBreakdownSchema>;

export const AtsScoreResponseSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  readinessTier: z.enum(["NEEDS_WORK", "COMPETITIVE", "ATS_READY"]),
  breakdown: AtsScoreBreakdownSchema,
  matchedKeywords: z.array(z.string()),
  missingKeywords: z.array(z.string()),
  recommendations: z.array(z.string()),
  interviewPrepQuestions: z.array(z.string()),
  coverLetterAngles: z.array(z.string()),
  engine: z.enum(["deterministic", "gemini"]),
});
export type AtsScoreResponse = z.infer<typeof AtsScoreResponseSchema>;
