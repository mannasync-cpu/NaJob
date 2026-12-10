import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { RoleSchema, type Role } from "@xjobs/contracts";

export type JwtTokenType = "access" | "mfa_challenge";

export interface JwtClaims {
  sub: string;
  role: Role;
  sv: number;
  mfaVerified: boolean;
  typ: JwtTokenType;
  jti: string;
  iat: number;
  exp: number;
}

export interface SignJwtInput {
  sub: string;
  role: Role;
  sv: number;
  mfaVerified: boolean;
  typ: JwtTokenType;
  jti?: string;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64url");
}

function base64UrlDecodeToString(segment: string): string {
  return Buffer.from(segment, "base64url").toString("utf8");
}

export function parseExpiresInSeconds(spec: string, fallbackSeconds = 86_400): number {
  const trimmed = spec.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    return parsed > 0 ? parsed : fallbackSeconds;
  }
  const match = /^(\d+)\s*(s|m|h|d)$/.exec(trimmed);
  if (!match) {
    return fallbackSeconds;
  }
  const value = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(value) || value <= 0) {
    return fallbackSeconds;
  }
  switch (unit) {
    case "s":
      return value;
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86_400;
    default:
      return fallbackSeconds;
  }
}

export function signJwt(
  input: SignJwtInput,
  secret: string,
  ttlSeconds: number,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims: JwtClaims = {
    sub: input.sub,
    role: input.role,
    sv: input.sv,
    mfaVerified: input.mfaVerified,
    typ: input.typ,
    jti: input.jti ?? randomUUID(),
    iat: nowSec,
    exp: nowSec + Math.max(1, Math.floor(ttlSeconds)),
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = base64UrlEncode(createHmac("sha256", secret).update(signingInput).digest());
  return `${signingInput}.${sigB64}`;
}

export function verifyJwt(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    return null;
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = createHmac("sha256", secret).update(signingInput).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, "base64url");
  } catch {
    return null;
  }

  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  let headerUnknown: unknown;
  let payloadUnknown: unknown;
  try {
    headerUnknown = JSON.parse(base64UrlDecodeToString(headerB64));
    payloadUnknown = JSON.parse(base64UrlDecodeToString(payloadB64));
  } catch {
    return null;
  }

  if (
    typeof headerUnknown !== "object" ||
    headerUnknown === null ||
    (headerUnknown as Record<string, unknown>).alg !== "HS256"
  ) {
    return null;
  }

  if (typeof payloadUnknown !== "object" || payloadUnknown === null) {
    return null;
  }

  const p = payloadUnknown as Record<string, unknown>;
  const roleParse = RoleSchema.safeParse(p.role);
  if (
    typeof p.sub !== "string" ||
    !roleParse.success ||
    typeof p.sv !== "number" ||
    !Number.isInteger(p.sv) ||
    typeof p.mfaVerified !== "boolean" ||
    (p.typ !== "access" && p.typ !== "mfa_challenge") ||
    typeof p.jti !== "string" ||
    typeof p.iat !== "number" ||
    typeof p.exp !== "number"
  ) {
    return null;
  }

  if (p.exp <= nowSec) {
    return null;
  }

  return {
    sub: p.sub,
    role: roleParse.data,
    sv: p.sv,
    mfaVerified: p.mfaVerified,
    typ: p.typ,
    jti: p.jti,
    iat: p.iat,
    exp: p.exp,
  };
}

export class RevokedJtiStore {
  private readonly entries = new Map<string, number>();

  revoke(jti: string, expEpochSec: number): void {
    this.prune();
    this.entries.set(jti, expEpochSec);
  }

  isRevoked(jti: string): boolean {
    const exp = this.entries.get(jti);
    if (exp === undefined) {
      return false;
    }
    const now = Math.floor(Date.now() / 1000);
    if (exp <= now) {
      this.entries.delete(jti);
      return false;
    }
    return true;
  }

  private prune(): void {
    if (this.entries.size < 1000) return;
    const now = Math.floor(Date.now() / 1000);
    for (const [key, exp] of this.entries.entries()) {
      if (exp <= now) {
        this.entries.delete(key);
      }
    }
  }
}
