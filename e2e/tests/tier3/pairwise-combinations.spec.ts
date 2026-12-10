import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env, resolveWorkspacePath } from '../../src/config/env';
import {
  ApiClient,
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import {
  BVODAC_PALETTE,
  scanTextForBrandViolations,
  verifyPaletteCoverage,
  verifyTypographyTokens,
} from '../../src/helpers/color-brand';
import { createValidPdfBuffer } from '../../src/helpers/files';
import {
  discoverTests,
  scanE2eOpaqueBoxViolations,
} from '../../src/helpers/test-discovery';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import {
  buildFlutterwaveWebhook,
  buildPaystackWebhook,
  buildSandboxWebhook,
} from '../../src/helpers/webhooks';
import {
  collectMarkdownCorpus,
  findPackageDir,
  readJsonSafe,
  readTextSafe,
  walkWorkspaceFiles,
  type PackageManifest,
} from '../../src/helpers/workspace-discovery';
import {
  NIGERIAN_STATES,
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
  buildNdpaConsentPayload,
} from '../../src/fixtures/nigerian-data';

const require = createRequire(import.meta.url);

type JsonRecord = Record<string, unknown>;
type PrivilegedRole =
  | 'SUPER_ADMIN'
  | 'FINANCE_ADMIN'
  | 'DEVELOPER_OPS'
  | 'MODERATOR'
  | 'SUPPORT';

interface CachedTotpEntry {
  secret: string;
  digits: number;
  stepSeconds: number;
  algorithm: TotpAlgorithm;
  updatedAt: string;
}

const ROLE_CONFIG: Record<
  PrivilegedRole,
  { defaultEmail: string; shortKey: string }
> = {
  SUPER_ADMIN: {
    defaultEmail: 'superadmin@bvodac.internal',
    shortKey: 'SUPERADMIN',
  },
  FINANCE_ADMIN: {
    defaultEmail: 'finance@bvodac.internal',
    shortKey: 'FINANCE',
  },
  DEVELOPER_OPS: {
    defaultEmail: 'devops@bvodac.internal',
    shortKey: 'DEVOPS',
  },
  MODERATOR: {
    defaultEmail: 'moderator@bvodac.internal',
    shortKey: 'MODERATOR',
  },
  SUPPORT: {
    defaultEmail: 'support@bvodac.internal',
    shortKey: 'SUPPORT',
  },
};

const TOTP_CACHE_PATH = path.join(
  os.tmpdir(),
  `xjobs-e2e-totp-cache-${crypto
    .createHash('sha256')
    .update(env.apiUrl)
    .digest('hex')
    .slice(0, 16)}.json`,
);

const ephemeralRoleCredentials = new Map<
  PrivilegedRole,
  { email: string; password: string }
>();

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapObject(raw: unknown, keys: string[]): JsonRecord {
  if (!isRecord(raw)) {
    throw new Error(`Expected JSON object, got ${typeof raw}`);
  }
  for (const key of keys) {
    const candidate = raw[key];
    if (isRecord(candidate)) {
      return candidate;
    }
  }
  return raw;
}

function extractList(raw: unknown, keys: string[]): JsonRecord[] {
  if (Array.isArray(raw)) {
    return raw.filter(isRecord);
  }
  if (isRecord(raw)) {
    for (const key of keys) {
      const candidate = raw[key];
      if (Array.isArray(candidate)) {
        return candidate.filter(isRecord);
      }
    }
    if (isRecord(raw['data'])) {
      for (const key of keys) {
        const candidate = raw['data'][key];
        if (Array.isArray(candidate)) {
          return candidate.filter(isRecord);
        }
      }
    }
  }
  return [];
}

function extractId(record: JsonRecord): string {
  const raw =
    record['id'] ??
    record['jobId'] ??
    record['orderId'] ??
    record['cvId'] ??
    record['applicationId'];
  return typeof raw === 'string' ? raw : '';
}

function failIfMissing(absPath: string, description: string): string {
  expect(fs.existsSync(absPath), `Missing ${description}: ${absPath}`).toBe(true);
  return absPath;
}

function readPackageSources(
  pkgDir: string,
): Array<{ file: string; relativePath: string; content: string }> {
  const files = walkWorkspaceFiles(pkgDir, {
    extensions: [
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.mjs',
      '.css',
      '.scss',
      '.sql',
      '.json',
      '.html',
      '.xml',
      '.plist',
    ],
  });
  return files.map((file) => ({
    file,
    relativePath: path.relative(env.workspaceRoot, file).replace(/\\/g, '/'),
    content: readTextSafe(file) ?? '',
  }));
}

function totpCacheKey(email: string): string {
  return `${env.apiUrl}::${email.toLowerCase()}`;
}

function readTotpCacheFile(): Record<string, CachedTotpEntry> {
  if (!fs.existsSync(TOTP_CACHE_PATH)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(TOTP_CACHE_PATH, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? (parsed as Record<string, CachedTotpEntry>) : {};
  } catch {
    return {};
  }
}

function readCachedTotpEntry(email: string): CachedTotpEntry | undefined {
  const cache = readTotpCacheFile();
  const entry = cache[totpCacheKey(email)];
  if (!entry || typeof entry.secret !== 'string' || entry.secret.length === 0) {
    return undefined;
  }
  return {
    secret: entry.secret,
    digits: typeof entry.digits === 'number' ? entry.digits : 6,
    stepSeconds: typeof entry.stepSeconds === 'number' ? entry.stepSeconds : 30,
    algorithm:
      entry.algorithm === 'sha256' || entry.algorithm === 'sha512'
        ? entry.algorithm
        : 'sha1',
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
  };
}

function writeCachedTotpEntry(email: string, entry: CachedTotpEntry): void {
  const cache = readTotpCacheFile();
  cache[totpCacheKey(email)] = entry;
  const tmpPath = `${TOTP_CACHE_PATH}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmpPath, TOTP_CACHE_PATH);
}

function resolveRoleCredentials(role: PrivilegedRole): {
  email: string;
  password: string;
  totpSecret: string | undefined;
  hasExplicitEnv: boolean;
} {
  const cfg = ROLE_CONFIG[role];
  const explicitEmail =
    process.env[`XJOBS_${role}_EMAIL`] ||
    process.env[`XJOBS_${cfg.shortKey}_EMAIL`];
  const explicitSecret =
    process.env[`XJOBS_${role}_TOTP_SECRET`] ||
    process.env[`XJOBS_${cfg.shortKey}_TOTP_SECRET`];

  const email = explicitEmail || cfg.defaultEmail;
  const password =
    process.env[`XJOBS_${role}_PASSWORD`] ||
    process.env[`XJOBS_${cfg.shortKey}_PASSWORD`] ||
    process.env.XJOBS_ADMIN_PASSWORD ||
    'BvodacSeed!2026';
  const cached = readCachedTotpEntry(email);
  const totpSecret = explicitSecret || cached?.secret;

  return {
    email,
    password,
    totpSecret,
    hasExplicitEnv: Boolean(explicitEmail || explicitSecret),
  };
}

async function resolveOrProvisionRoleCredentials(role: PrivilegedRole): Promise<{
  email: string;
  password: string;
  explicitSecret: string | undefined;
}> {
  const cfg = ROLE_CONFIG[role];
  const explicitSecret =
    process.env[`XJOBS_${role}_TOTP_SECRET`] ||
    process.env[`XJOBS_${cfg.shortKey}_TOTP_SECRET`];

  if (role === 'MODERATOR' || role === 'SUPPORT') {
    const existingEphemeral = ephemeralRoleCredentials.get(role);
    if (existingEphemeral) {
      return {
        email: existingEphemeral.email,
        password: existingEphemeral.password,
        explicitSecret: undefined,
      };
    }

    const seeded = resolveRoleCredentials(role);
    const cachedSeeded = readCachedTotpEntry(seeded.email);
    if (!seeded.hasExplicitEnv && !cachedSeeded) {
      const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
      const regPayload = buildCandidateRegistration({
        email: uniqueEmail(`e2e-${role.toLowerCase()}`),
      });
      const regClient = createApiClient();
      const regRes = await regClient.post<{ user?: { id: string } }>(
        '/api/v1/auth/register',
        regPayload,
      );
      expect([200, 201]).toContain(regRes.status);
      const userId = regRes.data.user?.id;
      expect(typeof userId).toBe('string');

      const promoteRes = await superAdmin.patch(
        `/api/v1/admin/users/${userId}`,
        { role },
      );
      if (promoteRes.status === 200) {
        const creds = {
          email: regPayload.email,
          password: regPayload.password,
        };
        ephemeralRoleCredentials.set(role, creds);
        return {
          email: creds.email,
          password: creds.password,
          explicitSecret: undefined,
        };
      }
    }

    return {
      email: seeded.email,
      password: seeded.password,
      explicitSecret,
    };
  }

  const resolved = resolveRoleCredentials(role);
  return {
    email: resolved.email,
    password: resolved.password,
    explicitSecret,
  };
}

async function loginPrivilegedRole(role: PrivilegedRole): Promise<ApiClient> {
  const client = createApiClient();
  const { email, password, explicitSecret } =
    await resolveOrProvisionRoleCredentials(role);

  const loginRes = await client.post<{
    mfaRequired?: boolean;
    mfaChallengeToken?: string;
    mfaSetupRequired?: boolean;
    user?: { id: string; role: string; mfaEnabled?: boolean };
  }>('/api/v1/auth/login', { email, password });

  expect(loginRes.status, `Login failed for ${role} (${email})`).toBe(200);
  expect(loginRes.data.mfaRequired).toBe(true);
  expect(typeof loginRes.data.mfaChallengeToken).toBe('string');
  const challengeToken = loginRes.data.mfaChallengeToken!;

  const needsSetup =
    loginRes.data.mfaSetupRequired === true ||
    loginRes.data.user?.mfaEnabled === false;

  let totpEntry: CachedTotpEntry | undefined = explicitSecret
    ? {
        secret: explicitSecret,
        digits: 6,
        stepSeconds: 30,
        algorithm: 'sha1',
        updatedAt: '',
      }
    : !needsSetup
      ? readCachedTotpEntry(email)
      : undefined;

  if (!totpEntry || needsSetup) {
    client.setToken(challengeToken);
    const setupRes = await client.post<{
      secret?: string;
      otpauthUrl?: string;
    }>('/api/v1/auth/mfa/setup', {});
    if (setupRes.status === 200) {
      const parsed = setupRes.data.otpauthUrl
        ? parseOtpAuthUri(setupRes.data.otpauthUrl)
        : null;
      const resolvedSecret = parsed?.secret || setupRes.data.secret || '';
      expect(resolvedSecret.length).toBeGreaterThanOrEqual(16);
      totpEntry = {
        secret: resolvedSecret,
        digits: parsed?.digits ?? 6,
        stepSeconds: parsed?.period ?? 30,
        algorithm: parsed?.algorithm ?? 'sha1',
        updatedAt: new Date().toISOString(),
      };
      writeCachedTotpEntry(email, totpEntry);
    } else if (!totpEntry) {
      throw new Error(
        `MFA already enrolled for ${role} (${email}) and setup returned ${setupRes.status}. Provide XJOBS_${role}_TOTP_SECRET.`,
      );
    }
  }

  const code = generateTotp(totpEntry.secret, {
    digits: totpEntry.digits,
    stepSeconds: totpEntry.stepSeconds,
    algorithm: totpEntry.algorithm,
  });
  client.setToken(challengeToken);
  const verifyRes = await client.post<{
    verified?: boolean;
    accessToken?: string;
  }>('/api/v1/auth/mfa/verify', {
    code,
    mfaChallengeToken: challengeToken,
  });
  expect(verifyRes.status, `MFA verify failed for ${role}`).toBe(200);
  expect(verifyRes.data.verified).toBe(true);
  expect(typeof verifyRes.data.accessToken).toBe('string');

  client.setToken(verifyRes.data.accessToken!);
  const meRes = await client.get<{
    user: { role: string };
    mfaVerified: boolean;
  }>('/api/v1/auth/me');
  expect(meRes.status).toBe(200);
  expect(meRes.data.user.role).toBe(role);
  expect(meRes.data.mfaVerified).toBe(true);
  return client;
}

async function registerCandidate(overrides: Record<string, unknown> = {}) {
  const client = createApiClient();
  const payload = buildCandidateRegistration(overrides);
  const res = await client.post<{
    accessToken: string;
    user: { id: string; email: string; fullName: string; role: string };
  }>('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(res.status);
  expect(typeof res.data.accessToken).toBe('string');
  client.setToken(res.data.accessToken);
  return {
    client,
    userId: res.data.user.id,
    email: payload.email,
    password: payload.password,
    fullName: payload.fullName,
  };
}

async function registerEmployer(tier: 'sme' | 'enterprise' = 'sme') {
  const client = createApiClient();
  const payload = buildEmployerRegistration(tier, {
    companySize: tier === 'enterprise' ? 'ENTERPRISE_250_PLUS' : 'SME_11_50',
  });
  const res = await client.post<{
    accessToken: string;
    user: { id: string; email: string; role: string };
  }>('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(res.status);
  expect(typeof res.data.accessToken).toBe('string');
  client.setToken(res.data.accessToken);
  return {
    client,
    userId: res.data.user.id,
    email: payload.email,
    password: payload.password,
    companyName: payload.companyName,
    payload,
  };
}

async function downloadBinaryWithAuth(
  client: ApiClient,
  pathname: string,
): Promise<{ status: number; headers: Headers; buffer: Buffer }> {
  const headers = new Headers();
  const token = client.getToken();
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const res = await fetch(`${env.apiUrl}${normalizedPath}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(env.requestTimeoutMs),
  });
  return {
    status: res.status,
    headers: res.headers,
    buffer: Buffer.from(await res.arrayBuffer()),
  };
}

