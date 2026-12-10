import { createHmac } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { BRAND_CONFIG } from "@xjobs/config";
import { createDb, seedDatabase, type DbHandle, type XjobsDatabase } from "@xjobs/db";
import { SandboxEmailAdapter } from "@xjobs/email";
import type { FastifyInstance } from "fastify";
import { buildApp, type BuildAppOptions } from "../app.js";
import { generateTotpCode } from "../lib/totp.js";

export const TEST_PAYSTACK_WEBHOOK_SECRET = "test_paystack_webhook_secret";
export const TEST_FLW_VERIF_HASH = "test_flutterwave_verif_hash";
export const TEST_SANDBOX_WEBHOOK_SECRET = "test_sandbox_webhook_secret";

export interface TestHarness {
  app: FastifyInstance;
  db: XjobsDatabase;
  dbHandle: DbHandle;
  emailAdapter: SandboxEmailAdapter;
  tempDir: string;
  uploadDir: string;
  publicContentPath: string;
  emailSinkDir: string;
  close: () => Promise<void>;
}

export async function createTestHarness(
  overrides: Partial<BuildAppOptions> = {},
): Promise<TestHarness> {
  const tempRoot = path.join(os.tmpdir(), "xjobs-api-test-artifacts");
  mkdirSync(tempRoot, { recursive: true });
  const tempDir = path.join(
    tempRoot,
    `run-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  );
  const uploadDir = path.join(tempDir, "uploads");
  const publicContentPath = path.join(tempDir, "content", "public-content.json");
  const emailSinkDir = path.join(tempDir, "email-sink");
  mkdirSync(uploadDir, { recursive: true });
  mkdirSync(path.dirname(publicContentPath), { recursive: true });
  mkdirSync(emailSinkDir, { recursive: true });

  const dbHandle = await createDb({ mode: "pglite" });
  await dbHandle.migrate();
  await seedDatabase(dbHandle.db);

  const emailAdapter = new SandboxEmailAdapter(dbHandle.db);

  const app = await buildApp({
    db: dbHandle.db,
    emailAdapter,
    uploadDir,
    publicContentPath,
    emailSinkDir,
    seedOnStart: false,
    env: {
      NODE_ENV: "test",
      APP_ENV: "local",
      PAYMENT_PROVIDER: "sandbox",
      EMAIL_PROVIDER: "sandbox",
      SANDBOX_WEBHOOK_SECRET: TEST_SANDBOX_WEBHOOK_SECRET,
      PAYSTACK_WEBHOOK_SECRET: TEST_PAYSTACK_WEBHOOK_SECRET,
      FLUTTERWAVE_WEBHOOK_HASH: TEST_FLW_VERIF_HASH,
      ...overrides.env,
    },
    ...overrides,
  });

  return {
    app,
    db: dbHandle.db,
    dbHandle,
    emailAdapter,
    tempDir,
    uploadDir,
    publicContentPath,
    emailSinkDir,
    close: async () => {
      await app.close();
      await dbHandle.close();
      try {
        rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Ignore transient Windows file locks on temp directory teardown
      }
    },
  };
}

let uniqueSeq = 0;
export function nextUniqueEmail(prefix = "user"): string {
  uniqueSeq += 1;
  return `${prefix}.${Date.now()}.${uniqueSeq}@example.ng`;
}

export async function registerCandidate(
  app: FastifyInstance,
  overrides: Record<string, unknown> = {},
): Promise<{
  email: string;
  password: string;
  userId: string;
  accessToken: string;
}> {
  const email = (overrides.email as string | undefined) ?? nextUniqueEmail("cand");
  const password = (overrides.password as string | undefined) ?? "SecurePass!2026";
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email,
      password,
      fullName: "Chinedu Okeke",
      phone: "+2348091234567",
      role: "CANDIDATE",
      consents: {
        privacyNotice: true,
        talentNetwork: false,
        jobAlerts: true,
      },
      ...overrides,
    },
  });
  const body = res.json<{ user: { id: string }; accessToken: string }>();
  return {
    email,
    password,
    userId: body.user.id,
    accessToken: body.accessToken,
  };
}

export async function registerEmployer(
  app: FastifyInstance,
  overrides: Record<string, unknown> = {},
): Promise<{
  email: string;
  password: string;
  userId: string;
  accessToken: string;
}> {
  const email = (overrides.email as string | undefined) ?? nextUniqueEmail("emp");
  const password = (overrides.password as string | undefined) ?? "SecurePass!2026";
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email,
      password,
      fullName: "Tolu Ogunleye",
      phone: "+2348092345678",
      role: "EMPLOYER",
      companyName: `Mainland Tech Ltd ${Date.now()}`,
      consents: {
        privacyNotice: true,
      },
      ...overrides,
    },
  });
  const body = res.json<{ user: { id: string }; accessToken: string }>();
  return {
    email,
    password,
    userId: body.user.id,
    accessToken: body.accessToken,
  };
}

export async function loginAndVerifyPrivileged(
  app: FastifyInstance,
  email: string,
  password = "BvodacSeed!2026",
  existingSecret?: string,
): Promise<{ accessToken: string; secret: string; backupCodes: string[] }> {
  const loginRes = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email, password },
  });
  if (loginRes.statusCode !== 200) {
    throw new Error(`Login failed for ${email}: ${loginRes.statusCode} ${loginRes.body}`);
  }
  const loginBody = loginRes.json<{
    mfaRequired: boolean;
    mfaChallengeToken: string;
    mfaSetupRequired?: boolean;
  }>();

  let secret = existingSecret ?? "";
  let backupCodes: string[] = [];

  if (!secret) {
    const setupRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { authorization: `Bearer ${loginBody.mfaChallengeToken}` },
      payload: {},
    });
    if (setupRes.statusCode !== 200) {
      throw new Error(`MFA setup failed for ${email}: ${setupRes.statusCode} ${setupRes.body}`);
    }
    const setupBody = setupRes.json<{
      secret: string;
      otpauthUrl: string;
      backupCodes: string[];
    }>();
    secret = setupBody.secret;
    backupCodes = setupBody.backupCodes;
  }

  const code = generateTotpCode(secret);
  const verifyRes = await app.inject({
    method: "POST",
    url: "/api/v1/auth/mfa/verify",
    headers: { authorization: `Bearer ${loginBody.mfaChallengeToken}` },
    payload: {
      code,
      mfaChallengeToken: loginBody.mfaChallengeToken,
    },
  });
  if (verifyRes.statusCode !== 200) {
    throw new Error(`MFA verify failed for ${email}: ${verifyRes.statusCode} ${verifyRes.body}`);
  }
  const verifyBody = verifyRes.json<{ accessToken: string }>();
  return { accessToken: verifyBody.accessToken, secret, backupCodes };
}

export function createTestPdfBuffer(exactBytes?: number): Buffer {
  const base = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${BRAND_CONFIG.productName} Candidate CV\n%%EOF\n`,
    "utf8",
  );
  if (!exactBytes || exactBytes <= base.length) {
    return base;
  }
  const eof = Buffer.from("%%EOF\n", "utf8");
  const head = base.subarray(0, base.length - eof.length);
  const pad = Buffer.alloc(exactBytes - head.length - eof.length, 0x20);
  return Buffer.concat([head, pad, eof]);
}

export function createTestDocxBuffer(): Buffer {
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  const body = Buffer.from(
    `[Content_Types].xml word/document.xml ${BRAND_CONFIG.productName} Resume`,
    "utf8",
  );
  return Buffer.concat([localHeader, body]);
}

export function buildMultipartFilePayload(
  filename: string,
  mimeType: string,
  content: Buffer,
  fieldName = "file",
): { payload: Buffer; contentType: string } {
  const boundary = `----TestBoundary${Date.now()}`;
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    payload: Buffer.concat([header, content, footer]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export function signPaystackLegacy(rawBody: Buffer, secret = TEST_PAYSTACK_WEBHOOK_SECRET): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

export function signPaystackTimestamped(
  rawBody: Buffer,
  secret = TEST_PAYSTACK_WEBHOOK_SECRET,
  timestampSec = Math.floor(Date.now() / 1000),
): string {
  const signed = Buffer.concat([Buffer.from(`${timestampSec}.`, "utf8"), rawBody]);
  const hex = createHmac("sha512", secret).update(signed).digest("hex");
  return `t=${timestampSec},v1=${hex}`;
}

export function signSandboxWebhook(rawBody: Buffer, secret = TEST_SANDBOX_WEBHOOK_SECRET): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}
