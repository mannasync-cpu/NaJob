import { z } from "zod";
import { UserStatusSchema } from "./auth-ndpa.js";
import {
  CareerOrderDeliveryStatusSchema,
  CareerOrderDtoSchema,
} from "./careers.js";
import { PaginationQuerySchema, coercedPositiveInt32Schema, httpUrlSchema } from "./common.js";
import { CommunityPostStatusSchema } from "./community.js";
import { EnquiryDomainSchema, EnquiryStatusSchema, EnquirySubmissionTypeSchema } from "./future.js";
import {
  PaymentProviderSchema,
  PaymentTransactionDtoSchema,
  PaymentTransactionStatusSchema,
  RefundLogDtoSchema,
} from "./payments.js";
import { RoleSchema } from "./rbac.js";

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  productName: z.string(),
  dbOk: z.boolean().optional(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const VerifyEmployerDecisionSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED"]),
  notes: z.string().trim().max(1000).optional(),
});
export type VerifyEmployerDecision = z.infer<typeof VerifyEmployerDecisionSchema>;

export const ModerateJobDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED", "ARCHIVED"]),
    reason: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "REJECTED" && (!data.reason || data.reason.trim().length < 3)) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A moderation reason of at least 3 characters is required when rejecting a job.",
      });
    }
  });
export type ModerateJobDecision = z.infer<typeof ModerateJobDecisionSchema>;

export const AdminUpdateCareerOrderSchema = z.object({
  deliveryStatus: CareerOrderDeliveryStatusSchema,
  deliveryNotes: z.string().trim().max(2000).optional(),
  deliverableUrl: httpUrlSchema.optional().or(z.literal("")),
});
export type AdminUpdateCareerOrder = z.infer<typeof AdminUpdateCareerOrderSchema>;

export const ModerateCommunityPostSchema = z.object({
  status: CommunityPostStatusSchema,
  moderationReason: z.string().trim().max(1000).optional(),
});
export type ModerateCommunityPost = z.infer<typeof ModerateCommunityPostSchema>;

export const AdminUserListQuerySchema = PaginationQuerySchema.extend({
  role: RoleSchema.optional(),
  status: UserStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
});
export type AdminUserListQuery = z.infer<typeof AdminUserListQuerySchema>;

export const AdminUserDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: RoleSchema,
  status: UserStatusSchema,
  mfaEnabled: z.boolean(),
  createdAt: z.string(),
});
export type AdminUserDto = z.infer<typeof AdminUserDtoSchema>;

export const AdminUpdateUserSchema = z.object({
  status: UserStatusSchema.optional(),
  role: RoleSchema.optional(),
});
export type AdminUpdateUser = z.infer<typeof AdminUpdateUserSchema>;

export const AdminEnquiryQuerySchema = z.object({
  domain: EnquiryDomainSchema.optional(),
  type: EnquirySubmissionTypeSchema.optional(),
  status: EnquiryStatusSchema.optional(),
});
export type AdminEnquiryQuery = z.infer<typeof AdminEnquiryQuerySchema>;

export const AdminUpdateEnquirySchema = z.object({
  status: EnquiryStatusSchema,
  adminNotes: z.string().trim().max(2000).optional(),
});
export type AdminUpdateEnquiry = z.infer<typeof AdminUpdateEnquirySchema>;

export const AdminPaymentsQuerySchema = PaginationQuerySchema.extend({
  status: PaymentTransactionStatusSchema.optional(),
  provider: PaymentProviderSchema.optional(),
});
export type AdminPaymentsQuery = z.infer<typeof AdminPaymentsQuerySchema>;

export const AdminPaymentsResponseSchema = z.object({
  transactions: z.array(PaymentTransactionDtoSchema),
  refunds: z.array(RefundLogDtoSchema),
});
export type AdminPaymentsResponse = z.infer<typeof AdminPaymentsResponseSchema>;

export const CreateRefundSchema = z.object({
  transactionId: z.string().uuid(),
  amountMinor: coercedPositiveInt32Schema,
  reason: z.string().trim().min(5).max(1000),
});
export type CreateRefund = z.infer<typeof CreateRefundSchema>;

export const CreateRefundResponseSchema = z.object({
  refund: RefundLogDtoSchema,
  transaction: PaymentTransactionDtoSchema,
});
export type CreateRefundResponse = z.infer<typeof CreateRefundResponseSchema>;

export const AdminCareerOrdersResponseSchema = z.object({
  orders: z.array(CareerOrderDtoSchema),
});

export const OwnerAnalyticsDtoSchema = z.object({
  usersByRole: z.record(z.string(), z.number().int().nonnegative()),
  jobsByStatus: z.record(z.string(), z.number().int().nonnegative()),
  totalApplications: z.number().int().nonnegative(),
  employersByVerification: z.record(z.string(), z.number().int().nonnegative()),
  revenueByCurrencyMinor: z.record(z.string(), z.number().int().nonnegative()),
  paidOrdersCount: z.number().int().nonnegative(),
  conversionEvents: z.object({
    totalRegisteredUsers: z.number().int().nonnegative(),
    publishedJobs: z.number().int().nonnegative(),
    submittedApplications: z.number().int().nonnegative(),
    paidTransactions: z.number().int().nonnegative(),
    enquiriesAndBookings: z.number().int().nonnegative(),
  }),
});
export type OwnerAnalyticsDto = z.infer<typeof OwnerAnalyticsDtoSchema>;
