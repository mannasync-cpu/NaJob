import {
  hasPermission,
  isPrivilegedRole,
  type Permission,
  type Role,
  type UserStatus,
} from "@xjobs/contracts";
import { users } from "@xjobs/db";
import { eq } from "drizzle-orm";
import type { FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import type { ApiContext } from "../context.js";
import { ApiHttpError } from "../lib/errors.js";
import { verifyJwt, type JwtTokenType } from "../lib/jwt.js";

export interface AuthenticatedPrincipal {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  status: UserStatus;
  mfaEnabled: boolean;
  sessionVersion: number;
  mfaVerified: boolean;
  tokenType: JwtTokenType;
  jti: string;
  exp: number;
  createdAt: Date;
}

declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthenticatedPrincipal | null;
  }
}

function extractBearerToken(req: FastifyRequest): string | null {
  const raw = req.headers.authorization;
  if (!raw || typeof raw !== "string") {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1]?.trim() || null;
}

export async function resolvePrincipalFromToken(
  ctx: ApiContext,
  token: string,
): Promise<AuthenticatedPrincipal | null> {
  const claims = verifyJwt(token, ctx.secrets.jwtSecret);
  if (!claims) {
    return null;
  }
  if (ctx.revokedJtis.isRevoked(claims.jti)) {
    return null;
  }

  const [user] = await ctx.db
    .select()
    .from(users)
    .where(eq(users.id, claims.sub))
    .limit(1);

  if (!user) {
    return null;
  }
  if (user.status !== "ACTIVE") {
    return null;
  }
  if (user.sessionVersion !== claims.sv) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone ?? null,
    role: user.role as Role,
    status: user.status as UserStatus,
    mfaEnabled: user.mfaEnabled,
    sessionVersion: user.sessionVersion,
    mfaVerified: claims.mfaVerified,
    tokenType: claims.typ,
    jti: claims.jti,
    exp: claims.exp,
    createdAt: user.createdAt,
  };
}

export function createOptionalAuthHook(ctx: ApiContext): preHandlerAsyncHookHandler {
  return async (req) => {
    req.authUser = null;
    const token = extractBearerToken(req);
    if (!token) return;
    const principal = await resolvePrincipalFromToken(ctx, token);
    if (principal && principal.tokenType === "access") {
      req.authUser = principal;
    }
  };
}

export function createRequireAuthHook(
  ctx: ApiContext,
  options: { allowChallengeToken?: boolean } = {},
): preHandlerAsyncHookHandler {
  return async (req) => {
    const token = extractBearerToken(req);
    if (!token) {
      throw new ApiHttpError(401, "UNAUTHORIZED", "Authentication required");
    }
    const principal = await resolvePrincipalFromToken(ctx, token);
    if (!principal) {
      throw new ApiHttpError(401, "UNAUTHORIZED", "Invalid, expired, or revoked token");
    }
    if (!options.allowChallengeToken && principal.tokenType !== "access") {
      throw new ApiHttpError(403, "MFA_REQUIRED", "Multi-factor authentication verification required");
    }
    req.authUser = principal;
  };
}

export function createRequirePermissionHook(
  ctx: ApiContext,
  permission: Permission,
): preHandlerAsyncHookHandler {
  const requireAuth = createRequireAuthHook(ctx);
  return async (req, reply) => {
    await requireAuth.call(req.server, req, reply);
    const user = req.authUser!;
    if (!hasPermission(user.role, permission)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Insufficient permissions for this resource");
    }
  };
}

export function createRequirePrivilegedMfaHook(
  ctx: ApiContext,
  permission?: Permission,
): preHandlerAsyncHookHandler {
  const requireAuth = createRequireAuthHook(ctx);
  return async (req, reply) => {
    await requireAuth.call(req.server, req, reply);
    const user = req.authUser!;
    if (!isPrivilegedRole(user.role)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Privileged administrative role required");
    }
    if (!user.mfaVerified) {
      throw new ApiHttpError(403, "MFA_REQUIRED", "Verified TOTP MFA session required");
    }
    if (permission && !hasPermission(user.role, permission)) {
      throw new ApiHttpError(403, "FORBIDDEN", "Insufficient permissions for this admin action");
    }
  };
}
