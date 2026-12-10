import { z } from "zod";
import { PermissionSchema, RoleSchema } from "./rbac.js";

export const UserStatusSchema = z.enum(["ACTIVE", "SUSPENDED"]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const AuthUserDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: RoleSchema,
  status: UserStatusSchema,
  mfaEnabled: z.boolean(),
  createdAt: z.string(),
});
export type AuthUserDto = z.infer<typeof AuthUserDtoSchema>;

export const RegisterRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    fullName: z.string().trim().min(2).max(160),
    phone: z.string().trim().min(7).max(32).optional(),
    role: z.enum(["CANDIDATE", "EMPLOYER"]).default("CANDIDATE"),
    companyName: z.string().trim().min(2).max(180).optional(),
    consents: z.object({
      privacyNotice: z.literal(true, {
        error: "Explicit acceptance of the NDPA Privacy Notice is required",
      }),
      talentNetwork: z.boolean().optional().default(false),
      jobAlerts: z.boolean().optional().default(false),
    }),
  })
  .superRefine((data, ctx) => {
    if (data.role === "EMPLOYER" && !data.companyName) {
      ctx.addIssue({
        code: "custom",
        path: ["companyName"],
        message: "Company name is required for employer registration",
      });
    }
  });
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const RegisterResponseSchema = z.object({
  user: AuthUserDtoSchema,
  accessToken: z.string().min(1),
});
export type RegisterResponse = z.infer<typeof RegisterResponseSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.discriminatedUnion("mfaRequired", [
  z.object({
    mfaRequired: z.literal(true),
    mfaChallengeToken: z.string().min(1),
    mfaSetupRequired: z.boolean().optional(),
    user: AuthUserDtoSchema,
  }),
  z.object({
    mfaRequired: z.literal(false),
    accessToken: z.string().min(1),
    user: AuthUserDtoSchema,
  }),
]);
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const MfaSetupResponseSchema = z.object({
  secret: z.string().min(16),
  otpauthUrl: z.string().min(10),
  backupCodes: z.array(z.string()).min(1),
});
export type MfaSetupResponse = z.infer<typeof MfaSetupResponseSchema>;

export const MfaVerifyRequestSchema = z.object({
  code: z.string().trim().min(6).max(24),
  mfaChallengeToken: z.string().min(1).optional(),
});
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequestSchema>;

export const MfaVerifyResponseSchema = z.object({
  verified: z.literal(true),
  accessToken: z.string().min(1),
  user: AuthUserDtoSchema,
});
export type MfaVerifyResponse = z.infer<typeof MfaVerifyResponseSchema>;

export const AuthMeResponseSchema = z.object({
  user: AuthUserDtoSchema,
  mfaEnabled: z.boolean(),
  mfaVerified: z.boolean(),
  permissions: z.array(PermissionSchema),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export const ConsentTypeSchema = z.enum([
  "PRIVACY_NOTICE",
  "TALENT_NETWORK",
  "JOB_ALERTS",
  "MARKETING",
]);
export type ConsentType = z.infer<typeof ConsentTypeSchema>;

export const ConsentRecordDtoSchema = z.object({
  id: z.string().uuid(),
  consentType: ConsentTypeSchema,
  version: z.string(),
  granted: z.boolean(),
  grantedAt: z.string(),
  withdrawnAt: z.string().nullable(),
});
export type ConsentRecordDto = z.infer<typeof ConsentRecordDtoSchema>;

export const UserConsentsResponseSchema = z.object({
  consents: z.array(ConsentRecordDtoSchema),
});
export type UserConsentsResponse = z.infer<typeof UserConsentsResponseSchema>;

export const UpdateConsentsRequestSchema = z.object({
  talentNetwork: z.boolean().optional(),
  jobAlerts: z.boolean().optional(),
  marketing: z.boolean().optional(),
});
export type UpdateConsentsRequest = z.infer<typeof UpdateConsentsRequestSchema>;

export const PrivacyNoticeDtoSchema = z.object({
  version: z.string(),
  effectiveDate: z.string(),
  controller: z.string(),
  privacyEmail: z.string().email(),
  summary: z.string(),
  lawfulBases: z.array(z.string()),
  retentionSchedule: z.array(
    z.object({
      category: z.string(),
      period: z.string(),
      basis: z.string(),
    }),
  ),
  subjectRights: z.array(z.string()),
});
export type PrivacyNoticeDto = z.infer<typeof PrivacyNoticeDtoSchema>;

export const AccountDeleteRequestSchema = z.object({
  password: z.string().min(1),
  confirmErasure: z.literal(true, {
    error: "You must explicitly confirm permanent account erasure",
  }),
  reason: z.string().max(500).optional(),
});
export type AccountDeleteRequest = z.infer<typeof AccountDeleteRequestSchema>;

export const AccountDeleteResponseSchema = z.object({
  deleted: z.literal(true),
  deletionReceiptId: z.string().uuid(),
  erasedAt: z.string(),
  anonymizedInvoicesCount: z.number().int().nonnegative(),
});
export type AccountDeleteResponse = z.infer<typeof AccountDeleteResponseSchema>;
