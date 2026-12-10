import crypto from 'node:crypto';
import fs from 'node:fs';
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
import {
  createDisguisedFileBuffer,
  createValidPdfBuffer,
} from '../../src/helpers/files';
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
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
  buildNdpaConsentPayload,
} from '../../src/fixtures/nigerian-data';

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

async function seedVerifiedEmployerAndApprovedJobs(
  jobsSpecs: Array<Record<string, unknown>>,
): Promise<{ jobIds: string[]; jobTitles: string[] }> {
  const employer = await registerEmployer('sme');
  await employer.client.put('/api/v1/employer/profile', {
    companyName: employer.companyName,
    industry: 'Banking, Finance & FinTech',
    location: 'Lagos',
    companySize: 'SME_11_50',
  });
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

  const moderator = await loginPrivilegedRole('MODERATOR');
  const jobIds: string[] = [];
  const jobTitles: string[] = [];

  for (const spec of jobsSpecs) {
    const { currency: rawCurrency, ...restSpec } = spec;
    const rawPosting = buildJobPosting({
      requirements: '3+ years TypeScript, PostgreSQL, and API engineering.',
      salaryCurrency:
        (spec['salaryCurrency'] as string | undefined) ??
        (rawCurrency as string | undefined) ??
        'NGN',
      ...restSpec,
    });
    const { currency: _unusedCurrency, ...posting } = rawPosting as Record<
      string,
      unknown
    > & { title: string };
    const postRes = await employer.client.post('/api/v1/employer/jobs', posting);
    expect([200, 201]).toContain(postRes.status);
    const jobId = extractId(unwrapObject(postRes.data, ['job', 'data']));
    expect(
      (
        await moderator.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
          decision: 'APPROVED',
        })
      ).status,
    ).toBe(200);
    jobIds.push(jobId);
    jobTitles.push(posting.title);
  }

  return { jobIds, jobTitles };
}

