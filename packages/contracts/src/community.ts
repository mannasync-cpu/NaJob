import { z } from "zod";
import { ExperienceLevelSchema, PaginationQuerySchema, httpUrlSchema } from "./common.js";

export const TalentAvailabilitySchema = z.enum([
  "IMMEDIATE",
  "TWO_WEEKS",
  "OPEN",
  "NOT_LOOKING",
]);
export type TalentAvailability = z.infer<typeof TalentAvailabilitySchema>;

export const CommunityPostCategorySchema = z.enum([
  "CAREER_ADVICE",
  "INDUSTRY_INSIGHT",
  "HIRING_TREND",
  "BVODAC_UPDATE",
]);
export type CommunityPostCategory = z.infer<typeof CommunityPostCategorySchema>;

export const CommunityPostStatusSchema = z.enum(["PUBLISHED", "FLAGGED", "HIDDEN"]);
export type CommunityPostStatus = z.infer<typeof CommunityPostStatusSchema>;

export const TalentSearchQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(100).optional(),
  location: z.string().trim().max(80).optional(),
  experienceLevel: ExperienceLevelSchema.optional(),
});
export type TalentSearchQuery = z.infer<typeof TalentSearchQuerySchema>;

export const TalentProfilePublicDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  headline: z.string(),
  bio: z.string().nullable(),
  industry: z.string(),
  location: z.string(),
  experienceLevel: ExperienceLevelSchema,
  skills: z.array(z.string()),
  availability: TalentAvailabilitySchema,
  portfolioUrl: z.string().nullable(),
  isVisible: z.boolean(),
  updatedAt: z.string(),
});
export type TalentProfilePublicDto = z.infer<typeof TalentProfilePublicDtoSchema>;

export const UpsertTalentProfileSchema = z.object({
  headline: z.string().trim().min(3).max(180),
  bio: z.string().trim().max(2500).optional(),
  skills: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
  industry: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(80),
  experienceLevel: ExperienceLevelSchema,
  availability: TalentAvailabilitySchema.default("OPEN"),
  isVisible: z.boolean(),
  portfolioUrl: httpUrlSchema.optional().or(z.literal("")),
});
export type UpsertTalentProfile = z.infer<typeof UpsertTalentProfileSchema>;

export const CommunityCommentDtoSchema = z.object({
  id: z.string().uuid(),
  postId: z.string().uuid(),
  authorId: z.string().uuid().nullable(),
  authorName: z.string(),
  body: z.string(),
  status: CommunityPostStatusSchema,
  createdAt: z.string(),
});
export type CommunityCommentDto = z.infer<typeof CommunityCommentDtoSchema>;

export const CommunityPostDtoSchema = z.object({
  id: z.string().uuid(),
  authorId: z.string().uuid().nullable(),
  authorName: z.string(),
  title: z.string(),
  body: z.string(),
  category: CommunityPostCategorySchema,
  status: CommunityPostStatusSchema,
  moderationReason: z.string().nullable(),
  commentsCount: z.number().int().nonnegative().optional(),
  comments: z.array(CommunityCommentDtoSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CommunityPostDto = z.infer<typeof CommunityPostDtoSchema>;

export const CreateCommunityPostSchema = z.object({
  title: z.string().trim().min(5).max(200),
  body: z.string().trim().min(10).max(8000),
  category: CommunityPostCategorySchema,
});
export type CreateCommunityPost = z.infer<typeof CreateCommunityPostSchema>;

export const CreateCommunityCommentSchema = z.object({
  body: z.string().trim().min(2).max(3000),
});
export type CreateCommunityComment = z.infer<typeof CreateCommunityCommentSchema>;

export const ContactEnquirySchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().email(),
  phone: z.string().trim().min(7).max(32).optional(),
  company: z.string().trim().max(180).optional(),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(10).max(5000),
});
export type ContactEnquiry = z.infer<typeof ContactEnquirySchema>;

export const PublicContentDtoSchema = z.object({
  pricing: z.array(
    z.object({
      tier: z.string(),
      segment: z.string(),
      priceLabel: z.string(),
      features: z.array(z.string()),
    }),
  ),
  faq: z.array(
    z.object({
      question: z.string(),
      answer: z.string(),
    }),
  ),
  aboutBvodac: z.object({
    headline: z.string(),
    summary: z.string(),
    mission: z.string(),
    ownershipStatement: z.string(),
  }),
  terms: z.object({
    version: z.string(),
    updatedAt: z.string(),
    summary: z.string(),
  }),
});
export type PublicContentDto = z.infer<typeof PublicContentDtoSchema>;

export const UpdatePublicContentSchema = PublicContentDtoSchema;
export type UpdatePublicContent = z.infer<typeof UpdatePublicContentSchema>;
