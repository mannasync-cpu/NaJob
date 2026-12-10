import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import {
  ApiClient,
  createApiClient,
  uniqueId,
} from '../../src/helpers/api-client';
import {
  createDisguisedFileBuffer,
  createExactBoundaryPdfBuffer,
  createOversizedPdfBuffer,
  createValidDocxBuffer,
  createValidPdfBuffer,
} from '../../src/helpers/files';
import { generateTotp, parseOtpAuthUri, type TotpAlgorithm } from '../../src/helpers/totp';
import {
  ALL_JOB_LOCATIONS,
  CANDIDATE_PROFILE_PRESETS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  NGN_SALARY_BANDS,
  NIGERIAN_INDUSTRIES,
  WORK_MODES,
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
} from '../../src/fixtures/nigerian-data';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapObject(raw: unknown, keys: string[] = ['data']): JsonRecord {
  if (!isRecord(raw)) return {};
  for (const key of keys) {
    const candidate = raw[key];
    if (isRecord(candidate)) {
      return candidate;
    }
  }
  return raw;
}

function unwrapList(raw: unknown, keys: string[]): JsonRecord[] {
  if (Array.isArray(raw)) {
    return raw.filter(isRecord);
  }
  if (!isRecord(raw)) return [];
  for (const key of keys) {
    const val = raw[key];
    if (Array.isArray(val)) {
      return val.filter(isRecord);
    }
  }
  if (isRecord(raw.data)) {
    for (const key of keys) {
      const val = raw.data[key];
      if (Array.isArray(val)) {
        return val.filter(isRecord);
      }
    }
  }
  return [];
}

function extractId(record: JsonRecord): string {
  const raw = record.id ?? record.jobId ?? record.cvId ?? record.alertId ?? record.applicationId;
  return typeof raw === 'string' ? raw : '';
}

function extractToken(raw: unknown): string | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.accessToken === 'string' && raw.accessToken.length > 0) {
    return raw.accessToken;
  }
  if (typeof raw.token === 'string' && raw.token.length > 0) {
    return raw.token;
  }
  if (isRecord(raw.data)) {
    if (typeof raw.data.accessToken === 'string' && raw.data.accessToken.length > 0) {
      return raw.data.accessToken;
    }
    if (typeof raw.data.token === 'string' && raw.data.token.length > 0) {
      return raw.data.token;
    }
  }
  return null;
}

