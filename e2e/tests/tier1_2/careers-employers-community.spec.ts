import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import {
  ApiClient,
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import { generateTotp, parseOtpAuthUri, type TotpAlgorithm } from '../../src/helpers/totp';
import {
  CAREER_SERVICES_CATALOG_EXPECTATIONS,
  SME_EMPLOYER_PRESETS,
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
  buildNdpaConsentPayload,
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
  const raw =
    record.id ??
    record.orderId ??
    record.jobId ??
    record.applicationId ??
    record.postId ??
    record.commentId ??
    record.enquiryId ??
    record.requestId;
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

function extractNumericPrice(record: JsonRecord): number {
  for (const key of [
    'priceMinor',
    'amountMinor',
    'priceNgn',
    'price',
    'amount',
    'totalAmount',
    'amountNgn',
    'unitPriceNgn',
  ]) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return NaN;
}

async function fetchCareerServices(client: ApiClient): Promise<JsonRecord[]> {
  const res = await client.get('/api/v1/career-services');
  expect(res.status).toBe(200);
  const services = unwrapList(res.data, ['items', 'services', 'data']);
  expect(services.length).toBeGreaterThan(0);
  return services;
}

function buildValidCareerOrderPayload(
  serviceId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const id = uniqueId('order');
  return {
    serviceId,
    notes: `Target Lagos & Remote FinTech engineering roles (${id})`,
    targetRole: 'Senior Backend Engineer',
    currency: 'NGN',
    ...overrides,
  };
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
      '3+ years building TypeScript REST APIs, PostgreSQL schemas, and production Nigerian enterprise systems.',
    ...restOverrides,
    salaryCurrency: resolvedSalaryCurrency,
  });
}

