import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import {
  ApiClient,
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import { buildSandboxWebhook } from '../../src/helpers/webhooks';
import {
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
} from '../../src/fixtures/nigerian-data';

type PrivilegedRole =
  | 'SUPER_ADMIN'
  | 'FINANCE_ADMIN'
  | 'DEVELOPER_OPS'
  | 'MODERATOR'
  | 'SUPPORT';

type JsonRecord = Record<string, unknown>;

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

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractList(data: unknown, keys: string[]): JsonRecord[] {
  if (Array.isArray(data)) {
    return data.filter(isRecord);
  }
  if (isRecord(data)) {
    for (const key of keys) {
      const candidate = data[key];
      if (Array.isArray(candidate)) {
        return candidate.filter(isRecord);
      }
    }
  }
  return [];
}

function unwrapObject(data: unknown, keys: string[]): JsonRecord {
  if (!isRecord(data)) {
    throw new Error(`Expected JSON object, got ${typeof data}`);
  }
  for (const key of keys) {
    const nested = data[key];
    if (isRecord(nested)) {
      return nested;
    }
  }
  return data;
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
      const regRes = await regClient.post<{
        user?: { id: string };
      }>('/api/v1/auth/register', regPayload);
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
    accessToken?: string;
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
        `MFA is already enrolled for ${role} (${email}) and setup returned ${setupRes.status}. Provide XJOBS_${role}_TOTP_SECRET.`,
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
    user?: { id: string; role: string };
  }>('/api/v1/auth/mfa/verify', {
    code,
    mfaChallengeToken: challengeToken,
  });

  expect(verifyRes.status, `MFA verify failed for ${role}`).toBe(200);
  expect(verifyRes.data.verified).toBe(true);
  expect(typeof verifyRes.data.accessToken).toBe('string');

  client.setToken(verifyRes.data.accessToken!);
  const meRes = await client.get<{
    user: { id: string; role: string };
    mfaVerified: boolean;
  }>('/api/v1/auth/me');
  expect(meRes.status).toBe(200);
  expect(meRes.data.user.role).toBe(role);
  expect(meRes.data.mfaVerified).toBe(true);

  return client;
}