async function registerCandidate(overrides: Record<string, unknown> = {}) {
  const client = createApiClient();
  const payload = buildCandidateRegistration(overrides);
  const regRes = await client.post('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(regRes.status);

  let token = extractToken(regRes.data);
  if (!token && Object.keys(client.getCookies()).length === 0) {
    const loginRes = await client.post('/api/v1/auth/login', {
      email: payload.email,
      password: payload.password,
    });
    expect(loginRes.status).toBe(200);
    token = extractToken(loginRes.data);
  }
  if (token) {
    client.setToken(token);
  }

  const meRes = await client.get('/api/v1/auth/me');
  expect(meRes.status).toBe(200);
  const meObj = unwrapObject(meRes.data, ['data']);
  const userObj = isRecord(meObj.user) ? meObj.user : meObj;
  const userId = extractId(userObj);

  return { client, token, userId, payload };
}

async function registerEmployer(
  tier: 'sme' | 'enterprise' = 'sme',
  overrides: Record<string, unknown> = {},
) {
  const client = createApiClient();
  const payload = buildEmployerRegistration(tier, overrides);
  const regRes = await client.post('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(regRes.status);

  let token = extractToken(regRes.data);
  if (!token && Object.keys(client.getCookies()).length === 0) {
    const loginRes = await client.post('/api/v1/auth/login', {
      email: payload.email,
      password: payload.password,
    });
    expect(loginRes.status).toBe(200);
    token = extractToken(loginRes.data);
  }
  if (token) {
    client.setToken(token);
  }

  const meRes = await client.get('/api/v1/auth/me');
  expect(meRes.status).toBe(200);
  const meObj = unwrapObject(meRes.data, ['data']);
  const userObj = isRecord(meObj.user) ? meObj.user : meObj;
  const userId = extractId(userObj);

  return { client, token, userId, payload };
}

function buildValidJobPosting(overrides: Record<string, unknown> = {}) {
  const { currency, ...restOverrides } = overrides;
  const resolvedSalaryCurrency =
    typeof restOverrides.salaryCurrency === 'string'
      ? restOverrides.salaryCurrency
      : typeof currency === 'string'
        ? currency
        : 'NGN';
  return buildJobPosting({
    requirements:
      '3+ years building TypeScript REST APIs, PostgreSQL schemas, and cloud-native backends.',
    ...restOverrides,
    salaryCurrency: resolvedSalaryCurrency,
  });
}

interface CachedTotpEntry {
  secret: string;
  digits: number;
  stepSeconds: number;
  algorithm: TotpAlgorithm;
  updatedAt: string;
}

const TOTP_CACHE_PATH = path.join(
  os.tmpdir(),
  `xjobs-e2e-totp-cache-${crypto
    .createHash('sha256')
    .update(env.apiUrl)
    .digest('hex')
    .slice(0, 16)}.json`,
);

function readCachedTotpEntry(email: string): CachedTotpEntry | undefined {
  if (!fs.existsSync(TOTP_CACHE_PATH)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(TOTP_CACHE_PATH, 'utf8')) as Record<
      string,
      CachedTotpEntry
    >;
    const entry = parsed[`${env.apiUrl}::${email.toLowerCase()}`];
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
  } catch {
    return undefined;
  }
}

function writeCachedTotpEntry(email: string, entry: CachedTotpEntry): void {
  let cache: Record<string, CachedTotpEntry> = {};
  if (fs.existsSync(TOTP_CACHE_PATH)) {
    try {
      cache = JSON.parse(fs.readFileSync(TOTP_CACHE_PATH, 'utf8')) as Record<
        string,
        CachedTotpEntry
      >;
    } catch {
      cache = {};
    }
  }
  cache[`${env.apiUrl}::${email.toLowerCase()}`] = entry;
  const tmpPath = `${TOTP_CACHE_PATH}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmpPath, TOTP_CACHE_PATH);
}

let cachedOptionalAdminToken: string | null = null;

async function tryOptionalAdminLogin(): Promise<ApiClient | null> {
  if (cachedOptionalAdminToken) {
    const client = createApiClient();
    client.setToken(cachedOptionalAdminToken);
    return client;
  }

  const email =
    process.env.XJOBS_ADMIN_EMAIL ||
    process.env.XJOBS_SUPER_ADMIN_EMAIL ||
    'superadmin@bvodac.internal';
  const password =
    process.env.XJOBS_ADMIN_PASSWORD ||
    process.env.XJOBS_SUPER_ADMIN_PASSWORD ||
    'BvodacSeed!2026';

  const client = createApiClient();
  const loginRes = await client.post('/api/v1/auth/login', { email, password });
  if (!loginRes.ok) {
    return null;
  }

  const loginBody = unwrapObject(loginRes.data, ['data']);
  if (loginBody.mfaRequired === true) {
    const challengeToken =
      typeof loginBody.mfaChallengeToken === 'string'
        ? loginBody.mfaChallengeToken
        : '';
    if (!challengeToken) {
      return null;
    }

    const explicitSecret =
      process.env.XJOBS_ADMIN_TOTP_SECRET ||
      process.env.XJOBS_SUPER_ADMIN_TOTP_SECRET ||
      process.env.XJOBS_SUPERADMIN_TOTP_SECRET ||
      '';
    const needsSetup =
      loginBody.mfaSetupRequired === true ||
      (isRecord(loginBody.user) && loginBody.user.mfaEnabled === false);

    let entry: CachedTotpEntry | undefined = explicitSecret
      ? { secret: explicitSecret, digits: 6, stepSeconds: 30, algorithm: 'sha1', updatedAt: '' }
      : !needsSetup
        ? readCachedTotpEntry(email)
        : undefined;

    if (!entry || needsSetup) {
      client.setToken(challengeToken);
      const setupRes = await client.post<{ secret?: string; otpauthUrl?: string }>(
        '/api/v1/auth/mfa/setup',
        {},
      );
      if (setupRes.status === 200) {
        const parsed = setupRes.data.otpauthUrl
          ? parseOtpAuthUri(setupRes.data.otpauthUrl)
          : null;
        const secret = parsed?.secret || setupRes.data.secret || '';
        if (secret.length >= 16) {
          entry = {
            secret,
            digits: parsed?.digits ?? 6,
            stepSeconds: parsed?.period ?? 30,
            algorithm: parsed?.algorithm ?? 'sha1',
            updatedAt: new Date().toISOString(),
          };
          writeCachedTotpEntry(email, entry);
        }
      }
    }

    if (!entry) {
      return null;
    }

    client.setToken(challengeToken);
    const code = generateTotp(entry.secret, {
      digits: entry.digits,
      stepSeconds: entry.stepSeconds,
      algorithm: entry.algorithm,
    });
    const verifyRes = await client.post('/api/v1/auth/mfa/verify', {
      code,
      mfaChallengeToken: challengeToken,
    });
    if (!verifyRes.ok) {
      return null;
    }
    const verifiedToken = extractToken(verifyRes.data);
    if (verifiedToken) {
      cachedOptionalAdminToken = verifiedToken;
      client.setToken(verifiedToken);
    }
    return client;
  }

  const token = extractToken(loginRes.data);
  if (token) {
    cachedOptionalAdminToken = token;
    client.setToken(token);
  }
  return client;
}

async function fetchPublicJobs(
  client: ApiClient,
  query: Record<string, string | number | boolean | undefined | null> = { limit: 50 },
) {
  const res = await client.get('/api/v1/jobs', { query });
  expect(res.status).toBe(200);
  const items = unwrapList(res.data, ['items', 'jobs', 'results', 'data']);
  return { res, items };
}

async function getApprovedSeededJobs(client: ApiClient): Promise<JsonRecord[]> {
  const { items } = await fetchPublicJobs(client, { limit: 50 });
  if (items.length > 0) {
    return items;
  }

  const adminClient = await tryOptionalAdminLogin();
  if (adminClient) {
    const emp = await registerEmployer('sme');
    await emp.client.post('/api/v1/employer/verification', {
      cacNumber: emp.payload.cacNumber,
      contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
      contactPhone: emp.payload.phone,
      notes: 'Seeded fallback employer KYB submission.',
    });
    const empProfileRes = await emp.client.get('/api/v1/employer/profile');
    const empProfile = unwrapObject(empProfileRes.data, ['profile', 'employer', 'data']);
    const employerId = extractId(empProfile) || emp.userId;

    await adminClient.patch(`/api/v1/admin/employers/${employerId}/verify`, {
      decision: 'VERIFIED',
    });

    const jobRes = await emp.client.post('/api/v1/employer/jobs', buildValidJobPosting());
    if (jobRes.ok) {
      const createdJob = unwrapObject(jobRes.data, ['job', 'data']);
      const jobId = extractId(createdJob);
      if (jobId) {
        await adminClient.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
          decision: 'APPROVED',
        });
      }
    }

    const refreshed = await fetchPublicJobs(client, { limit: 50 });
    if (refreshed.items.length > 0) {
      return refreshed.items;
    }
  }

  expect(
    items.length,
    'Expected >= 1 seeded public job from GET /api/v1/jobs; run DB seed or configure XJOBS_ADMIN_EMAIL/XJOBS_ADMIN_PASSWORD',
  ).toBeGreaterThan(0);
  return items;
}

async function provisionUnapprovedOrClosedJob(): Promise<{ jobId: string }> {
  const emp = await registerEmployer('sme');
  const profileRes = await emp.client.put('/api/v1/employer/profile', {
    companyName: emp.payload.companyName,
    industry: emp.payload.industry,
    location: emp.payload.location,
    companySize: 'SME_11_50',
    contactPhone: emp.payload.phone,
  });
  expect([200, 201]).toContain(profileRes.status);

  const kybRes = await emp.client.post('/api/v1/employer/verification', {
    cacNumber: emp.payload.cacNumber,
    contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
    contactPhone: emp.payload.phone,
    notes: 'SME KYB verification for closed/unapproved job check.',
  });
  expect([200, 201]).toContain(kybRes.status);

  let jobRes = await emp.client.post('/api/v1/employer/jobs', buildValidJobPosting());
  if (jobRes.status === 403) {
    const adminClient = await tryOptionalAdminLogin();
    expect(
      adminClient !== null,
      'Unverified employer cannot post job (403) and no XJOBS_ADMIN_EMAIL/XJOBS_ADMIN_PASSWORD provided to verify employer for closed-job test',
    ).toBe(true);

    const empProfileRes = await emp.client.get('/api/v1/employer/profile');
    const empProfile = unwrapObject(empProfileRes.data, ['profile', 'employer', 'data']);
    const employerId = extractId(empProfile) || emp.userId;

    const verifyRes = await adminClient!.patch(
      `/api/v1/admin/employers/${employerId}/verify`,
      { decision: 'VERIFIED' },
    );
    expect([200, 204]).toContain(verifyRes.status);

    jobRes = await emp.client.post('/api/v1/employer/jobs', buildValidJobPosting());
  }

  expect([200, 201]).toContain(jobRes.status);
  const created = unwrapObject(jobRes.data, ['job', 'data']);
  const jobId = extractId(created);
  expect(jobId.length).toBeGreaterThan(0);

  const status = String(created.status ?? '').toUpperCase();
  if (status === 'APPROVED' || status === 'PUBLISHED' || status === 'OPEN' || status === 'ACTIVE') {
    const closeRes = await emp.client.patch(`/api/v1/employer/jobs/${jobId}`, {
      status: 'CLOSED',
    });
    expect([200, 204]).toContain(closeRes.status);
  }

  return { jobId };
}

async function downloadBinaryWithAuth(
  client: ApiClient,
  pathname: string,
  timeoutMs: number = env.requestTimeoutMs,
): Promise<{ status: number; headers: Headers; buffer: Buffer }> {
  const headers = new Headers();
  const token = client.getToken();
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }
  const cookies = client.getCookies();
  const cookieEntries = Object.entries(cookies);
  if (cookieEntries.length > 0) {
    headers.set(
      'cookie',
      cookieEntries.map(([k, v]) => `${k}=${v}`).join('; '),
    );
  }

  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const res = await fetch(`${env.apiUrl}${normalizedPath}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
}

function matchesLocation(jobLocation: unknown, requested: string): boolean {
  const actual = String(jobLocation ?? '').toLowerCase().trim();
  const req = requested.toLowerCase().trim();
  if (actual === req) return true;
  const isAbujaReq = req === 'fct abuja' || req === 'abuja (fct)' || req === 'abuja';
  if (isAbujaReq && actual.includes('abuja')) {
    return true;
  }
  const isRemoteReq =
    req === 'remote' ||
    req === 'international' ||
    req === 'international / remote';
  if (isRemoteReq && (actual.includes('remote') || actual.includes('international'))) {
    return true;
  }
  return actual.includes(req);
}

describe('Jobs Marketplace & Candidate Portal APIs (F9–F10)', () => {
  beforeAll(async () => {
    await createApiClient().waitForHealthy(env.requestTimeoutMs);
  });

  describe('F9: Jobs marketplace API — Tier 1', () => {
    it('[Tier 1][F9] GET /api/v1/jobs returns paginated public Nigerian job listings with required metadata', async () => {
      const client = createApiClient();
      const jobs = await getApprovedSeededJobs(client);
      expect(jobs.length).toBeGreaterThanOrEqual(1);

      const pagedRes = await client.get('/api/v1/jobs', {
        query: { page: 1, limit: 20 },
      });
      expect(pagedRes.status).toBe(200);
      const pagedJobs = unwrapList(pagedRes.data, ['items', 'jobs', 'results', 'data']);
      expect(pagedJobs.length).toBeGreaterThanOrEqual(1);
      expect(pagedJobs.length).toBeLessThanOrEqual(20);

      const allowedCurrencies = new Set(['NGN', 'USD', 'GBP']);
      let sawNgn = false;

      for (const job of pagedJobs) {
        expect(extractId(job).length).toBeGreaterThan(0);
        expect(typeof job.title).toBe('string');
        expect((job.title as string).trim().length).toBeGreaterThan(0);
        expect(typeof job.location).toBe('string');
        expect(typeof job.industry).toBe('string');
        expect(typeof job.workMode).toBe('string');
        expect(typeof job.employmentType).toBe('string');
        expect(typeof job.experienceLevel).toBe('string');
        expect(typeof job.salaryMin).toBe('number');
        expect(typeof job.salaryMax).toBe('number');
        expect((job.salaryMax as number)).toBeGreaterThanOrEqual(job.salaryMin as number);
        const currency = String(job.salaryCurrency ?? job.currency ?? '').toUpperCase();
        expect(allowedCurrencies.has(currency)).toBe(true);
        if (currency === 'NGN') {
          sawNgn = true;
        }
      }
      expect(sawNgn).toBe(true);

      const raw = isRecord(pagedRes.data) ? pagedRes.data : {};
      const meta = isRecord(raw.pagination)
        ? raw.pagination
        : isRecord(raw.meta)
          ? raw.meta
          : raw;
      if (typeof meta.page === 'number') {
        expect(meta.page).toBe(1);
      }
      if (typeof meta.limit === 'number') {
        expect(meta.limit).toBe(20);
      }
      if (typeof meta.total === 'number') {
        expect(meta.total).toBeGreaterThanOrEqual(pagedJobs.length);
      }
    });

    it('[Tier 1][F9] GET /api/v1/jobs?q= searches jobs by keyword and returns matching records', async () => {
      const client = createApiClient();
      const seededJobs = await getApprovedSeededJobs(client);
      const target = seededJobs[0]!;
      const targetId = extractId(target);
      const titleTokens = String(target.title ?? '')
        .split(/[^a-zA-Z0-9]+/)
        .filter((tok) => tok.length >= 4);
      const keyword = titleTokens[0] || String(target.title ?? '').trim().slice(0, 6);
      expect(keyword.length).toBeGreaterThanOrEqual(2);

      const { items } = await fetchPublicJobs(client, { q: keyword, limit: 50 });
      expect(items.length).toBeGreaterThanOrEqual(1);
      expect(items.some((j) => extractId(j) === targetId)).toBe(true);

      const lowerKw = keyword.toLowerCase();
      for (const job of items) {
        const haystack = [
          job.title,
          job.employerName,
          job.summary,
          job.description,
          job.industry,
          job.location,
          job.companyName,
        ]
          .map((v) => String(v ?? '').toLowerCase())
          .join(' ');
        if (!haystack.includes(lowerKw)) {
          const detailId = extractId(job);
          expect(detailId.length).toBeGreaterThan(0);
          const detailRes = await client.get(`/api/v1/jobs/${detailId}`);
          expect(detailRes.status).toBe(200);
          const detail = unwrapObject(detailRes.data, ['job', 'data']);
          const detailHaystack = [
            detail.title,
            detail.description,
            detail.requirements,
            detail.industry,
            detail.location,
            detail.employerName,
            detail.employerIndustry,
          ]
            .map((v) => String(v ?? '').toLowerCase())
            .join(' ');
          expect(detailHaystack).toContain(lowerKw);
        }
      }
    });

    it('[Tier 1][F9] GET /api/v1/jobs filters by Nigerian location (Lagos, FCT Abuja, Rivers) and industry', async () => {
      const client = createApiClient();
      const seededJobs = await getApprovedSeededJobs(client);
      const sample = seededJobs[0]!;
      const sampleLocation = String(sample.location);
      const sampleIndustry = String(sample.industry);

      const combo = await fetchPublicJobs(client, {
        location: sampleLocation,
        industry: sampleIndustry,
        limit: 50,
      });
      expect(combo.items.length).toBeGreaterThanOrEqual(1);
      for (const job of combo.items) {
        expect(matchesLocation(job.location, sampleLocation)).toBe(true);
        expect(String(job.industry).toLowerCase()).toBe(sampleIndustry.toLowerCase());
      }

      const validLocationsLower = new Set([
        ...ALL_JOB_LOCATIONS.map((l) => l.toLowerCase()),
        'abuja (fct)',
        'international / remote',
      ]);
      const validIndustriesLower = new Set(NIGERIAN_INDUSTRIES.map((i) => i.toLowerCase()));

      for (const city of ['Lagos', 'FCT Abuja', 'Abuja (FCT)', 'Rivers'] as const) {
        const { items } = await fetchPublicJobs(client, { location: city, limit: 50 });
        for (const job of items) {
          expect(matchesLocation(job.location, city)).toBe(true);
          expect(validLocationsLower.has(String(job.location).toLowerCase())).toBe(true);
          expect(
            validIndustriesLower.has(String(job.industry).toLowerCase()) ||
              String(job.industry).trim().length > 0,
          ).toBe(true);
        }
      }
    });

    it('[Tier 1][F9] GET /api/v1/jobs filters by NGN salary band (salaryMin and salaryMax)', async () => {
      const client = createApiClient();
      const seededJobs = await getApprovedSeededJobs(client);
      const sample = seededJobs[0]!;
      const min = Number(sample.salaryMin);
      const max = Number(sample.salaryMax);
      expect(Number.isFinite(min)).toBe(true);
      expect(Number.isFinite(max)).toBe(true);

      const derived = await fetchPublicJobs(client, {
        salaryMin: min,
        salaryMax: max,
        limit: 50,
      });
      expect(derived.items.length).toBeGreaterThanOrEqual(1);
      for (const job of derived.items) {
        expect(Number(job.salaryMax)).toBeGreaterThanOrEqual(min);
        expect(Number(job.salaryMin)).toBeLessThanOrEqual(max);
      }

      const midBand = NGN_SALARY_BANDS[2];
      const bandRes = await fetchPublicJobs(client, {
        salaryMin: midBand.min,
        salaryMax: midBand.max,
        limit: 50,
      });
      for (const job of bandRes.items) {
        expect(Number(job.salaryMax)).toBeGreaterThanOrEqual(midBand.min);
        expect(Number(job.salaryMin)).toBeLessThanOrEqual(midBand.max);
      }
    });

    it('[Tier 1][F9] GET /api/v1/jobs filters by experienceLevel, employmentType, and workMode (remote/hybrid/international)', async () => {
      const client = createApiClient();
      const seededJobs = await getApprovedSeededJobs(client);
      const sample = seededJobs[0]!;

      const exp = String(sample.experienceLevel);
      const empType = String(sample.employmentType);
      const mode = String(sample.workMode);

      const combo = await fetchPublicJobs(client, {
        experienceLevel: exp,
        employmentType: empType,
        workMode: mode,
        limit: 50,
      });
      expect(combo.items.length).toBeGreaterThanOrEqual(1);
      for (const job of combo.items) {
        expect(String(job.experienceLevel).toUpperCase()).toBe(exp.toUpperCase());
        expect(String(job.employmentType).toUpperCase()).toBe(empType.toUpperCase());
        expect(String(job.workMode).toUpperCase()).toBe(mode.toUpperCase());
      }

      for (const workMode of [WORK_MODES[1], WORK_MODES[2], WORK_MODES[3]]) {
        const { items } = await fetchPublicJobs(client, { workMode, limit: 25 });
        for (const job of items) {
          expect(String(job.workMode).toUpperCase()).toBe(workMode);
        }
      }

      const expRes = await fetchPublicJobs(client, {
        experienceLevel: EXPERIENCE_LEVELS[2],
        limit: 25,
      });
      for (const job of expRes.items) {
        expect(String(job.experienceLevel).toUpperCase()).toBe(EXPERIENCE_LEVELS[2]);
      }

      const empRes = await fetchPublicJobs(client, {
        employmentType: EMPLOYMENT_TYPES[0],
        limit: 25,
      });
      for (const job of empRes.items) {
        expect(String(job.employmentType).toUpperCase()).toBe(EMPLOYMENT_TYPES[0]);
      }
    });

    it('[Tier 1][F9] GET /api/v1/jobs/:id returns full job detail for an approved public job', async () => {
      const client = createApiClient();
      const seededJobs = await getApprovedSeededJobs(client);
      const target = seededJobs[0]!;
      const targetId = extractId(target);

      const detailRes = await client.get(`/api/v1/jobs/${targetId}`);
      expect(detailRes.status).toBe(200);

      const detail = unwrapObject(detailRes.data, ['job', 'data']);
      expect(extractId(detail)).toBe(targetId);
      expect(detail.title).toBe(target.title);
      expect(typeof detail.description).toBe('string');
      expect((detail.description as string).trim().length).toBeGreaterThan(0);
      expect(typeof detail.location).toBe('string');
      expect(typeof detail.industry).toBe('string');
      expect(typeof detail.workMode).toBe('string');
      expect(typeof detail.employmentType).toBe('string');
      expect(typeof detail.experienceLevel).toBe('string');
    });
  });

  describe('F9: Jobs marketplace API — Tier 2', () => {
    it('[Tier 2][F9] GET /api/v1/jobs/:id returns 404 for non-existent UUID and non-existent slug', async () => {
      const client = createApiClient();

      const uuidRes = await client.get(
        '/api/v1/jobs/00000000-0000-4000-8000-000000000999',
      );
      expect(uuidRes.status).toBe(404);

      const slugRes = await client.get('/api/v1/jobs/non-existent-job-999999');
      expect([400, 404]).toContain(slugRes.status);
    });

    it('[Tier 2][F9] GET /api/v1/jobs rejects inverted salary band (salaryMin > salaryMax) without 500', async () => {
      const client = createApiClient();
      const res = await client.get('/api/v1/jobs', {
        query: { salaryMin: 1_500_000, salaryMax: 100_000 },
      });
      expect([400, 422]).toContain(res.status);
      expect(res.ok).toBe(false);
    });

    it('[Tier 2][F9] GET /api/v1/jobs rejects negative salaryMin/salaryMax bounds', async () => {
      const client = createApiClient();

      const negMin = await client.get('/api/v1/jobs', {
        query: { salaryMin: -5_000 },
      });
      expect([400, 422]).toContain(negMin.status);
      expect(negMin.ok).toBe(false);

      const negMax = await client.get('/api/v1/jobs', {
        query: { salaryMax: -1 },
      });
      expect([400, 422]).toContain(negMax.status);
      expect(negMax.ok).toBe(false);
    });

    it('[Tier 2][F9] GET /api/v1/jobs rejects invalid workMode, employmentType, and experienceLevel enums', async () => {
      const client = createApiClient();

      const badMode = await client.get('/api/v1/jobs', {
        query: { workMode: 'TELEPATHY' },
      });
      expect([400, 422]).toContain(badMode.status);

      const badEmp = await client.get('/api/v1/jobs', {
        query: { employmentType: 'UNPAID_BOGUS' },
      });
      expect([400, 422]).toContain(badEmp.status);

      const badExp = await client.get('/api/v1/jobs', {
        query: { experienceLevel: 'GRANDMASTER' },
      });
      expect([400, 422]).toContain(badExp.status);
    });

    it('[Tier 2][F9] GET /api/v1/jobs enforces pagination boundaries (page=0, limit=0, limit=1000)', async () => {
      const client = createApiClient();

      const pageZero = await client.get('/api/v1/jobs', {
        query: { page: 0, limit: 10 },
      });
      expect([400, 422]).toContain(pageZero.status);

      const limitZero = await client.get('/api/v1/jobs', {
        query: { page: 1, limit: 0 },
      });
      expect([400, 422]).toContain(limitZero.status);

      const limitHigh = await client.get('/api/v1/jobs', {
        query: { page: 1, limit: 1000 },
      });
      expect(limitHigh.status).not.toBe(500);
      if (limitHigh.ok) {
        const items = unwrapList(limitHigh.data, ['items', 'jobs', 'results', 'data']);
        expect(items.length).toBeLessThanOrEqual(100);
      } else {
        expect([400, 422]).toContain(limitHigh.status);
      }
    });

    it('[Tier 2][F9] GET /api/v1/jobs safely handles SQL injection and XSS query strings without 500 or data loss', async () => {
      const client = createApiClient();

      const sqliRes = await client.get('/api/v1/jobs', {
        query: { q: "' OR '1'='1'; DROP TABLE jobs;--" },
      });
      expect([200, 400, 422]).toContain(sqliRes.status);

      const xssRes = await client.get('/api/v1/jobs', {
        query: { q: '<script>alert("xss")</script>' },
      });
      expect([200, 400, 422]).toContain(xssRes.status);
      if (xssRes.status === 200) {
        expect(xssRes.rawText).not.toContain('<script>alert("xss")</script>');
      }

      const verifyIntact = await getApprovedSeededJobs(client);
      expect(verifyIntact.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('F10: Candidate profiles, CV upload, saved jobs, alerts, applications — Tier 1', () => {
    it('[Tier 1][F10] Candidate can read and update profile (GET and PUT /api/v1/candidate/profile) with persistence', async () => {
      const { client } = await registerCandidate();

      const initialRes = await client.get('/api/v1/candidate/profile');
      expect(initialRes.status).toBe(200);

      const preset = CANDIDATE_PROFILE_PRESETS[0];
      const summaryText = 'Senior Nigerian FinTech engineer building resilient TypeScript APIs.';
      const updatePayload = {
        headline: preset.headline,
        summary: summaryText,
        location: preset.location,
        skills: [...preset.skills],
        yearsExperience: 5,
        currentRole: 'Senior Software Engineer',
        preferredIndustries: ['Technology & Software', 'Banking, Finance & FinTech'],
        expectedSalaryMin: preset.expectedSalaryNgn,
        expectedSalaryCurrency: 'NGN',
      };

      const putRes = await client.put('/api/v1/candidate/profile', updatePayload);
      expect(putRes.status).toBe(200);

      const followRes = await client.get('/api/v1/candidate/profile');
      expect(followRes.status).toBe(200);
      const profile = unwrapObject(followRes.data, ['profile', 'candidate', 'data']);

      expect(profile.headline).toBe(preset.headline);
      expect(profile.summary).toBe(summaryText);
      expect(profile.location).toBe(preset.location);
      expect(profile.expectedSalaryMin).toBe(preset.expectedSalaryNgn);
      expect(Array.isArray(profile.skills)).toBe(true);
      expect(profile.skills).toEqual(expect.arrayContaining(['TypeScript', 'PostgreSQL']));
    });

    it('[Tier 1][F10] Candidate can upload a valid %PDF-1.4 CV and download it intact', async () => {
      const { client } = await registerCandidate();
      const pdfBuf = createValidPdfBuffer('Chidi Okafor CV');

      const uploadRes = await client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: pdfBuf,
        filename: 'chidi-cv.pdf',
        contentType: 'application/pdf',
      });
      expect([200, 201]).toContain(uploadRes.status);

      const cvObj = unwrapObject(uploadRes.data, ['cv', 'file', 'data']);
      const cvId = extractId(cvObj);
      expect(cvId.length).toBeGreaterThan(0);

      const downloaded = await downloadBinaryWithAuth(
        client,
        `/api/v1/candidate/cv/${cvId}`,
      );
      expect(downloaded.status).toBe(200);
      expect(downloaded.headers.get('content-type') || '').toMatch(/pdf|octet-stream/i);
      expect(downloaded.buffer.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
      expect(downloaded.buffer.toString('ascii')).toContain('%%EOF');
      expect(downloaded.buffer.length).toBe(pdfBuf.length);
      expect(downloaded.buffer.equals(pdfBuf)).toBe(true);
    });

    it('[Tier 1][F10] Candidate can upload a valid PK DOCX CV and download it intact', async () => {
      const { client } = await registerCandidate();
      const docxBuf = createValidDocxBuffer('Amina Bello Resume');

      const uploadRes = await client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: docxBuf,
        filename: 'amina-resume.docx',
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      expect([200, 201]).toContain(uploadRes.status);

      const cvObj = unwrapObject(uploadRes.data, ['cv', 'file', 'data']);
      const cvId = extractId(cvObj);
      expect(cvId.length).toBeGreaterThan(0);

      const downloaded = await downloadBinaryWithAuth(
        client,
        `/api/v1/candidate/cv/${cvId}`,
      );
      expect(downloaded.status).toBe(200);
      expect(downloaded.headers.get('content-type') || '').toMatch(
        /wordprocessingml|zip|octet-stream/i,
      );
      expect(downloaded.buffer.subarray(0, 4)).toEqual(
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      );
      expect(downloaded.buffer.length).toBe(docxBuf.length);
      expect(downloaded.buffer.equals(docxBuf)).toBe(true);
    });

    it('[Tier 1][F10] Candidate can save, list, and remove saved jobs', async () => {
      const { client } = await registerCandidate();
      const jobs = await getApprovedSeededJobs(client);
      const jobId = extractId(jobs[0]!);

      const saveRes = await client.post(`/api/v1/candidate/saved-jobs/${jobId}`, {});
      expect([200, 201]).toContain(saveRes.status);

      const listRes1 = await client.get('/api/v1/candidate/saved-jobs');
      expect(listRes1.status).toBe(200);
      const saved1 = unwrapList(listRes1.data, ['items', 'savedJobs', 'jobs', 'data']);
      expect(
        saved1.some(
          (item) =>
            extractId(item) === jobId ||
            (isRecord(item.job) && extractId(item.job) === jobId),
        ),
      ).toBe(true);

      const delRes = await client.delete(`/api/v1/candidate/saved-jobs/${jobId}`);
      expect([200, 204]).toContain(delRes.status);

      const listRes2 = await client.get('/api/v1/candidate/saved-jobs');
      expect(listRes2.status).toBe(200);
      const saved2 = unwrapList(listRes2.data, ['items', 'savedJobs', 'jobs', 'data']);
      expect(
        saved2.some(
          (item) =>
            extractId(item) === jobId ||
            (isRecord(item.job) && extractId(item.job) === jobId),
        ),
      ).toBe(false);
    });

    it('[Tier 1][F10] Candidate can create, list, and delete job alerts', async () => {
      const { client } = await registerCandidate();
      const alertPayload = {
        name: `Lagos FinTech Alert (${uniqueId('alert')})`,
        location: 'Lagos',
        industry: 'Banking, Finance & FinTech',
        minSalaryNgn: 350_000,
        workMode: 'HYBRID',
        keywords: `Backend-${uniqueId('kw')}`,
      };

      const createRes = await client.post('/api/v1/candidate/alerts', alertPayload);
      expect([200, 201]).toContain(createRes.status);
      const created = unwrapObject(createRes.data, ['alert', 'data']);
      const alertId = extractId(created);
      expect(alertId.length).toBeGreaterThan(0);

      const listRes1 = await client.get('/api/v1/candidate/alerts');
      expect(listRes1.status).toBe(200);
      const alerts1 = unwrapList(listRes1.data, ['items', 'alerts', 'data']);
      const found = alerts1.find((a) => extractId(a) === alertId);
      expect(found).toBeDefined();
      expect(found?.name).toBe(alertPayload.name);
      expect(found?.location).toBe('Lagos');
      expect(found?.minSalaryNgn).toBe(350_000);

      const delRes = await client.delete(`/api/v1/candidate/alerts/${alertId}`);
      expect([200, 204]).toContain(delRes.status);

      const listRes2 = await client.get('/api/v1/candidate/alerts');
      expect(listRes2.status).toBe(200);
      const alerts2 = unwrapList(listRes2.data, ['items', 'alerts', 'data']);
      expect(alerts2.some((a) => extractId(a) === alertId)).toBe(false);
    });

    it('[Tier 1][F10] Candidate can apply to an approved job and track application status', async () => {
      const { client } = await registerCandidate();
      const jobs = await getApprovedSeededJobs(client);
      const jobId = extractId(jobs[0]!);

      const cvUploadRes = await client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: createValidPdfBuffer('Applicant CV'),
        filename: 'applicant-cv.pdf',
        contentType: 'application/pdf',
      });
      expect([200, 201]).toContain(cvUploadRes.status);
      const cvFileId = extractId(unwrapObject(cvUploadRes.data, ['cv', 'file', 'data']));
      expect(cvFileId.length).toBeGreaterThan(0);

      const applyRes = await client.post(`/api/v1/jobs/${jobId}/apply`, {
        cvFileId,
        coverNote:
          'Experienced Nigerian TypeScript engineer ready to contribute to Lagos FinTech architecture.',
      });
      expect([200, 201]).toContain(applyRes.status);
      const application = unwrapObject(applyRes.data, ['application', 'data']);
      const appId = extractId(application);
      expect(appId.length).toBeGreaterThan(0);

      const listRes = await client.get('/api/v1/candidate/applications');
      expect(listRes.status).toBe(200);
      const apps = unwrapList(listRes.data, ['items', 'applications', 'data']);
      const tracked = apps.find(
        (a) =>
          extractId(a) === appId ||
          a.jobId === jobId ||
          (isRecord(a.job) && extractId(a.job) === jobId),
      );
      expect(tracked).toBeDefined();
      expect(['SUBMITTED', 'APPLIED', 'PENDING']).toContain(
        String(tracked?.status ?? '').toUpperCase(),
      );
    });
  });

  describe('F10: Candidate profiles, CV upload, saved jobs, alerts, applications — Tier 2', () => {
    it('[Tier 2][F10] CV upload rejects disguised .pdf containing EXE (MZ) magic bytes', async () => {
      const { client } = await registerCandidate();
      const res = await client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: createDisguisedFileBuffer('exe'),
        filename: 'trojan-cv.pdf',
        contentType: 'application/pdf',
      });
      expect([400, 415, 422]).toContain(res.status);
      expect(res.ok).toBe(false);
    });

    it('[Tier 2][F10] CV upload rejects disguised .pdf containing PNG magic bytes', async () => {
      const { client } = await registerCandidate();
      const res = await client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: createDisguisedFileBuffer('png'),
        filename: 'photo-cv.pdf',
        contentType: 'application/pdf',
      });
      expect([400, 415, 422]).toContain(res.status);
      expect(res.ok).toBe(false);
    });

    it('[Tier 2][F10] CV upload rejects oversized >5MB PDF payload', async () => {
      const { client } = await registerCandidate();
      const res = await client.postMultipart(
        '/api/v1/candidate/cv',
        'file',
        {
          buffer: createOversizedPdfBuffer(),
          filename: 'oversized-cv.pdf',
          contentType: 'application/pdf',
        },
        undefined,
        undefined,
        25_000,
      );
      expect([400, 413, 422]).toContain(res.status);
      expect(res.ok).toBe(false);
    });

    it('[Tier 2][F10] CV upload accepts exact 5MB (5242880 bytes) boundary PDF', async () => {
      const { client } = await registerCandidate();
      const exactBytes = 5 * 1024 * 1024;
      const exactBuf = createExactBoundaryPdfBuffer(exactBytes);
      expect(exactBuf.length).toBe(exactBytes);

      const uploadRes = await client.postMultipart(
        '/api/v1/candidate/cv',
        'file',
        {
          buffer: exactBuf,
          filename: 'exact-5mb-cv.pdf',
          contentType: 'application/pdf',
        },
        undefined,
        undefined,
        25_000,
      );
      expect([200, 201]).toContain(uploadRes.status);
      const cvId = extractId(unwrapObject(uploadRes.data, ['cv', 'file', 'data']));
      expect(cvId.length).toBeGreaterThan(0);

      const downloaded = await downloadBinaryWithAuth(
        client,
        `/api/v1/candidate/cv/${cvId}`,
        25_000,
      );
      expect(downloaded.status).toBe(200);
      expect(downloaded.buffer.length).toBe(exactBytes);
    });

    it('[Tier 2][F10] Duplicate application by same candidate to same job is rejected with 409', async () => {
      const { client } = await registerCandidate();
      const jobs = await getApprovedSeededJobs(client);
      const jobId = extractId(jobs[0]!);

      const firstRes = await client.post(`/api/v1/jobs/${jobId}/apply`, {
        coverNote: 'First genuine application.',
      });
      expect([200, 201]).toContain(firstRes.status);

      const dupRes = await client.post(`/api/v1/jobs/${jobId}/apply`, {
        coverNote: 'Duplicate application attempt.',
      });
      expect(dupRes.status).toBe(409);

      const listRes = await client.get('/api/v1/candidate/applications');
      expect(listRes.status).toBe(200);
      const apps = unwrapList(listRes.data, ['items', 'applications', 'data']);
      const matching = apps.filter(
        (a) => a.jobId === jobId || (isRecord(a.job) && extractId(a.job) === jobId),
      );
      expect(matching.length).toBe(1);
    });

    it('[Tier 2][F10] Applying to an unapproved or closed job is rejected', async () => {
      const { jobId } = await provisionUnapprovedOrClosedJob();
      const { client } = await registerCandidate();

      const applyRes = await client.post(`/api/v1/jobs/${jobId}/apply`, {
        coverNote: 'Attempting to apply to closed or unapproved job.',
      });
      expect([400, 403, 404, 409, 422]).toContain(applyRes.status);
      expect(applyRes.ok).toBe(false);

      const appsRes = await client.get('/api/v1/candidate/applications');
      expect(appsRes.status).toBe(200);
      const apps = unwrapList(appsRes.data, ['items', 'applications', 'data']);
      expect(
        apps.some(
          (a) => a.jobId === jobId || (isRecord(a.job) && extractId(a.job) === jobId),
        ),
      ).toBe(false);
    });

    it('[Tier 2][F10] Cross-candidate IDOR is blocked on CV download, alert deletion, and applications list', async () => {
      const candA = await registerCandidate();
      const candB = await registerCandidate();

      const cvRes = await candA.client.postMultipart('/api/v1/candidate/cv', 'file', {
        buffer: createValidPdfBuffer('Private Candidate A CV'),
        filename: 'private-a.pdf',
        contentType: 'application/pdf',
      });
      expect([200, 201]).toContain(cvRes.status);
      const cvAId = extractId(unwrapObject(cvRes.data, ['cv', 'file', 'data']));

      const alertRes = await candA.client.post('/api/v1/candidate/alerts', {
        name: `Private FinTech Alert (${uniqueId('idor')})`,
        location: 'Lagos',
        industry: 'Banking, Finance & FinTech',
        minSalaryNgn: 350_000,
        workMode: 'HYBRID',
        keywords: `PrivateAlert-${uniqueId('idor')}`,
      });
      expect([200, 201]).toContain(alertRes.status);
      const alertAId = extractId(unwrapObject(alertRes.data, ['alert', 'data']));

      const jobs = await getApprovedSeededJobs(candA.client);
      const jobId = extractId(jobs[0]!);
      const applyRes = await candA.client.post(`/api/v1/jobs/${jobId}/apply`, {
        cvFileId: cvAId,
        coverNote: 'Candidate A private application.',
      });
      expect([200, 201]).toContain(applyRes.status);
      const appAId = extractId(unwrapObject(applyRes.data, ['application', 'data']));

      // Candidate B attempts IDOR reads/deletes
      const bCvDownload = await downloadBinaryWithAuth(
        candB.client,
        `/api/v1/candidate/cv/${cvAId}`,
      );
      expect([403, 404]).toContain(bCvDownload.status);

      const bDelAlert = await candB.client.delete(
        `/api/v1/candidate/alerts/${alertAId}`,
      );
      expect([403, 404]).toContain(bDelAlert.status);

      const bAppsRes = await candB.client.get('/api/v1/candidate/applications');
      expect(bAppsRes.status).toBe(200);
      const bApps = unwrapList(bAppsRes.data, ['items', 'applications', 'data']);
      expect(bApps.some((a) => extractId(a) === appAId)).toBe(false);

      // Verify Candidate A's alert remains intact
      const aAlertsRes = await candA.client.get('/api/v1/candidate/alerts');
      expect(aAlertsRes.status).toBe(200);
      const aAlerts = unwrapList(aAlertsRes.data, ['items', 'alerts', 'data']);
      expect(aAlerts.some((a) => extractId(a) === alertAId)).toBe(true);
    });
  });
});
