import { randomBytes, randomUUID } from "node:crypto";
import { BRAND_CONFIG, INDUSTRIES } from "@xjobs/config";
import {
  AccountDeleteRequestSchema,
  isPrivilegedRole,
  LoginRequestSchema,
  MfaVerifyRequestSchema,
  RegisterRequestSchema,
  ROLE_PERMISSIONS,
  UpdateConsentsRequestSchema,
  type AccountDeleteResponse,
  type AuthMeResponse,
  type ConsentRecordDto,
  type LoginResponse,
  type MfaSetupResponse,
  type MfaVerifyResponse,
  type PrivacyNoticeDto,
  type RegisterResponse,
  type Role,
  type UserConsentsResponse,
} from "@xjobs/contracts";
import {
  auditLogs,
  candidateProfiles,
  communityComments,
  communityPosts,
  cvFiles,
  emailOutbox,
  employers,
  enquiriesBookings,
  invoices,
  jobAlerts,
  jobs,
  mfaSecrets,
  ndpaDeletionLogs,
  paymentTransactions,
  paymentWebhookEvents,
  savedJobs,
  talentProfiles,
  userConsents,
  users,
  applications,
} from "@xjobs/db";
import {
  accountDeletionConfirmationEmail,
  mfaSetupEmail,
  welcomeEmail,
} from "@xjobs/email";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  hashPasswordScrypt,
  runDummyPasswordVerify,
  sha256Hex,
  verifyPasswordScrypt,
} from "../lib/crypto.js";
import { toAuthUserDto } from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { signJwt, verifyJwt } from "../lib/jwt.js";
import {
  buildOtpAuthUri,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCodes,
  verifyAndConsumeBackupCode,
  verifyTotpCode,
} from "../lib/totp.js";
import { createRequireAuthHook, resolvePrincipalFromToken } from "../plugins/auth.js";

const UpdateConsentsBodySchema = UpdateConsentsRequestSchema.extend({
  privacyNotice: z.boolean().optional(),
});