function matchCatalogueService(
  services: JsonRecord[],
  expectedKey: string,
): JsonRecord | undefined {
  const expected = CAREER_SERVICES_CATALOG_EXPECTATIONS.find(
    (item) => item.key === expectedKey,
  );
  return services.find((svc) => {
    const slug = String(svc.slug ?? svc.key ?? '').toLowerCase();
    const title = String(svc.title ?? svc.name ?? '').toLowerCase();
    if (slug === expectedKey) return true;
    if (expected) {
      return expected.titleKeywords.some((kw) => title.includes(kw.toLowerCase()));
    }
    return title.includes(expectedKey.replace(/-/g, ' '));
  });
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

describe('Career Services, Employers, Talent Network & Community APIs (F11–F13)', () => {
  beforeAll(async () => {
    await createApiClient().waitForHealthy(env.requestTimeoutMs);
  });

  describe('F11: Career Services API — Tier 1', () => {
    it('[Tier 1][F11] GET /api/v1/career-services returns all 6 required services with NGN pricing', async () => {
      const client = createApiClient();
      const services = await fetchCareerServices(client);
      expect(services.length).toBeGreaterThanOrEqual(6);

      for (const expected of CAREER_SERVICES_CATALOG_EXPECTATIONS) {
        const matched = matchCatalogueService(services, expected.key);
        expect(
          matched,
          `Missing career service matching '${expected.key}'`,
        ).toBeDefined();
        expect(extractId(matched!).length).toBeGreaterThan(0);
        const price = extractNumericPrice(matched!);
        expect(Number.isFinite(price)).toBe(true);
        expect(price).toBeGreaterThan(0);
        expect(String(matched!.currency ?? 'NGN').toUpperCase()).toBe('NGN');
      }
    });

    it('[Tier 1][F11] POST /api/v1/career-services/orders creates a career service intake order', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const matched = matchCatalogueService(services, 'ats-friendly-cv') ?? services[0]!;
      expect(matched).toBeDefined();

      const serviceId = extractId(matched!);
      expect(serviceId.length).toBeGreaterThan(0);
      const expectedPrice = extractNumericPrice(matched!);
      expect(Number.isFinite(expectedPrice)).toBe(true);

      const orderRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId),
      );
      expect([200, 201]).toContain(orderRes.status);

      const order = unwrapObject(orderRes.data, ['order', 'data']);
      expect(extractId(order).length).toBeGreaterThan(0);
      expect(order.serviceId).toBe(serviceId);
      expect(['PENDING', 'UNPAID', 'AWAITING_PAYMENT']).toContain(
        String(order.paymentStatus ?? '').toUpperCase(),
      );
      expect(['PENDING', 'INTAKE_RECEIVED', 'QUEUED', 'SUBMITTED']).toContain(
        String(order.deliveryStatus ?? '').toUpperCase(),
      );
      expect(String(order.currency ?? 'NGN').toUpperCase()).toBe('NGN');
      expect(extractNumericPrice(order)).toBe(expectedPrice);
    });

    it('[Tier 1][F11] GET /api/v1/career-services/orders lists orders belonging to the authenticated user', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const serviceId = extractId(services[0]!);
      expect(serviceId.length).toBeGreaterThan(0);

      const createRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId),
      );
      expect([200, 201]).toContain(createRes.status);
      const created = unwrapObject(createRes.data, ['order', 'data']);
      const orderId = extractId(created);
      expect(orderId.length).toBeGreaterThan(0);

      const listRes = await client.get('/api/v1/career-services/orders');
      expect(listRes.status).toBe(200);
      const orders = unwrapList(listRes.data, ['items', 'orders', 'data']);
      const found = orders.find((o) => extractId(o) === orderId);
      expect(found).toBeDefined();
      expect(typeof found?.paymentStatus).toBe('string');
      expect(typeof found?.deliveryStatus).toBe('string');
    });

    it('[Tier 1][F11] GET /api/v1/career-services/orders/:id returns payment status and delivery tracking details', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const serviceId = extractId(services[0]!);
      expect(serviceId.length).toBeGreaterThan(0);

      const payload = buildValidCareerOrderPayload(serviceId, {
        targetRole: 'Lead Platform Engineer',
        notes: 'Lagos remote FinTech focus',
      });

      const createRes = await client.post('/api/v1/career-services/orders', payload);
      expect([200, 201]).toContain(createRes.status);
      const created = unwrapObject(createRes.data, ['order', 'data']);
      const orderId = extractId(created);

      const detailRes = await client.get(`/api/v1/career-services/orders/${orderId}`);
      expect(detailRes.status).toBe(200);
      const detail = unwrapObject(detailRes.data, ['order', 'data']);

      expect(extractId(detail)).toBe(orderId);
      expect(typeof detail.paymentStatus).toBe('string');
      expect(typeof detail.deliveryStatus).toBe('string');
      expect(detail.notes).toBe(payload.notes);
      expect(detail.targetRole).toBe(payload.targetRole);
      expect(extractNumericPrice(detail)).toBeGreaterThan(0);
    });

    it('[Tier 1][F11] Candidate can order multiple distinct services from the 6-item catalogue with accurate per-service NGN pricing', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);

      const svc1 = matchCatalogueService(services, 'linkedin-optimisation') ?? services[0]!;
      const svc2 = matchCatalogueService(services, 'interview-coaching') ?? services[1]!;
      expect(svc1).toBeDefined();
      expect(svc2).toBeDefined();

      const svc1Id = extractId(svc1!);
      const svc2Id = extractId(svc2!);
      expect(svc1Id.length).toBeGreaterThan(0);
      expect(svc2Id.length).toBeGreaterThan(0);

      const res1 = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(svc1Id),
      );
      expect([200, 201]).toContain(res1.status);
      const order1 = unwrapObject(res1.data, ['order', 'data']);
      expect(extractNumericPrice(order1)).toBe(extractNumericPrice(svc1!));

      const res2 = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(svc2Id),
      );
      expect([200, 201]).toContain(res2.status);
      const order2 = unwrapObject(res2.data, ['order', 'data']);
      expect(extractNumericPrice(order2)).toBe(extractNumericPrice(svc2!));

      const id1 = extractId(order1);
      const id2 = extractId(order2);
      expect(id1).not.toBe(id2);

      const listRes = await client.get('/api/v1/career-services/orders');
      expect(listRes.status).toBe(200);
      const orders = unwrapList(listRes.data, ['items', 'orders', 'data']);
      expect(orders.some((o) => extractId(o) === id1)).toBe(true);
      expect(orders.some((o) => extractId(o) === id2)).toBe(true);
    });
  });

  describe('F11: Career Services API — Tier 2', () => {
    it('[Tier 2][F11] POST /api/v1/career-services/orders rejects unknown service UUID and non-UUID serviceId', async () => {
      const { client } = await registerCandidate();

      const unknownUuidRes = await client.post('/api/v1/career-services/orders', {
        serviceId: '00000000-0000-4000-8000-000000000999',
        notes: 'Unknown service UUID test',
        currency: 'NGN',
      });
      expect([400, 404, 422]).toContain(unknownUuidRes.status);
      expect(unknownUuidRes.ok).toBe(false);

      const nonUuidRes = await client.post('/api/v1/career-services/orders', {
        serviceId: 'bogus-career-service-999',
        notes: 'Non-UUID serviceId test',
        currency: 'NGN',
      });
      expect([400, 422]).toContain(nonUuidRes.status);
      expect(nonUuidRes.ok).toBe(false);
    });

    it('[Tier 2][F11] POST /api/v1/career-services/orders rejects invalid currency and malformed cvFileId with valid serviceId', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const target = services[0]!;
      const serviceId = extractId(target);
      const authoritativePrice = extractNumericPrice(target);
      expect(serviceId.length).toBeGreaterThan(0);

      const badCurrencyRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { currency: 'INVALID' }),
      );
      expect([400, 422]).toContain(badCurrencyRes.status);
      expect(badCurrencyRes.ok).toBe(false);

      const badCvRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { cvFileId: 'not-a-uuid' }),
      );
      expect([400, 422]).toContain(badCvRes.status);
      expect(badCvRes.ok).toBe(false);

      const negAmountRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { amountMinor: -100, quantity: 0 }),
      );
      expect(negAmountRes.status).not.toBe(500);
      if (negAmountRes.ok) {
        const order = unwrapObject(negAmountRes.data, ['order', 'data']);
        const storedPrice = extractNumericPrice(order);
        expect(storedPrice).toBe(authoritativePrice);
        expect(storedPrice).toBeGreaterThan(0);
      } else {
        expect([400, 422]).toContain(negAmountRes.status);
      }
    });

    it('[Tier 2][F11] Client-supplied manipulated price is rejected or ignored in favor of server catalogue price', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const target = matchCatalogueService(services, 'ats-friendly-cv') ?? services[0]!;
      expect(target).toBeDefined();

      const serviceId = extractId(target!);
      expect(serviceId.length).toBeGreaterThan(0);

      const authoritativePrice = extractNumericPrice(target!);
      expect(authoritativePrice).toBeGreaterThanOrEqual(1_000);

      // Inspect the actual price property on the catalogue object (priceMinor / amountMinor / legacy fallbacks)
      const priceKey =
        'priceMinor' in target!
          ? 'priceMinor'
          : 'amountMinor' in target!
            ? 'amountMinor'
            : 'priceNgn' in target!
              ? 'priceNgn'
              : 'price' in target!
                ? 'price'
                : 'amount' in target!
                  ? 'amount'
                  : 'priceMinor';

      const tamperPayloads: Array<Record<string, unknown>> = [
        { ...buildValidCareerOrderPayload(serviceId), [priceKey]: 1 },
      ];
      if (priceKey !== 'amountMinor') {
        tamperPayloads.push({
          ...buildValidCareerOrderPayload(serviceId),
          amountMinor: 1,
        });
      }

      for (const payload of tamperPayloads) {
        const res = await client.post('/api/v1/career-services/orders', payload);
        expect(res.status).not.toBe(500);
        if (res.ok) {
          const order = unwrapObject(res.data, ['order', 'data']);
          const storedPrice = extractNumericPrice(order);
          expect(storedPrice).toBe(authoritativePrice);
          expect(storedPrice).not.toBe(1);
          expect(storedPrice).toBeGreaterThanOrEqual(1_000);
        } else {
          expect([400, 422]).toContain(res.status);
        }
      }
    });

    it('[Tier 2][F11] Unauthenticated career service order creation and listing are rejected with 401', async () => {
      const unauth = createApiClient();
      const services = await fetchCareerServices(unauth);
      const serviceId = extractId(services[0]!);

      const createRes = await unauth.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId),
      );
      expect(createRes.status).toBe(401);

      const listRes = await unauth.get('/api/v1/career-services/orders');
      expect(listRes.status).toBe(401);
    });

    it('[Tier 2][F11] Cross-user IDOR on GET /api/v1/career-services/orders/:id is blocked', async () => {
      const userA = await registerCandidate();
      const userB = await registerCandidate();
      const services = await fetchCareerServices(userA.client);
      const serviceId = extractId(services[0]!);

      const createRes = await userA.client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId),
      );
      expect([200, 201]).toContain(createRes.status);
      const orderAId = extractId(unwrapObject(createRes.data, ['order', 'data']));
      expect(orderAId.length).toBeGreaterThan(0);

      const idorRes = await userB.client.get(
        `/api/v1/career-services/orders/${orderAId}`,
      );
      expect([403, 404]).toContain(idorRes.status);

      const listBRes = await userB.client.get('/api/v1/career-services/orders');
      expect(listBRes.status).toBe(200);
      const ordersB = unwrapList(listBRes.data, ['items', 'orders', 'data']);
      expect(ordersB.some((o) => extractId(o) === orderAId)).toBe(false);
    });

    it('[Tier 2][F11] Oversized career service intake notes and targetRole are rejected cleanly without 500', async () => {
      const { client } = await registerCandidate();
      const services = await fetchCareerServices(client);
      const serviceId = extractId(services[0]!);

      const oversizedNotesRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { notes: 'A'.repeat(20_000) }),
      );
      expect([400, 413, 422]).toContain(oversizedNotesRes.status);
      expect(oversizedNotesRes.ok).toBe(false);

      const oversizedRoleRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { targetRole: 'R'.repeat(300) }),
      );
      expect([400, 422]).toContain(oversizedRoleRes.status);
      expect(oversizedRoleRes.ok).toBe(false);

      // Whitespace-only optional notes/targetRole must either be accepted cleanly after trim or rejected 400/422, never 500
      const blankFieldsRes = await client.post(
        '/api/v1/career-services/orders',
        buildValidCareerOrderPayload(serviceId, { notes: '   ', targetRole: ' ' }),
      );
      expect(blankFieldsRes.status).not.toBe(500);
      expect([200, 201, 400, 422]).toContain(blankFieldsRes.status);
    });
  });

  describe('F12: Employers API — Tier 1', () => {
    it('[Tier 1][F12] Employer can retrieve and update company profile (GET and PUT /api/v1/employer/profile)', async () => {
      const { client } = await registerEmployer('sme');

      const initialRes = await client.get('/api/v1/employer/profile');
      expect(initialRes.status).toBe(200);

      const preset = SME_EMPLOYER_PRESETS[0];
      const updatedName = `${preset.companyName} (${uniqueId('emp')})`;
      const updateRes = await client.put('/api/v1/employer/profile', {
        companyName: updatedName,
        industry: 'Banking, Finance & FinTech',
        location: preset.state,
        companySize: 'SME_11_50',
        description: 'Nigerian FinTech SME building instant SME settlements.',
      });
      expect(updateRes.status).toBe(200);

      const followRes = await client.get('/api/v1/employer/profile');
      expect(followRes.status).toBe(200);
      const profile = unwrapObject(followRes.data, ['profile', 'employer', 'data']);
      expect(profile.companyName).toBe(updatedName);
      expect(profile.industry).toBe('Banking, Finance & FinTech');
      expect(profile.location).toBe(preset.state);
      expect(profile.companySize).toBe('SME_11_50');
    });

    it('[Tier 1][F12] Employer can submit KYB and CAC verification details (POST /api/v1/employer/verification)', async () => {
      const emp = await registerEmployer('sme');
      const verifyPayload = {
        cacNumber: 'RC-1842901',
        contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
        contactPhone: String(emp.payload.phone),
        notes: 'CAC verification submission for ZoboPay Microfinance Services Ltd.',
      };

      const verifyRes = await emp.client.post(
        '/api/v1/employer/verification',
        verifyPayload,
      );
      expect([200, 201]).toContain(verifyRes.status);
      const verifyObj = unwrapObject(verifyRes.data, ['verification', 'employer', 'data']);
      const vStatus = String(
        verifyObj.verificationStatus ?? verifyObj.status ?? '',
      ).toUpperCase();
      expect(['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'PENDING_REVIEW']).toContain(
        vStatus,
      );

      const profileRes = await emp.client.get('/api/v1/employer/profile');
      expect(profileRes.status).toBe(200);
      const profile = unwrapObject(profileRes.data, ['profile', 'employer', 'data']);
      expect(String(profile.cacNumber ?? '')).toBe('RC-1842901');
    });

    it('[Tier 1][F12] Employer can create, list, and update job postings (POST, GET, PATCH /api/v1/employer/jobs)', async () => {
      const emp = await registerEmployer('sme');
      const kybRes = await emp.client.post('/api/v1/employer/verification', {
        cacNumber: emp.payload.cacNumber,
        contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
        contactPhone: String(emp.payload.phone),
        notes: 'SME KYB verification for job posting test.',
      });
      expect([200, 201]).toContain(kybRes.status);

      let createRes = await emp.client.post(
        '/api/v1/employer/jobs',
        buildValidJobPosting({ location: 'Abuja (FCT)', workMode: 'HYBRID' }),
      );
      if (createRes.status === 403) {
        const adminClient = await tryOptionalAdminLogin();
        expect(
          adminClient !== null,
          'Employer job creation returned 403 (KYB verification required); set XJOBS_ADMIN_EMAIL/XJOBS_ADMIN_PASSWORD to verify employer',
        ).toBe(true);
        const empProfile = unwrapObject(
          (await emp.client.get('/api/v1/employer/profile')).data,
          ['profile', 'employer', 'data'],
        );
        const employerId = extractId(empProfile) || emp.userId;
        const approveRes = await adminClient!.patch(
          `/api/v1/admin/employers/${employerId}/verify`,
          { decision: 'VERIFIED' },
        );
        expect([200, 204]).toContain(approveRes.status);
        createRes = await emp.client.post(
          '/api/v1/employer/jobs',
          buildValidJobPosting({ location: 'Abuja (FCT)', workMode: 'HYBRID' }),
        );
      }

      expect([200, 201]).toContain(createRes.status);
      const createdJob = unwrapObject(createRes.data, ['job', 'data']);
      const jobId = extractId(createdJob);
      expect(jobId.length).toBeGreaterThan(0);
      expect(String(createdJob.salaryCurrency)).toBe('NGN');

      const listRes = await emp.client.get('/api/v1/employer/jobs');
      expect(listRes.status).toBe(200);
      const listed = unwrapList(listRes.data, ['items', 'jobs', 'data']);
      expect(listed.some((j) => extractId(j) === jobId)).toBe(true);

      const updatedTitle = `Senior Platform Engineer (${uniqueId('upd')})`;
      const patchRes = await emp.client.patch(`/api/v1/employer/jobs/${jobId}`, {
        title: updatedTitle,
        salaryMax: 950_000,
      });
      expect(patchRes.status).toBe(200);

      const followList = await emp.client.get('/api/v1/employer/jobs');
      expect(followList.status).toBe(200);
      const updatedJob = unwrapList(followList.data, ['items', 'jobs', 'data']).find(
        (j) => extractId(j) === jobId,
      );
      expect(updatedJob?.title).toBe(updatedTitle);
      expect(updatedJob?.salaryMax).toBe(950_000);
    });

    it('[Tier 1][F12] Employer can view job applications and shortlist an applicant', async () => {
      let empClient: ApiClient;
      let empUserId = '';
      let jobId = '';

      const emp = await registerEmployer('sme');
      empClient = emp.client;
      empUserId = emp.userId;

      const kybRes = await empClient.post('/api/v1/employer/verification', {
        cacNumber: emp.payload.cacNumber,
        contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
        contactPhone: String(emp.payload.phone),
        notes: 'SME KYB verification for applicant shortlisting test.',
      });
      expect([200, 201]).toContain(kybRes.status);

      const adminClient = await tryOptionalAdminLogin();
      const empProfile = unwrapObject(
        (await empClient.get('/api/v1/employer/profile')).data,
        ['profile', 'employer', 'data'],
      );
      const employerId = extractId(empProfile) || empUserId;

      let jobRes = await empClient.post('/api/v1/employer/jobs', buildValidJobPosting());
      if (jobRes.status === 403 && adminClient) {
        const verifyRes = await adminClient.patch(
          `/api/v1/admin/employers/${employerId}/verify`,
          { decision: 'VERIFIED' },
        );
        expect([200, 204]).toContain(verifyRes.status);
        jobRes = await empClient.post('/api/v1/employer/jobs', buildValidJobPosting());
      }

      if (!jobRes.ok && process.env.XJOBS_SEED_EMPLOYER_EMAIL && process.env.XJOBS_SEED_EMPLOYER_PASSWORD) {
        const seedClient = createApiClient();
        const seedLogin = await seedClient.post('/api/v1/auth/login', {
          email: process.env.XJOBS_SEED_EMPLOYER_EMAIL,
          password: process.env.XJOBS_SEED_EMPLOYER_PASSWORD,
        });
        if (seedLogin.ok) {
          const tok = extractToken(seedLogin.data);
          if (tok) seedClient.setToken(tok);
          empClient = seedClient;
          jobRes = await empClient.post('/api/v1/employer/jobs', buildValidJobPosting());
        }
      }

      expect([200, 201]).toContain(jobRes.status);
      jobId = extractId(unwrapObject(jobRes.data, ['job', 'data']));
      expect(jobId.length).toBeGreaterThan(0);

      const cand = await registerCandidate();
      let applyRes = await cand.client.post(`/api/v1/jobs/${jobId}/apply`, {
        coverNote: 'Applying for shortlisting workflow verification.',
      });

      if (!applyRes.ok && adminClient) {
        await adminClient.patch(`/api/v1/admin/employers/${employerId}/verify`, {
          decision: 'VERIFIED',
        });
        await adminClient.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
          decision: 'APPROVED',
        });
        applyRes = await cand.client.post(`/api/v1/jobs/${jobId}/apply`, {
          coverNote: 'Applying for shortlisting workflow verification.',
        });
      }

      expect(
        applyRes.ok,
        `Candidate apply failed with HTTP ${applyRes.status}; if job requires admin approval before apply, set XJOBS_ADMIN_EMAIL/XJOBS_ADMIN_PASSWORD (and XJOBS_ADMIN_TOTP_SECRET if MFA enabled) or XJOBS_SEED_EMPLOYER_*`,
      ).toBe(true);

      const appId = extractId(unwrapObject(applyRes.data, ['application', 'data']));
      expect(appId.length).toBeGreaterThan(0);

      const appsRes = await empClient.get(`/api/v1/employer/jobs/${jobId}/applications`);
      expect(appsRes.status).toBe(200);
      const apps = unwrapList(appsRes.data, ['items', 'applications', 'data']);
      expect(apps.some((a) => extractId(a) === appId)).toBe(true);

      const shortlistRes = await empClient.patch(
        `/api/v1/employer/applications/${appId}`,
        { status: 'SHORTLISTED' },
      );
      expect(shortlistRes.status).toBe(200);
      const updated = unwrapObject(shortlistRes.data, ['application', 'data']);
      expect(String(updated.status ?? '').toUpperCase()).toBe('SHORTLISTED');

      const recheckRes = await empClient.get(`/api/v1/employer/jobs/${jobId}/applications`);
      expect(recheckRes.status).toBe(200);
      const rechecked = unwrapList(recheckRes.data, ['items', 'applications', 'data']).find(
        (a) => extractId(a) === appId,
      );
      expect(String(rechecked?.status ?? '').toUpperCase()).toBe('SHORTLISTED');
    });

    it('[Tier 1][F12] Enterprise employer can submit bulk and project-based recruitment request', async () => {
      const emp = await registerEmployer('enterprise');
      const res = await emp.client.post('/api/v1/employer/bulk-recruitment', {
        mode: 'PROJECT',
        rolesCount: 25,
        targetIndustries: ['Oil, Gas & Energy'],
        locations: ['Rivers'],
        timeline: 'Q1 2027 (3 months)',
        budgetRange: 'NGN 15,000,000',
        brief: 'Turnkey project hiring for Port Harcourt energy expansion cohort.',
      });
      expect([200, 201]).toContain(res.status);
      const reqObj = unwrapObject(res.data, ['request', 'bulkRequest', 'data']);
      expect(extractId(reqObj).length).toBeGreaterThan(0);
      const actualRolesCount =
        reqObj.participantCount ??
        (isRecord(reqObj.metadata) ? reqObj.metadata.rolesCount : undefined) ??
        reqObj.rolesCount ??
        reqObj.headcount;
      expect(actualRolesCount).toBe(25);
      expect(typeof reqObj.status).toBe('string');
    });

    it('[Tier 1][F12] Employer can view billing and subscription overview (GET /api/v1/employer/billing)', async () => {
      const emp = await registerEmployer('sme');
      const res = await emp.client.get('/api/v1/employer/billing');
      expect(res.status).toBe(200);

      const billing = unwrapObject(res.data, ['billing', 'subscription', 'data']);
      expect(isRecord(billing)).toBe(true);
      const hasPlanOrTier =
        typeof billing.plan === 'string' ||
        typeof billing.tier === 'string' ||
        isRecord(billing.subscription) ||
        typeof billing.subscriptionTier === 'string';
      expect(hasPlanOrTier).toBe(true);
      if (typeof billing.currency === 'string') {
        expect(billing.currency.toUpperCase()).toBe('NGN');
      }
      const listField = billing.invoices ?? billing.transactions ?? billing.payments;
      if (listField !== undefined) {
        expect(Array.isArray(listField)).toBe(true);
      }
    });
  });

  describe('F12: Employers API — Tier 2', () => {
    it('[Tier 2][F12] Candidate role is denied access to employer endpoints with 403', async () => {
      const { client } = await registerCandidate();

      const profileRes = await client.get('/api/v1/employer/profile');
      expect(profileRes.status).toBe(403);

      const postJobRes = await client.post('/api/v1/employer/jobs', buildValidJobPosting());
      expect(postJobRes.status).toBe(403);

      const bulkRes = await client.post('/api/v1/employer/bulk-recruitment', {
        mode: 'BULK',
        rolesCount: 10,
        targetIndustries: ['Banking, Finance & FinTech'],
        locations: ['Lagos'],
        timeline: 'Q1 2027',
        brief: 'Unauthorized candidate bulk recruitment request test.',
      });
      expect(bulkRes.status).toBe(403);

      const billingRes = await client.get('/api/v1/employer/billing');
      expect(billingRes.status).toBe(403);
    });

    it('[Tier 2][F12] Unverified employer job posting is either blocked or held non-public until approval', async () => {
      const emp = await registerEmployer('sme');
      const uniqueTitle = `Unverified-${uniqueId('job')}`;
      const postRes = await emp.client.post(
        '/api/v1/employer/jobs',
        buildValidJobPosting({ title: uniqueTitle }),
      );

      expect(postRes.status).not.toBe(500);
      if (postRes.ok) {
        const job = unwrapObject(postRes.data, ['job', 'data']);
        const status = String(job.status ?? '').toUpperCase();
        expect(['APPROVED', 'PUBLISHED']).not.toContain(status);

        const publicSearch = await createApiClient().get('/api/v1/jobs', {
          query: { q: uniqueTitle },
        });
        expect(publicSearch.status).toBe(200);
        const publicJobs = unwrapList(publicSearch.data, ['items', 'jobs', 'results', 'data']);
        expect(publicJobs.some((j) => j.title === uniqueTitle)).toBe(false);
      } else {
        expect([400, 403, 422]).toContain(postRes.status);
      }
    });

    it('[Tier 2][F12] Invalid status transitions on employer job and application are rejected', async () => {
      const emp = await registerEmployer('sme');
      await emp.client.post('/api/v1/employer/verification', {
        cacNumber: emp.payload.cacNumber,
        contactPersonName: String(emp.payload.fullName || 'Funke Adewale'),
        contactPhone: String(emp.payload.phone),
        notes: 'SME KYB verification for invalid status transition test.',
      });

      let jobRes = await emp.client.post('/api/v1/employer/jobs', buildValidJobPosting());
      if (jobRes.status === 403) {
        const adminClient = await tryOptionalAdminLogin();
        if (adminClient) {
          const empProfile = unwrapObject(
            (await emp.client.get('/api/v1/employer/profile')).data,
            ['profile', 'employer', 'data'],
          );
          const employerId = extractId(empProfile) || emp.userId;
          const verifyRes = await adminClient.patch(
            `/api/v1/admin/employers/${employerId}/verify`,
            { decision: 'VERIFIED' },
          );
          expect([200, 204]).toContain(verifyRes.status);
          jobRes = await emp.client.post('/api/v1/employer/jobs', buildValidJobPosting());
        }
      }

      if (jobRes.ok) {
        const job = unwrapObject(jobRes.data, ['job', 'data']);
        const jobId = extractId(job);

        const bogusJobRes = await emp.client.patch(`/api/v1/employer/jobs/${jobId}`, {
          status: 'NON_EXISTENT_JOB_STATUS',
        });
        expect([400, 422]).toContain(bogusJobRes.status);

        if (String(job.status ?? '').toUpperCase() !== 'APPROVED') {
          const selfApproveRes = await emp.client.patch(
            `/api/v1/employer/jobs/${jobId}`,
            { status: 'APPROVED' },
          );
          expect([400, 403, 422]).toContain(selfApproveRes.status);
        }
      } else {
        expect([400, 403, 422]).toContain(jobRes.status);
      }

      const bogusAppRes = await emp.client.patch(
        '/api/v1/employer/applications/00000000-0000-4000-8000-000000000999',
        { status: 'BOGUS_APP_STAGE' },
      );
      expect([400, 404, 422]).toContain(bogusAppRes.status);
      expect(bogusAppRes.ok).toBe(false);
    });

    it('[Tier 2][F12] Cross-employer IDOR is blocked on job updates and applicant inspection', async () => {
      const empA = await registerEmployer('sme');
      const empB = await registerEmployer('sme');

      let jobARes = await empA.client.post('/api/v1/employer/jobs', buildValidJobPosting());
      if (jobARes.status === 403) {
        const adminClient = await tryOptionalAdminLogin();
        expect(
          adminClient !== null,
          'Employer job creation returned 403; provide XJOBS_ADMIN_EMAIL/XJOBS_ADMIN_PASSWORD to test cross-employer IDOR',
        ).toBe(true);
        const profile = unwrapObject(
          (await empA.client.get('/api/v1/employer/profile')).data,
          ['profile', 'employer', 'data'],
        );
        const verifyRes = await adminClient!.patch(
          `/api/v1/admin/employers/${extractId(profile) || empA.userId}/verify`,
          { decision: 'VERIFIED' },
        );
        expect([200, 204]).toContain(verifyRes.status);
        jobARes = await empA.client.post('/api/v1/employer/jobs', buildValidJobPosting());
      }
      expect([200, 201]).toContain(jobARes.status);
      const jobAId = extractId(unwrapObject(jobARes.data, ['job', 'data']));

      const bPatch = await empB.client.patch(`/api/v1/employer/jobs/${jobAId}`, {
        title: 'Hijacked Job Title',
      });
      expect([403, 404]).toContain(bPatch.status);

      const bApps = await empB.client.get(
        `/api/v1/employer/jobs/${jobAId}/applications`,
      );
      expect([403, 404]).toContain(bApps.status);
    });

    it('[Tier 2][F12] Bulk recruitment rejects invalid headcount (<= 0)', async () => {
      const emp = await registerEmployer('enterprise');

      for (const badCount of [0, -10]) {
        const res = await emp.client.post('/api/v1/employer/bulk-recruitment', {
          mode: 'PROJECT',
          rolesCount: badCount,
          targetIndustries: ['Oil, Gas & Energy'],
          locations: ['Rivers'],
          timeline: 'Q1 2027 (3 months)',
          brief: 'Invalid rolesCount boundary test for bulk recruitment.',
        });
        expect([400, 422]).toContain(res.status);
        expect(res.ok).toBe(false);
      }
    });

    it('[Tier 2][F12] Employer verification rejects empty CAC number and missing required KYB fields', async () => {
      const emp = await registerEmployer('sme');
      const res = await emp.client.post('/api/v1/employer/verification', {
        cacNumber: '',
        contactPersonName: '',
        contactPhone: '',
      });
      expect([400, 422]).toContain(res.status);
      expect(res.ok).toBe(false);
    });
  });

  describe('F13: Talent Network & Community API — Tier 1', () => {
    it('[Tier 1][F13] Candidate can opt in and update Talent Network profile (PUT /api/v1/talent-network/profile)', async () => {
      const { client } = await registerCandidate({
        consents: buildNdpaConsentPayload({ talentNetwork: true }),
      });

      const headline = `Lagos Cloud Architect (${uniqueId('tn')})`;
      const res = await client.put('/api/v1/talent-network/profile', {
        headline,
        bio: 'Senior cloud systems and TypeScript architect based in Lagos.',
        skills: ['AWS', 'TypeScript', 'PostgreSQL'],
        industry: 'Technology & Software',
        location: 'Lagos',
        experienceLevel: 'SENIOR',
        availability: 'IMMEDIATE',
        isVisible: true,
      });
      expect([200, 201]).toContain(res.status);

      const profile = unwrapObject(res.data, ['profile', 'talentProfile', 'data']);
      expect(profile.headline).toBe(headline);
      expect(profile.industry).toBe('Technology & Software');
      expect(profile.experienceLevel).toBe('SENIOR');
      expect(profile.isVisible ?? profile.optedIn).toBe(true);
    });

    it('[Tier 1][F13] GET /api/v1/talent-network lists and searches opted-in talent profiles', async () => {
      const { client } = await registerCandidate({
        consents: buildNdpaConsentPayload({ talentNetwork: true }),
      });
      const token = uniqueId('cloudarch');
      const headline = `Lagos Principal Engineer ${token}`;

      const putRes = await client.put('/api/v1/talent-network/profile', {
        headline,
        bio: 'Principal distributed systems and Kubernetes engineer.',
        skills: ['Kubernetes', 'TypeScript'],
        industry: 'Technology & Software',
        location: 'Lagos',
        experienceLevel: 'SENIOR',
        availability: 'IMMEDIATE',
        isVisible: true,
      });
      expect([200, 201]).toContain(putRes.status);

      const searchRes = await createApiClient().get('/api/v1/talent-network', {
        query: { q: token },
      });
      expect(searchRes.status).toBe(200);
      const profiles = unwrapList(searchRes.data, ['items', 'profiles', 'data']);
      expect(profiles.length).toBeGreaterThanOrEqual(1);
      expect(profiles.some((p) => String(p.headline ?? '').includes(token))).toBe(true);

      const locRes = await createApiClient().get('/api/v1/talent-network', {
        query: { location: 'Lagos' },
      });
      expect(locRes.status).toBe(200);
      const locProfiles = unwrapList(locRes.data, ['items', 'profiles', 'data']);
      for (const p of locProfiles) {
        expect(String(p.location ?? '').toLowerCase()).toContain('lagos');
      }
    });

    it('[Tier 1][F13] Authenticated user can create an Xjobs community post (POST /api/v1/community/posts)', async () => {
      const { client } = await registerCandidate();
      const postTitle = `Navigating Nigerian FinTech Interviews (${uniqueId('post')})`;

      const res = await client.post('/api/v1/community/posts', {
        title: postTitle,
        body: 'Practical tips for Lagos & remote engineering roles on Xjobs.',
        category: 'CAREER_ADVICE',
      });
      expect([200, 201]).toContain(res.status);
      const post = unwrapObject(res.data, ['post', 'data']);
      expect(extractId(post).length).toBeGreaterThan(0);
      expect(post.title).toBe(postTitle);
    });

    it('[Tier 1][F13] GET /api/v1/community/posts lists published community discussions', async () => {
      const { client } = await registerCandidate();
      const postTitle = `Lagos Product Engineering Roundtable (${uniqueId('disc')})`;

      const createRes = await client.post('/api/v1/community/posts', {
        title: postTitle,
        body: 'Sharing salary transparency benchmarks across Nigerian tech startups.',
        category: 'CAREER_ADVICE',
      });
      expect([200, 201]).toContain(createRes.status);
      const postId = extractId(unwrapObject(createRes.data, ['post', 'data']));

      const listRes = await createApiClient().get('/api/v1/community/posts');
      expect(listRes.status).toBe(200);
      const posts = unwrapList(listRes.data, ['items', 'posts', 'data']);
      const found = posts.find((p) => extractId(p) === postId);
      expect(found).toBeDefined();
      expect(found?.title).toBe(postTitle);
    });

    it('[Tier 1][F13] Authenticated user can comment on a community post (POST /api/v1/community/posts/:id/comments)', async () => {
      const author = await registerCandidate();
      const commenter = await registerCandidate();

      const createRes = await author.client.post('/api/v1/community/posts', {
        title: `Nigerian Tech Salary Thread (${uniqueId('cmtpost')})`,
        body: 'Let us discuss 2026 NGN compensation bands for mid-level engineers.',
        category: 'CAREER_ADVICE',
      });
      expect([200, 201]).toContain(createRes.status);
      const postId = extractId(unwrapObject(createRes.data, ['post', 'data']));

      const commentRes = await commenter.client.post(
        `/api/v1/community/posts/${postId}/comments`,
        {
          body: 'Great breakdown of Nigerian engineering salary expectations!',
        },
      );
      expect([200, 201]).toContain(commentRes.status);
      const comment = unwrapObject(commentRes.data, ['comment', 'data']);
      expect(extractId(comment).length).toBeGreaterThan(0);

      const listRes = await createApiClient().get('/api/v1/community/posts');
      expect(listRes.status).toBe(200);
      const posts = unwrapList(listRes.data, ['items', 'posts', 'data']);
      const targetPost = posts.find((p) => extractId(p) === postId);
      expect(targetPost).toBeDefined();

      const rawCommentCount = targetPost?.commentsCount ?? targetPost?.commentCount;
      const hasNumericCount = typeof rawCommentCount === 'number';
      const hasCommentsArray = Array.isArray(targetPost?.comments);
      expect(
        hasNumericCount || hasCommentsArray,
        'Expected community post to include commentsCount (or commentCount) or comments array after adding a comment',
      ).toBe(true);
      if (hasNumericCount) {
        expect(rawCommentCount as number).toBeGreaterThanOrEqual(1);
      }
      if (hasCommentsArray) {
        expect((targetPost!.comments as unknown[]).length).toBeGreaterThanOrEqual(1);
      }
    });

    it('[Tier 1][F13] Public user can submit a Contact Us enquiry (POST /api/v1/enquiries/contact)', async () => {
      const client = createApiClient();
      const res = await client.post('/api/v1/enquiries/contact', {
        fullName: 'Kunle Adebayo',
        email: uniqueEmail('contact'),
        phone: uniquePhone(),
        subject: 'Enterprise Recruitment Enquiry',
        message: 'Interested in BVODAC Xjobs enterprise hiring packages in Lagos.',
      });
      expect([200, 201]).toContain(res.status);
      const enquiry = unwrapObject(res.data, ['enquiry', 'data']);
      expect(extractId(enquiry).length).toBeGreaterThan(0);
    });
  });

  describe('F13: Talent Network & Community API — Tier 2', () => {
    it('[Tier 2][F13] Non-opted-in candidate is excluded from GET /api/v1/talent-network directory', async () => {
      const secretToken = uniqueId('nonoptin');
      const cand = await registerCandidate({
        fullName: `Hidden Candidate ${secretToken}`,
        consents: buildNdpaConsentPayload({ talentNetwork: false }),
      });

      const res = await createApiClient().get('/api/v1/talent-network', {
        query: { q: secretToken },
      });
      expect(res.status).toBe(200);
      const profiles = unwrapList(res.data, ['items', 'profiles', 'data']);
      expect(
        profiles.some(
          (p) =>
            p.userId === cand.userId ||
            String(p.fullName ?? '').includes(secretToken) ||
            String(p.headline ?? '').includes(secretToken),
        ),
      ).toBe(false);
    });

    it('[Tier 2][F13] Unauthenticated talent profile update, post creation, and comment creation return 401', async () => {
      const unauth = createApiClient();

      const talentRes = await unauth.put('/api/v1/talent-network/profile', {
        headline: 'Unauthenticated Talent',
        skills: ['TypeScript'],
        industry: 'Technology & Software',
        location: 'Lagos',
        experienceLevel: 'MID',
        availability: 'OPEN',
        isVisible: true,
      });
      expect(talentRes.status).toBe(401);

      const postRes = await unauth.post('/api/v1/community/posts', {
        title: 'Unauthenticated Post',
        body: 'Should fail with 401 before persisting.',
        category: 'CAREER_ADVICE',
      });
      expect(postRes.status).toBe(401);

      const commentRes = await unauth.post(
        '/api/v1/community/posts/00000000-0000-4000-8000-000000000999/comments',
        { body: 'Should fail with 401.' },
      );
      expect(commentRes.status).toBe(401);
    });

    it('[Tier 2][F13] Empty or oversized community post and comment bodies are rejected', async () => {
      const { client } = await registerCandidate();

      const emptyPost = await client.post('/api/v1/community/posts', {
        title: '   ',
        body: '',
        category: 'CAREER_ADVICE',
      });
      expect([400, 422]).toContain(emptyPost.status);
      expect(emptyPost.ok).toBe(false);

      const oversizedPost = await client.post('/api/v1/community/posts', {
        title: 'Valid Community Post Title',
        body: 'X'.repeat(25_000),
        category: 'CAREER_ADVICE',
      });
      expect([400, 413, 422]).toContain(oversizedPost.status);
      expect(oversizedPost.ok).toBe(false);

      const validPost = await client.post('/api/v1/community/posts', {
        title: `Valid Post (${uniqueId('p')})`,
        body: 'Valid discussion body for comment validation test.',
        category: 'CAREER_ADVICE',
      });
      expect([200, 201]).toContain(validPost.status);
      const postId = extractId(unwrapObject(validPost.data, ['post', 'data']));

      const emptyComment = await client.post(
        `/api/v1/community/posts/${postId}/comments`,
        { body: '   ' },
      );
      expect([400, 422]).toContain(emptyComment.status);
      expect(emptyComment.ok).toBe(false);
    });

    it('[Tier 2][F13] Commenting on a non-existent community post returns 404', async () => {
      const { client } = await registerCandidate();
      const res = await client.post(
        '/api/v1/community/posts/00000000-0000-4000-8000-000000000999/comments',
        { body: 'Comment on missing post' },
      );
      expect([400, 404]).toContain(res.status);
      expect(res.ok).toBe(false);
    });

    it('[Tier 2][F13] Invalid contact enquiry email and empty message are rejected with 400', async () => {
      const client = createApiClient();

      const badEmail = await client.post('/api/v1/enquiries/contact', {
        fullName: 'Test User',
        email: 'invalid-email-format',
        subject: 'Hello',
        message: 'Valid enquiry message.',
      });
      expect([400, 422]).toContain(badEmail.status);
      expect(badEmail.ok).toBe(false);

      const emptyMsg = await client.post('/api/v1/enquiries/contact', {
        fullName: 'Test User',
        email: uniqueEmail('contact-err'),
        subject: 'Hello',
        message: '',
      });
      expect([400, 422]).toContain(emptyMsg.status);
      expect(emptyMsg.ok).toBe(false);
    });
  });
});