interface ParsedSinkEmail {
  filePath: string;
  to: string;
  from: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  headers: Record<string, string>;
  rawText: string;
}

function parseSinkEmailFile(filePath: string): ParsedSinkEmail | null {
  const raw = readTextSafe(filePath);
  if (raw === null || raw.trim().length === 0) return null;

  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(raw) as JsonRecord;
      const rawHeaders = isRecord(parsed['headers']) ? parsed['headers'] : {};
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawHeaders)) {
        headers[k.toLowerCase()] = String(v ?? '');
      }
      const toVal = parsed['to'] ?? parsed['recipientEmail'] ?? parsed['recipient'] ?? '';
      const to = Array.isArray(toVal) ? toVal.map(String).join(', ') : String(toVal);
      return {
        filePath,
        to,
        from: String(parsed['from'] ?? ''),
        subject: String(parsed['subject'] ?? ''),
        bodyText: String(parsed['text'] ?? parsed['bodyText'] ?? ''),
        bodyHtml: String(parsed['html'] ?? parsed['bodyHtml'] ?? ''),
        headers,
        rawText: raw,
      };
    } catch {
      return null;
    }
  }

  const splitIdx = raw.search(/\r?\n\r?\n/);
  const headerBlock = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
  const bodyBlock = splitIdx === -1 ? '' : raw.slice(splitIdx).replace(/^\r?\n\r?\n/, '');
  const headers: Record<string, string> = {};
  for (const line of headerBlock.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).trim().toLowerCase();
      const val = line.slice(colon + 1).trim();
      headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
    }
  }
  const isHtml = /<html|<body|<div|<p\b/i.test(bodyBlock);
  return {
    filePath,
    to: headers['to'] ?? '',
    from: headers['from'] ?? '',
    subject: headers['subject'] ?? '',
    bodyText: isHtml ? '' : bodyBlock,
    bodyHtml: isHtml ? bodyBlock : '',
    headers,
    rawText: raw,
  };
}