function slugifyCompany(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "employer"}-${suffix}`;
}

function toConsentDto(row: typeof userConsents.$inferSelect): ConsentRecordDto {
  return {
    id: row.id,
    consentType: row.consentType as ConsentRecordDto["consentType"],
    version: row.version,
    granted: row.granted,
    grantedAt: row.grantedAt.toISOString(),
    withdrawnAt: row.withdrawnAt ? row.withdrawnAt.toISOString() : null,
  };
}

function isForeignKeyUserViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { code?: unknown; message?: unknown; cause?: unknown };
  const matchesFk = (obj: { code?: unknown; message?: unknown }): boolean =>
    obj.code === "23503" ||
    (typeof obj.message === "string" &&
      /violates foreign key constraint/i.test(obj.message));
  if (matchesFk(record)) return true;
  if (record.cause && typeof record.cause === "object") {
    return matchesFk(record.cause as { code?: unknown; message?: unknown });
  }
  return false;
}

function createPerIpAuthRateLimitHook(
  scope: "login" | "mfa-verify",
  max: number,
  windowMs: number,
) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const now = Date.now();
    if (buckets.size > 1000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const key = `${scope}:${req.ip}`;
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    if (existing.count >= max) {
      const retrySeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      throw new ApiHttpError(
        429,
        "RATE_LIMIT_EXCEEDED",
        `Rate limit exceeded. Try again in ${retrySeconds}s.`,
      );
    }
    existing.count += 1;
  };
}

function scrubPaymentRawResponse(
  raw: Record<string, unknown>,
  originalEmail: string,
  originalName: string,
  anonymizedEmail: string,
  originalPhone?: string | null,
): Record<string, unknown> {
  const emailLower = originalEmail.trim().toLowerCase();
  const nameLower = originalName.trim().toLowerCase();
  const phoneLower = (originalPhone ?? "").trim().toLowerCase();
  const phoneDigits = (originalPhone ?? "").replace(/\D+/g, "");
  const phoneLocalDigits = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : "";

  const isPhoneKey = (lowerKey: string): boolean =>
    lowerKey === "phone" ||
    lowerKey === "phone_number" ||
    lowerKey === "phonenumber" ||
    lowerKey === "customerphone" ||
    lowerKey === "customer_phone" ||
    lowerKey === "mobile" ||
    lowerKey === "telephone" ||
    lowerKey === "msisdn";

  const isPhoneMatch = (valStr: string, lowerStr: string): boolean => {
    if (phoneLower && (lowerStr === phoneLower || lowerStr.includes(phoneLower))) {
      return true;
    }
    if (phoneDigits.length >= 7 && /^[+\d\s().-]{7,25}$/.test(valStr.trim())) {
      const valDigits = valStr.replace(/\D+/g, "");
      if (valDigits === phoneDigits) return true;
      if (
        phoneLocalDigits &&
        (valDigits === `0${phoneLocalDigits}` ||
          valDigits === `234${phoneLocalDigits}` ||
          valDigits === phoneLocalDigits)
      ) {
        return true;
      }
    }
    return false;
  };

  const scrubValue = (val: unknown, key?: string, inCustomerObj = false): unknown => {
    if (val === null || val === undefined) return val;
    const lowerKey = (key ?? "").toLowerCase();

    if (typeof val === "number") {
      if (isPhoneKey(lowerKey) || (inCustomerObj && lowerKey.includes("phone"))) {
        return "[REDACTED]";
      }
      return val;
    }

    if (typeof val === "string") {
      const lower = val.trim().toLowerCase();
      if (lowerKey.includes("email") || (emailLower && lower === emailLower)) {
        return anonymizedEmail;
      }
      if (emailLower && lower.includes(emailLower)) {
        return anonymizedEmail;
      }
      if (
        lowerKey === "customername" ||
        lowerKey === "customer_name" ||
        lowerKey === "fullname" ||
        lowerKey === "full_name" ||
        (inCustomerObj &&
          (lowerKey === "name" ||
            lowerKey === "first_name" ||
            lowerKey === "firstname" ||
            lowerKey === "last_name" ||
            lowerKey === "lastname")) ||
        (nameLower.length > 0 && (lower === nameLower || lower.includes(nameLower)))
      ) {
        return "Anonymized User";
      }
      if (
        isPhoneKey(lowerKey) ||
        (inCustomerObj && (lowerKey.includes("phone") || lowerKey === "mobile")) ||
        isPhoneMatch(val, lower)
      ) {
        return "[REDACTED]";
      }
      return val;
    }
    if (Array.isArray(val)) {
      return val.map((item) => scrubValue(item, key, inCustomerObj));
    }
    if (typeof val === "object") {
      const obj = val as Record<string, unknown>;
      const next: Record<string, unknown> = {};
      const isCustomer =
        inCustomerObj ||
        lowerKey === "customer" ||
        lowerKey === "customer_details" ||
        lowerKey === "payer";
      for (const [k, v] of Object.entries(obj)) {
        next[k] = scrubValue(v, k, isCustomer);
      }
      return next;
    }
    return val;
  };

  return scrubValue(raw) as Record<string, unknown>;
}

export function registerAuthNdpaRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const requireAuth = createRequireAuthHook(ctx);
  const requireChallengeOrAccess = createRequireAuthHook(ctx, { allowChallengeToken: true });
  const loginIpRateLimit = createPerIpAuthRateLimitHook(
    "login",
    ctx.rateLimit.authIpMax,
    ctx.rateLimit.windowMs,
  );
  const mfaIpRateLimit = createPerIpAuthRateLimitHook(
    "mfa-verify",
    ctx.rateLimit.authIpMax,
    ctx.rateLimit.windowMs,
  );

  app.post("/api/v1/auth/register", async (req, reply) => {
    const body = parseWithSchema(RegisterRequestSchema, req.body, "Registration");
    const emailNormalized = body.email.trim().toLowerCase();

    const [existing] = await ctx.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, emailNormalized))
      .limit(1);

    if (existing) {
      throw new ApiHttpError(409, "EMAIL_EXISTS", "An account with this email already exists");
    }

    const passwordHash = await hashPasswordScrypt(body.password);
    const now = new Date();
    const userAgent =
      typeof req.headers["user-agent"] === "string"
        ? req.headers["user-agent"].slice(0, 255)
        : null;

    const createdUser = await ctx.db.transaction(async (trx) => {
      const [insertedUser] = await trx
        .insert(users)
        .values({
          email: emailNormalized,
          passwordHash,
          fullName: body.fullName,
          phone: body.phone ?? null,
          role: body.role,
          status: "ACTIVE",
          mfaEnabled: false,
          sessionVersion: 1,
        })
        .returning();

      if (!insertedUser) {
        throw new ApiHttpError(500, "USER_CREATE_FAILED", "Failed to create user record");
      }

      await trx.insert(userConsents).values([
        {
          userId: insertedUser.id,
          consentType: "PRIVACY_NOTICE",
          version: ctx.env.NDPA_PRIVACY_VERSION,
          granted: true,
          grantedAt: now,
          withdrawnAt: null,
          ipAddress: req.ip,
          userAgent,
        },
        {
          userId: insertedUser.id,
          consentType: "TALENT_NETWORK",
          version: ctx.env.NDPA_PRIVACY_VERSION,
          granted: Boolean(body.consents.talentNetwork),
          grantedAt: now,
          withdrawnAt: body.consents.talentNetwork ? null : now,
          ipAddress: req.ip,
          userAgent,
        },
        {
          userId: insertedUser.id,
          consentType: "JOB_ALERTS",
          version: ctx.env.NDPA_PRIVACY_VERSION,
          granted: Boolean(body.consents.jobAlerts),
          grantedAt: now,
          withdrawnAt: body.consents.jobAlerts ? null : now,
          ipAddress: req.ip,
          userAgent,
        },
      ]);

      if (body.role === "CANDIDATE") {
        await trx.insert(candidateProfiles).values({
          userId: insertedUser.id,
        });
      } else {
        const companyName = body.companyName!.trim();
        await trx.insert(employers).values({
          ownerUserId: insertedUser.id,
          companyName,
          slug: slugifyCompany(companyName),
          industry: INDUSTRIES[0],
          companySize: "SME_11_50",
          location: "Lagos",
          contactPersonName: body.fullName,
          contactPhone: body.phone ?? null,
          verificationStatus: "UNSUBMITTED",
          subscriptionTier: "SME_FREE",
          subscriptionStatus: "ACTIVE",
        });
      }

      await trx.insert(auditLogs).values({
        actorUserId: insertedUser.id,
        actorRole: insertedUser.role,
        action: "AUTH_REGISTERED",
        resourceType: "user",
        resourceId: insertedUser.id,
        ipAddress: req.ip,
        details: { role: insertedUser.role },
      });

      return insertedUser;
    });

    const accessToken = signJwt(
      {
        sub: createdUser.id,
        role: createdUser.role as Role,
        sv: createdUser.sessionVersion,
        mfaVerified: false,
        typ: "access",
      },
      ctx.secrets.jwtSecret,
      ctx.jwtTtlSeconds,
    );

    const rendered = welcomeEmail({
      fullName: createdUser.fullName,
      role: createdUser.role,
      dashboardUrl: ctx.env.WEB_URL,
    });
    await safeSendEmail(ctx.emailAdapter, {
      to: createdUser.email,
      ...rendered,
      templateName: "welcome",
      metadata: { userId: createdUser.id },
    });

    const response: RegisterResponse = {
      user: toAuthUserDto(createdUser),
      accessToken,
    };
    return reply.code(201).send(response);
  });

  app.post(
    "/api/v1/auth/login",
    {
      preHandler: loginIpRateLimit,
      config: {
        rateLimit: {
          max: ctx.rateLimit.authMax,
          timeWindow: ctx.rateLimit.windowMs,
          hook: "preHandler",
          keyGenerator: (req) => {
            const rawBody = req.body as Record<string, unknown> | undefined;
            const email =
              rawBody && typeof rawBody.email === "string"
                ? rawBody.email.trim().toLowerCase()
                : "unknown";
            return `${req.ip}:login:${email}`;
          },
        },
      },
    },
    async (req, reply) => {
      const body = parseWithSchema(LoginRequestSchema, req.body, "Login");
      const emailNormalized = body.email.trim().toLowerCase();

      const [user] = await ctx.db
        .select()
        .from(users)
        .where(eq(users.email, emailNormalized))
        .limit(1);

      if (!user) {
        await runDummyPasswordVerify(body.password);
        throw new ApiHttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
      }

      const passwordMatches = await verifyPasswordScrypt(body.password, user.passwordHash);
      if (!passwordMatches) {
        try {
          await ctx.db.insert(auditLogs).values({
            actorUserId: user.id,
            actorRole: user.role,
            action: "AUTH_LOGIN_FAILED",
            resourceType: "user",
            resourceId: user.id,
            ipAddress: req.ip,
          });
        } catch (err) {
          if (!isForeignKeyUserViolation(err)) throw err;
        }
        throw new ApiHttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
      }

      if (user.status !== "ACTIVE") {
        throw new ApiHttpError(403, "ACCOUNT_SUSPENDED", "This account has been suspended");
      }

      try {
        await ctx.db.insert(auditLogs).values({
          actorUserId: user.id,
          actorRole: user.role,
          action: "AUTH_LOGIN",
          resourceType: "user",
          resourceId: user.id,
          ipAddress: req.ip,
        });
      } catch (err) {
        if (isForeignKeyUserViolation(err)) {
          throw new ApiHttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
        }
        throw err;
      }

      const role = user.role as Role;
      if (isPrivilegedRole(role)) {
        const mfaChallengeToken = signJwt(
          {
            sub: user.id,
            role,
            sv: user.sessionVersion,
            mfaVerified: false,
            typ: "mfa_challenge",
          },
          ctx.secrets.jwtSecret,
          600,
        );

        const response: LoginResponse = {
          mfaRequired: true,
          mfaChallengeToken,
          mfaSetupRequired: !user.mfaEnabled,
          user: toAuthUserDto(user),
        };
        return reply.code(200).send(response);
      }

      const accessToken = signJwt(
        {
          sub: user.id,
          role,
          sv: user.sessionVersion,
          mfaVerified: false,
          typ: "access",
        },
        ctx.secrets.jwtSecret,
        ctx.jwtTtlSeconds,
      );

      const response: LoginResponse = {
        mfaRequired: false,
        accessToken,
        user: toAuthUserDto(user),
      };
      return reply.code(200).send(response);
    },
  );

  app.post("/api/v1/auth/logout", { preHandler: requireChallengeOrAccess }, async (req, reply) => {
    const principal = req.authUser!;
    ctx.revokedJtis.revoke(principal.jti, principal.exp);

    const [updated] = await ctx.db
      .update(users)
      .set({
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, principal.id))
      .returning({ id: users.id });

    if (updated) {
      try {
        await ctx.db.insert(auditLogs).values({
          actorUserId: principal.id,
          actorRole: principal.role,
          action: "AUTH_LOGOUT",
          resourceType: "user",
          resourceId: principal.id,
          ipAddress: req.ip,
        });
      } catch (err) {
        if (!isForeignKeyUserViolation(err)) throw err;
      }
    }

    return reply.code(200).send({ loggedOut: true });
  });

  app.post(
    "/api/v1/auth/mfa/setup",
    { preHandler: requireChallengeOrAccess },
    async (req, reply) => {
      const principal = req.authUser!;
      if (principal.mfaEnabled && !principal.mfaVerified) {
        throw new ApiHttpError(
          409,
          "MFA_ALREADY_ENABLED",
          "MFA is already enrolled; verify your current MFA token before rotating secrets",
        );
      }

      const secret = generateTotpSecret();
      const encrypted = encryptAes256Gcm(secret, ctx.secrets.mfaEncryptionKey);
      const backupCodes = generateBackupCodes(8);
      const backupCodesHashes = await hashBackupCodes(backupCodes);
      const now = new Date();

      try {
        await ctx.db.transaction(async (trx) => {
          await trx
            .insert(mfaSecrets)
            .values({
              userId: principal.id,
              totpSecretEncrypted: encrypted,
              backupCodesHashes,
              verifiedAt: principal.mfaEnabled ? now : null,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: mfaSecrets.userId,
              set: {
                totpSecretEncrypted: encrypted,
                backupCodesHashes,
                verifiedAt: principal.mfaEnabled ? now : null,
                updatedAt: now,
              },
            });

          await trx.insert(auditLogs).values({
            actorUserId: principal.id,
            actorRole: principal.role,
            action: "AUTH_MFA_SETUP",
            resourceType: "user",
            resourceId: principal.id,
            ipAddress: req.ip,
          });
        });
      } catch (err) {
        if (isForeignKeyUserViolation(err)) {
          throw new ApiHttpError(401, "UNAUTHORIZED", "User account no longer exists");
        }
        throw err;
      }

      const rendered = mfaSetupEmail({
        fullName: principal.fullName,
        role: principal.role,
        action: "SETUP_REQUIRED",
        setupAt: now.toISOString(),
        supportEmail: BRAND_CONFIG.supportEmail,
        securityUrl: ctx.env.ADMIN_URL,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: principal.email,
        ...rendered,
        templateName: "mfa_setup",
        metadata: { userId: principal.id },
      });

      const response: MfaSetupResponse = {
        secret,
        otpauthUrl: buildOtpAuthUri(principal.email, secret),
        backupCodes,
      };
      return reply.code(200).send(response);
    },
  );

  app.post(
    "/api/v1/auth/mfa/verify",
    {
      preHandler: mfaIpRateLimit,
      config: {
        rateLimit: {
          max: ctx.rateLimit.authMax,
          timeWindow: ctx.rateLimit.windowMs,
          hook: "preHandler",
          keyGenerator: (req) => {
            const rawBody = req.body as Record<string, unknown> | undefined;
            const bodyToken =
              rawBody && typeof rawBody.mfaChallengeToken === "string"
                ? rawBody.mfaChallengeToken.trim()
                : undefined;
            const authHeader = req.headers.authorization;
            const headerToken =
              typeof authHeader === "string" && /^Bearer\s+(.+)$/i.test(authHeader.trim())
                ? /^Bearer\s+(.+)$/i.exec(authHeader.trim())?.[1]?.trim()
                : undefined;
            const token = bodyToken || headerToken;
            const claims = token ? verifyJwt(token, ctx.secrets.jwtSecret) : null;
            const userId = req.authUser?.id ?? claims?.sub ?? "anon";
            return `${req.ip}:mfa-verify:${userId}`;
          },
        },
      },
    },
    async (req, reply) => {
      const body = parseWithSchema(MfaVerifyRequestSchema, req.body, "MFA verify");
      const authHeader = req.headers.authorization;
      const headerToken =
        typeof authHeader === "string" && /^Bearer\s+(.+)$/i.test(authHeader.trim())
          ? /^Bearer\s+(.+)$/i.exec(authHeader.trim())?.[1]?.trim()
          : undefined;

      const tokenToVerify = body.mfaChallengeToken?.trim() || headerToken;
      if (!tokenToVerify) {
        throw new ApiHttpError(401, "UNAUTHORIZED", "MFA challenge token or Bearer token required");
      }

      const principal = await resolvePrincipalFromToken(ctx, tokenToVerify);
      if (!principal) {
        throw new ApiHttpError(401, "UNAUTHORIZED", "Invalid or expired MFA challenge token");
      }

      const now = new Date();
      type MfaVerifyTxOutcome =
        | { status: "ok"; user: typeof users.$inferSelect }
        | { status: "not_configured" }
        | { status: "user_deleted" }
        | { status: "challenge_replayed" }
        | { status: "invalid_code" };

      let outcome: MfaVerifyTxOutcome;
      try {
        outcome = await ctx.db.transaction(async (trx) => {
          const [mfaRow] = await trx
            .select()
            .from(mfaSecrets)
            .where(eq(mfaSecrets.userId, principal.id))
            .for("update");

          if (!mfaRow) {
            const [userExists] = await trx
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, principal.id))
              .limit(1);
            return userExists ? { status: "not_configured" } : { status: "user_deleted" };
          }

          if (
            principal.tokenType === "mfa_challenge" &&
            ctx.revokedJtis.isRevoked(principal.jti)
          ) {
            return { status: "challenge_replayed" };
          }

          const secretBase32 = decryptAes256Gcm(
            mfaRow.totpSecretEncrypted,
            ctx.secrets.mfaEncryptionKey,
          );

          let verified = verifyTotpCode(secretBase32, body.code, 1);
          let updatedBackupHashes = mfaRow.backupCodesHashes;
          let usedBackupCode = false;

          if (!verified) {
            const backupResult = await verifyAndConsumeBackupCode(
              body.code,
              mfaRow.backupCodesHashes,
            );
            if (backupResult.matched) {
              verified = true;
              usedBackupCode = true;
              updatedBackupHashes = backupResult.remainingHashes;
            }
          }

          if (!verified) {
            return { status: "invalid_code" };
          }

          await trx
            .update(mfaSecrets)
            .set({
              verifiedAt: now,
              ...(usedBackupCode ? { backupCodesHashes: updatedBackupHashes } : {}),
              updatedAt: now,
            })
            .where(eq(mfaSecrets.userId, principal.id));

          const [userRow] = await trx
            .update(users)
            .set({
              mfaEnabled: true,
              updatedAt: now,
            })
            .where(eq(users.id, principal.id))
            .returning();

          if (!userRow) {
            return { status: "user_deleted" };
          }

          await trx.insert(auditLogs).values({
            actorUserId: principal.id,
            actorRole: principal.role,
            action: "AUTH_MFA_VERIFIED",
            resourceType: "user",
            resourceId: principal.id,
            ipAddress: req.ip,
            details: { usedBackupCode },
          });

          if (principal.tokenType === "mfa_challenge") {
            ctx.revokedJtis.revoke(principal.jti, principal.exp);
          }

          return { status: "ok", user: userRow };
        });
      } catch (err) {
        if (isForeignKeyUserViolation(err)) {
          throw new ApiHttpError(401, "UNAUTHORIZED", "User account no longer exists");
        }
        throw err;
      }

      if (outcome.status === "not_configured") {
        throw new ApiHttpError(400, "MFA_NOT_CONFIGURED", "MFA setup has not been initiated");
      }
      if (outcome.status === "user_deleted" || outcome.status === "challenge_replayed") {
        throw new ApiHttpError(401, "UNAUTHORIZED", "Invalid or expired MFA challenge token");
      }
      if (outcome.status === "invalid_code") {
        try {
          await ctx.db.insert(auditLogs).values({
            actorUserId: principal.id,
            actorRole: principal.role,
            action: "AUTH_MFA_VERIFY_FAILED",
            resourceType: "user",
            resourceId: principal.id,
            ipAddress: req.ip,
          });
        } catch (err) {
          if (!isForeignKeyUserViolation(err)) throw err;
        }
        throw new ApiHttpError(401, "INVALID_MFA_CODE", "Invalid or expired TOTP verification code");
      }

      const updatedUser = outcome.user;

      const accessToken = signJwt(
        {
          sub: updatedUser.id,
          role: updatedUser.role as Role,
          sv: updatedUser.sessionVersion,
          mfaVerified: true,
          typ: "access",
        },
        ctx.secrets.jwtSecret,
        ctx.jwtTtlSeconds,
      );

      const rendered = mfaSetupEmail({
        fullName: updatedUser.fullName,
        role: updatedUser.role,
        action: "VERIFIED",
        setupAt: now.toISOString(),
        supportEmail: BRAND_CONFIG.supportEmail,
        securityUrl: ctx.env.ADMIN_URL,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: updatedUser.email,
        ...rendered,
        templateName: "mfa_verified",
        metadata: { userId: updatedUser.id },
      });

      const response: MfaVerifyResponse = {
        verified: true,
        accessToken,
        user: toAuthUserDto(updatedUser),
      };
      return reply.code(200).send(response);
    },
  );

  app.get("/api/v1/auth/me", { preHandler: requireAuth }, async (req, reply) => {
    const p = req.authUser!;
    const response: AuthMeResponse = {
      user: {
        id: p.id,
        email: p.email,
        fullName: p.fullName,
        phone: p.phone,
        role: p.role,
        status: p.status,
        mfaEnabled: p.mfaEnabled,
        createdAt: p.createdAt.toISOString(),
      },
      mfaEnabled: p.mfaEnabled,
      mfaVerified: p.mfaVerified,
      permissions: [...ROLE_PERMISSIONS[p.role]],
    };
    return reply.code(200).send(response);
  });

  app.get("/api/v1/ndpa/privacy-notice", async (_req, reply) => {
    const notice: PrivacyNoticeDto = {
      version: ctx.env.NDPA_PRIVACY_VERSION,
      effectiveDate: "2026-01-01",
      controller: BRAND_CONFIG.legalEntity,
      privacyEmail: BRAND_CONFIG.privacyEmail,
      summary: `${BRAND_CONFIG.productName} (${BRAND_CONFIG.attribution}) processes personal data in compliance with the Nigeria Data Protection Act (NDPA) 2023 under explicit, unbundled consent and contractual necessity.`,
      lawfulBases: [
        "Explicit consent for optional Talent Network visibility, job alerts, and marketing communications",
        "Contractual necessity for recruitment applications, employer verification, and career services delivery",
        "Legal and tax compliance for statutory invoice retention (anonymized upon account deletion)",
      ],
      retentionSchedule: [
        {
          category: "Candidate Profiles, CVs & Job Alerts",
          period: "Active account lifetime or immediate erasure on deletion request",
          basis: "Consent & Contract",
        },
        {
          category: "Tax Invoices & Payment Ledger",
          period: "6 years statutory retention (PII anonymized immediately on erasure)",
          basis: "Legal Obligation",
        },
        {
          category: "Security & Moderation Audit Logs",
          period: "24 months",
          basis: "Legitimate Interest & Security",
        },
      ],
      subjectRights: [
        "Right of access and data portability",
        "Right to rectification of inaccurate personal data",
        "Right to withdraw optional consent at any time",
        "Right to erasure (self-service account deletion)",
      ],
    };
    return reply.code(200).send(notice);
  });

  app.get("/api/v1/ndpa/consents", { preHandler: requireAuth }, async (req, reply) => {
    const rows = await ctx.db
      .select()
      .from(userConsents)
      .where(eq(userConsents.userId, req.authUser!.id));

    const response: UserConsentsResponse = {
      consents: rows.map(toConsentDto),
    };
    return reply.code(200).send(response);
  });

  app.put("/api/v1/ndpa/consents", { preHandler: requireAuth }, async (req, reply) => {
    const body = parseWithSchema(UpdateConsentsBodySchema, req.body, "NDPA consents");
    if (body.privacyNotice === false) {
      throw new ApiHttpError(
        400,
        "PRIVACY_NOTICE_REQUIRED",
        "Core privacy notice consent cannot be withdrawn without deleting your account",
      );
    }

    const userId = req.authUser!.id;
    const now = new Date();
    const userAgent =
      typeof req.headers["user-agent"] === "string"
        ? req.headers["user-agent"].slice(0, 255)
        : null;

    const updates: Array<{ type: "TALENT_NETWORK" | "JOB_ALERTS" | "MARKETING"; granted: boolean }> =
      [];
    if (body.talentNetwork !== undefined) {
      updates.push({ type: "TALENT_NETWORK", granted: body.talentNetwork });
    }
    if (body.jobAlerts !== undefined) {
      updates.push({ type: "JOB_ALERTS", granted: body.jobAlerts });
    }
    if (body.marketing !== undefined) {
      updates.push({ type: "MARKETING", granted: body.marketing });
    }

    try {
      await ctx.db.transaction(async (trx) => {
        for (const item of updates) {
          await trx
            .insert(userConsents)
            .values({
              userId,
              consentType: item.type,
              version: ctx.env.NDPA_PRIVACY_VERSION,
              granted: item.granted,
              grantedAt: now,
              withdrawnAt: item.granted ? null : now,
              ipAddress: req.ip,
              userAgent,
            })
            .onConflictDoUpdate({
              target: [userConsents.userId, userConsents.consentType],
              set: {
                version: ctx.env.NDPA_PRIVACY_VERSION,
                granted: item.granted,
                ...(item.granted ? { grantedAt: now, withdrawnAt: null } : { withdrawnAt: now }),
                ipAddress: req.ip,
                userAgent,
              },
            });
        }

        if (body.talentNetwork === false) {
          await trx
            .update(talentProfiles)
            .set({ isVisible: false, updatedAt: now })
            .where(eq(talentProfiles.userId, userId));
        }

        await trx.insert(auditLogs).values({
          actorUserId: userId,
          actorRole: req.authUser!.role,
          action: "NDPA_CONSENTS_UPDATED",
          resourceType: "user_consents",
          resourceId: userId,
          ipAddress: req.ip,
          details: { updates },
        });
      });
    } catch (err) {
      if (isForeignKeyUserViolation(err)) {
        throw new ApiHttpError(401, "UNAUTHORIZED", "User account no longer exists");
      }
      throw err;
    }

    const rows = await ctx.db
      .select()
      .from(userConsents)
      .where(eq(userConsents.userId, userId));

    const response: UserConsentsResponse = {
      consents: rows.map(toConsentDto),
    };
    return reply.code(200).send(response);
  });

  app.post("/api/v1/account/delete", { preHandler: requireAuth }, async (req, reply) => {
    const body = parseWithSchema(AccountDeleteRequestSchema, req.body, "Account deletion");
    const principal = req.authUser!;

    const [userRow] = await ctx.db
      .select()
      .from(users)
      .where(eq(users.id, principal.id))
      .limit(1);

    if (!userRow) {
      throw new ApiHttpError(401, "UNAUTHORIZED", "Account not found");
    }

    const passwordValid = await verifyPasswordScrypt(body.password, userRow.passwordHash);
    if (!passwordValid) {
      throw new ApiHttpError(401, "INVALID_PASSWORD", "Password verification failed");
    }

    const deletionReceiptId = randomUUID();
    const now = new Date();
    const anonymizedEmail = `erased-${deletionReceiptId}@anonymized.invalid`;

    const result = await ctx.db.transaction(async (trx) => {
      const userCvs = await trx
        .select({ id: cvFiles.id, storageKey: cvFiles.storageKey })
        .from(cvFiles)
        .where(eq(cvFiles.userId, userRow.id));

      const anonymizedInvoices = await trx
        .update(invoices)
        .set({
          customerName: "Anonymized User",
          customerEmail: anonymizedEmail,
          isAnonymized: true,
          anonymizedAt: now,
        })
        .where(eq(invoices.userId, userRow.id))
        .returning({ id: invoices.id });

      await trx
        .update(enquiriesBookings)
        .set({
          fullName: "Anonymized User",
          email: anonymizedEmail,
          phone: null,
          updatedAt: now,
        })
        .where(
          or(
            eq(enquiriesBookings.userId, userRow.id),
            and(
              isNull(enquiriesBookings.userId),
              sql`lower(${enquiriesBookings.email}) = lower(${userRow.email})`,
            ),
          ),
        );

      await trx
        .update(communityPosts)
        .set({ authorNameSnapshot: "Former Member", updatedAt: now })
        .where(eq(communityPosts.authorId, userRow.id));

      await trx
        .update(communityComments)
        .set({ authorNameSnapshot: "Former Member" })
        .where(eq(communityComments.authorId, userRow.id));

      await trx
        .update(emailOutbox)
        .set({
          recipientEmail: "deleted@redacted.invalid",
          bodyText: "[REDACTED]",
          bodyHtml: "<p>[REDACTED]</p>",
        })
        .where(
          or(
            eq(emailOutbox.userId, userRow.id),
            sql`lower(${emailOutbox.recipientEmail}) = lower(${userRow.email})`,
          ),
        );

      const userPaymentTxs = await trx
        .select({
          id: paymentTransactions.id,
          reference: paymentTransactions.reference,
          rawResponse: paymentTransactions.rawResponse,
        })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.userId, userRow.id));

      const txReferences: string[] = [];
      for (const txRow of userPaymentTxs) {
        if (typeof txRow.reference === "string" && txRow.reference.trim().length > 0) {
          txReferences.push(txRow.reference.trim());
        }
        if (txRow.rawResponse && typeof txRow.rawResponse === "object") {
          const scrubbed = scrubPaymentRawResponse(
            txRow.rawResponse,
            userRow.email,
            userRow.fullName,
            anonymizedEmail,
            userRow.phone,
          );
          await trx
            .update(paymentTransactions)
            .set({
              rawResponse: scrubbed,
              updatedAt: now,
            })
            .where(eq(paymentTransactions.id, txRow.id));
        }
      }

      if (txReferences.length > 0) {
        const uniqueRefs = Array.from(new Set(txReferences));
        const webhookRows = await trx
          .select({
            id: paymentWebhookEvents.id,
            payload: paymentWebhookEvents.payload,
          })
          .from(paymentWebhookEvents)
          .where(inArray(paymentWebhookEvents.reference, uniqueRefs));

        for (const ev of webhookRows) {
          if (ev.payload && typeof ev.payload === "object") {
            const scrubbedPayload = scrubPaymentRawResponse(
              ev.payload,
              userRow.email,
              userRow.fullName,
              anonymizedEmail,
              userRow.phone,
            );
            await trx
              .update(paymentWebhookEvents)
              .set({ payload: scrubbedPayload })
              .where(eq(paymentWebhookEvents.id, ev.id));
          }
        }
      }

      const ownedEmployers = await trx
        .select({ id: employers.id })
        .from(employers)
        .where(eq(employers.ownerUserId, userRow.id));

      await trx
        .update(employers)
        .set({
          companyName: "Deleted Employer",
          website: null,
          description: null,
          cacNumber: null,
          tinNumber: null,
          registrationDocRef: null,
          contactPersonName: null,
          contactPhone: null,
          verificationStatus: "UNSUBMITTED",
          verifiedAt: null,
          updatedAt: now,
        })
        .where(eq(employers.ownerUserId, userRow.id));

      if (ownedEmployers.length > 0) {
        const ownedEmployerIds = ownedEmployers.map((emp) => emp.id);
        await trx
          .update(jobs)
          .set({
            status: "CLOSED",
            updatedAt: now,
          })
          .where(
            and(
              inArray(jobs.employerId, ownedEmployerIds),
              inArray(jobs.status, ["DRAFT", "PENDING_APPROVAL", "APPROVED"]),
            ),
          );
      }

      const [alertsCountRow] = await trx
        .select({ count: sql<number>`count(*)::int` })
        .from(jobAlerts)
        .where(eq(jobAlerts.candidateId, userRow.id));
      const [savedCountRow] = await trx
        .select({ count: sql<number>`count(*)::int` })
        .from(savedJobs)
        .where(eq(savedJobs.candidateId, userRow.id));
      const [appsCountRow] = await trx
        .select({ count: sql<number>`count(*)::int` })
        .from(applications)
        .where(eq(applications.candidateId, userRow.id));
      const [consentsCountRow] = await trx
        .select({ count: sql<number>`count(*)::int` })
        .from(userConsents)
        .where(eq(userConsents.userId, userRow.id));

      const erasedEntitiesSummary: Record<string, number> = {
        users: 1,
        cvFiles: userCvs.length,
        jobAlerts: Number(alertsCountRow?.count ?? 0),
        savedJobs: Number(savedCountRow?.count ?? 0),
        applications: Number(appsCountRow?.count ?? 0),
        userConsents: Number(consentsCountRow?.count ?? 0),
      };

      await trx.insert(ndpaDeletionLogs).values({
        id: deletionReceiptId,
        anonymizedUserHash: sha256Hex(userRow.id),
        roleAtDeletion: userRow.role,
        reason: body.reason ?? null,
        erasedEntitiesSummary,
        anonymizedInvoicesCount: anonymizedInvoices.length,
        deletedAt: now,
      });

      await trx.delete(users).where(eq(users.id, userRow.id));

      return {
        storageKeys: userCvs.map((cv) => cv.storageKey),
        anonymizedInvoicesCount: anonymizedInvoices.length,
      };
    });

    ctx.revokedJtis.revoke(principal.jti, principal.exp);

    for (const storageKey of result.storageKeys) {
      await ctx.cvStorage.deleteQuietly(storageKey);
    }

    const rendered = accountDeletionConfirmationEmail({
      fullName: userRow.fullName,
      deletionReceiptId,
      erasedAt: now.toISOString(),
      anonymizedInvoicesCount: result.anonymizedInvoicesCount,
    });
    await safeSendEmail(ctx.emailAdapter, {
      to: userRow.email,
      ...rendered,
      templateName: "account_deletion",
      metadata: { deletionReceiptId },
    });

    await ctx.db
      .update(emailOutbox)
      .set({
        recipientEmail: "deleted@redacted.invalid",
        bodyText: "[REDACTED]",
        bodyHtml: "<p>[REDACTED]</p>",
      })
      .where(
        and(
          eq(emailOutbox.templateKey, "account_deletion"),
          sql`lower(${emailOutbox.recipientEmail}) = lower(${userRow.email})`,
        ),
      );

    const response: AccountDeleteResponse = {
      deleted: true,
      deletionReceiptId,
      erasedAt: now.toISOString(),
      anonymizedInvoicesCount: result.anonymizedInvoicesCount,
    };
    return reply.code(200).send(response);
  });
}