describe('Tier 4: Real-World Nigerian Recruitment, Career, Employer, NDPA & Governance Workloads', () => {
  it('[Tier 4][Scenario 1][F8][F9][F10][F17][F18] Lagos Tech Candidate Job Hunt & Application Lifecycle', async () => {
    const marker = uniqueId('sc1');
    const { jobIds } = await seedVerifiedEmployerAndApprovedJobs([
      {
        title: `Lagos FinTech TypeScript Engineer ${marker}`,
        location: 'Lagos',
        workMode: 'HYBRID',
        employmentType: 'FULL_TIME',
        experienceLevel: 'SENIOR',
        salaryMin: 600_000,
        salaryMax: 1_200_000,
        salaryCurrency: 'NGN',
      },
    ]);
    const targetJobId = jobIds[0]!;

    const startMs = Date.now();
    const candidate = await registerCandidate({
      location: 'Lagos',
      consents: { privacyNotice: true, talentNetwork: false, jobAlerts: true },
    });

    const welcomeEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 1,
    });
    const welcomeText = welcomeEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(welcomeText).toContain('Xjobs');
    expect(welcomeText).toMatch(/BVODAC\s+Ltd/i);

    const profRes = await candidate.client.put('/api/v1/candidate/profile', {
      headline: `Chidi Okafor FinTech Engineer (${marker})`,
      summary: 'Senior Nigerian FinTech engineer building TypeScript and PostgreSQL systems.',
      location: 'Lagos',
      skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
      yearsExperience: 6,
      expectedSalaryMin: 850_000,
      expectedSalaryCurrency: 'NGN',
    });
    expect(profRes.status).toBe(200);

    const pdfBuf = createValidPdfBuffer('Chidi Okafor Tech CV');
    const cvRes = await candidate.client.postMultipart('/api/v1/candidate/cv', 'file', {
      buffer: pdfBuf,
      filename: 'chidi-okafor-cv.pdf',
      contentType: 'application/pdf',
    });
    expect([200, 201]).toContain(cvRes.status);
    const cvId = extractId(unwrapObject(cvRes.data, ['cv', 'file', 'data']));

    const downloaded = await downloadBinaryWithAuth(
      candidate.client,
      `/api/v1/candidate/cv/${cvId}`,
    );
    expect(downloaded.status).toBe(200);
    expect(downloaded.buffer.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');

    const jobsRes = await candidate.client.get('/api/v1/jobs', {
      query: { q: marker, location: 'Lagos', workMode: 'HYBRID', salaryMin: 400_000 },
    });
    expect(jobsRes.status).toBe(200);
    const listedJobs = extractList(jobsRes.data, ['items', 'jobs', 'data']);
    expect(listedJobs.some((j) => extractId(j) === targetJobId)).toBe(true);

    expect(
      (await candidate.client.post(`/api/v1/candidate/saved-jobs/${targetJobId}`, {})).status,
    ).toBe(201);
    const savedRes = await candidate.client.get('/api/v1/candidate/saved-jobs');
    expect(savedRes.status).toBe(200);
    expect(
      extractList(savedRes.data, ['items', 'savedJobs', 'jobs', 'data']).some(
        (s) =>
          extractId(s) === targetJobId ||
          (isRecord(s['job']) && extractId(s['job']) === targetJobId),
      ),
    ).toBe(true);

    const alertRes = await candidate.client.post('/api/v1/candidate/alerts', {
      name: `Lagos Tech Alert ${marker}`,
      keywords: marker,
      location: 'Lagos',
      workMode: 'HYBRID',
    });
    expect([200, 201]).toContain(alertRes.status);
    const alertId = extractId(unwrapObject(alertRes.data, ['alert', 'data']));
    const alertsRes = await candidate.client.get('/api/v1/candidate/alerts');
    expect(alertsRes.status).toBe(200);
    expect(
      extractList(alertsRes.data, ['items', 'alerts', 'data']).some(
        (a) => extractId(a) === alertId,
      ),
    ).toBe(true);

    const applyRes = await candidate.client.post(`/api/v1/jobs/${targetJobId}/apply`, {
      cvFileId: cvId,
      coverNote: 'Experienced Nigerian TypeScript & PostgreSQL engineer.',
      expectedSalaryMinor: 950_000_00,
      currency: 'NGN',
    });
    expect([200, 201]).toContain(applyRes.status);

    const appsRes = await candidate.client.get('/api/v1/candidate/applications');
    expect(appsRes.status).toBe(200);
    const tracked = extractList(appsRes.data, ['items', 'applications', 'data']).find(
      (a) => a['jobId'] === targetJobId,
    );
    expect(tracked).toBeDefined();
    expect(String(tracked!['status']).toUpperCase()).toBe('SUBMITTED');
  });

  it('[Tier 4][Scenario 2][F8][F12][F15][F17] Nigerian SME Employer KYB Onboarding & Hiring Pipeline', async () => {
    const startMs = Date.now();
    const employer = await registerEmployer('sme');

    const profRes = await employer.client.put('/api/v1/employer/profile', {
      companyName: `ZoboPay Microfinance Services Ltd ${uniqueId('zobo')}`,
      industry: 'Banking, Finance & FinTech',
      location: 'Lagos',
      companySize: 'SME_11_50',
      description: 'Nigerian SME microfinance and digital payments provider.',
    });
    expect(profRes.status).toBe(200);

    const kybRes = await employer.client.post('/api/v1/employer/verification', {
      cacNumber: employer.payload.cacNumber,
      tinNumber: 'TIN-1842901-0001',
      contactPersonName: employer.payload.fullName,
      contactPhone: employer.payload.phone,
      notes: 'SME KYB onboarding verification packet.',
    });
    expect([200, 201]).toContain(kybRes.status);
    const employerId = extractId(unwrapObject(kybRes.data, ['employer', 'profile', 'data']));

    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    const pendingEmpRes = await superAdmin.get('/api/v1/admin/employers/pending');
    expect(pendingEmpRes.status).toBe(200);
    expect(
      extractList(pendingEmpRes.data, ['employers', 'items', 'data']).some(
        (e) => extractId(e) === employerId,
      ),
    ).toBe(true);

    const verifyRes = await superAdmin.patch(
      `/api/v1/admin/employers/${employerId}/verify`,
      { decision: 'VERIFIED', notes: 'CAC and TIN confirmed.' },
    );
    expect(verifyRes.status).toBe(200);

    const rawJobPayload = buildJobPosting({
      title: `ZoboPay Backend Engineer (${uniqueId('zp')})`,
      requirements: '3+ years TypeScript, PostgreSQL, and Nigerian FinTech APIs.',
      salaryMin: 450_000,
      salaryMax: 850_000,
      salaryCurrency: 'NGN',
    });
    const { currency: _unusedCurrency, ...jobPayload } = rawJobPayload as Record<
      string,
      unknown
    >;
    const postJobRes = await employer.client.post('/api/v1/employer/jobs', jobPayload);
    expect([200, 201]).toContain(postJobRes.status);
    const createdJob = unwrapObject(postJobRes.data, ['job', 'data']);
    const jobId = extractId(createdJob);
    expect(createdJob['status']).toBe('PENDING_APPROVAL');

    const moderator = await loginPrivilegedRole('MODERATOR');
    const modRes = await moderator.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
      decision: 'APPROVED',
      reason: 'Approved SME job posting.',
    });
    expect(modRes.status).toBe(200);

    const liveRes = await createApiClient().get(`/api/v1/jobs/${jobId}`);
    expect(liveRes.status).toBe(200);
    expect(unwrapObject(liveRes.data, ['job', 'data'])['status']).toBe('APPROVED');

    const candidate = await registerCandidate();
    const applyRes = await candidate.client.post(`/api/v1/jobs/${jobId}/apply`, {
      coverNote: 'Ready to join ZoboPay FinTech team.',
    });
    expect([200, 201]).toContain(applyRes.status);
    const appId = extractId(unwrapObject(applyRes.data, ['application', 'data']));

    const appsRes = await employer.client.get(`/api/v1/employer/jobs/${jobId}/applications`);
    expect(appsRes.status).toBe(200);
    expect(
      extractList(appsRes.data, ['items', 'applications', 'data']).some(
        (a) => extractId(a) === appId,
      ),
    ).toBe(true);

    const shortlistRes = await employer.client.patch(
      `/api/v1/employer/applications/${appId}`,
      { status: 'SHORTLISTED' },
    );
    expect(shortlistRes.status).toBe(200);

    const candApps = await candidate.client.get('/api/v1/candidate/applications');
    expect(candApps.status).toBe(200);
    expect(
      extractList(candApps.data, ['items', 'applications', 'data']).find(
        (a) => extractId(a) === appId,
      )?.['status'],
    ).toBe('SHORTLISTED');

    const regEmails = await waitForSinkEmails(employer.email, {
      sinceMs: startMs,
      minCount: 1,
    });
    expect(regEmails.length).toBeGreaterThanOrEqual(1);
  });

  it('[Tier 4][Scenario 3][F11][F15][F16][F17] Paid Career Service Order via Paystack Webhook & Invoice Reconciliation', async () => {
    const startMs = Date.now();
    const candidate = await registerCandidate();

    const servicesRes = await candidate.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    expect(services.length).toBeGreaterThanOrEqual(6);

    const atsService =
      services.find((s) => /ats/i.test(String(s['title'] ?? s['slug'] ?? ''))) ??
      services[0]!;
    const serviceId = String(atsService['id']);
    const priceMinor = Number(atsService['priceMinor']);

    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId,
      targetRole: 'Senior FinTech Engineer',
      notes: 'ATS-Friendly CV Rewrite order for Nigerian & global roles.',
    });
    expect([200, 201]).toContain(orderRes.status);
    const orderId = extractId(unwrapObject(orderRes.data, ['order', 'data']));

    const checkoutRes = await candidate.client.post<{
      reference: string;
      authorizationUrl: string;
      provider: string;
      amountMinor: number;
      currency: string;
    }>('/api/v1/payments/checkout', {
      entityType: 'CAREER_ORDER',
      entityId: orderId,
      provider: 'paystack',
    });
    expect([200, 201]).toContain(checkoutRes.status);
    expect(checkoutRes.data.amountMinor).toBe(priceMinor);

    const webhook = buildPaystackWebhook(
      {
        event: 'charge.success',
        id: uniqueId('evt-sc3-ps'),
        data: {
          reference: checkoutRes.data.reference,
          amount: checkoutRes.data.amountMinor,
          currency: checkoutRes.data.currency,
          status: 'success',
        },
      },
      { mode: 'both' },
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
      invoice: { invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkoutRes.data.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    const invoiceNumber = verifyRes.data.invoice!.invoiceNumber;
    expect(invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);

    const invListRes = await candidate.client.get('/api/v1/invoices');
    expect(invListRes.status).toBe(200);
    const matchingInvoices = extractList(invListRes.data, ['invoices', 'items', 'data']).filter(
      (i) => i['invoiceNumber'] === invoiceNumber,
    );
    expect(matchingInvoices.length).toBe(1);

    const preDeliveryEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 2,
    });
    const preDeliveryCombined = preDeliveryEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(preDeliveryCombined).toContain(invoiceNumber);
    const preDeliveryPaths = new Set(preDeliveryEmails.map((e) => e.filePath));

    const support = await loginPrivilegedRole('SUPPORT');
    const deliverRes = await support.patch(`/api/v1/admin/career-orders/${orderId}`, {
      deliveryStatus: 'DELIVERED',
      deliveryNotes: 'Completed ATS-Friendly CV Rewrite.',
    });
    expect(deliverRes.status).toBe(200);

    const allEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: preDeliveryEmails.length + 1,
    });
    const deliveryEmails = allEmails.filter((e) => !preDeliveryPaths.has(e.filePath));
    expect(deliveryEmails.length).toBeGreaterThanOrEqual(1);
    const deliveryText = deliveryEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n');
    expect(deliveryText).toContain('Xjobs');
    expect(deliveryText).toMatch(/deliver(ed|y)/i);

    const orderAfter = await candidate.client.get(`/api/v1/career-services/orders/${orderId}`);
    expect(orderAfter.status).toBe(200);
    const orderObj = unwrapObject(orderAfter.data, ['order', 'data']);
    expect(orderObj['paymentStatus']).toBe('PAID');
    expect(orderObj['deliveryStatus']).toBe('DELIVERED');
  });

  it('[Tier 4][Scenario 4][F7][F12][F15][F16] Large Enterprise Bulk Recruitment & Flutterwave Payment + Finance Refund Separation', async () => {
    const employer = await registerEmployer('enterprise');
    expect(
      (
        await employer.client.put('/api/v1/employer/profile', {
          companyName: `Atlantic Energy & Infrastructure Plc ${uniqueId('atl')}`,
          industry: 'Oil, Gas & Energy',
          location: 'Rivers',
          companySize: 'ENTERPRISE_250_PLUS',
        })
      ).status,
    ).toBe(200);

    const bulkRes = await employer.client.post('/api/v1/employer/bulk-recruitment', {
      mode: 'PROJECT',
      rolesCount: 30,
      targetIndustries: ['Oil, Gas & Energy'],
      locations: ['Rivers'],
      timeline: 'Q1 2027 (3 months)',
      brief: 'Port Harcourt large enterprise engineering cohort hiring.',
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
    expect(
      Array.isArray(billingRes.data.transactions) ||
        Array.isArray(billingRes.data.invoices),
    ).toBe(true);

    const candidate = await registerCandidate();
    const servicesRes = await candidate.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const svc = extractList(servicesRes.data, ['services', 'items', 'data'])[0]!;
    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(svc['id']),
      targetRole: 'Enterprise Operations Lead',
    });
    expect([200, 201]).toContain(orderRes.status);
    const orderId = extractId(unwrapObject(orderRes.data, ['order', 'data']));

    const checkoutRes = await candidate.client.post<{
      reference: string;
      amountMinor: number;
      currency: string;
    }>('/api/v1/payments/checkout', {
      entityType: 'CAREER_ORDER',
      entityId: orderId,
      provider: 'flutterwave',
    });
    expect([200, 201]).toContain(checkoutRes.status);

    const flw = buildFlutterwaveWebhook({
      event: 'charge.completed',
      id: uniqueId('evt-sc4-flw'),
      data: {
        tx_ref: checkoutRes.data.reference,
        amount: checkoutRes.data.amountMinor / 100,
        currency: checkoutRes.data.currency,
        status: 'successful',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/flutterwave',
          flw.rawBody,
          flw.headers,
        )
      ).status,
    ).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      transaction: { id: string; amountMinor: number };
      invoice: { id: string; invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkoutRes.data.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);
    const txId = verifyRes.data.transaction.id;
    const amountMinor = verifyRes.data.transaction.amountMinor;
    const invoiceId = verifyRes.data.invoice!.id;

    const devOps = await loginPrivilegedRole('DEVELOPER_OPS');
    expect((await devOps.get('/api/v1/admin/payments')).status).toBe(403);
    expect(
      (
        await devOps.post('/api/v1/admin/refunds', {
          transactionId: txId,
          amountMinor,
          reason: 'DEVELOPER_OPS must be blocked from finance mutations.',
        })
      ).status,
    ).toBe(403);

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const paymentsRes = await finance.get<{
      transactions: Array<{ id: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(200);
    expect(paymentsRes.data.transactions.some((t) => t.id === txId)).toBe(true);

    const refundRes = await finance.post<{
      refund: { id: string; processedByRole: string };
      transaction: { id: string; status: string };
    }>('/api/v1/admin/refunds', {
      transactionId: txId,
      amountMinor,
      reason: 'Enterprise reconciliation refund.',
    });
    expect([200, 201]).toContain(refundRes.status);
    expect(refundRes.data.refund.processedByRole).toBe('FINANCE_ADMIN');
    expect(refundRes.data.transaction.status).toBe('REFUNDED');

    const invAfter = await finance.get(`/api/v1/invoices/${invoiceId}`);
    expect(invAfter.status).toBe(200);
    const invObj = unwrapObject(invAfter.data, ['invoice', 'data']);
    expect(
      invObj['status'] === 'REFUNDED' ||
        (Array.isArray(invObj['refunds']) &&
          (invObj['refunds'] as unknown[]).length >= 1) ||
        invObj['invoiceNumber'] === verifyRes.data.invoice!.invoiceNumber,
    ).toBe(true);
  });

  it('[Tier 4][Scenario 5][F14][F15][F17] Academy Cohort Enquiry & Corporate Booking Flow', async () => {
    const startMs = Date.now();
    const anon = createApiClient();
    const progRes = await anon.get('/api/v1/academy/programs');
    expect(progRes.status).toBe(200);
    const programs = extractList(progRes.data, ['programs', 'items', 'data']);
    expect(programs.length).toBeGreaterThan(0);

    const firstProg = programs[0]!;
    expect(typeof firstProg['trainingArea']).toBe('string');
    expect(Array.isArray(firstProg['deliveryModes'])).toBe(true);
    expect(String(firstProg['certificateType'])).toMatch(
      /Certificate of (Participation|Completion)/i,
    );
    expect(String(firstProg['accreditationNote'])).toMatch(
      /authorized|accreditation|partner/i,
    );

    const programId = String(firstProg['id']);
    const enqEmail = uniqueEmail('sc5-acad-enq');
    const enqRes = await anon.post('/api/v1/academy/enquiries', {
      programId,
      fullName: 'Ibrahim Musa',
      email: enqEmail,
      phone: uniquePhone(),
      organisation: 'Kano Digital SME',
      message: 'Corporate Academy cohort enquiry for 15 engineers.',
    });
    expect([200, 201]).toContain(enqRes.status);
    const enqId = extractId(unwrapObject(enqRes.data, ['enquiry', 'submission', 'data']));

    const bookEmail = uniqueEmail('sc5-acad-book');
    const bookRes = await anon.post('/api/v1/academy/bookings', {
      programId,
      fullName: 'Ngozi Eze',
      email: bookEmail,
      phone: uniquePhone(),
      organisation: 'Lagos FinTech Cohort',
      preferredDate: '2026-12-15',
      participantCount: 15,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: 'Corporate Academy cohort booking.',
    });
    expect([200, 201]).toContain(bookRes.status);
    const bookId = extractId(unwrapObject(bookRes.data, ['booking', 'submission', 'data']));

    const support = await loginPrivilegedRole('SUPPORT');
    const listRes = await support.get('/api/v1/admin/enquiries', {
      query: { domain: 'ACADEMY' },
    });
    expect(listRes.status).toBe(200);
    const rows = extractList(listRes.data, ['enquiries', 'items', 'data']);
    expect(rows.some((r) => extractId(r) === enqId)).toBe(true);
    expect(rows.some((r) => extractId(r) === bookId)).toBe(true);

    expect(
      (
        await support.patch(`/api/v1/admin/enquiries/${bookId}`, {
          status: 'IN_REVIEW',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await support.patch(`/api/v1/admin/enquiries/${bookId}`, {
          status: 'SCHEDULED',
        })
      ).status,
    ).toBe(200);

    const emails = await waitForSinkEmails(bookEmail, {
      sinceMs: startMs,
      minCount: 1,
    });
    expect(
      emails.map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`).join('\n'),
    ).toContain('Xjobs');
  });

  it('[Tier 4][Scenario 6][F14][F15][F17] SME HR Solutions Policy & Handbook Advisory Booking', async () => {
    const startMs = Date.now();
    const anon = createApiClient();
    const pkgRes = await anon.get('/api/v1/hr-solutions/packages');
    expect(pkgRes.status).toBe(200);
    const packages = extractList(pkgRes.data, ['packages', 'items', 'data']);
    expect(packages.length).toBeGreaterThan(0);

    const serialized = JSON.stringify(packages);
    expect(serialized).toMatch(/\bSME\b/i);
    expect(serialized).toMatch(/ENTERPRISE/i);
    expect(serialized).toMatch(/setup/i);
    expect(serialized).toMatch(/polic|handbook/i);
    expect(serialized).toMatch(/onboarding/i);
    expect(serialized).toMatch(/performance/i);
    expect(serialized).toMatch(/workforce/i);

    const packageId = String(packages[0]!['id']);
    const enqRes = await anon.post('/api/v1/hr-solutions/enquiries', {
      packageId,
      fullName: 'Folake Balogun',
      email: uniqueEmail('sc6-hr-enq'),
      phone: uniquePhone(),
      organisation: 'Mainland Logistics SME',
      message: 'SME employee handbook and HR compliance setup.',
    });
    expect([200, 201]).toContain(enqRes.status);
    const enqId = extractId(unwrapObject(enqRes.data, ['enquiry', 'submission', 'data']));

    const bookEmail = uniqueEmail('sc6-hr-book');
    const bookRes = await anon.post('/api/v1/hr-solutions/bookings', {
      packageId,
      fullName: 'Damilola Ogunleye',
      email: bookEmail,
      phone: uniquePhone(),
      organisation: 'West Coast Manufacturing Plc',
      preferredDate: '2026-12-18',
      participantCount: 250,
      deliveryMode: 'CORPORATE_ONSITE',
      notes: 'Enterprise HR policy and workforce planning consultation.',
    });
    expect([200, 201]).toContain(bookRes.status);
    const bookId = extractId(unwrapObject(bookRes.data, ['booking', 'submission', 'data']));

    const support = await loginPrivilegedRole('SUPPORT');
    const listRes = await support.get('/api/v1/admin/enquiries', {
      query: { domain: 'HR_SOLUTIONS' },
    });
    expect(listRes.status).toBe(200);
    const rows = extractList(listRes.data, ['enquiries', 'items', 'data']);
    expect(rows.some((r) => extractId(r) === enqId)).toBe(true);
    expect(rows.some((r) => extractId(r) === bookId)).toBe(true);

    expect(
      (
        await support.patch(`/api/v1/admin/enquiries/${enqId}`, {
          status: 'IN_REVIEW',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await support.patch(`/api/v1/admin/enquiries/${bookId}`, {
          status: 'COMPLETED',
        })
      ).status,
    ).toBe(200);

    const emails = await waitForSinkEmails(bookEmail, {
      sinceMs: startMs,
      minCount: 1,
    });
    expect(
      emails.map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`).join('\n'),
    ).toContain('Xjobs');
  });

  it('[Tier 4][Scenario 7][F14][F15][F17] Strategic Partnerships Proposal & Triage Workflow', async () => {
    const startMs = Date.now();
    const anon = createApiClient();
    const tiersRes = await anon.get('/api/v1/partnerships/tiers');
    expect(tiersRes.status).toBe(200);
    const tiers = extractList(tiersRes.data, ['tiers', 'items', 'data']);
    expect(tiers.length).toBeGreaterThan(0);
    expect(typeof tiers[0]!['partnerType']).toBe('string');
    expect(Array.isArray(tiers[0]!['benefits'])).toBe(true);

    const tierId = String(tiers[0]!['id']);
    const enqRes = await anon.post('/api/v1/partnerships/enquiries', {
      tierId,
      fullName: 'Emeka Onyeama',
      email: uniqueEmail('sc7-part-enq'),
      phone: uniquePhone(),
      organisation: 'Nigerian University Career Centre',
      message: 'Campus employability and authorized certification partnership.',
    });
    expect([200, 201]).toContain(enqRes.status);
    const enqId = extractId(unwrapObject(enqRes.data, ['enquiry', 'submission', 'data']));

    const bookEmail = uniqueEmail('sc7-part-book');
    const bookRes = await anon.post('/api/v1/partnerships/bookings', {
      tierId,
      fullName: 'Sadiq Abdullahi',
      email: bookEmail,
      phone: uniquePhone(),
      organisation: 'Northern SME Chamber',
      preferredDate: '2026-12-20',
      participantCount: 4,
      deliveryMode: 'VIRTUAL_LIVE',
      notes: 'Strategic partnership discovery session.',
    });
    expect([200, 201]).toContain(bookRes.status);
    const bookId = extractId(unwrapObject(bookRes.data, ['booking', 'submission', 'data']));

    const support = await loginPrivilegedRole('SUPPORT');
    const listRes = await support.get('/api/v1/admin/enquiries', {
      query: { domain: 'PARTNERSHIPS' },
    });
    expect(listRes.status).toBe(200);
    const rows = extractList(listRes.data, ['enquiries', 'items', 'data']);
    expect(rows.some((r) => extractId(r) === enqId)).toBe(true);
    expect(rows.some((r) => extractId(r) === bookId)).toBe(true);

    const upd = await support.patch(`/api/v1/admin/enquiries/${bookId}`, {
      status: 'SCHEDULED',
    });
    expect(upd.status).toBe(200);
    expect(unwrapObject(upd.data, ['enquiry', 'data'])['status']).toBe('SCHEDULED');

    const emails = await waitForSinkEmails(bookEmail, {
      sinceMs: startMs,
      minCount: 1,
    });
    expect(
      emails.map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`).join('\n'),
    ).toContain('Xjobs');
  });

  it('[Tier 4][Scenario 8][F13][F15][F18] Talent Network Opt-In & BVODAC Community Moderation Flow', async () => {
    const marker = uniqueId('sc8');
    const candA = await registerCandidate({
      consents: buildNdpaConsentPayload({ talentNetwork: true, jobAlerts: false }),
    });
    const candB = await registerCandidate();

    expect(
      (
        await candA.client.put('/api/v1/talent-network/profile', {
          headline: `Abuja Platform Architect ${marker}`,
          bio: 'Opted-in Nigerian cloud architect.',
          skills: ['TypeScript', 'PostgreSQL'],
          industry: 'Technology & Software',
          location: 'Abuja (FCT)',
          experienceLevel: 'SENIOR',
          availability: 'OPEN',
          isVisible: true,
        })
      ).status,
    ).toBe(200);

    const dirBefore = await createApiClient().get('/api/v1/talent-network', {
      query: { q: marker },
    });
    expect(dirBefore.status).toBe(200);
    expect(
      extractList(dirBefore.data, ['profiles', 'items', 'data']).some(
        (p) => p['userId'] === candA.userId,
      ),
    ).toBe(true);

    const postRes = await candA.client.post('/api/v1/community/posts', {
      title: `BVODAC Career Mentorship Thread ${marker}`,
      body: 'Sharing tips on breaking into Lagos and remote engineering roles.',
      category: 'CAREER_ADVICE',
    });
    expect([200, 201]).toContain(postRes.status);
    const postId = extractId(unwrapObject(postRes.data, ['post', 'data']));

    const commentRes = await candB.client.post(
      `/api/v1/community/posts/${postId}/comments`,
      { body: `Very helpful career advice (${marker}).` },
    );
    expect([200, 201]).toContain(commentRes.status);

    const moderator = await loginPrivilegedRole('MODERATOR');
    expect(
      (
        await moderator.patch(`/api/v1/admin/community/posts/${postId}`, {
          status: 'FLAGGED',
          moderationReason: 'Reviewing community guidelines.',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await moderator.patch(`/api/v1/admin/community/posts/${postId}`, {
          status: 'HIDDEN',
          moderationReason: 'Moderated hidden for Tier 4 Scenario 8.',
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

    expect(
      (
        await candA.client.put('/api/v1/ndpa/consents', {
          talentNetwork: false,
        })
      ).status,
    ).toBe(200);

    const consentsAfter = await candA.client.get<{
      consents: Array<{ consentType: string; withdrawnAt: string | null }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsAfter.status).toBe(200);
    expect(
      consentsAfter.data.consents.find((c) => c.consentType === 'TALENT_NETWORK')
        ?.withdrawnAt,
    ).not.toBeNull();

    const dirAfter = await createApiClient().get('/api/v1/talent-network', {
      query: { q: marker },
    });
    expect(dirAfter.status).toBe(200);
    expect(
      extractList(dirAfter.data, ['profiles', 'items', 'data']).some(
        (p) => p['userId'] === candA.userId,
      ),
    ).toBe(false);
  });

  it('[Tier 4][Scenario 9][F8][F10][F11][F16][F18] NDPA 2023 Self-Service Account Deletion & Statutory Invoice Anonymization', async () => {
    const { jobIds } = await seedVerifiedEmployerAndApprovedJobs([
      { title: `NDPA Erasure Target Job (${uniqueId('sc9job')})` },
    ]);
    const jobId = jobIds[0]!;

    const candidate = await registerCandidate();
    const cvRes = await candidate.client.postMultipart('/api/v1/candidate/cv', 'file', {
      buffer: createValidPdfBuffer('NDPA Erasure CV'),
      filename: 'sc9-erasure-cv.pdf',
      contentType: 'application/pdf',
    });
    expect([200, 201]).toContain(cvRes.status);
    const cvId = extractId(unwrapObject(cvRes.data, ['cv', 'file', 'data']));

    expect(
      (
        await candidate.client.post('/api/v1/candidate/alerts', {
          name: 'NDPA Pre-Erasure Alert',
          keywords: 'FinTech',
          location: 'Lagos',
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await candidate.client.post(`/api/v1/jobs/${jobId}/apply`, {
          cvFileId: cvId,
          coverNote: 'Pre-erasure application.',
        })
      ).status,
    ).toBe(201);

    const servicesRes = await candidate.client.get('/api/v1/career-services');
    const svc = extractList(servicesRes.data, ['services', 'items', 'data'])[0]!;
    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(svc['id']),
      targetRole: 'Engineering Lead',
    });
    expect([200, 201]).toContain(orderRes.status);
    const orderId = extractId(unwrapObject(orderRes.data, ['order', 'data']));

    const checkoutRes = await candidate.client.post<{
      reference: string;
      amountMinor: number;
      currency: string;
    }>('/api/v1/payments/checkout', {
      entityType: 'CAREER_ORDER',
      entityId: orderId,
      provider: 'sandbox',
    });
    expect([200, 201]).toContain(checkoutRes.status);

    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-sc9'),
      data: {
        reference: checkoutRes.data.reference,
        amount: checkoutRes.data.amountMinor,
        currency: checkoutRes.data.currency,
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
      transaction: { id: string };
      invoice: { id: string; invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkoutRes.data.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    const invoiceId = verifyRes.data.invoice!.id;
    const invoiceNumber = verifyRes.data.invoice!.invoiceNumber;
    const txId = verifyRes.data.transaction.id;

    const delRes = await candidate.client.post<{
      deleted: boolean;
      deletionReceiptId: string;
      erasedAt: string;
      anonymizedInvoicesCount: number;
    }>('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
      reason: 'NDPA Section 34 right to erasure',
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data.deleted).toBe(true);
    expect(delRes.data.deletionReceiptId.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(delRes.data.erasedAt))).toBe(false);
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
    expect([401, 404]).toContain(
      (await candidate.client.get(`/api/v1/candidate/cv/${cvId}`)).status,
    );

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const paymentsRes = await finance.get<{
      transactions: Array<{ id: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(200);
    expect(paymentsRes.data.transactions.some((t) => t.id === txId)).toBe(true);

    const invRes = await finance.get<{
      invoice?: {
        invoiceNumber: string;
        isAnonymized: boolean;
        anonymizedAt: string | null;
        customerName: string;
        customerEmail: string;
      };
      invoiceNumber?: string;
      isAnonymized?: boolean;
      anonymizedAt?: string | null;
      customerName?: string;
      customerEmail?: string;
    }>(`/api/v1/invoices/${invoiceId}`);
    expect(invRes.status).toBe(200);
    const inv = invRes.data.invoice ?? invRes.data;
    expect(inv.invoiceNumber).toBe(invoiceNumber);
    expect(inv.isAnonymized).toBe(true);
    expect(inv.anonymizedAt).not.toBeNull();
    expect(inv.customerEmail).not.toBe(candidate.email);
    expect(inv.customerName).not.toContain(candidate.fullName);
  });

  it('[Tier 4][Scenario 10][F7][F8][F15] Owner Analytics & Multi-Role Admin Governance Journey', async () => {
    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
    const analyticsRes = await superAdmin.get<{
      usersByRole: Record<string, number>;
      jobsByStatus: Record<string, number>;
      totalApplications: number;
      employersByVerification: Record<string, number>;
      revenueByCurrencyMinor: Record<string, number>;
      paidOrdersCount: number;
      conversionEvents: { totalRegisteredUsers: number };
    }>('/api/v1/admin/analytics');
    expect(analyticsRes.status).toBe(200);
    expect(isRecord(analyticsRes.data.usersByRole)).toBe(true);
    expect(isRecord(analyticsRes.data.jobsByStatus)).toBe(true);
    expect(typeof analyticsRes.data.totalApplications).toBe('number');
    expect(isRecord(analyticsRes.data.employersByVerification)).toBe(true);
    expect(isRecord(analyticsRes.data.revenueByCurrencyMinor)).toBe(true);
    expect(typeof analyticsRes.data.paidOrdersCount).toBe('number');
    expect(analyticsRes.data.conversionEvents.totalRegisteredUsers).toBeGreaterThan(0);

    for (const nonOwnerRole of [
      'MODERATOR',
      'SUPPORT',
      'FINANCE_ADMIN',
      'DEVELOPER_OPS',
    ] as const) {
      const roleClient = await loginPrivilegedRole(nonOwnerRole);
      expect((await roleClient.get('/api/v1/admin/analytics')).status).toBe(403);
    }

    const cand = await registerCandidate();
    expect(
      (
        await superAdmin.patch(`/api/v1/admin/users/${cand.userId}`, {
          status: 'SUSPENDED',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await superAdmin.patch(`/api/v1/admin/users/${cand.userId}`, {
          status: 'ACTIVE',
        })
      ).status,
    ).toBe(200);

    const publicClient = createApiClient();
    const baselineRes = await publicClient.get<{
      pricing: unknown[];
      faq: Array<{ question: string; answer: string }>;
      aboutBvodac: Record<string, unknown>;
      terms: Record<string, unknown>;
    }>('/api/v1/content/public');
    expect(baselineRes.status).toBe(200);
    const baseline = baselineRes.data;
    const marker = uniqueId('sc10-faq');

    try {
      const updRes = await superAdmin.put('/api/v1/admin/content/public', {
        ...baseline,
        faq: [
          ...baseline.faq,
          {
            question: `What is Xjobs (${marker})?`,
            answer: `An initiative of BVODAC Ltd (${marker}).`,
          },
        ],
      });
      expect(updRes.status).toBe(200);
      const afterRes = await publicClient.get('/api/v1/content/public');
      expect(afterRes.status).toBe(200);
      expect(JSON.stringify(afterRes.data)).toContain(marker);
    } finally {
      const restoreRes = await superAdmin.put('/api/v1/admin/content/public', baseline);
      expect(restoreRes.status).toBe(200);
    }
  });

  it('[Tier 4][Scenario 11][F4][F5][F19][F20][F21][F22] Cross-Surface Web/Admin Brand, Low-Bandwidth & Public Content Audit', async () => {
    const anon = createApiClient();
    const pubRes = await anon.get<{
      pricing: unknown[];
      faq: unknown[];
      aboutBvodac: Record<string, unknown>;
      terms: Record<string, unknown>;
    }>('/api/v1/content/public');
    expect(pubRes.status).toBe(200);
    expect(Array.isArray(pubRes.data.pricing)).toBe(true);
    expect(Array.isArray(pubRes.data.faq)).toBe(true);
    expect(JSON.stringify(pubRes.data.aboutBvodac)).toMatch(/BVODAC\s+Ltd/i);

    const noticeRes = await anon.get('/api/v1/ndpa/privacy-notice');
    expect(noticeRes.status).toBe(200);

    const uiDir = findPackageDir(env.workspaceRoot, '@xjobs/ui', 'packages/ui');
    const webDir = findPackageDir(env.workspaceRoot, '@xjobs/web', 'apps/web');
    const adminDir = findPackageDir(env.workspaceRoot, '@xjobs/admin', 'apps/admin');
    expect(uiDir).not.toBeNull();
    expect(webDir).not.toBeNull();
    expect(adminDir).not.toBeNull();

    const uiCombined = readPackageSources(uiDir!).map((s) => s.content).join('\n');
    expect(verifyPaletteCoverage(uiCombined).missing).toEqual([]);
    expect(verifyTypographyTokens(uiCombined).valid).toBe(true);
    expect(uiCombined.toUpperCase()).toContain(BVODAC_PALETTE.navy);
    expect(uiCombined.toUpperCase()).toContain(BVODAC_PALETTE.crimson);

    for (const dir of [webDir!, adminDir!]) {
      const pkg = readJsonSafe<PackageManifest>(
        failIfMissing(path.join(dir, 'package.json'), `${dir}/package.json`),
      );
      const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
      expect(deps['@xjobs/config']).toBeDefined();
      expect(deps['@xjobs/ui']).toBeDefined();

      const sources = readPackageSources(dir);
      const joined = sources.map((s) => s.content).join('\n');
      expect(joined).not.toMatch(/\b(?:Create Next App|Vite App|Lorem\s+ipsum)\b/i);

      const violations = sources
        .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
        .flatMap((s) => scanTextForBrandViolations(s.content, s.relativePath));
      expect(violations).toEqual([]);
    }
  });

  it('[Tier 4][Scenario 12][F4][F5][F23] Mobile Capacitor 7 Cross-Platform & API Workload', async () => {
    const mobileDir = findPackageDir(env.workspaceRoot, '@xjobs/mobile', 'apps/mobile');
    expect(mobileDir).not.toBeNull();
    const pkg = readJsonSafe<PackageManifest>(
      failIfMissing(path.join(mobileDir!, 'package.json'), 'apps/mobile/package.json'),
    );
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    expect(deps['@capacitor/core']).toMatch(/(?:\^|~|>=)?\s*7(?:\.|\b)/);
    expect(deps['@capacitor/android']).toMatch(/(?:\^|~|>=)?\s*7(?:\.|\b)/);
    expect(deps['@capacitor/ios']).toMatch(/(?:\^|~|>=)?\s*7(?:\.|\b)/);

    const stringsXml = failIfMissing(
      path.join(mobileDir!, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'Android strings.xml',
    );
    expect(readTextSafe(stringsXml) ?? '').toMatch(/<string\s+name="app_name">Xjobs<\/string>/);

    const gradleCombined = [
      readTextSafe(
        failIfMissing(path.join(mobileDir!, 'android', 'build.gradle'), 'android/build.gradle'),
      ) ?? '',
      readTextSafe(
        failIfMissing(
          path.join(mobileDir!, 'android', 'app', 'build.gradle'),
          'android/app/build.gradle',
        ),
      ) ?? '',
      readTextSafe(path.join(mobileDir!, 'android', 'app', 'capacitor.build.gradle')) ?? '',
      readTextSafe(path.join(mobileDir!, 'android', 'variables.gradle')) ?? '',
      readTextSafe(path.join(mobileDir!, 'android', 'gradle.properties')) ?? '',
    ].join('\n');
    expect(gradleCombined).toMatch(/(?:compileSdk|compileSdkVersion)\s*(?:=|\s)\s*36\b/);
    expect(gradleCombined).toMatch(/VERSION_21|JavaLanguageVersion\.of\(21\)/);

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

    const distDir = failIfMissing(path.join(mobileDir!, 'dist'), 'apps/mobile/dist');
    const distFiles = walkWorkspaceFiles(distDir, { extensions: ['.css', '.html'] });
    expect(distFiles.length).toBeGreaterThan(0);
    const distViolations = distFiles.flatMap((f) =>
      scanTextForBrandViolations(
        readTextSafe(f) ?? '',
        path.relative(env.workspaceRoot, f).replace(/\\/g, '/'),
      ),
    );
    expect(distViolations).toEqual([]);

    const client = createApiClient();
    const healthRes = await client.get<{ productName: string }>('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.data.productName).toBe('Xjobs');
    expect((await client.get('/api/v1/jobs', { query: { limit: 10 } })).status).toBe(200);
    expect((await client.get('/api/v1/career-services')).status).toBe(200);
    expect((await client.get('/api/v1/academy/programs')).status).toBe(200);
  });

  it('[Tier 4][Scenario 13][F9][F10] International / Remote Diaspora Job Search & Salary Band Filtering Workload', async () => {
    const marker = uniqueId('sc13');
    const { jobIds } = await seedVerifiedEmployerAndApprovedJobs([
      {
        title: `Diaspora Remote Staff Engineer ${marker}`,
        location: 'International / Remote',
        workMode: 'INTERNATIONAL',
        employmentType: 'FULL_TIME',
        experienceLevel: 'SENIOR',
        salaryMin: 4_000,
        salaryMax: 7_500,
        salaryCurrency: 'USD',
      },
      {
        title: `Lagos NYSC Graduate Analyst ${marker}`,
        location: 'Lagos',
        workMode: 'REMOTE',
        employmentType: 'NYSC',
        experienceLevel: 'ENTRY',
        salaryMin: 120_000,
        salaryMax: 200_000,
        salaryCurrency: 'NGN',
      },
      {
        title: `Abuja Policy & Compliance Specialist ${marker}`,
        location: 'Abuja (FCT)',
        workMode: 'ONSITE',
        employmentType: 'FULL_TIME',
        experienceLevel: 'MID',
        salaryMin: 500_000,
        salaryMax: 800_000,
        salaryCurrency: 'NGN',
      },
      {
        title: `Port Harcourt Energy Systems Engineer ${marker}`,
        location: 'Rivers',
        workMode: 'ONSITE',
        employmentType: 'FULL_TIME',
        experienceLevel: 'SENIOR',
        salaryMin: 700_000,
        salaryMax: 1_100_000,
        salaryCurrency: 'NGN',
      },
    ]);
    const intlJobId = jobIds[0]!;

    const client = createApiClient();
    const intlRes = await client.get('/api/v1/jobs', {
      query: { workMode: 'INTERNATIONAL', page: 1, limit: 5 },
    });
    expect(intlRes.status).toBe(200);
    const intlItems = extractList(intlRes.data, ['items', 'jobs', 'data']);
    expect(intlItems.length).toBeGreaterThan(0);
    expect(intlItems.length).toBeLessThanOrEqual(5);
    const seededIntlJob = intlItems.find((j) => extractId(j) === intlJobId);
    expect(seededIntlJob).toBeDefined();
    expect(String(seededIntlJob!['salaryCurrency'] ?? '').toUpperCase()).toBe('USD');
    for (const job of intlItems) {
      expect(String(job['workMode']).toUpperCase()).toBe('INTERNATIONAL');
      expect(['NGN', 'USD', 'GBP']).toContain(
        String(job['salaryCurrency'] ?? '').toUpperCase(),
      );
    }

    const remoteRes = await client.get('/api/v1/jobs', {
      query: { workMode: 'REMOTE', employmentType: 'NYSC', experienceLevel: 'ENTRY', limit: 5 },
    });
    expect(remoteRes.status).toBe(200);
    expect(extractList(remoteRes.data, ['items', 'jobs', 'data']).length).toBeGreaterThan(0);

    const locationExpectations: Array<{ queryLoc: string; expectedLocation: RegExp }> = [
      { queryLoc: 'Lagos', expectedLocation: /lagos/i },
      { queryLoc: 'FCT Abuja', expectedLocation: /abuja/i },
      { queryLoc: 'Rivers', expectedLocation: /rivers/i },
      { queryLoc: 'Remote', expectedLocation: /international|remote/i },
      { queryLoc: 'International', expectedLocation: /international|remote/i },
    ];
    for (const { queryLoc, expectedLocation } of locationExpectations) {
      const locRes = await client.get('/api/v1/jobs', {
        query: { location: queryLoc, page: 1, limit: 5 },
      });
      expect(locRes.status).toBe(200);
      const locItems = extractList(locRes.data, ['items', 'jobs', 'data']);
      expect(locItems.length).toBeGreaterThan(0);
      for (const item of locItems) {
        expect(String(item['location'] ?? '')).toMatch(expectedLocation);
      }
    }

    const pagedRes = await client.get<{
      items?: JsonRecord[];
      jobs?: JsonRecord[];
      total?: number;
      totalPages?: number;
      pagination?: { total?: number; totalPages?: number };
    }>('/api/v1/jobs', {
      query: { salaryMin: 100_000, salaryMax: 250_000, page: 1, limit: 5 },
    });
    expect(pagedRes.status).toBe(200);
    const pagedItems = extractList(pagedRes.data, ['items', 'jobs', 'data']);
    expect(pagedItems.length).toBeGreaterThan(0);
    expect(pagedItems.length).toBeLessThanOrEqual(5);
    const total = pagedRes.data.total ?? pagedRes.data.pagination?.total;
    const totalPages = pagedRes.data.totalPages ?? pagedRes.data.pagination?.totalPages;
    expect(typeof total).toBe('number');
    expect(typeof totalPages).toBe('number');
    expect(total!).toBeGreaterThanOrEqual(pagedItems.length);
    expect(totalPages!).toBeGreaterThanOrEqual(1);

    const candidate = await registerCandidate();
    expect(
      (await candidate.client.post(`/api/v1/candidate/saved-jobs/${intlJobId}`, {})).status,
    ).toBe(201);
    expect(
      (
        await candidate.client.post(`/api/v1/jobs/${intlJobId}/apply`, {
          coverNote: 'Applying for international remote engineering role.',
        })
      ).status,
    ).toBe(201);
  });

  it('[Tier 4][Scenario 14][F6][F7][F8][F10][F16][F24] Security Resilience & Handover Governance Verification', async () => {
    const anon = createApiClient();
    const healthRes = await anon.get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-powered-by')).toBeNull();

    const rateLimitEmail = uniqueEmail('ratelimit-sc14');
    let observed429 = false;
    for (let attempt = 0; attempt < 130 && !observed429; attempt += 5) {
      const batch = await Promise.all(
        Array.from({ length: 5 }, () =>
          createApiClient().post('/api/v1/auth/login', {
            email: rateLimitEmail,
            password: 'WrongPassword!123',
          }),
        ),
      );
      for (const r of batch) {
        if (r.status === 429) {
          observed429 = true;
        } else {
          expect(r.status).toBe(401);
        }
      }
    }
    expect(observed429).toBe(true);

    const cleanCand = await registerCandidate();
    const cleanLogin = await createApiClient().post('/api/v1/auth/login', {
      email: cleanCand.email,
      password: cleanCand.password,
    });
    expect(cleanLogin.status).toBe(200);

    const exeUpload = await cleanCand.client.postMultipart('/api/v1/candidate/cv', 'file', {
      buffer: createDisguisedFileBuffer('exe'),
      filename: 'disguised.pdf',
      contentType: 'application/pdf',
    });
    expect([400, 415, 422]).toContain(exeUpload.status);

    const unsignedPs = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      JSON.stringify({ event: 'charge.success', data: { reference: 'ref-bad' } }),
      { 'content-type': 'application/json' },
    );
    expect([400, 401, 403]).toContain(unsignedPs.status);

    const badFlw = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/flutterwave',
      JSON.stringify({ event: 'charge.completed', data: { tx_ref: 'ref-bad' } }),
      { 'content-type': 'application/json', 'verif-hash': 'wrong-hash' },
    );
    expect([400, 401, 403]).toContain(badFlw.status);

    const docs = collectMarkdownCorpus(env.workspaceRoot, ['docs']);
    expect(docs.length).toBeGreaterThan(0);
    const docsText = docs.map((d) => d.content).join('\n');
    expect(docsText).toMatch(/migration|schema|drizzle/i);
    expect(docsText).toMatch(/OpenAPI|\/api\/v1/i);
    expect(docsText).toMatch(/dependency|dependencies/i);
    expect(docsText).toMatch(/admin\s+manual|admin\s+console/i);
    expect(docsText).toMatch(/security\s+checklist/i);
    expect(docsText).toMatch(/NDPA/i);
    expect(docsText).toMatch(/backup|restore|recovery/i);

    const envExamplePath = failIfMissing(
      resolveWorkspacePath('.env.example'),
      '.env.example',
    );
    const envExampleText = readTextSafe(envExamplePath) ?? '';
    expect(envExampleText).toMatch(/STAGING|PRODUCTION|NODE_ENV/i);

    const infraFiles = walkWorkspaceFiles(
      failIfMissing(resolveWorkspacePath('infra'), 'infra/'),
      { extensions: ['.sh', '.ps1', '.ts', '.mjs', '.md', '.yml', '.yaml'] },
    );
    const backupScript = infraFiles.find(
      (f) => /backup/i.test(path.basename(f)) && !/\.test\./i.test(path.basename(f)),
    );
    const restoreScript = infraFiles.find(
      (f) => /restore/i.test(path.basename(f)) && !/\.test\./i.test(path.basename(f)),
    );
    expect(backupScript).toBeDefined();
    expect(restoreScript).toBeDefined();
    expect(readTextSafe(backupScript!) ?? '').toMatch(/gpg|openssl|age|aes-256|encrypt/i);
    expect(readTextSafe(restoreScript!) ?? '').toMatch(/confirm|--yes|CONFIRM_RESTORE|abort/i);

    const wfFiles = walkWorkspaceFiles(
      failIfMissing(resolveWorkspacePath('.github', 'workflows'), '.github/workflows/'),
      { extensions: ['.yml', '.yaml'] },
    );
    expect(
      wfFiles.map((f) => readTextSafe(f) ?? '').join('\n'),
    ).toMatch(/macos-latest/i);

    const liveSecretPattern = new RegExp(
      '\\b(?:sk_live_[A-Za-z0-9]{12,}|pk_live_[A-Za-z0-9]{12,}|FLWSECK-[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,})\\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    );
    for (const file of [
      envExamplePath,
      ...docs.map((d) => d.path),
      ...infraFiles,
      ...wfFiles,
      ...walkWorkspaceFiles(resolveWorkspacePath('scripts')),
    ]) {
      expect(liveSecretPattern.test(readTextSafe(file) ?? '')).toBe(false);
    }
  });
});