async function waitForSinkEmails(
  needle: string,
  opts: { sinceMs: number; minCount?: number; timeoutMs?: number },
): Promise<ParsedSinkEmail[]> {
  const minCount = opts.minCount ?? 1;
  const timeoutMs = opts.timeoutMs ?? 4_000;
  const deadline = Date.now() + timeoutMs;
  const lowerNeedle = needle.toLowerCase();

  while (Date.now() <= deadline) {
    if (fs.existsSync(env.emailSinkDir)) {
      const files = walkWorkspaceFiles(env.emailSinkDir, {
        extensions: ['.json', '.eml', '.txt'],
      });
      const matched: ParsedSinkEmail[] = [];
      for (const file of files) {
        const stat = fs.statSync(file);
        if (stat.mtimeMs < opts.sinceMs - 1_500) continue;
        const parsed = parseSinkEmailFile(file);
        if (!parsed) continue;
        const haystack = `${parsed.to}\n${parsed.subject}\n${parsed.rawText}`.toLowerCase();
        if (haystack.includes(lowerNeedle)) {
          matched.push(parsed);
        }
      }
      if (matched.length >= minCount) {
        return matched;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Expected at least ${minCount} sandbox email(s) matching '${needle}' in '${env.emailSinkDir}' within ${timeoutMs}ms.`,
  );
}

async function createAndVerifyApprovedEmployerJob(
  jobOverrides: Record<string, unknown> = {},
): Promise<{
  employer: Awaited<ReturnType<typeof registerEmployer>>;
  employerId: string;
  jobId: string;
  jobTitle: string;
}> {
  const employer = await registerEmployer('sme');
  const profRes = await employer.client.put('/api/v1/employer/profile', {
    companyName: employer.companyName,
    industry: 'Banking, Finance & FinTech',
    location: 'Lagos',
    companySize: 'SME_11_50',
    description: 'Verified Nigerian FinTech SME employer.',
  });
  expect(profRes.status).toBe(200);

  const kybRes = await employer.client.post('/api/v1/employer/verification', {
    cacNumber: employer.payload.cacNumber,
    tinNumber: 'TIN-1842901-0001',
    contactPersonName: employer.payload.fullName,
    contactPhone: employer.payload.phone,
    notes: 'Pairwise E2E SME KYB verification submission.',
  });
  expect([200, 201]).toContain(kybRes.status);
  const kybObj = unwrapObject(kybRes.data, ['employer', 'profile', 'data']);
  const employerId = extractId(kybObj);
  expect(employerId.length).toBeGreaterThan(0);

  const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
  const verifyRes = await superAdmin.patch(
    `/api/v1/admin/employers/${employerId}/verify`,
    { decision: 'VERIFIED', notes: 'Approved for Tier 3 pairwise test.' },
  );
  expect(verifyRes.status).toBe(200);

  const { currency: rawJobCurrency, ...restOverrides } = jobOverrides;
  const rawPosting = buildJobPosting({
    requirements:
      '3+ years TypeScript, PostgreSQL, and Nigerian FinTech API delivery.',
    salaryCurrency:
      (jobOverrides['salaryCurrency'] as string | undefined) ??
      (rawJobCurrency as string | undefined) ??
      'NGN',
    ...restOverrides,
  });
  const { currency: _unusedCurrency, ...jobPayload } = rawPosting as Record<string, unknown> & {
    title: string;
  };
  const postRes = await employer.client.post('/api/v1/employer/jobs', jobPayload);
  expect([200, 201]).toContain(postRes.status);
  const createdJob = unwrapObject(postRes.data, ['job', 'data']);
  const jobId = extractId(createdJob);
  expect(jobId.length).toBeGreaterThan(0);
  expect(createdJob['status']).toBe('PENDING_APPROVAL');

  const moderator = await loginPrivilegedRole('MODERATOR');
  const modRes = await moderator.patch(
    `/api/v1/admin/jobs/${jobId}/moderate`,
    { decision: 'APPROVED', reason: 'Compliant Nigerian SME listing.' },
  );
  expect(modRes.status).toBe(200);
  expect(unwrapObject(modRes.data, ['job', 'data'])['status']).toBe('APPROVED');

  return { employer, employerId, jobId, jobTitle: jobPayload.title };
}

async function createCareerOrderAndCheckout(
  client: ApiClient,
  provider: 'sandbox' | 'paystack' | 'flutterwave',
  extraOrderFields: Record<string, unknown> = {},
) {
  const servicesRes = await client.get('/api/v1/career-services');
  expect(servicesRes.status).toBe(200);
  const services = extractList(servicesRes.data, ['services', 'items', 'data']);
  expect(services.length).toBeGreaterThanOrEqual(6);
  const service =
    services.find(
      (s) => s['isActive'] !== false && typeof s['priceMinor'] === 'number',
    ) ?? services[0]!;
  const serviceId = String(service['id']);
  const priceMinor = Number(service['priceMinor']);

  const orderRes = await client.post('/api/v1/career-services/orders', {
    serviceId,
    targetRole: 'Senior TypeScript Engineer',
    notes: `Tier 3 pairwise career order (${uniqueId('t3ord')})`,
    ...extraOrderFields,
  });
  expect([200, 201]).toContain(orderRes.status);
  const order = unwrapObject(orderRes.data, ['order', 'data']);
  const orderId = String(order['id']);
  expect(order['amountMinor']).toBe(priceMinor);

  const checkoutRes = await client.post<{
    reference: string;
    authorizationUrl: string;
    provider: string;
    amountMinor: number;
    currency: string;
  }>('/api/v1/payments/checkout', {
    entityType: 'CAREER_ORDER',
    entityId: orderId,
    provider,
  });
  expect([200, 201]).toContain(checkoutRes.status);
  expect(checkoutRes.data.provider).toBe(provider);
  expect(checkoutRes.data.amountMinor).toBe(priceMinor);

  return { serviceId, priceMinor, order, orderId, checkout: checkoutRes.data };
}

describe('Tier 3: Pairwise Cross-Feature Combinatorial Tests (F1–F25)', () => {
  it('[Tier 3][F1][F2] (F1+F2) Build strategy & OSS evaluation align on SME/enterprise dual segments, zero vendor lock-in, and chosen stack', () => {
    const docs = collectMarkdownCorpus(env.workspaceRoot, ['docs']);
    expect(docs.length).toBeGreaterThan(0);
    const combined = docs.map((d) => d.content).join('\n\n');

    expect(combined).toMatch(/\bSMEs?\b|small\s*(?:and|\/|&)\s*medium/i);
    expect(combined).toMatch(/\benterprise|large\s+industr/i);
    expect(combined).toMatch(/\bNGN\b|₦|\bNaira\b/i);
    expect(combined).toMatch(/Paystack/i);
    expect(combined).toMatch(/Flutterwave/i);
    expect(combined).toMatch(/\bNDPA\b/i);
    expect(combined).toMatch(/vendor\s+lock[- ]in|no\s+unapproved\s+vendor/i);

    const rootPkg = readJsonSafe<PackageManifest>(
      resolveWorkspacePath('package.json'),
    );
    expect(rootPkg).not.toBeNull();
    expect(combined).toMatch(/Next\.?js/i);
    expect(combined).toMatch(/Fastify/i);
    expect(combined).toMatch(/Drizzle/i);
    expect(combined).toMatch(/Capacitor/i);
    expect(combined).toMatch(/PostgreSQL|Postgres/i);
  });

  it('[Tier 3][F3][F4] (F3+F4) Naming shortlist & centralized @xjobs/config enforce Xjobs/BVODAC Ltd parity without backup-name drift', () => {
    const docs = collectMarkdownCorpus(env.workspaceRoot, ['docs']);
    const combined = docs.map((d) => d.content).join('\n\n');
    const namingSectionMatch =
      /#{3,4}[^\n]*(?:backup|alternative)[^\n]*shortlist[^\n]*\n([\s\S]{80,4000}?)(?=\n#{1,3}\s|$)/i.exec(
        combined,
      ) ??
      /#{2,4}[^\n]*(?:naming|backup|alternative|shortlist)[^\n]*\n([\s\S]{100,4000}?)(?=\n#{1,2}\s|$)/i.exec(
        combined,
      );
    expect(namingSectionMatch).not.toBeNull();

    const candidateNames: string[] = [];
    for (const line of namingSectionMatch![1]!.split(/\r?\n/)) {
      const bullet =
        /^\s*(?:[-*]|\d+\.)\s+\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*(?:[-–—:|(]|$)/.exec(
          line,
        );
      const numberedTable =
        /^\s*\|\s*\d+\s*\|\s*\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*\|/.exec(
          line,
        );
      const namedTable =
        /^\s*\|\s*\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*\|/.exec(line);
      const raw = bullet?.[1] ?? numberedTable?.[1] ?? namedTable?.[1];
      if (!raw) continue;
      const clean = raw.trim();
      if (
        /^(?:name|candidate|candidate name|option|rationale|notes|primary|xjobs|strategic positioning|best use case)$/i.test(
          clean,
        )
      ) {
        continue;
      }
      candidateNames.push(clean);
    }
    expect(candidateNames.length).toBeGreaterThanOrEqual(3);

    const configDir = findPackageDir(env.workspaceRoot, '@xjobs/config', 'packages/config');
    expect(configDir).not.toBeNull();
    const configText = readPackageSources(configDir!)
      .map((s) => s.content)
      .join('\n');
    expect(configText).toMatch(/productName\s*:\s*['"]Xjobs['"]/);
    expect(configText).toMatch(/legalEntity\s*:\s*['"]BVODAC\s+Ltd['"]/);
    for (const backup of candidateNames) {
      expect(configText).not.toMatch(
        new RegExp(`productName\\s*:\\s*['"]${backup.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`, 'i'),
      );
    }

    const emailDir = findPackageDir(env.workspaceRoot, '@xjobs/email', 'packages/email');
    expect(emailDir).not.toBeNull();
    const emailText = readPackageSources(emailDir!)
      .map((s) => s.content)
      .join('\n');
    expect(emailText).toMatch(/@xjobs\/config/);

    const syncScript = readTextSafe(resolveWorkspacePath('scripts', 'sync-brand.ts')) ?? '';
    expect(syncScript).toMatch(/BRAND_CONFIG|@xjobs\/config/);
  });

  it('[Tier 3][F4][F5] (F4+F5) Centralized @xjobs/config & BVODAC visual tokens enforce palette, Poppins/Inter, and zero green/teal', () => {
    const configDir = findPackageDir(env.workspaceRoot, '@xjobs/config', 'packages/config');
    const uiDir = findPackageDir(env.workspaceRoot, '@xjobs/ui', 'packages/ui');
    expect(configDir).not.toBeNull();
    expect(uiDir).not.toBeNull();

    const configSources = readPackageSources(configDir!);
    const uiSources = readPackageSources(uiDir!);
    const combined = [...configSources, ...uiSources]
      .map((s) => s.content)
      .join('\n');

    expect(verifyPaletteCoverage(combined).missing).toEqual([]);
    expect(verifyTypographyTokens(combined).valid).toBe(true);
    expect(combined.toUpperCase()).toContain(BVODAC_PALETTE.navy);
    expect(combined.toUpperCase()).toContain(BVODAC_PALETTE.crimson);

    const brandViolations = [...configSources, ...uiSources]
      .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
      .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
    expect(brandViolations).toEqual([]);

    const checkScript = failIfMissing(
      resolveWorkspacePath('scripts', 'check-brand.ts'),
      'scripts/check-brand.ts',
    );
    const tsxCli = path.join(
      path.dirname(require.resolve('tsx/package.json')),
      'dist',
      'cli.mjs',
    );
    const res = spawnSync(process.execPath, [tsxCli, checkScript], {
      cwd: env.workspaceRoot,
      encoding: 'utf8',
      shell: false,
    });
    expect(res.status, `check-brand failed: ${res.stderr || res.stdout}`).toBe(0);
  });

  it('[Tier 3][F6][F7] (F6+F7) DB migrations/seed & Zod RBAC contracts align on 26 tables, 7 roles, 38 locations, and scrypt/privacy gates', () => {
    const dbDir = findPackageDir(env.workspaceRoot, '@xjobs/db', 'packages/db');
    const contractsDir = findPackageDir(
      env.workspaceRoot,
      '@xjobs/contracts',
      'packages/contracts',
    );
    const configDir = findPackageDir(env.workspaceRoot, '@xjobs/config', 'packages/config');
    expect(dbDir).not.toBeNull();
    expect(contractsDir).not.toBeNull();
    expect(configDir).not.toBeNull();

    const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), {
      extensions: ['.sql'],
    });
    expect(sqlFiles.length).toBeGreaterThan(0);
    const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n').toLowerCase();
    expect(sqlText).toMatch(/password_hash/);
    expect(sqlText).toMatch(/primary\s+key/);
    expect(sqlText).toMatch(/references\s+/);

    const declaredTables = Array.from(
      sqlText.matchAll(
        /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:"public"\.)?"?([a-z_][a-z0-9_]*)"?\b/g,
      ),
      (m) => m[1]!,
    );
    expect(new Set(declaredTables).size).toBeGreaterThanOrEqual(20);

    const coreContractedTables = [
      'users',
      'mfa_secrets',
      'candidate_profiles',
      'saved_jobs',
      'job_alerts',
      'employers',
      'jobs',
      'applications',
      'career_services',
      'talent_profiles',
      'community_posts',
      'community_comments',
      'academy_programs',
      'partnership_tiers',
      'enquiries_bookings',
      'payment_transactions',
      'payment_webhook_events',
      'invoices',
      'refund_logs',
      'audit_logs',
    ];
    for (const tbl of coreContractedTables) {
      expect(sqlText).toMatch(
        new RegExp(`create\\s+table(?:\\s+if\\s+not\\s+exists)?\\s+(?:"public"\\.)?"?${tbl}"?\\b`),
      );
    }
    expect(sqlText).toMatch(
      /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:"public"\.)?"?(?:user_consents|ndpa_consents)"?\b/,
    );
    expect(sqlText).toMatch(
      /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:"public"\.)?"?(?:cv_files|candidate_cvs)"?\b/,
    );
    expect(sqlText).toMatch(
      /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:"public"\.)?"?(?:career_orders|career_service_orders)"?\b/,
    );
    expect(sqlText).toMatch(
      /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:"public"\.)?"?(?:hr_packages|hr_solutions_packages)"?\b/,
    );

    const contractText = readPackageSources(contractsDir!)
      .map((s) => s.content)
      .join('\n');
    const configText = readPackageSources(configDir!)
      .map((s) => s.content)
      .join('\n');

    for (const role of [
      'CANDIDATE',
      'EMPLOYER',
      'MODERATOR',
      'SUPPORT',
      'FINANCE_ADMIN',
      'DEVELOPER_OPS',
      'SUPER_ADMIN',
    ]) {
      expect(contractText).toContain(role);
    }

    const mfaBlock = /PRIVILEGED_MFA_ROLES[\s\S]{0,400}?\[([\s\S]*?)\]/m.exec(
      contractText,
    );
    expect(mfaBlock).not.toBeNull();
    for (const priv of [
      'MODERATOR',
      'SUPPORT',
      'FINANCE_ADMIN',
      'DEVELOPER_OPS',
      'SUPER_ADMIN',
    ]) {
      expect(mfaBlock![1]).toContain(priv);
    }

    const financeBlock = /FINANCE_(?:MUTATION_)?ROLES[\s\S]{0,300}?\[([\s\S]*?)\]/m.exec(
      contractText,
    );
    expect(financeBlock).not.toBeNull();
    expect(financeBlock![1]).toContain('FINANCE_ADMIN');
    expect(financeBlock![1]).toContain('SUPER_ADMIN');
    expect(financeBlock![1]).not.toContain('DEVELOPER_OPS');

    for (const state of NIGERIAN_STATES) {
      const rx =
        state === 'FCT Abuja'
          ? /Abuja|FCT/i
          : new RegExp(state.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      expect(`${contractText}\n${configText}`).toMatch(rx);
    }
    expect(`${contractText}\n${configText}`).toMatch(/International\s*\/\s*Remote/i);
    expect(contractText).toMatch(/privacyNotice[\s\S]{0,120}z\.literal\(\s*true\b/);
  });

  it('[Tier 3][F7][F8] (F7+F8) RBAC matrix & Auth/MFA enforce privileged TOTP challenge/verify and strict role permissions on /auth/me', async () => {
    const candidate = await registerCandidate();
    expect((await candidate.client.get('/api/v1/admin/analytics')).status).toBe(403);
    expect((await candidate.client.get('/api/v1/admin/payments')).status).toBe(403);

    const creds = resolveRoleCredentials('SUPER_ADMIN');
    const preMfa = createApiClient();
    const loginRes = await preMfa.post<{
      mfaRequired: boolean;
      mfaChallengeToken: string;
    }>('/api/v1/auth/login', {
      email: creds.email,
      password: creds.password,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.data.mfaRequired).toBe(true);
    preMfa.setToken(loginRes.data.mfaChallengeToken);
    expect([401, 403]).toContain(
      (await preMfa.get('/api/v1/admin/analytics')).status,
    );

    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    const adminMe = await superAdmin.get<{
      mfaVerified: boolean;
      permissions: string[];
    }>('/api/v1/auth/me');
    expect(adminMe.status).toBe(200);
    expect(adminMe.data.mfaVerified).toBe(true);
    expect(adminMe.data.permissions).toEqual(
      expect.arrayContaining(['analytics:owner_read', 'finance:refund_create']),
    );
    expect((await superAdmin.get('/api/v1/admin/analytics')).status).toBe(200);

    const devOps = await loginPrivilegedRole('DEVELOPER_OPS');
    const devMe = await devOps.get<{
      mfaVerified: boolean;
      permissions: string[];
    }>('/api/v1/auth/me');
    expect(devMe.status).toBe(200);
    expect(devMe.data.mfaVerified).toBe(true);
    expect(devMe.data.permissions).not.toContain('finance:refund_create');
    expect((await devOps.get('/api/v1/admin/payments')).status).toBe(403);
  });

  it('[Tier 3][F8][F9] (F8+F9) Auth session boundaries & security headers pair with Jobs search, multi-facet filtering, and invalid-query rejection', async () => {
    const anon = createApiClient();
    const anonJobsRes = await anon.get('/api/v1/jobs', {
      query: { location: 'Lagos', workMode: 'HYBRID', limit: 20 },
    });
    expect(anonJobsRes.status).toBe(200);
    expect(anonJobsRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(anonJobsRes.headers.get('x-powered-by')).toBeNull();

    const candidate = await registerCandidate();
    const authJobsRes = await candidate.client.get('/api/v1/jobs', {
      query: { location: 'Lagos', workMode: 'HYBRID', limit: 20 },
    });
    expect(authJobsRes.status).toBe(200);

    const anonIds = extractList(anonJobsRes.data, ['items', 'jobs', 'data']).map(
      extractId,
    );
    const authIds = extractList(authJobsRes.data, ['items', 'jobs', 'data']).map(
      extractId,
    );
    expect(authIds).toEqual(anonIds);

    const badBandRes = await candidate.client.get('/api/v1/jobs', {
      query: { salaryMin: 1_500_000, salaryMax: 100_000 },
    });
    expect([400, 422]).toContain(badBandRes.status);
  });

  it('[Tier 3][F9][F10] (F9+F10) Jobs search & filtering pair with Candidate profile, PDF CV upload, saved jobs, alerts, and application tracking', async () => {
    const marker = uniqueId('t3job');
    const { jobId, jobTitle } = await createAndVerifyApprovedEmployerJob({
      title: `Lagos Backend Engineer ${marker}`,
      location: 'Lagos',
      workMode: 'HYBRID',
      employmentType: 'FULL_TIME',
      experienceLevel: 'MID',
      salaryMin: 500_000,
      salaryMax: 900_000,
    });

    const candidate = await registerCandidate();
    const profRes = await candidate.client.put('/api/v1/candidate/profile', {
      headline: `Lagos Backend Developer (${marker})`,
      summary: 'Building resilient Nigerian FinTech APIs.',
      location: 'Lagos',
      skills: ['TypeScript', 'PostgreSQL'],
      yearsExperience: 4,
      expectedSalaryMin: 600_000,
      expectedSalaryCurrency: 'NGN',
    });
    expect(profRes.status).toBe(200);

    const pdfBuf = createValidPdfBuffer(`CV ${marker}`);
    const cvRes = await candidate.client.postMultipart('/api/v1/candidate/cv', 'file', {
      buffer: pdfBuf,
      filename: 'pairwise-cv.pdf',
      contentType: 'application/pdf',
    });
    expect([200, 201]).toContain(cvRes.status);
    const cvId = extractId(unwrapObject(cvRes.data, ['cv', 'file', 'data']));
    expect(cvId.length).toBeGreaterThan(0);

    const downloaded = await downloadBinaryWithAuth(
      candidate.client,
      `/api/v1/candidate/cv/${cvId}`,
    );
    expect(downloaded.status).toBe(200);
    expect(downloaded.buffer.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');

    const searchRes = await candidate.client.get('/api/v1/jobs', {
      query: { q: marker, location: 'Lagos', workMode: 'HYBRID', limit: 20 },
    });
    expect(searchRes.status).toBe(200);
    const foundJobs = extractList(searchRes.data, ['items', 'jobs', 'data']);
    expect(foundJobs.some((j) => extractId(j) === jobId)).toBe(true);

    expect((await candidate.client.post(`/api/v1/candidate/saved-jobs/${jobId}`, {})).status).toBe(
      201,
    );
    const alertRes = await candidate.client.post('/api/v1/candidate/alerts', {
      name: `Alert ${marker}`,
      keywords: marker,
      location: 'Lagos',
      workMode: 'HYBRID',
    });
    expect([200, 201]).toContain(alertRes.status);

    const applyRes = await candidate.client.post(`/api/v1/jobs/${jobId}/apply`, {
      cvFileId: cvId,
      coverNote: `Applying for ${jobTitle} with verified CV.`,
    });
    expect([200, 201]).toContain(applyRes.status);

    const appsRes = await candidate.client.get('/api/v1/candidate/applications');
    expect(appsRes.status).toBe(200);
    const apps = extractList(appsRes.data, ['items', 'applications', 'data']);
    const tracked = apps.find((a) => a['jobId'] === jobId);
    expect(tracked).toBeDefined();
    expect(String(tracked!['status']).toUpperCase()).toBe('SUBMITTED');
  });

  it('[Tier 3][F10][F11] (F10+F11) Candidate uploaded CV links to Career Service order (cvFileId) while blocking cross-candidate CV/order IDOR', async () => {
    const candA = await registerCandidate();
    const candB = await registerCandidate();

    const cvRes = await candA.client.postMultipart('/api/v1/candidate/cv', 'file', {
      buffer: createValidPdfBuffer('Candidate A Resume'),
      filename: 'cand-a-cv.pdf',
      contentType: 'application/pdf',
    });
    expect([200, 201]).toContain(cvRes.status);
    const cvId = extractId(unwrapObject(cvRes.data, ['cv', 'file', 'data']));
    expect(cvId.length).toBeGreaterThan(0);

    const servicesRes = await candA.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    const svc = services[0]!;
    const serviceId = String(svc['id']);
    const expectedAmount = Number(svc['priceMinor']);

    const orderRes = await candA.client.post('/api/v1/career-services/orders', {
      serviceId,
      cvFileId: cvId,
      targetRole: 'Principal FinTech Engineer',
      notes: 'Attach my uploaded PDF CV for ATS optimization.',
    });
    expect([200, 201]).toContain(orderRes.status);
    const order = unwrapObject(orderRes.data, ['order', 'data']);
    const orderId = String(order['id']);
    expect(order['cvFileId']).toBe(cvId);
    expect(order['amountMinor']).toBe(expectedAmount);

    expect([403, 404]).toContain(
      (await candB.client.get(`/api/v1/candidate/cv/${cvId}`)).status,
    );
    expect([403, 404]).toContain(
      (await candB.client.get(`/api/v1/career-services/orders/${orderId}`)).status,
    );
    const hijackRes = await candB.client.post('/api/v1/career-services/orders', {
      serviceId,
      cvFileId: cvId,
      targetRole: 'IDOR Attempt',
    });
    expect([400, 403, 404, 422]).toContain(hijackRes.status);
  });

  it('[Tier 3][F11][F16] (F11+F16) Career Service order pairs with Paystack HMAC-SHA512 webhook settlement, verify, and INV-YYYY-XXXX invoice', async () => {
    const candidate = await registerCandidate();
    const { orderId, checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const webhook = buildPaystackWebhook(
      {
        event: 'charge.success',
        id: uniqueId('evt-ps-t3'),
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: 'success',
        },
      },
      { mode: 'timestamped' },
    );

    const wh1 = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>('/api/v1/payments/webhooks/paystack', webhook.rawBody, webhook.headers);
    expect(wh1.status).toBe(200);
    expect(wh1.data.received).toBe(true);
    expect(wh1.data.duplicate).toBe(false);

    const wh2 = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>('/api/v1/payments/webhooks/paystack', webhook.rawBody, webhook.headers);
    expect(wh2.status).toBe(200);
    expect(wh2.data.duplicate).toBe(true);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: { invoiceNumber: string; totalMinor: number } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);

    const orderDetail = await candidate.client.get(`/api/v1/career-services/orders/${orderId}`);
    expect(orderDetail.status).toBe(200);
    expect(
      unwrapObject(orderDetail.data, ['order', 'data'])['paymentStatus'],
    ).toBe('PAID');
  });

  it('[Tier 3][F11][F17] (F11+F17) Career Service order creation & SUPPORT delivery update dispatch distinct Xjobs emails to sink', async () => {
    const startMs = Date.now();
    const candidate = await registerCandidate();

    const servicesRes = await candidate.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(services[0]!['id']),
      targetRole: 'Lead Cloud Architect',
      notes: 'Pairwise F11+F17 email delivery verification.',
    });
    expect([200, 201]).toContain(orderRes.status);
    const orderId = String(unwrapObject(orderRes.data, ['order', 'data'])['id']);

    const preDeliveryEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 2,
    });
    const preDeliveryPaths = new Set(preDeliveryEmails.map((e) => e.filePath));

    const support = await loginPrivilegedRole('SUPPORT');
    const deliverRes = await support.patch(`/api/v1/admin/career-orders/${orderId}`, {
      deliveryStatus: 'DELIVERED',
      deliveryNotes: 'Completed ATS-friendly CV delivered.',
    });
    expect(deliverRes.status).toBe(200);

    const allEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: preDeliveryEmails.length + 1,
    });
    const deliveryEmails = allEmails.filter((e) => !preDeliveryPaths.has(e.filePath));
    expect(deliveryEmails.length).toBeGreaterThanOrEqual(1);
    const combined = deliveryEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(combined).toContain('Xjobs');
    expect(combined).toMatch(/deliver(ed|y)/i);
    expect(combined).not.toMatch(/scrypt\$|passwordHash|<script\b/i);
  });

  it('[Tier 3][F12][F15] (F12+F15) Employer KYB & job posting pair with SUPER_ADMIN/MODERATOR approval & moderation into public search', async () => {
    const employer = await registerEmployer('sme');
    const profRes = await employer.client.put('/api/v1/employer/profile', {
      companyName: employer.companyName,
      industry: 'Banking, Finance & FinTech',
      location: 'Lagos',
      companySize: 'SME_11_50',
    });
    expect(profRes.status).toBe(200);

    const kybRes = await employer.client.post('/api/v1/employer/verification', {
      cacNumber: employer.payload.cacNumber,
      contactPersonName: employer.payload.fullName,
      contactPhone: employer.payload.phone,
    });
    expect([200, 201]).toContain(kybRes.status);
    const employerId = extractId(unwrapObject(kybRes.data, ['employer', 'profile', 'data']));

    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    expect(
      (
        await superAdmin.patch(`/api/v1/admin/employers/${employerId}/verify`, {
          decision: 'VERIFIED',
        })
      ).status,
    ).toBe(200);

    const marker = uniqueId('sme-mod');
    const rawJobPayload = buildJobPosting({
      title: `SME Platform Engineer ${marker}`,
      requirements: '3+ years TypeScript and PostgreSQL.',
      salaryCurrency: 'NGN',
    });
    const { currency: _unusedCurrency, ...jobPayload } = rawJobPayload as Record<
      string,
      unknown
    >;
    const postRes = await employer.client.post('/api/v1/employer/jobs', jobPayload);
    expect([200, 201]).toContain(postRes.status);
    const jobObj = unwrapObject(postRes.data, ['job', 'data']);
    const jobId = extractId(jobObj);
    expect(jobObj['status']).toBe('PENDING_APPROVAL');

    const beforeSearch = await createApiClient().get('/api/v1/jobs', {
      query: { q: marker },
    });
    expect(beforeSearch.status).toBe(200);
    expect(
      extractList(beforeSearch.data, ['items', 'jobs', 'data']).some(
        (j) => extractId(j) === jobId,
      ),
    ).toBe(false);

    const moderator = await loginPrivilegedRole('MODERATOR');
    expect(
      (
        await moderator.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
          decision: 'APPROVED',
        })
      ).status,
    ).toBe(200);

    const publicDetail = await createApiClient().get(`/api/v1/jobs/${jobId}`);
    expect(publicDetail.status).toBe(200);
    expect(unwrapObject(publicDetail.data, ['job', 'data'])['status']).toBe('APPROVED');
  });

  it('[Tier 3][F12][F10] (F12+F10) Employer application shortlisting & job closing synchronize with Candidate application status and apply gate', async () => {
    const { employer, jobId } = await createAndVerifyApprovedEmployerJob();
    const candA = await registerCandidate();
    const candB = await registerCandidate();

    const applyRes = await candA.client.post(`/api/v1/jobs/${jobId}/apply`, {
      coverNote: 'Strong Lagos FinTech backend experience.',
    });
    expect([200, 201]).toContain(applyRes.status);
    const appId = extractId(unwrapObject(applyRes.data, ['application', 'data']));

    const shortlistRes = await employer.client.patch(
      `/api/v1/employer/applications/${appId}`,
      { status: 'SHORTLISTED' },
    );
    expect(shortlistRes.status).toBe(200);

    const candApps = await candA.client.get('/api/v1/candidate/applications');
    expect(candApps.status).toBe(200);
    const tracked = extractList(candApps.data, ['items', 'applications', 'data']).find(
      (a) => extractId(a) === appId,
    );
    expect(tracked?.['status']).toBe('SHORTLISTED');

    const closeRes = await employer.client.patch(`/api/v1/employer/jobs/${jobId}`, {
      status: 'CLOSED',
    });
    expect(closeRes.status).toBe(200);

    const closedApply = await candB.client.post(`/api/v1/jobs/${jobId}/apply`, {
      coverNote: 'Attempting apply after job closed.',
    });
    expect([400, 403, 409, 422]).toContain(closedApply.status);
  });

  it('[Tier 3][F12][F16] (F12+F16) Enterprise Employer bulk recruitment & billing overview pair with Flutterwave webhook payment & invoice ledger', async () => {
    const employer = await registerEmployer('enterprise');
    const profRes = await employer.client.put('/api/v1/employer/profile', {
      companyName: employer.companyName,
      industry: 'Oil, Gas & Energy',
      location: 'Rivers',
      companySize: 'ENTERPRISE_250_PLUS',
    });
    expect(profRes.status).toBe(200);

    const bulkRes = await employer.client.post('/api/v1/employer/bulk-recruitment', {
      mode: 'PROJECT',
      rolesCount: 20,
      targetIndustries: ['Oil, Gas & Energy'],
      locations: ['Rivers'],
      timeline: 'Q1 2027 (3 months)',
      brief: 'Enterprise project hiring across Port Harcourt facilities.',
    });
    expect([200, 201]).toContain(bulkRes.status);
    expect(
      extractId(unwrapObject(bulkRes.data, ['request', 'bulkRequest', 'data'])).length,
    ).toBeGreaterThan(0);

    const billingRes = await employer.client.get<{
      subscriptionTier?: string;
      transactions?: unknown[];
      invoices?: unknown[];
    }>('/api/v1/employer/billing');
    expect(billingRes.status).toBe(200);
    expect(typeof billingRes.data.subscriptionTier).toBe('string');

    const { checkout } = await createCareerOrderAndCheckout(
      employer.client,
      'flutterwave',
    );
    const flw = buildFlutterwaveWebhook({
      event: 'charge.completed',
      id: uniqueId('evt-flw-t3'),
      data: {
        tx_ref: checkout.reference,
        amount: checkout.amountMinor / 100,
        currency: checkout.currency,
        status: 'successful',
      },
    });
    const whRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/flutterwave',
      flw.rawBody,
      flw.headers,
    );
    expect(whRes.status).toBe(200);

    const verifyRes = await employer.client.get<{
      status: string;
      invoice: { id: string; invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);

    const invList = await employer.client.get('/api/v1/invoices');
    expect(invList.status).toBe(200);
    const invoices = extractList(invList.data, ['invoices', 'items', 'data']);
    expect(
      invoices.some(
        (inv) => inv['invoiceNumber'] === verifyRes.data.invoice!.invoiceNumber,
      ),
    ).toBe(true);
  });

  it('[Tier 3][F13][F18] (F13+F18) Talent Network profile visibility pairs with NDPA TALENT_NETWORK opt-in & consent withdrawal', async () => {
    const marker = uniqueId('tal-ndpa');
    const headline = `Nigerian Cloud Architect ${marker}`;
    const candidate = await registerCandidate({
      consents: buildNdpaConsentPayload({ talentNetwork: true }),
    });

    const upsertRes = await candidate.client.put('/api/v1/talent-network/profile', {
      headline,
      bio: 'Opted-in Lagos cloud architect.',
      skills: ['TypeScript', 'PostgreSQL'],
      industry: 'Technology & Software',
      location: 'Lagos',
      experienceLevel: 'SENIOR',
      availability: 'IMMEDIATE',
      isVisible: true,
    });
    expect([200, 201]).toContain(upsertRes.status);

    const beforeList = await createApiClient().get('/api/v1/talent-network', {
      query: { q: marker },
    });
    expect(beforeList.status).toBe(200);
    expect(
      extractList(beforeList.data, ['profiles', 'items', 'data']).some(
        (p) => p['userId'] === candidate.userId,
      ),
    ).toBe(true);

    const withdrawRes = await candidate.client.put('/api/v1/ndpa/consents', {
      talentNetwork: false,
    });
    expect(withdrawRes.status).toBe(200);

    const consentsRes = await candidate.client.get<{
      consents: Array<{ consentType: string; granted: boolean; withdrawnAt: string | null }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsRes.status).toBe(200);
    const talConsent = consentsRes.data.consents.find(
      (c) => c.consentType === 'TALENT_NETWORK',
    );
    expect(talConsent?.granted).toBe(false);
    expect(talConsent?.withdrawnAt).not.toBeNull();

    const afterList = await createApiClient().get('/api/v1/talent-network', {
      query: { q: marker },
    });
    expect(afterList.status).toBe(200);
    expect(
      extractList(afterList.data, ['profiles', 'items', 'data']).some(
        (p) => p['userId'] === candidate.userId,
      ),
    ).toBe(false);
  });

  it('[Tier 3][F13][F15] (F13+F15) Community posts/comments & contact enquiries pair with MODERATOR post hiding & ADMIN enquiry triage', async () => {
    const author = await registerCandidate();
    const commenter = await registerCandidate();
    const marker = uniqueId('comm-mod');

    const postRes = await author.client.post('/api/v1/community/posts', {
      title: `Lagos Engineering Thread ${marker}`,
      body: 'Discussing Nigerian engineering compensation transparency.',
      category: 'CAREER_ADVICE',
    });
    expect([200, 201]).toContain(postRes.status);
    const postId = extractId(unwrapObject(postRes.data, ['post', 'data']));

    const commentRes = await commenter.client.post(
      `/api/v1/community/posts/${postId}/comments`,
      { body: `Insightful breakdown (${marker}).` },
    );
    expect([200, 201]).toContain(commentRes.status);

    const feedBefore = await createApiClient().get('/api/v1/community/posts');
    expect(feedBefore.status).toBe(200);
    const targetBefore = extractList(feedBefore.data, ['posts', 'items', 'data']).find(
      (p) => extractId(p) === postId,
    );
    expect(targetBefore).toBeDefined();
    expect(
      (typeof targetBefore!['commentsCount'] === 'number' &&
        (targetBefore!['commentsCount'] as number) >= 1) ||
        (Array.isArray(targetBefore!['comments']) &&
          (targetBefore!['comments'] as unknown[]).length >= 1),
    ).toBe(true);

    const moderator = await loginPrivilegedRole('MODERATOR');
    expect(
      (
        await moderator.patch(`/api/v1/admin/community/posts/${postId}`, {
          status: 'HIDDEN',
          moderationReason: 'Hidden during pairwise moderation test.',
        })
      ).status,
    ).toBe(200);

    const feedAfter = await createApiClient().get('/api/v1/community/posts');
    expect(feedAfter.status).toBe(200);
    expect(
      extractList(feedAfter.data, ['posts', 'items', 'data']).some(
        (p) => extractId(p) === postId,
      ),
    ).toBe(false);

    const contactRes = await createApiClient().post('/api/v1/enquiries/contact', {
      fullName: 'Kunle Adebayo',
      email: uniqueEmail('t3-contact'),
      phone: uniquePhone(),
      subject: `Contact Triage ${marker}`,
      message: 'Enterprise enquiry requiring admin triage.',
    });
    expect([200, 201]).toContain(contactRes.status);
    const enquiryId = extractId(unwrapObject(contactRes.data, ['enquiry', 'data']));

    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    const triageRes = await superAdmin.patch(`/api/v1/admin/enquiries/${enquiryId}`, {
      status: 'IN_REVIEW',
      adminNotes: 'Assigned for enterprise follow-up.',
    });
    expect(triageRes.status).toBe(200);
    expect(unwrapObject(triageRes.data, ['enquiry', 'data'])['status']).toBe('IN_REVIEW');
  });

  it('[Tier 3][F14][F15] (F14+F15) Future-activation Academy/HR/Partnerships enquiries & bookings pair with Admin /enquiries filter & status updates', async () => {
    const anon = createApiClient();
    const progRes = await anon.get('/api/v1/academy/programs');
    const hrRes = await anon.get('/api/v1/hr-solutions/packages');
    const partRes = await anon.get('/api/v1/partnerships/tiers');
    expect(progRes.status).toBe(200);
    expect(hrRes.status).toBe(200);
    expect(partRes.status).toBe(200);

    const programId = String(extractList(progRes.data, ['programs', 'items', 'data'])[0]!['id']);
    const packageId = String(extractList(hrRes.data, ['packages', 'items', 'data'])[0]!['id']);
    const tierId = String(extractList(partRes.data, ['tiers', 'items', 'data'])[0]!['id']);

    const acadBook = await anon.post('/api/v1/academy/bookings', {
      programId,
      fullName: 'Ngozi Eze',
      email: uniqueEmail('t3-acad'),
      phone: uniquePhone(),
      organisation: 'Lagos FinTech Guild',
      preferredDate: '2026-12-15',
      participantCount: 15,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: 'Cohort booking for pairwise triage.',
    });
    const hrBook = await anon.post('/api/v1/hr-solutions/bookings', {
      packageId,
      fullName: 'Damilola Ogunleye',
      email: uniqueEmail('t3-hr'),
      phone: uniquePhone(),
      organisation: 'West Coast Manufacturing Plc',
      preferredDate: '2026-12-18',
      participantCount: 120,
      deliveryMode: 'CORPORATE_ONSITE',
      notes: 'HR handbook & policy booking.',
    });
    const partBook = await anon.post('/api/v1/partnerships/bookings', {
      tierId,
      fullName: 'Sadiq Abdullahi',
      email: uniqueEmail('t3-part'),
      phone: uniquePhone(),
      organisation: 'Northern SME Chamber',
      preferredDate: '2026-12-20',
      participantCount: 4,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: 'Institutional partnership discovery call.',
    });
    expect([200, 201]).toContain(acadBook.status);
    expect([200, 201]).toContain(hrBook.status);
    expect([200, 201]).toContain(partBook.status);

    const acadId = extractId(unwrapObject(acadBook.data, ['booking', 'submission', 'data']));
    const hrId = extractId(unwrapObject(hrBook.data, ['booking', 'submission', 'data']));
    const partId = extractId(unwrapObject(partBook.data, ['booking', 'submission', 'data']));

    const support = await loginPrivilegedRole('SUPPORT');
    for (const [domain, targetId] of [
      ['ACADEMY', acadId],
      ['HR_SOLUTIONS', hrId],
      ['PARTNERSHIPS', partId],
    ] as const) {
      const listRes = await support.get('/api/v1/admin/enquiries', {
        query: { domain },
      });
      expect(listRes.status).toBe(200);
      const rows = extractList(listRes.data, ['enquiries', 'items', 'data']);
      expect(rows.some((r) => extractId(r) === targetId)).toBe(true);

      const updRes = await support.patch(`/api/v1/admin/enquiries/${targetId}`, {
        status: 'SCHEDULED',
        adminNotes: `Scheduled ${domain} session.`,
      });
      expect(updRes.status).toBe(200);
      expect(unwrapObject(updRes.data, ['enquiry', 'data'])['status']).toBe('SCHEDULED');
    }
  });

  it('[Tier 3][F14][F17] (F14+F17) Future-activation bookings & contact enquiry pair with Xjobs transactional email templates & XSS/CRLF safety', async () => {
    const startMs = Date.now();
    const anon = createApiClient();
    const progRes = await anon.get('/api/v1/academy/programs');
    expect(progRes.status).toBe(200);
    const programId = String(extractList(progRes.data, ['programs', 'items', 'data'])[0]!['id']);

    const bookingEmail = uniqueEmail('t3-acad-mail');
    const acadBook = await anon.post('/api/v1/academy/bookings', {
      programId,
      fullName: 'Ibrahim Musa',
      email: bookingEmail,
      phone: uniquePhone(),
      organisation: 'Kano Digital SME',
      preferredDate: '2026-12-16',
      participantCount: 10,
      deliveryMode: 'HYBRID',
    });
    expect([200, 201]).toContain(acadBook.status);

    const contactEmail = uniqueEmail('t3-xss-contact');
    const contactRes = await anon.post('/api/v1/enquiries/contact', {
      fullName: '<script>alert(1)</script> Tunde',
      email: contactEmail,
      phone: uniquePhone(),
      subject: 'XSS Probe\r\nBcc: attacker@evil.test',
      message: '<img src=x onerror=alert(1)> Enquiry body',
    });
    expect([200, 201, 400, 422]).toContain(contactRes.status);

    const emails = await waitForSinkEmails(bookingEmail, {
      sinceMs: startMs,
      minCount: 1,
    });
    const combined = emails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(combined).toContain('Xjobs');

    if (contactRes.ok) {
      const contactEmails = await waitForSinkEmails(contactEmail, {
        sinceMs: startMs,
        minCount: 1,
      });
      for (const mail of contactEmails) {
        expect(mail.subject).not.toMatch(/[\r\n]/);
        expect(mail.headers['bcc']).toBeUndefined();
        expect(mail.bodyHtml).not.toMatch(/<script\b|<[a-z][^>]*\bonerror\s*=/i);
      }
    }

    const emailDir = findPackageDir(env.workspaceRoot, '@xjobs/email', 'packages/email');
    expect(emailDir).not.toBeNull();
    const emailSources = readPackageSources(emailDir!);
    expect(emailSources.map((s) => s.content).join('\n')).toMatch(/@xjobs\/config/);
    const brandViolations = emailSources
      .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
      .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
    expect(brandViolations).toEqual([]);
  });

  it('[Tier 3][F15][F16] (F15+F16) Admin finance RBAC separation pairs with Sandbox webhook settlement & FINANCE_ADMIN refund reconciliation', async () => {
    const candidate = await registerCandidate();
    const { checkout } = await createCareerOrderAndCheckout(candidate.client, 'sandbox');

    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-sbx-t3'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/sandbox',
          sbx.rawBody,
          sbx.headers,
        )
      ).status,
    ).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      transaction: { id: string; amountMinor: number };
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    const txId = verifyRes.data.transaction.id;
    const amountMinor = verifyRes.data.transaction.amountMinor;

    for (const nonFinanceRole of [
      'DEVELOPER_OPS',
      'SUPPORT',
      'MODERATOR',
    ] as const) {
      const client = await loginPrivilegedRole(nonFinanceRole);
      const denied = await client.post('/api/v1/admin/refunds', {
        transactionId: txId,
        amountMinor,
        reason: `${nonFinanceRole} must be denied refund permissions.`,
      });
      expect(denied.status).toBe(403);
    }

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const refundRes = await finance.post<{
      refund: { id: string; processedByRole: string; amountMinor: number };
      transaction: { id: string; status: string };
    }>('/api/v1/admin/refunds', {
      transactionId: txId,
      amountMinor,
      reason: 'Customer requested cancellation before drafting.',
    });
    expect([200, 201]).toContain(refundRes.status);
    expect(refundRes.data.refund.processedByRole).toBe('FINANCE_ADMIN');
    expect(refundRes.data.transaction.status).toBe('REFUNDED');

    const doubleRefund = await finance.post('/api/v1/admin/refunds', {
      transactionId: txId,
      amountMinor,
      reason: 'Duplicate refund must be rejected.',
    });
    expect([400, 409, 422]).toContain(doubleRefund.status);
  });

  it('[Tier 3][F15][F17] (F15+F17) Admin user suspension/reactivation & email sink pair without breaking transactional branding or password security', async () => {
    const startMs = Date.now();
    const candidate = await registerCandidate();

    const welcomeEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 1,
    });
    const welcomeBody = welcomeEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(welcomeBody).toContain('Xjobs');
    expect(welcomeBody).toMatch(/BVODAC\s+Ltd/i);
    expect(welcomeBody).not.toContain(candidate.password);
    expect(welcomeBody).not.toMatch(/scrypt\$|passwordHash/i);

    const admin = await loginPrivilegedRole('SUPER_ADMIN');
    expect(
      (
        await admin.patch(`/api/v1/admin/users/${candidate.userId}`, {
          status: 'SUSPENDED',
        })
      ).status,
    ).toBe(200);

    const blockedLogin = await createApiClient().post('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    expect([401, 403]).toContain(blockedLogin.status);

    expect(
      (
        await admin.patch(`/api/v1/admin/users/${candidate.userId}`, {
          status: 'ACTIVE',
        })
      ).status,
    ).toBe(200);

    const restoredLogin = await createApiClient().post('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    expect(restoredLogin.status).toBe(200);
  });

  it('[Tier 3][F16][F18] (F16+F18) Settled payment & INV-YYYY-XXXX invoice pair with NDPA self-service account deletion & invoice anonymization', async () => {
    const candidate = await registerCandidate();
    const { checkout } = await createCareerOrderAndCheckout(candidate.client, 'sandbox');

    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-sbx-ndpa'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/sandbox',
          sbx.rawBody,
          sbx.headers,
        )
      ).status,
    ).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: { id: string; invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    const invoiceId = verifyRes.data.invoice!.id;
    const invoiceNumber = verifyRes.data.invoice!.invoiceNumber;

    const delRes = await candidate.client.post<{
      deleted: boolean;
      anonymizedInvoicesCount: number;
    }>('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
      reason: 'NDPA erasure with statutory invoice retention.',
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data.deleted).toBe(true);
    expect(delRes.data.anonymizedInvoicesCount).toBeGreaterThanOrEqual(1);

    expect((await candidate.client.get('/api/v1/auth/me')).status).toBe(401);
    expect(
      (
        await createApiClient().post('/api/v1/auth/login', {
          email: candidate.email,
          password: candidate.password,
        })
      ).status,
    ).toBe(401);

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const invRes = await finance.get<{
      invoice?: {
        invoiceNumber: string;
        isAnonymized: boolean;
        anonymizedAt: string | null;
        customerEmail: string;
        customerName: string;
      };
      invoiceNumber?: string;
      isAnonymized?: boolean;
      anonymizedAt?: string | null;
      customerEmail?: string;
      customerName?: string;
    }>(`/api/v1/invoices/${invoiceId}`);
    expect(invRes.status).toBe(200);
    const inv = invRes.data.invoice ?? invRes.data;
    expect(inv.invoiceNumber).toBe(invoiceNumber);
    expect(inv.isAnonymized).toBe(true);
    expect(inv.anonymizedAt).not.toBeNull();
    expect(inv.customerEmail).not.toBe(candidate.email);
    expect(inv.customerName).not.toContain(candidate.fullName);
  });

  it('[Tier 3][F17][F18] (F17+F18) Transactional emails & NDPA compliance enforce BVODAC palette, privacy notice metadata, and unbundled consent rules', async () => {
    const startMs = Date.now();
    const anon = createApiClient();
    const noticeRes = await anon.get<{
      version: string;
      controller: string;
      retentionSchedule: unknown[];
      subjectRights: string[];
    }>('/api/v1/ndpa/privacy-notice');
    expect(noticeRes.status).toBe(200);
    expect(noticeRes.data.controller).toMatch(/BVODAC\s+Ltd/i);
    expect(noticeRes.data.retentionSchedule.length).toBeGreaterThan(0);
    expect(noticeRes.data.subjectRights.join(' ')).toMatch(/erasure|delet/i);

    const candidate = await registerCandidate({
      consents: { privacyNotice: true, talentNetwork: false, jobAlerts: true },
    });
    const emails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 1,
    });
    for (const mail of emails) {
      if (mail.bodyHtml) {
        expect(
          scanTextForBrandViolations(mail.bodyHtml, mail.filePath),
        ).toEqual([]);
      }
    }

    await candidate.client.put('/api/v1/ndpa/consents', {
      privacyNotice: false,
      jobAlerts: false,
    });
    const consentsAfter = await candidate.client.get<{
      consents: Array<{ consentType: string; granted: boolean }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsAfter.status).toBe(200);
    expect(
      consentsAfter.data.consents.find((c) => c.consentType === 'PRIVACY_NOTICE')
        ?.granted,
    ).toBe(true);
  });

  it('[Tier 3][F19][F20] (F19+F20) Web Public/Jobs/Candidate & Career/Employer/Talent/Community surfaces align on API endpoints and BVODAC brand tokens', async () => {
    const client = createApiClient();
    expect((await client.get('/api/v1/content/public')).status).toBe(200);
    expect((await client.get('/api/v1/jobs')).status).toBe(200);
    expect((await client.get('/api/v1/career-services')).status).toBe(200);
    expect((await client.get('/api/v1/talent-network')).status).toBe(200);
    expect((await client.get('/api/v1/community/posts')).status).toBe(200);

    const webDir = findPackageDir(env.workspaceRoot, '@xjobs/web', 'apps/web');
    expect(webDir).not.toBeNull();
    const pkg = readJsonSafe<PackageManifest>(
      failIfMissing(path.join(webDir!, 'package.json'), 'apps/web/package.json'),
    );
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    expect(deps['@xjobs/config']).toBeDefined();
    expect(deps['@xjobs/ui']).toBeDefined();

    const uiDir = findPackageDir(env.workspaceRoot, '@xjobs/ui', 'packages/ui');
    const combinedPkgText = [
      JSON.stringify(pkg ?? {}),
      ...(uiDir ? readPackageSources(uiDir).map((s) => s.content) : []),
      ...readPackageSources(webDir!).map((s) => s.content),
    ].join('\n');
    expect(combinedPkgText).toMatch(/@fontsource\/poppins|poppins/i);
    expect(combinedPkgText).toMatch(/@fontsource\/inter|inter/i);

    const violations = readPackageSources(webDir!)
      .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
      .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
    expect(violations).toEqual([]);
  });

  it('[Tier 3][F21][F22] (F21+F22) Future-activation Web routes & Admin Console UI align on API backing, zero stubs, and BVODAC/MFA governance', async () => {
    const client = createApiClient();
    expect((await client.get('/api/v1/academy/programs')).status).toBe(200);
    expect((await client.get('/api/v1/hr-solutions/packages')).status).toBe(200);
    expect((await client.get('/api/v1/partnerships/tiers')).status).toBe(200);

    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    expect((await superAdmin.get('/api/v1/admin/analytics')).status).toBe(200);

    const webDir = findPackageDir(env.workspaceRoot, '@xjobs/web', 'apps/web');
    const adminDir = findPackageDir(env.workspaceRoot, '@xjobs/admin', 'apps/admin');
    expect(webDir).not.toBeNull();
    expect(adminDir).not.toBeNull();

    for (const [label, dir] of [
      ['apps/web', webDir!],
      ['apps/admin', adminDir!],
    ] as const) {
      const pkg = readJsonSafe<PackageManifest>(
        failIfMissing(path.join(dir, 'package.json'), `${label}/package.json`),
      );
      const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
      expect(deps['@xjobs/config']).toBeDefined();
      expect(deps['@xjobs/ui']).toBeDefined();

      const sources = readPackageSources(dir);
      const joined = sources.map((s) => s.content).join('\n');
      expect(joined).not.toMatch(/\b(?:TBD|Lorem\s+ipsum)\b/i);

      const violations = sources
        .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
        .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
      expect(violations).toEqual([]);
    }
  });

  it('[Tier 3][F19][F23] (F19+F23) Web Portal & Mobile Capacitor 7 (Android/iOS SPM) share Xjobs centralized naming, BVODAC palette/fonts, and API URL config', () => {
    const webDir = findPackageDir(env.workspaceRoot, '@xjobs/web', 'apps/web');
    const mobileDir = findPackageDir(env.workspaceRoot, '@xjobs/mobile', 'apps/mobile');
    expect(webDir).not.toBeNull();
    expect(mobileDir).not.toBeNull();

    const capConfig = [
      'capacitor.config.ts',
      'capacitor.config.js',
      'capacitor.config.mjs',
      'capacitor.config.json',
    ]
      .map((f) => path.join(mobileDir!, f))
      .find((p) => fs.existsSync(p));
    expect(capConfig, 'Missing apps/mobile/capacitor.config.*').toBeDefined();
    expect(readTextSafe(capConfig!) ?? '').toMatch(/Xjobs|BRAND_CONFIG\.productName/);

    const stringsXml = failIfMissing(
      path.join(mobileDir!, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'Android strings.xml',
    );
    expect(readTextSafe(stringsXml) ?? '').toMatch(/<string\s+name="app_name">Xjobs<\/string>/);

    const infoPlist = failIfMissing(
      path.join(mobileDir!, 'ios', 'App', 'App', 'Info.plist'),
      'iOS Info.plist',
    );
    expect(readTextSafe(infoPlist) ?? '').toMatch(
      /<key>CFBundleDisplayName<\/key>\s*<string>Xjobs<\/string>/,
    );

    const iosFiles = walkWorkspaceFiles(path.join(mobileDir!, 'ios'), {
      excludeDirs: ['node_modules', '.git', '.build', 'DerivedData'],
    });
    expect(iosFiles.some((f) => path.basename(f) === 'Package.swift')).toBe(true);
    expect(iosFiles.filter((f) => /^Podfile(?:\.lock)?$/i.test(path.basename(f)))).toEqual([]);

    const distIndex = failIfMissing(
      path.join(mobileDir!, 'dist', 'index.html'),
      'apps/mobile/dist/index.html',
    );
    expect(readTextSafe(distIndex) ?? '').toMatch(/Xjobs/);

    const webViolations = readPackageSources(webDir!)
      .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
      .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
    const mobileViolations = readPackageSources(mobileDir!)
      .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
      .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
    expect([...webViolations, ...mobileViolations]).toEqual([]);
  });

  it('[Tier 3][F20][F23] (F20+F23) Mobile App & Career/Employer/Community APIs share contract parity without hardcoded localhost or unapproved fonts', async () => {
    const mobileDir = findPackageDir(env.workspaceRoot, '@xjobs/mobile', 'apps/mobile');
    expect(mobileDir).not.toBeNull();
    const mobileSrcDir = failIfMissing(
      path.join(mobileDir!, 'src'),
      'apps/mobile/src',
    );
    const mobileSrcFiles = walkWorkspaceFiles(mobileSrcDir, {
      extensions: ['.ts', '.tsx', '.css', '.scss'],
    });
    const mobileSrcCombined = mobileSrcFiles
      .map((f) => readTextSafe(f) ?? '')
      .join('\n');

    expect(mobileSrcCombined).toMatch(/VITE_API_URL|XJOBS_API_URL|import\.meta\.env/);
    expect(mobileSrcCombined).not.toMatch(
      /font-family\s*:\s*['"]?(?:Roboto|Open Sans|Lato|Montserrat|Comic Sans)/i,
    );

    const employer = await registerEmployer('sme');
    const profRes = await employer.client.get('/api/v1/employer/profile');
    expect(profRes.status).toBe(200);
    const servicesRes = await employer.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    expect(
      extractList(servicesRes.data, ['services', 'items', 'data']).length,
    ).toBeGreaterThanOrEqual(6);
    const commRes = await employer.client.get('/api/v1/community/posts');
    expect(commRes.status).toBe(200);
  });

  it('[Tier 3][F22][F24] (F22+F24) Admin Console governance & Handover/Backup/CI pack enforce BVODAC ownership, staging/prod isolation, and zero live secrets', () => {
    const adminDir = findPackageDir(env.workspaceRoot, '@xjobs/admin', 'apps/admin');
    expect(adminDir).not.toBeNull();

    const docs = collectMarkdownCorpus(env.workspaceRoot, ['docs']);
    expect(docs.length).toBeGreaterThan(0);
    const docsCombined = docs.map((d) => d.content).join('\n');
    expect(docsCombined).toMatch(/BVODAC/i);
    expect(docsCombined).toMatch(/admin\s+manual|admin\s+console/i);
    expect(docsCombined).toMatch(/security\s+checklist/i);
    expect(docsCombined).toMatch(/NDPA/i);
    expect(docsCombined).toMatch(/migration|schema|drizzle/i);
    expect(docsCombined).toMatch(/OpenAPI|\/api\/v1/i);
    expect(docsCombined).toMatch(/dependency|dependencies/i);

    const envExample = failIfMissing(
      resolveWorkspacePath('.env.example'),
      '.env.example',
    );
    const envText = readTextSafe(envExample) ?? '';
    expect(envText).toMatch(/DATABASE_URL/);
    expect(envText).toMatch(/STAGING|PRODUCTION|NODE_ENV/i);

    const infraFiles = walkWorkspaceFiles(
      failIfMissing(resolveWorkspacePath('infra'), 'infra/'),
      { extensions: ['.sh', '.ps1', '.ts', '.mjs', '.md', '.yml', '.yaml'] },
    );
    expect(infraFiles.some((f) => /backup/i.test(path.basename(f)))).toBe(true);
    expect(infraFiles.some((f) => /restore/i.test(path.basename(f)))).toBe(true);

    const wfFiles = walkWorkspaceFiles(
      failIfMissing(resolveWorkspacePath('.github', 'workflows'), '.github/workflows/'),
      { extensions: ['.yml', '.yaml'] },
    );
    const wfText = wfFiles.map((f) => readTextSafe(f) ?? '').join('\n');
    expect(wfText).toMatch(/macos-latest/i);
    expect(wfText).toMatch(/Package\.swift|xcodebuild|ios/i);

    const liveSecretPattern = new RegExp(
      '\\b(?:sk_live_[A-Za-z0-9]{12,}|pk_live_[A-Za-z0-9]{12,}|FLWSECK-[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,})\\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    );
    for (const file of [
      envExample,
      ...docs.map((d) => d.path),
      ...infraFiles,
      ...wfFiles,
      ...walkWorkspaceFiles(adminDir!, { extensions: ['.ts', '.tsx', '.html', '.json'] }),
    ]) {
      expect(liveSecretPattern.test(readTextSafe(file) ?? '')).toBe(false);
    }
  });

  it('[Tier 3][F24][F25] (F24+F25) Handover Governance & Whole-Platform E2E Suite verify AST tier/feature coverage, zero modifiers, and opaque-box isolation', () => {
    const summary = discoverTests(env.e2eRoot, 'all');
    expect(summary.modifierViolations).toEqual([]);
    expect(scanE2eOpaqueBoxViolations(env.e2eRoot)).toEqual([]);

    expect(summary.countsBySubTier['1']).toBeGreaterThanOrEqual(125);
    expect(summary.countsBySubTier['2']).toBeGreaterThanOrEqual(125);
    expect(summary.countsBySubTier['3']).toBeGreaterThanOrEqual(25);
    expect(summary.countsBySubTier['4']).toBeGreaterThanOrEqual(14);

    for (let f = 1; f <= 25; f += 1) {
      const bucket = summary.countsByFeatureAndSubTier[`F${f}`];
      expect(bucket, `Missing coverage bucket for F${f}`).toBeDefined();
      expect(bucket!.tier1).toBeGreaterThanOrEqual(5);
      expect(bucket!.tier2).toBeGreaterThanOrEqual(5);
      expect(bucket!.tier3).toBeGreaterThanOrEqual(1);
    }

    const docs = collectMarkdownCorpus(env.workspaceRoot, ['docs']);
    expect(docs.length).toBeGreaterThan(0);
    const docsCombined = docs.map((d) => d.content).join('\n');
    expect(docsCombined).toMatch(/BVODAC/i);
    expect(docsCombined).toMatch(/backup|restore|recovery/i);
    expect(docsCombined).toMatch(/NDPA/i);
  });
});