async function registerCandidateClient(
  overrides: Record<string, unknown> = {},
): Promise<{
  client: ApiClient;
  userId: string;
  email: string;
  password: string;
}> {
  const client = createApiClient();
  const payload = buildCandidateRegistration(overrides);
  const res = await client.post<{
    accessToken: string;
    user: { id: string; email: string; role: string };
  }>('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(res.status);
  client.setToken(res.data.accessToken);
  return {
    client,
    userId: res.data.user.id,
    email: payload.email,
    password: payload.password,
  };
}

async function registerEmployerClient(
  tier: 'sme' | 'enterprise' = 'sme',
): Promise<{
  client: ApiClient;
  userId: string;
  email: string;
  companyName: string;
}> {
  const client = createApiClient();
  const payload = buildEmployerRegistration(tier);
  const res = await client.post<{
    accessToken: string;
    user: { id: string; email: string; role: string };
  }>('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(res.status);
  client.setToken(res.data.accessToken);
  return {
    client,
    userId: res.data.user.id,
    email: payload.email,
    companyName: payload.companyName,
  };
}

describe('F15: Admin Console API & Owner Analytics', () => {
  // =========================================================================
  // Tier 1 — Positive Functional Paths (6 tests)
  // =========================================================================

  it('[Tier 1][F15] MFA-verified SUPER_ADMIN approves pending SME employer KYB verification and moderates pending job posting to live search', async () => {
    const employer = await registerEmployerClient('sme');
    const kybRes = await employer.client.post('/api/v1/employer/verification', {
      cacNumber: `RC-${Math.floor(1000000 + Math.random() * 8999999)}`,
      tinNumber: 'TIN-1842901-0001',
      registrationDocRef: `cac-cert-${uniqueId('kyb')}.pdf`,
      contactPersonName: 'Chidi Eze',
      contactPhone: uniquePhone(),
      notes: 'SME KYB verification packet for admin review.',
    });
    expect([200, 201]).toContain(kybRes.status);
    const employerProfile = unwrapObject(kybRes.data, ['employer', 'profile', 'data']);
    const employerId = String(employerProfile['id']);
    expect(employerId.length).toBeGreaterThan(0);

    const admin = await loginPrivilegedRole('SUPER_ADMIN');
    const pendingEmpRes = await admin.get('/api/v1/admin/employers/pending');
    expect(pendingEmpRes.status).toBe(200);
    const pendingEmployers = extractList(pendingEmpRes.data, [
      'employers',
      'items',
      'data',
    ]);
    expect(pendingEmployers.some((e) => e['id'] === employerId)).toBe(true);

    const verifyRes = await admin.patch(
      `/api/v1/admin/employers/${employerId}/verify`,
      {
        decision: 'VERIFIED',
        notes: 'CAC and TIN confirmed by BVODAC governance team.',
      },
    );
    expect(verifyRes.status).toBe(200);
    const verifiedEmployer = unwrapObject(verifyRes.data, ['employer', 'data']);
    expect(verifiedEmployer['verificationStatus']).toBe('VERIFIED');

    const jobPayload = buildJobPosting({
      requirements:
        '3+ years building TypeScript REST APIs, PostgreSQL schemas, and cloud-ready backends.',
    });
    const postJobRes = await employer.client.post('/api/v1/employer/jobs', jobPayload);
    expect([200, 201]).toContain(postJobRes.status);
    const createdJob = unwrapObject(postJobRes.data, ['job', 'data']);
    const jobId = String(createdJob['id']);
    expect(jobId.length).toBeGreaterThan(0);

    const pendingJobsRes = await admin.get('/api/v1/admin/jobs/pending');
    expect(pendingJobsRes.status).toBe(200);
    const pendingJobs = extractList(pendingJobsRes.data, ['jobs', 'items', 'data']);
    expect(pendingJobs.some((j) => j['id'] === jobId)).toBe(true);

    const moderateRes = await admin.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
      decision: 'APPROVED',
      reason: 'Verified employer and valid Nigerian NGN compensation range.',
    });
    expect(moderateRes.status).toBe(200);
    const moderatedJob = unwrapObject(moderateRes.data, ['job', 'data']);
    expect(moderatedJob['status']).toBe('APPROVED');

    const publicClient = createApiClient();
    const liveJobRes = await publicClient.get(`/api/v1/jobs/${jobId}`);
    expect(liveJobRes.status).toBe(200);
    const liveJob = unwrapObject(liveJobRes.data, ['job', 'data']);
    expect(liveJob['id']).toBe(jobId);
    expect(liveJob['status']).toBe('APPROVED');
  });

  it('[Tier 1][F15] Admin updates career service order delivery status and moderates community post visibility', async () => {
    const candidate = await registerCandidateClient();

    const catalogRes = await candidate.client.get('/api/v1/career-services');
    expect(catalogRes.status).toBe(200);
    const services = extractList(catalogRes.data, ['services', 'items', 'data']);
    expect(services.length).toBeGreaterThan(0);
    const activeService =
      services.find((s) => s['isActive'] !== false) ?? services[0]!;

    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(activeService['id']),
      targetRole: 'Senior Backend Engineer',
      notes: 'Optimize CV for Nigerian FinTech ATS systems.',
    });
    expect([200, 201]).toContain(orderRes.status);
    const createdOrder = unwrapObject(orderRes.data, ['order', 'data']);
    const orderId = String(createdOrder['id']);
    expect(orderId.length).toBeGreaterThan(0);

    const postTag = uniqueId('comm-post');
    const postRes = await candidate.client.post('/api/v1/community/posts', {
      title: `Lagos Tech Compensation Trends (${postTag})`,
      body: `Detailed community discussion on engineering salary benchmarks (${postTag}).`,
      category: 'CAREER_ADVICE',
    });
    expect([200, 201]).toContain(postRes.status);
    const createdPost = unwrapObject(postRes.data, ['post', 'data']);
    const postId = String(createdPost['id']);
    expect(postId.length).toBeGreaterThan(0);

    const support = await loginPrivilegedRole('SUPPORT');
    const ordersListRes = await support.get('/api/v1/admin/career-orders');
    expect(ordersListRes.status).toBe(200);
    const orders = extractList(ordersListRes.data, ['orders', 'items', 'data']);
    expect(orders.some((o) => o['id'] === orderId)).toBe(true);

    const updateOrderRes = await support.patch(
      `/api/v1/admin/career-orders/${orderId}`,
      {
        deliveryStatus: 'DELIVERED',
        deliveryNotes: 'ATS-optimized CV package reviewed and delivered.',
        deliverableUrl: 'https://files.xjobs.bvodac.com/deliverables/sample-cv.pdf',
      },
    );
    expect(updateOrderRes.status).toBe(200);
    const updatedOrder = unwrapObject(updateOrderRes.data, ['order', 'data']);
    expect(updatedOrder['deliveryStatus']).toBe('DELIVERED');

    const moderator = await loginPrivilegedRole('MODERATOR');
    const modPostRes = await moderator.patch(
      `/api/v1/admin/community/posts/${postId}`,
      {
        status: 'HIDDEN',
        moderationReason: 'Hidden during admin moderation verification test.',
      },
    );
    expect(modPostRes.status).toBe(200);
    const moderatedPost = unwrapObject(modPostRes.data, ['post', 'data']);
    expect(moderatedPost['status']).toBe('HIDDEN');

    const publicFeedRes = await createApiClient().get('/api/v1/community/posts');
    expect(publicFeedRes.status).toBe(200);
    const visiblePosts = extractList(publicFeedRes.data, ['posts', 'items', 'data']);
    expect(visiblePosts.some((p) => p['id'] === postId)).toBe(false);
  });

  it('[Tier 1][F15] Admin lists users, suspends and reactivates an account, and triages enquiries', async () => {
    const candidate = await registerCandidateClient();

    const enqSubject = `Enterprise Onboarding Enquiry ${uniqueId('enq')}`;
    const contactRes = await createApiClient().post('/api/v1/enquiries/contact', {
      fullName: 'Babatunde Lawal',
      email: uniqueEmail('contact-triage'),
      phone: uniquePhone(),
      company: 'Mainland Industrial Group',
      subject: enqSubject,
      message: 'Requesting Xjobs enterprise hiring SLA and bulk onboarding details.',
    });
    expect([200, 201]).toContain(contactRes.status);
    const createdEnquiry = unwrapObject(contactRes.data, ['enquiry', 'data']);
    const enquiryId = String(createdEnquiry['id']);
    expect(enquiryId.length).toBeGreaterThan(0);

    const admin = await loginPrivilegedRole('SUPER_ADMIN');

    const usersRes = await admin.get('/api/v1/admin/users', {
      query: { q: candidate.email },
    });
    expect(usersRes.status).toBe(200);
    const users = extractList(usersRes.data, ['users', 'items', 'data']);
    const matchedUser = users.find((u) => u['id'] === candidate.userId);
    expect(matchedUser).toBeDefined();

    const suspendRes = await admin.patch(`/api/v1/admin/users/${candidate.userId}`, {
      status: 'SUSPENDED',
    });
    expect(suspendRes.status).toBe(200);
    const suspendedUser = unwrapObject(suspendRes.data, ['user', 'data']);
    expect(suspendedUser['status']).toBe('SUSPENDED');

    const blockedLogin = await createApiClient().post('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    expect([401, 403]).toContain(blockedLogin.status);

    const reactivateRes = await admin.patch(`/api/v1/admin/users/${candidate.userId}`, {
      status: 'ACTIVE',
    });
    expect(reactivateRes.status).toBe(200);
    const reactivatedUser = unwrapObject(reactivateRes.data, ['user', 'data']);
    expect(reactivatedUser['status']).toBe('ACTIVE');

    const restoredLogin = await createApiClient().post('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    expect(restoredLogin.status).toBe(200);

    const enquiriesRes = await admin.get('/api/v1/admin/enquiries');
    expect(enquiriesRes.status).toBe(200);
    const enquiries = extractList(enquiriesRes.data, ['enquiries', 'items', 'data']);
    expect(enquiries.some((e) => e['id'] === enquiryId)).toBe(true);

    const triageRes = await admin.patch(`/api/v1/admin/enquiries/${enquiryId}`, {
      status: 'IN_REVIEW',
      adminNotes: 'Assigned to BVODAC enterprise account lead.',
    });
    expect(triageRes.status).toBe(200);
    const triaged = unwrapObject(triageRes.data, ['enquiry', 'data']);
    expect(triaged['status']).toBe('IN_REVIEW');
  });

  it('[Tier 1][F15] Admin updates public content via PUT /api/v1/admin/content/public and changes reflect on public content endpoint', async () => {
    const publicClient = createApiClient();
    const baselineRes = await publicClient.get<{
      pricing: Array<{
        tier: string;
        segment: string;
        priceLabel: string;
        features: string[];
      }>;
      faq: Array<{ question: string; answer: string }>;
      aboutBvodac: {
        headline: string;
        summary: string;
        mission: string;
        ownershipStatement: string;
      };
      terms: { version: string; updatedAt: string; summary: string };
    }>('/api/v1/content/public');
    expect(baselineRes.status).toBe(200);
    const baseline = baselineRes.data;
    expect(Array.isArray(baseline.faq)).toBe(true);
    expect(typeof baseline.aboutBvodac.headline).toBe('string');

    const admin = await loginPrivilegedRole('SUPER_ADMIN');
    const marker = uniqueId('faq-marker');

    try {
      const updatedPayload = {
        ...baseline,
        faq: [
          ...baseline.faq,
          {
            question: `How does Xjobs verify Nigerian employers (${marker})?`,
            answer: `BVODAC Ltd reviews CAC and TIN documentation before publishing (${marker}).`,
          },
        ],
      };

      const putRes = await admin.put('/api/v1/admin/content/public', updatedPayload);
      expect(putRes.status).toBe(200);

      const afterRes = await publicClient.get('/api/v1/content/public');
      expect(afterRes.status).toBe(200);
      expect(JSON.stringify(afterRes.data)).toContain(marker);
    } finally {
      const restoreRes = await admin.put('/api/v1/admin/content/public', baseline);
      expect(restoreRes.status).toBe(200);
    }
  });

  it('[Tier 1][F15] FINANCE_ADMIN lists payments and issues an audited refund via GET /api/v1/admin/payments and POST /api/v1/admin/refunds', async () => {
    const candidate = await registerCandidateClient();
    const servicesRes = await candidate.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    expect(services.length).toBeGreaterThan(0);
    const service = services.find((s) => s['isActive'] !== false) ?? services[0]!;

    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(service['id']),
      targetRole: 'Product Operations Manager',
      notes: 'Admin payment & refund reconciliation test.',
    });
    expect([200, 201]).toContain(orderRes.status);
    const order = unwrapObject(orderRes.data, ['order', 'data']);

    const checkoutRes = await candidate.client.post<{
      reference: string;
      amountMinor: number;
      currency: string;
    }>('/api/v1/payments/checkout', {
      entityType: 'CAREER_ORDER',
      entityId: String(order['id']),
      provider: 'sandbox',
    });
    expect([200, 201]).toContain(checkoutRes.status);

    const webhook = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-adm-refund'),
      data: {
        reference: checkoutRes.data.reference,
        amount: checkoutRes.data.amountMinor,
        currency: checkoutRes.data.currency,
        status: 'success',
      },
    });
    const whRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/sandbox',
      webhook.rawBody,
      webhook.headers,
    );
    expect(whRes.status).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      transaction: { id: string; amountMinor: number };
    }>(`/api/v1/payments/verify/${checkoutRes.data.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    const transactionId = verifyRes.data.transaction.id;
    const amountMinor = verifyRes.data.transaction.amountMinor;

    const financeAdmin = await loginPrivilegedRole('FINANCE_ADMIN');
    const paymentsRes = await financeAdmin.get<{
      transactions: Array<{ id: string; reference: string; status: string }>;
      refunds: Array<{ id: string; transactionId: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(200);
    expect(Array.isArray(paymentsRes.data.transactions)).toBe(true);
    expect(
      paymentsRes.data.transactions.some((t) => t.id === transactionId),
    ).toBe(true);

    const refundReason = `Customer cancelled prior to drafting (${uniqueId('ref')})`;
    const refundRes = await financeAdmin.post<{
      refund: {
        id: string;
        transactionId: string;
        processedByRole: string;
        amountMinor: number;
        status: string;
      };
      transaction: { id: string; status: string };
    }>('/api/v1/admin/refunds', {
      transactionId,
      amountMinor,
      reason: refundReason,
    });
    expect([200, 201]).toContain(refundRes.status);
    expect(refundRes.data.refund.transactionId).toBe(transactionId);
    expect(refundRes.data.refund.amountMinor).toBe(amountMinor);
    expect(refundRes.data.refund.processedByRole).toBe('FINANCE_ADMIN');
    expect(['RECORDED', 'PROCESSED']).toContain(refundRes.data.refund.status);
    expect(refundRes.data.transaction.status).toBe('REFUNDED');

    const paymentsAfter = await financeAdmin.get<{
      transactions: Array<{ id: string; status: string }>;
      refunds: Array<{ id: string; transactionId: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsAfter.status).toBe(200);
    expect(
      paymentsAfter.data.refunds.some((r) => r.id === refundRes.data.refund.id),
    ).toBe(true);
    expect(
      paymentsAfter.data.transactions.find((t) => t.id === transactionId)?.status,
    ).toBe('REFUNDED');
  });

  it('[Tier 1][F15] SUPER_ADMIN owner analytics endpoint aggregates users, jobs, applications, employer activity, revenue, and conversion events', async () => {
    const admin = await loginPrivilegedRole('SUPER_ADMIN');
    const res = await admin.get<{
      usersByRole: Record<string, number>;
      jobsByStatus: Record<string, number>;
      totalApplications: number;
      employersByVerification: Record<string, number>;
      revenueByCurrencyMinor: Record<string, number>;
      paidOrdersCount: number;
      conversionEvents: {
        totalRegisteredUsers: number;
        publishedJobs: number;
        submittedApplications: number;
        paidTransactions: number;
        enquiriesAndBookings: number;
      };
    }>('/api/v1/admin/analytics');

    expect(res.status).toBe(200);
    expect(isRecord(res.data.usersByRole)).toBe(true);
    expect(Object.keys(res.data.usersByRole).length).toBeGreaterThan(0);
    expect(isRecord(res.data.jobsByStatus)).toBe(true);
    expect(typeof res.data.totalApplications).toBe('number');
    expect(res.data.totalApplications).toBeGreaterThanOrEqual(0);
    expect(isRecord(res.data.employersByVerification)).toBe(true);
    expect(isRecord(res.data.revenueByCurrencyMinor)).toBe(true);
    expect(typeof res.data.paidOrdersCount).toBe('number');
    expect(res.data.paidOrdersCount).toBeGreaterThanOrEqual(0);

    const conv = res.data.conversionEvents;
    expect(isRecord(conv)).toBe(true);
    expect(conv.totalRegisteredUsers).toBeGreaterThan(0);
    expect(conv.publishedJobs).toBeGreaterThanOrEqual(0);
    expect(conv.submittedApplications).toBeGreaterThanOrEqual(0);
    expect(conv.paidTransactions).toBeGreaterThanOrEqual(0);
    expect(conv.enquiriesAndBookings).toBeGreaterThanOrEqual(0);
  });

  // =========================================================================
  // Tier 2 — RBAC Separation, MFA Enforcement & Validation Boundaries (6 tests)
  // =========================================================================

  it('[Tier 2][F15] Unauthenticated requests and CANDIDATE or EMPLOYER tokens are denied 401 or 403 across all /api/v1/admin/* endpoints', async () => {
    const anon = createApiClient();
    const candidate = await registerCandidateClient();
    const employer = await registerEmployerClient('sme');

    const getRoutes = [
      '/api/v1/admin/employers/pending',
      '/api/v1/admin/jobs/pending',
      '/api/v1/admin/career-orders',
      '/api/v1/admin/users',
      '/api/v1/admin/enquiries',
      '/api/v1/admin/payments',
      '/api/v1/admin/analytics',
    ];

    for (const route of getRoutes) {
      const anonRes = await anon.get(route);
      expect(anonRes.status, `Expected 401 for unauthenticated GET ${route}`).toBe(401);

      const candRes = await candidate.client.get(route);
      expect(candRes.status, `Expected 403 for CANDIDATE GET ${route}`).toBe(403);

      const empRes = await employer.client.get(route);
      expect(empRes.status, `Expected 403 for EMPLOYER GET ${route}`).toBe(403);
    }

    const dummyId = '00000000-0000-4000-8000-000000000999';
    expect(
      (
        await anon.post('/api/v1/admin/refunds', {
          transactionId: dummyId,
          amountMinor: 1000,
          reason: 'Unauthorized refund probe',
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await candidate.client.post('/api/v1/admin/refunds', {
          transactionId: dummyId,
          amountMinor: 1000,
          reason: 'Candidate refund probe',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await employer.client.put('/api/v1/admin/content/public', {})
      ).status,
    ).toBe(403);
  });

  it('[Tier 2][F15] Privileged admin account cannot access /api/v1/admin/* using an unverified MFA challenge token', async () => {
    const { email, password } = resolveRoleCredentials('SUPER_ADMIN');
    const unverifiedClient = createApiClient();

    const loginRes = await unverifiedClient.post<{
      mfaRequired: boolean;
      mfaChallengeToken: string;
    }>('/api/v1/auth/login', { email, password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.data.mfaRequired).toBe(true);
    expect(typeof loginRes.data.mfaChallengeToken).toBe('string');

    unverifiedClient.setToken(loginRes.data.mfaChallengeToken);

    const protectedRoutes = [
      '/api/v1/admin/users',
      '/api/v1/admin/analytics',
      '/api/v1/admin/payments',
      '/api/v1/admin/employers/pending',
    ];
    for (const route of protectedRoutes) {
      const res = await unverifiedClient.get(route);
      expect([401, 403]).toContain(res.status);
    }
  });

  it('[Tier 2][F15] Strict RBAC separation denies DEVELOPER_OPS access to finance payments and refund mutations with 403', async () => {
    const devOps = await loginPrivilegedRole('DEVELOPER_OPS');

    const paymentsRes = await devOps.get('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(403);

    const refundRes = await devOps.post('/api/v1/admin/refunds', {
      transactionId: '00000000-0000-4000-8000-000000000999',
      amountMinor: 1000,
      reason: 'DEVELOPER_OPS separation check',
    });
    expect(refundRes.status).toBe(403);
  });

  it('[Tier 2][F15] Least-privilege RBAC denies MODERATOR and SUPPORT access to finance refunds, role elevation, and owner analytics with 403', async () => {
    const moderator = await loginPrivilegedRole('MODERATOR');
    expect((await moderator.get('/api/v1/admin/payments')).status).toBe(403);
    expect(
      (
        await moderator.post('/api/v1/admin/refunds', {
          transactionId: '00000000-0000-4000-8000-000000000999',
          amountMinor: 1000,
          reason: 'Moderator refund denial test',
        })
      ).status,
    ).toBe(403);
    expect((await moderator.get('/api/v1/admin/analytics')).status).toBe(403);

    const support = await loginPrivilegedRole('SUPPORT');
    expect((await support.get('/api/v1/admin/payments')).status).toBe(403);
    expect(
      (
        await support.post('/api/v1/admin/refunds', {
          transactionId: '00000000-0000-4000-8000-000000000999',
          amountMinor: 1000,
          reason: 'Support refund denial test',
        })
      ).status,
    ).toBe(403);
    expect((await support.get('/api/v1/admin/analytics')).status).toBe(403);
    expect(
      (
        await support.patch(
          '/api/v1/admin/employers/00000000-0000-4000-8000-000000000999/verify',
          { decision: 'VERIFIED' },
        )
      ).status,
    ).toBe(403);
  });

  it('[Tier 2][F15] Admin moderation and refund endpoints reject unknown IDs, invalid decisions, and negative or zero refund amounts', async () => {
    const admin = await loginPrivilegedRole('SUPER_ADMIN');
    const missingId = '00000000-0000-4000-8000-000000000999';

    const missingEmpRes = await admin.patch(
      `/api/v1/admin/employers/${missingId}/verify`,
      { decision: 'VERIFIED' },
    );
    expect(missingEmpRes.status).toBe(404);

    const badEmpDecisionRes = await admin.patch(
      `/api/v1/admin/employers/${missingId}/verify`,
      { decision: 'INVALID_DECISION' },
    );
    expect([400, 422]).toContain(badEmpDecisionRes.status);

    const missingJobRes = await admin.patch(
      `/api/v1/admin/jobs/${missingId}/moderate`,
      { decision: 'APPROVED' },
    );
    expect(missingJobRes.status).toBe(404);

    const badJobDecisionRes = await admin.patch(
      `/api/v1/admin/jobs/${missingId}/moderate`,
      { decision: 'INVALID_STATUS' },
    );
    expect([400, 422]).toContain(badJobDecisionRes.status);

    const financeAdmin = await loginPrivilegedRole('FINANCE_ADMIN');
    const negRefundRes = await financeAdmin.post('/api/v1/admin/refunds', {
      transactionId: missingId,
      amountMinor: -100,
      reason: 'Negative refund boundary test',
    });
    expect([400, 422]).toContain(negRefundRes.status);

    const zeroRefundRes = await financeAdmin.post('/api/v1/admin/refunds', {
      transactionId: missingId,
      amountMinor: 0,
      reason: 'Zero refund boundary test',
    });
    expect([400, 422]).toContain(zeroRefundRes.status);

    const missingTxRefundRes = await financeAdmin.post('/api/v1/admin/refunds', {
      transactionId: missingId,
      amountMinor: 5000,
      reason: 'Missing transaction refund test',
    });
    expect([400, 404]).toContain(missingTxRefundRes.status);
  });

  it('[Tier 2][F15] Admin user control rejects invalid roles and privilege escalation, and list queries reject invalid filters', async () => {
    const candidate = await registerCandidateClient();
    const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');

    const bogusRoleRes = await superAdmin.patch(
      `/api/v1/admin/users/${candidate.userId}`,
      { role: 'SUPER_GOD' },
    );
    expect([400, 422]).toContain(bogusRoleRes.status);

    const moderator = await loginPrivilegedRole('MODERATOR');
    const escalationRes = await moderator.patch(
      `/api/v1/admin/users/${candidate.userId}`,
      { role: 'SUPER_ADMIN' },
    );
    expect(escalationRes.status).toBe(403);

    const badPageRes = await superAdmin.get('/api/v1/admin/users', {
      query: { page: 0 },
    });
    expect([400, 422]).toContain(badPageRes.status);

    const badRoleQueryRes = await superAdmin.get('/api/v1/admin/users', {
      query: { role: 'NON_EXISTENT_ROLE' },
    });
    expect([400, 422]).toContain(badRoleQueryRes.status);

    const financeAdmin = await loginPrivilegedRole('FINANCE_ADMIN');
    const badPaymentStatusQuery = await financeAdmin.get('/api/v1/admin/payments', {
      query: { status: 'BOGUS_STATUS' },
    });
    expect([400, 422]).toContain(badPaymentStatusQuery.status);
  });
});
