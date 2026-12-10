import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { env } from '../../src/config/env';
import {
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
  type ApiClient,
} from '../../src/helpers/api-client';
import {
  attachErrorCollectors,
  auditPageBvodacBranding,
  VIEWPORTS,
} from '../../src/helpers/browser';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import { buildSandboxWebhook } from '../../src/helpers/webhooks';
import {
  buildCandidateRegistration,
  buildCareerServiceOrder,
  buildEmployerRegistration,
  buildJobPosting,
} from '../../src/fixtures/nigerian-data';

test.use({
  baseURL: env.adminUrl,
  viewport: { width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height },
});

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

type PrivilegedAccountRole = 'SUPER_ADMIN' | 'FINANCE_ADMIN' | 'DEVELOPER_OPS';

interface AdminCredentialCandidate {
  email: string;
  password: string;
  explicitTotpSecret: string;
  fallbackTotpSecret: string;
}

function resolveSuperAdminDefaults(): AdminCredentialCandidate[] {
  const explicitEmail =
    process.env.XJOBS_ADMIN_EMAIL ||
    process.env.XJOBS_SUPER_ADMIN_EMAIL ||
    process.env.XJOBS_SUPERADMIN_EMAIL;
  const explicitPassword =
    process.env.XJOBS_ADMIN_PASSWORD ||
    process.env.XJOBS_SUPER_ADMIN_PASSWORD ||
    process.env.XJOBS_SUPERADMIN_PASSWORD;
  const explicitSecret =
    process.env.XJOBS_ADMIN_TOTP_SECRET ||
    process.env.XJOBS_SUPER_ADMIN_TOTP_SECRET ||
    process.env.XJOBS_SUPERADMIN_TOTP_SECRET;

  if (explicitEmail) {
    return [
      {
        email: explicitEmail,
        password:
          explicitPassword ||
          (explicitEmail === 'superadmin@xjobs.ng' ? 'XjobsAdmin!2026' : 'BvodacSeed!2026'),
        explicitTotpSecret: explicitSecret || '',
        fallbackTotpSecret:
          !explicitSecret && explicitEmail === 'superadmin@xjobs.ng' ? 'JBSWY3DPEHPK3PXP' : '',
      },
    ];
  }

  return [
    {
      email: 'superadmin@bvodac.internal',
      password: explicitPassword || 'BvodacSeed!2026',
      explicitTotpSecret: explicitSecret || '',
      fallbackTotpSecret: '',
    },
    {
      email: 'superadmin@xjobs.ng',
      password: explicitPassword || 'XjobsAdmin!2026',
      explicitTotpSecret: explicitSecret || '',
      fallbackTotpSecret: explicitSecret ? '' : 'JBSWY3DPEHPK3PXP',
    },
  ];
}

function resolveFinanceAdminDefaults(): AdminCredentialCandidate[] {
  const explicitEmail =
    process.env.XJOBS_FINANCE_ADMIN_EMAIL || process.env.XJOBS_FINANCE_EMAIL;
  const explicitPassword =
    process.env.XJOBS_FINANCE_ADMIN_PASSWORD || process.env.XJOBS_FINANCE_PASSWORD;
  const explicitSecret =
    process.env.XJOBS_FINANCE_ADMIN_TOTP_SECRET || process.env.XJOBS_FINANCE_TOTP_SECRET;

  if (explicitEmail) {
    return [
      {
        email: explicitEmail,
        password: explicitPassword || process.env.XJOBS_ADMIN_PASSWORD || 'BvodacSeed!2026',
        explicitTotpSecret: explicitSecret || '',
        fallbackTotpSecret: '',
      },
    ];
  }

  return [
    {
      email: 'finance@bvodac.internal',
      password: explicitPassword || process.env.XJOBS_ADMIN_PASSWORD || 'BvodacSeed!2026',
      explicitTotpSecret: explicitSecret || '',
      fallbackTotpSecret: '',
    },
    ...resolveSuperAdminDefaults(),
  ];
}

function resolveDevOpsDefaults(): AdminCredentialCandidate[] {
  const explicitEmail =
    process.env.XJOBS_DEV_OPS_EMAIL ||
    process.env.XJOBS_DEVELOPER_OPS_EMAIL ||
    process.env.XJOBS_DEVOPS_EMAIL;
  const explicitPassword =
    process.env.XJOBS_DEV_OPS_PASSWORD ||
    process.env.XJOBS_DEVELOPER_OPS_PASSWORD ||
    process.env.XJOBS_DEVOPS_PASSWORD;
  const explicitSecret =
    process.env.XJOBS_DEV_OPS_TOTP_SECRET ||
    process.env.XJOBS_DEVELOPER_OPS_TOTP_SECRET ||
    process.env.XJOBS_DEVOPS_TOTP_SECRET;

  if (explicitEmail) {
    return [
      {
        email: explicitEmail,
        password:
          explicitPassword ||
          process.env.XJOBS_ADMIN_PASSWORD ||
          (explicitEmail === 'devops@xjobs.ng' ? 'XjobsDevOps!2026' : 'BvodacSeed!2026'),
        explicitTotpSecret: explicitSecret || '',
        fallbackTotpSecret:
          !explicitSecret && explicitEmail === 'devops@xjobs.ng' ? 'JBSWY3DPEHPK3PXP' : '',
      },
    ];
  }

  return [
    {
      email: 'devops@bvodac.internal',
      password: explicitPassword || process.env.XJOBS_ADMIN_PASSWORD || 'BvodacSeed!2026',
      explicitTotpSecret: explicitSecret || '',
      fallbackTotpSecret: '',
    },
    {
      email: 'devops@xjobs.ng',
      password: explicitPassword || 'XjobsDevOps!2026',
      explicitTotpSecret: explicitSecret || '',
      fallbackTotpSecret: explicitSecret ? '' : 'JBSWY3DPEHPK3PXP',
    },
  ];
}

function resolveCandidatesForRole(role: PrivilegedAccountRole): AdminCredentialCandidate[] {
  switch (role) {
    case 'SUPER_ADMIN':
      return resolveSuperAdminDefaults();
    case 'FINANCE_ADMIN':
      return resolveFinanceAdminDefaults();
    case 'DEVELOPER_OPS':
      return resolveDevOpsDefaults();
  }
}

const resolvedCandidateByRole = new Map<PrivilegedAccountRole, AdminCredentialCandidate>();
const cachedAdminTokenByRole = new Map<PrivilegedAccountRole, string>();

async function resolveWorkingCandidate(
  role: PrivilegedAccountRole,
): Promise<AdminCredentialCandidate> {
  const cachedCandidate = resolvedCandidateByRole.get(role);
  if (cachedCandidate) {
    return cachedCandidate;
  }

  await authenticateAdminApi(role);
  const resolved = resolvedCandidateByRole.get(role);
  if (resolved) {
    return resolved;
  }

  throw new Error(
    `Unable to resolve working ${role} credentials against ${env.apiUrl}/api/v1/auth/login.`,
  );
}

async function openAdminMenuIfCollapsed(page: Page): Promise<void> {
  const menuBtn = page
    .getByRole('button', { name: /menu|navigation|sidebar|toggle/i })
    .first();
  if (await menuBtn.isVisible().catch(() => false)) {
    const expanded = await menuBtn.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menuBtn.click();
    }
  }
}

async function navigateAdminSection(
  page: Page,
  linkName: RegExp,
  fallbackPaths: string[],
): Promise<void> {
  const navTarget = page
    .getByRole('link', { name: linkName })
    .or(page.getByRole('button', { name: linkName }))
    .first();

  if (await navTarget.isVisible().catch(() => false)) {
    await navTarget.click();
    await page.waitForLoadState('domcontentloaded');
    return;
  }

  await openAdminMenuIfCollapsed(page);
  if (await navTarget.isVisible().catch(() => false)) {
    await navTarget.click();
    await page.waitForLoadState('domcontentloaded');
    return;
  }

  for (const relPath of fallbackPaths) {
    const response = await page.goto(`${env.adminUrl}${relPath}`, {
      waitUntil: 'domcontentloaded',
    });
    if (!response || response.status() < 400) {
      return;
    }
  }
}

async function fillRequiredFirstVisible(
  locators: Locator[],
  value: string,
  fieldLabel: string,
): Promise<void> {
  for (const loc of locators) {
    if (await loc.isVisible().catch(() => false)) {
      await loc.fill(value);
      return;
    }
  }
  throw new Error(
    `Expected visible input for "${fieldLabel}", but none of the candidate locators were visible.`,
  );
}

async function findScopedRow(
  page: Page,
  targetText: string | RegExp,
  requiredChild?: Locator,
): Promise<Locator> {
  const semanticRows = page
    .locator('tr, [role="row"], article, li')
    .filter({ hasText: targetText });
  if ((await semanticRows.count()) > 0) {
    return requiredChild
      ? semanticRows.filter({ has: requiredChild }).first()
      : semanticRows.first();
  }
  const divCards = page.locator('div').filter({ hasText: targetText });
  return (requiredChild ? divCards.filter({ has: requiredChild }) : divCards).last();
}

async function authenticateAdminApi(
  role: PrivilegedAccountRole = 'SUPER_ADMIN',
): Promise<ApiClient> {
  const cachedToken = cachedAdminTokenByRole.get(role);
  if (cachedToken) {
    const cachedClient = createApiClient(env.apiUrl);
    cachedClient.setToken(cachedToken);
    return cachedClient;
  }

  const cachedCandidate = resolvedCandidateByRole.get(role);
  const candidates = cachedCandidate
    ? [
        cachedCandidate,
        ...resolveCandidatesForRole(role).filter(
          (c) => c.email.toLowerCase() !== cachedCandidate.email.toLowerCase(),
        ),
      ]
    : resolveCandidatesForRole(role);

  for (const candidate of candidates) {
    const client = createApiClient(env.apiUrl);
    const loginRes = await client.post<{
      accessToken?: string;
      token?: string;
      mfaRequired?: boolean;
      mfaChallengeToken?: string;
      challengeToken?: string;
      mfaSetupRequired?: boolean;
      otpauthUrl?: string;
      otpauthUri?: string;
      secret?: string;
      user?: { mfaEnabled?: boolean };
    }>('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    if (!loginRes.ok) continue;

    resolvedCandidateByRole.set(role, candidate);

    if (loginRes.data?.accessToken || loginRes.data?.token) {
      const tok = (loginRes.data.accessToken || loginRes.data.token)!;
      cachedAdminTokenByRole.set(role, tok);
      client.setToken(tok);
      return client;
    }

    const challenge =
      loginRes.data?.mfaChallengeToken || loginRes.data?.challengeToken || '';
    const cached = readCachedTotpEntry(candidate.email);
    const needsSetup =
      loginRes.data?.mfaSetupRequired === true ||
      loginRes.data?.user?.mfaEnabled === false;

    let entry: CachedTotpEntry | undefined;
    if (!needsSetup) {
      if (candidate.explicitTotpSecret) {
        entry = {
          secret: candidate.explicitTotpSecret,
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: '',
        };
      } else if (cached) {
        entry = cached;
      } else if (candidate.fallbackTotpSecret) {
        entry = {
          secret: candidate.fallbackTotpSecret,
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: '',
        };
      }
    }

    if (loginRes.data?.otpauthUri || loginRes.data?.otpauthUrl) {
      const parsed = parseOtpAuthUri(
        (loginRes.data.otpauthUri || loginRes.data.otpauthUrl)!,
      );
      entry = {
        secret: parsed.secret,
        digits: parsed.digits,
        stepSeconds: parsed.period,
        algorithm: parsed.algorithm,
        updatedAt: new Date().toISOString(),
      };
      writeCachedTotpEntry(candidate.email, entry);
    } else if (!entry || needsSetup) {
      client.setToken(challenge);
      const setupRes = await client.post<{ secret?: string; otpauthUrl?: string }>(
        '/api/v1/auth/mfa/setup',
        {},
      );
      if (setupRes.status === 200) {
        const parsed = setupRes.data.otpauthUrl
          ? parseOtpAuthUri(setupRes.data.otpauthUrl)
          : null;
        const secret = parsed?.secret || setupRes.data.secret || '';
        expect(secret.length).toBeGreaterThanOrEqual(16);
        entry = {
          secret,
          digits: parsed?.digits ?? 6,
          stepSeconds: parsed?.period ?? 30,
          algorithm: parsed?.algorithm ?? 'sha1',
          updatedAt: new Date().toISOString(),
        };
        writeCachedTotpEntry(candidate.email, entry);
      } else if (loginRes.data?.secret) {
        entry = {
          secret: loginRes.data.secret,
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: new Date().toISOString(),
        };
        writeCachedTotpEntry(candidate.email, entry);
      }
    }

    expect(
      entry,
      `Missing TOTP secret for ${candidate.email} (set XJOBS_*_TOTP_SECRET or re-seed if MFA was enrolled externally without cache)`,
    ).toBeDefined();
    const code = generateTotp(entry!.secret, {
      digits: entry!.digits,
      stepSeconds: entry!.stepSeconds,
      algorithm: entry!.algorithm,
    });
    client.setToken(challenge);
    const mfaRes = await client.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/mfa/verify',
      {
        challengeToken: challenge,
        mfaChallengeToken: challenge,
        code,
        token: code,
      },
    );
    expect(mfaRes.ok, `Admin API MFA verify failed (${candidate.email}): HTTP ${mfaRes.status}`).toBe(
      true,
    );
    const token = mfaRes.data?.accessToken || mfaRes.data?.token;
    expect(token).toBeTruthy();
    cachedAdminTokenByRole.set(role, token!);
    client.setToken(token!);
    return client;
  }

  throw new Error(`Unable to authenticate seeded ${role} credentials against API.`);
}

async function seedPaidCareerOrderPayment(): Promise<{
  reference: string;
  transactionId: string;
  amountMinor: number;
  orderId: string;
}> {
  const cand = buildCandidateRegistration();
  const candClient = createApiClient(env.apiUrl);
  const regRes = await candClient.post<{ accessToken?: string; token?: string }>(
    '/api/v1/auth/register',
    cand,
  );
  expect(regRes.ok, `Candidate register failed: HTTP ${regRes.status}`).toBe(true);
  candClient.setToken((regRes.data.accessToken || regRes.data.token)!);

  const servicesRes = await candClient.get<{
    services?: Array<{ id: string; isActive?: boolean }>;
    items?: Array<{ id: string; isActive?: boolean }>;
    data?: Array<{ id: string; isActive?: boolean }>;
  }>('/api/v1/career-services');
  expect(servicesRes.ok).toBe(true);
  const services =
    servicesRes.data?.services || servicesRes.data?.items || servicesRes.data?.data || [];
  expect(services.length).toBeGreaterThan(0);
  const service = services.find((s) => s.isActive !== false) ?? services[0]!;

  const orderRes = await candClient.post<{
    id?: string;
    order?: { id?: string };
    data?: { id?: string };
  }>('/api/v1/career-services/orders', {
    ...buildCareerServiceOrder(),
    serviceId: service.id,
  });
  expect(orderRes.ok, `Career order failed: HTTP ${orderRes.status}`).toBe(true);
  const orderId = (orderRes.data?.order?.id || orderRes.data?.data?.id || orderRes.data?.id)!;
  expect(orderId).toBeTruthy();

  const checkoutRes = await candClient.post<{
    reference?: string;
    amountMinor?: number;
    currency?: string;
  }>('/api/v1/payments/checkout', {
    entityType: 'CAREER_ORDER',
    entityId: orderId,
    provider: 'sandbox',
  });
  expect(checkoutRes.ok, `Checkout failed: HTTP ${checkoutRes.status}`).toBe(true);
  const reference = checkoutRes.data?.reference!;
  expect(reference).toBeTruthy();

  const webhook = buildSandboxWebhook({
    event: 'charge.success',
    id: uniqueId('evt-admin-ui'),
    data: {
      reference,
      amount: checkoutRes.data?.amountMinor ?? 3_000_000,
      currency: checkoutRes.data?.currency ?? 'NGN',
      status: 'success',
    },
  });
  const whRes = await createApiClient(env.apiUrl).postRawBuffer(
    '/api/v1/payments/webhooks/sandbox',
    webhook.rawBody,
    webhook.headers,
  );
  expect(whRes.ok, `Webhook failed: HTTP ${whRes.status}`).toBe(true);

  const verifyRes = await candClient.get<{
    status?: string;
    transaction?: { id?: string; amountMinor?: number };
  }>(`/api/v1/payments/verify/${reference}`);
  expect(verifyRes.ok, `Verify failed: HTTP ${verifyRes.status}`).toBe(true);
  expect(verifyRes.data?.status).toBe('PAID');

  return {
    reference,
    transactionId: verifyRes.data?.transaction?.id || reference,
    amountMinor:
      verifyRes.data?.transaction?.amountMinor ?? checkoutRes.data?.amountMinor ?? 3_000_000,
    orderId,
  };
}

async function seedPendingJobForModeration(): Promise<{
  jobId: string;
  jobTitle: string;
}> {
  const empPayload = buildEmployerRegistration('sme');
  const empClient = createApiClient(env.apiUrl);
  const regRes = await empClient.post<{
    accessToken?: string;
    token?: string;
    employer?: { id?: string };
    user?: { id?: string; employerId?: string };
  }>('/api/v1/auth/register', empPayload);
  expect(regRes.ok).toBe(true);
  empClient.setToken((regRes.data.accessToken || regRes.data.token)!);

  const kybRes = await empClient.post<{ id?: string; employer?: { id?: string } }>(
    '/api/v1/employer/verification',
    {
      companyName: empPayload.companyName,
      cacNumber: empPayload.cacNumber,
      industry: empPayload.industry,
      location: empPayload.location,
      contactPersonName: empPayload.fullName,
      contactPhone: empPayload.phone,
    },
  );
  expect(kybRes.ok).toBe(true);
  const profileRes = await empClient.get<{ id?: string; employer?: { id?: string } }>(
    '/api/v1/employer/profile',
  );
  const employerId =
    kybRes.data?.employer?.id ||
    kybRes.data?.id ||
    profileRes.data?.employer?.id ||
    profileRes.data?.id ||
    regRes.data?.employer?.id ||
    regRes.data?.user?.employerId ||
    regRes.data?.user?.id;
  expect(employerId).toBeTruthy();

  const admin = await authenticateAdminApi();
  const verifyRes = await admin.patch(`/api/v1/admin/employers/${employerId}/verify`, {
    status: 'VERIFIED',
    decision: 'VERIFIED',
    approved: true,
    notes: 'Approved for moderation UI E2E seed',
  });
  expect(verifyRes.ok).toBe(true);

  const jobSpec = buildJobPosting({
    title: `Pending Moderation Job ${uniqueId('f22mod')}`,
    requirements: '3+ years TypeScript and PostgreSQL experience.',
  });
  const jobRes = await empClient.post<{ id?: string; job?: { id?: string } }>(
    '/api/v1/employer/jobs',
    jobSpec,
  );
  expect(jobRes.ok).toBe(true);
  const jobId = (jobRes.data?.job?.id || jobRes.data?.id)!;
  expect(jobId).toBeTruthy();

  return { jobId, jobTitle: jobSpec.title };
}

async function completeAdminUiMfaChallenge(
  page: Page,
  candidate: AdminCredentialCandidate,
): Promise<void> {
  const totpInput = page
    .getByLabel(/totp|mfa|authenticator|otp|verification code|6-digit/i)
    .or(page.getByPlaceholder(/000000|code|totp|otp/i))
    .first();
  const verifyButton = page
    .getByRole('button', { name: /verify|confirm|submit|sign in|complete/i })
    .first();

  await expect(totpInput).toBeVisible();
  await expect(verifyButton).toBeEnabled();

  let entry: CachedTotpEntry | undefined;
  let enrolledViaUi = false;

  const manualSecretLoc = page.getByTestId('mfa-manual-secret').first();
  if (await manualSecretLoc.isVisible().catch(() => false)) {
    const manualSecret = (await manualSecretLoc.innerText())
      .trim()
      .replace(/\s+/g, '')
      .toUpperCase();
    if (manualSecret.length >= 16) {
      entry = {
        secret: manualSecret,
        digits: 6,
        stepSeconds: 30,
        algorithm: 'sha1',
        updatedAt: new Date().toISOString(),
      };
      enrolledViaUi = true;
    }
  }

  if (!entry) {
    const bodyText = await page.locator('body').innerText();
    const otpUriMatch = /otpauth:\/\/totp\/[^\s"'<>]+/i.exec(bodyText);
    if (otpUriMatch) {
      const parsed = parseOtpAuthUri(otpUriMatch[0]);
      entry = {
        secret: parsed.secret,
        digits: parsed.digits,
        stepSeconds: parsed.period,
        algorithm: parsed.algorithm,
        updatedAt: new Date().toISOString(),
      };
      enrolledViaUi = true;
    } else {
      const labeledSecretMatch =
        /(?:secret(?:\s*key)?|manual\s*(?:key|code|entry|setup))\s*[:\-]?\s*([A-Z2-7]{16,64})\b/i.exec(
          bodyText,
        );
      if (labeledSecretMatch?.[1]) {
        entry = {
          secret: labeledSecretMatch[1].toUpperCase(),
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: new Date().toISOString(),
        };
        enrolledViaUi = true;
      }
    }
  }

  if (!entry) {
    if (candidate.explicitTotpSecret) {
      entry = {
        secret: candidate.explicitTotpSecret,
        digits: 6,
        stepSeconds: 30,
        algorithm: 'sha1',
        updatedAt: '',
      };
    } else {
      entry = readCachedTotpEntry(candidate.email);
      if (!entry && candidate.fallbackTotpSecret) {
        entry = {
          secret: candidate.fallbackTotpSecret,
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: '',
        };
      }
    }
  }

  expect(
    entry,
    `Missing TOTP secret for ${candidate.email} (not shown on screen, not in XJOBS_*_TOTP_SECRET, and not in ${TOTP_CACHE_PATH})`,
  ).toBeDefined();

  const code = generateTotp(entry!.secret, {
    digits: entry!.digits,
    stepSeconds: entry!.stepSeconds,
    algorithm: entry!.algorithm,
  });
  await totpInput.fill(code);
  await verifyButton.click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(totpInput).toBeHidden();

  if (enrolledViaUi) {
    writeCachedTotpEntry(candidate.email, entry!);
  }
}

async function loginAdminViaUi(
  page: Page,
  role: PrivilegedAccountRole = 'SUPER_ADMIN',
): Promise<void> {
  const candidate = await resolveWorkingCandidate(role);
  if (!candidate.explicitTotpSecret && !readCachedTotpEntry(candidate.email)) {
    await authenticateAdminApi(role);
  }

  await page.goto(`${env.adminUrl}/login`, { waitUntil: 'domcontentloaded' });
  if (!(await page.getByLabel(/email/i).first().isVisible().catch(() => false))) {
    await page.goto(env.adminUrl, { waitUntil: 'domcontentloaded' });
  }

  await page.getByLabel(/email/i).first().fill(candidate.email);
  await page.getByLabel(/password/i).first().fill(candidate.password);
  await page.getByRole('button', { name: /sign in|log in|login|continue/i }).first().click();
  await page.waitForLoadState('networkidle').catch(() => undefined);

  await completeAdminUiMfaChallenge(page, candidate);
}

test.describe('F22: Role-Based Admin Console UI', () => {
  test('[Tier 1][F22] Admin Console login enforces TOTP MFA challenge and loads BVODAC-branded dashboard', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const candidate = await resolveWorkingCandidate('SUPER_ADMIN');
      await page.goto(env.adminUrl, { waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(/Xjobs|BVODAC/i);

      await page.getByLabel(/email/i).first().fill(candidate.email);
      await page.getByLabel(/password/i).first().fill(candidate.password);
      await page
        .getByRole('button', { name: /sign in|log in|login|continue/i })
        .first()
        .click();

      await completeAdminUiMfaChallenge(page, candidate);

      await expect(page.locator('body')).toContainText(
        /dashboard|employers|jobs|moderation|analytics/i,
      );

      const audit = await auditPageBvodacBranding(page);
      expect(audit.violations).toEqual([]);
      expect(audit.hasInterBodyFont).toBe(true);
      expect(audit.hasPoppinsHeadingFont).toBe(true);
      expect(audit.hasHorizontalOverflow).toBe(false);
      expect(audit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F22] Admin approves pending Employer KYB verification and moderates pending Job posting via UI', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const empPayload = buildEmployerRegistration('sme');
      const empClient = createApiClient(env.apiUrl);
      const regRes = await empClient.post<{ accessToken?: string; token?: string }>(
        '/api/v1/auth/register',
        empPayload,
      );
      expect(regRes.ok).toBe(true);
      empClient.setToken((regRes.data.accessToken || regRes.data.token)!);

      const kybRes = await empClient.post('/api/v1/employer/verification', {
        companyName: empPayload.companyName,
        cacNumber: empPayload.cacNumber,
        industry: empPayload.industry,
        location: empPayload.location,
        contactPersonName: empPayload.fullName,
        contactPhone: empPayload.phone,
      });
      expect(kybRes.ok).toBe(true);

      await loginAdminViaUi(page);
      await navigateAdminSection(page, /employer|verification|kyb/i, [
        '/employers',
        '/verifications',
      ]);

      await expect(page.getByText(empPayload.companyName).first()).toBeVisible();
      const empRow = await findScopedRow(
        page,
        empPayload.companyName,
        page.getByRole('button', { name: /approve|verify/i }),
      );
      const approveEmpBtn = empRow.getByRole('button', { name: /approve|verify/i }).first();
      await expect(approveEmpBtn).toBeVisible();
      await approveEmpBtn.click();
      const empVerifyDialog = page.getByRole('dialog');
      if (await empVerifyDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await empVerifyDialog.getByRole('button', { name: /confirm verification|confirm/i }).first().click();
        await expect(empVerifyDialog).toBeHidden();
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const jobSpec = buildJobPosting({ title: `Admin Moderated Role ${uniqueId('f22job')}` });
      const jobRes = await empClient.post<{ id?: string; job?: { id?: string } }>(
        '/api/v1/employer/jobs',
        jobSpec,
      );
      expect(jobRes.ok).toBe(true);

      await navigateAdminSection(page, /job.*moderation|jobs/i, ['/jobs', '/moderation/jobs']);
      await expect(page.getByText(jobSpec.title).first()).toBeVisible();

      const jobRow = await findScopedRow(
        page,
        jobSpec.title,
        page.getByRole('button', { name: /approve|publish/i }),
      );
      const approveJobBtn = jobRow.getByRole('button', { name: /approve|publish/i }).first();
      await expect(approveJobBtn).toBeVisible();
      await approveJobBtn.click();
      const jobModerateDialog = page.getByRole('dialog');
      if (await jobModerateDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await jobModerateDialog.getByRole('button', { name: /confirm approved|confirm/i }).first().click();
        await expect(jobModerateDialog).toBeHidden();
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const publicJobsRes = await empClient.get<{ jobs?: Array<{ title: string }>; items?: Array<{ title: string }> }>(
        '/api/v1/jobs',
        { query: { q: jobSpec.title } },
      );
      expect(publicJobsRes.ok).toBe(true);
      const list = publicJobsRes.data?.jobs || publicJobsRes.data?.items || [];
      expect(list.some((j) => j.title === jobSpec.title)).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F22] Admin updates Career Service order delivery, moderates Community post, triages Enquiry, and edits Public content', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('triage');
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post<{ accessToken?: string; token?: string }>(
        '/api/v1/auth/register',
        cand,
      );
      expect(regRes.ok).toBe(true);
      candClient.setToken((regRes.data.accessToken || regRes.data.token)!);

      const servicesRes = await candClient.get<{
        services?: Array<{ id: string; isActive?: boolean }>;
        items?: Array<{ id: string; isActive?: boolean }>;
        data?: Array<{ id: string; isActive?: boolean }>;
      }>('/api/v1/career-services');
      expect(servicesRes.ok).toBe(true);
      const services =
        servicesRes.data?.services || servicesRes.data?.items || servicesRes.data?.data || [];
      expect(services.length).toBeGreaterThan(0);
      const activeService = services.find((s) => s.isActive !== false) ?? services[0]!;

      const orderPayload = buildCareerServiceOrder({
        serviceId: activeService.id,
        notes: `Admin delivery tracking ${marker}`,
      });
      const orderRes = await candClient.post('/api/v1/career-services/orders', orderPayload);
      expect(orderRes.ok).toBe(true);

      const postTitle = `Community Moderation Target ${marker}`;
      const postBody = `Nigerian CV tips discussion (${marker}).`;
      const postRes = await candClient.post('/api/v1/community/posts', {
        title: postTitle,
        body: postBody,
        content: postBody,
        category: 'CAREER_ADVICE',
      });
      expect(postRes.ok).toBe(true);

      const enqRes = await candClient.post('/api/v1/enquiries/contact', {
        fullName: `Triage Contact ${marker}`,
        name: `Triage Contact ${marker}`,
        email: uniqueEmail('triage'),
        phone: uniquePhone(),
        company: `Mainland SME ${marker}`,
        subject: `Support Ticket ${marker}`,
        message: `Need employer billing receipt (${marker}).`,
      });
      expect(enqRes.ok).toBe(true);

      await loginAdminViaUi(page);

      // 1. Career Service Order Delivery Update (scoped to marker)
      await navigateAdminSection(page, /career.*order|orders/i, ['/career-orders', '/orders']);
      await expect(page.locator('body')).toContainText(new RegExp(marker, 'i'));
      const orderRow = await findScopedRow(
        page,
        new RegExp(marker, 'i'),
        page.getByRole('button', { name: /update|deliver/i }),
      );
      const updateOrderBtn = orderRow
        .getByRole('button', { name: /update|deliver|complete|in progress|save/i })
        .first();
      await expect(updateOrderBtn).toBeVisible();
      await updateOrderBtn.click();
      const orderDialog = page.getByRole('dialog');
      if (await orderDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        const dialogStatusSelect = orderDialog.getByRole('combobox').first();
        if (await dialogStatusSelect.isVisible().catch(() => false)) {
          await dialogStatusSelect.selectOption({ value: 'DELIVERED' }).catch(async () => {
            await dialogStatusSelect.selectOption({ index: 1 });
          });
        }
        const deliveryNotesInput = orderDialog.getByLabel(/delivery notes|notes/i).first();
        if (await deliveryNotesInput.isVisible().catch(() => false)) {
          await deliveryNotesInput.fill(`Delivered via Admin Console (${marker})`);
        }
        await orderDialog.getByRole('button', { name: /save delivery update|save|confirm/i }).first().click();
        await expect(orderDialog).toBeHidden();
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await expect(orderRow).toContainText(/DELIVERED|IN_PROGRESS|COMPLETED|UPDATED/i);

      // 2. Community Post Moderation (scoped to postTitle)
      await navigateAdminSection(page, /community|moderation/i, ['/community', '/moderation']);
      await expect(page.getByText(postTitle).first()).toBeVisible();
      const postRow = await findScopedRow(
        page,
        postTitle,
        page.getByRole('button', { name: /flag|hide|approve|moderate/i }),
      );
      const modBtn = postRow.getByRole('button', { name: /flag|hide|approve|moderate/i }).first();
      await expect(modBtn).toBeVisible();
      await modBtn.click();
      const modDialog = page.getByRole('dialog');
      const modScope = (await modDialog.isVisible({ timeout: 2_000 }).catch(() => false))
        ? modDialog
        : page;
      const modReasonInput = modScope
        .getByLabel(/reason|notes|justification/i)
        .or(modScope.getByPlaceholder(/reason/i))
        .first();
      if (await modReasonInput.isVisible().catch(() => false)) {
        await modReasonInput.fill(`Moderated during admin UI E2E (${marker})`);
        await modScope
          .getByRole('button', { name: /confirm|submit|save|hide|flag|approve/i })
          .last()
          .click();
        if (modScope === modDialog) {
          await expect(modDialog).toBeHidden();
        }
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await expect(page.locator('main')).toContainText(/HIDDEN|FLAGGED|APPROVED|MODERATED|UPDATED/i);

      // 3. Enquiry Triage (scoped to marker)
      await navigateAdminSection(page, /enquiries|support|inbox/i, ['/enquiries', '/support']);
      await expect(page.locator('body')).toContainText(new RegExp(marker, 'i'));
      const enqRow = await findScopedRow(
        page,
        new RegExp(marker, 'i'),
        page.getByRole('button', { name: /update status|review|resolve|triage/i }),
      );
      const resolveEnqBtn = enqRow
        .getByRole('button', { name: /update status|review|resolve|respond|triage|save|close/i })
        .first();
      await expect(resolveEnqBtn).toBeVisible();
      await resolveEnqBtn.click();
      const enqDialog = page.getByRole('dialog');
      if (await enqDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        const enqSelect = enqDialog.getByRole('combobox').first();
        if (await enqSelect.isVisible().catch(() => false)) {
          await enqSelect.selectOption({ value: 'COMPLETED' }).catch(async () => {
            await enqSelect.selectOption({ index: 1 });
          });
        }
        const adminNotesInput = enqDialog.getByLabel(/admin notes|notes/i).first();
        if (await adminNotesInput.isVisible().catch(() => false)) {
          await adminNotesInput.fill(`Triaged during admin UI E2E (${marker})`);
        }
        await enqDialog.getByRole('button', { name: /save changes|save|confirm/i }).first().click();
        await expect(enqDialog).toBeHidden();
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await expect(enqRow).toContainText(/COMPLETED|RESOLVED|IN_REVIEW|TRIAGED|CLOSED|UPDATED/i);

      // 4. Public Content Edit (edit field, assert persistence, restore baseline in finally)
      const adminApi = await authenticateAdminApi();
      const baselineRes = await adminApi.get<Record<string, unknown>>('/api/v1/content/public');
      expect(baselineRes.ok).toBe(true);
      try {
        await navigateAdminSection(page, /content|cms|public content/i, ['/content']);
        await expect(page.locator('body')).toContainText(/BVODAC|FAQ|About|Terms|Xjobs/i);
        const editableField = page
          .locator('main input[type="text"], main textarea, input[type="text"], textarea')
          .first();
        await expect(editableField).toBeVisible();
        const originalVal = await editableField.inputValue();
        const updatedHeadline = `${originalVal || 'BVODAC Xjobs'} [${marker}]`.trim();
        await editableField.fill(updatedHeadline);

        const saveContentBtn = page.getByRole('button', { name: /save|update|publish/i }).first();
        await expect(saveContentBtn).toBeVisible();
        const putPromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/admin/content/public') &&
            res.request().method() === 'PUT',
        );
        await saveContentBtn.click();
        const putResp = await putPromise;
        expect(putResp.ok()).toBe(true);

        const afterRes = await adminApi.get('/api/v1/content/public');
        expect(afterRes.ok).toBe(true);
        expect(JSON.stringify(afterRes.data)).toContain(marker);
      } finally {
        await adminApi
          .put('/api/v1/admin/content/public', baselineRes.data)
          .catch(() => undefined);
      }

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F22] Admin User Controls view searches users and toggles account status cleanly', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('userctrl');
      const cand = buildCandidateRegistration({ fullName: `User Control ${marker}` });
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginAdminViaUi(page);
      await navigateAdminSection(page, /users|user controls/i, ['/users']);

      const searchInput = page
        .getByLabel(/search name or email|search/i)
        .or(page.getByRole('searchbox'))
        .or(page.getByPlaceholder(/search.*user|email|name|finance@/i))
        .first();
      const applyFiltersBtn = page.getByRole('button', { name: /apply filters|search/i }).first();
      await expect(searchInput).toBeVisible();
      await searchInput.fill(cand.email);
      if (await applyFiltersBtn.isVisible().catch(() => false)) {
        await applyFiltersBtn.click();
      }

      await expect(page.getByText(cand.email).first()).toBeVisible();
      const userRow = await findScopedRow(
        page,
        cand.email,
        page.getByRole('button', { name: /suspend|disable|deactivate/i }),
      );
      const suspendBtn = userRow
        .getByRole('button', { name: /suspend|disable|deactivate/i })
        .first();
      await expect(suspendBtn).toBeVisible();
      await suspendBtn.click();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.reload({ waitUntil: 'networkidle' });

      await expect(searchInput).toBeVisible();
      await searchInput.fill(cand.email);
      if (await applyFiltersBtn.isVisible().catch(() => false)) {
        await applyFiltersBtn.click();
      }
      await expect(page.getByText(cand.email).first()).toBeVisible();
      const suspendedRow = await findScopedRow(
        page,
        cand.email,
        page.getByRole('button', { name: /activate|enable|restore|unsuspend/i }),
      );
      await expect(suspendedRow).toContainText(/SUSPENDED|DISABLED|INACTIVE/i);

      const reactivateBtn = suspendedRow
        .getByRole('button', { name: /activate|enable|restore|unsuspend/i })
        .first();
      await expect(reactivateBtn).toBeVisible();
      await reactivateBtn.click();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(searchInput).toBeVisible();
      await searchInput.fill(cand.email);
      if (await applyFiltersBtn.isVisible().catch(() => false)) {
        await applyFiltersBtn.click();
      }
      await expect(page.getByText(cand.email).first()).toBeVisible();
      const restoredRow = await findScopedRow(
        page,
        cand.email,
        page.getByRole('button', { name: /suspend|disable|deactivate/i }),
      );
      await expect(restoredRow).toContainText(/ACTIVE|ENABLED/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F22] Finance/Super Admin views Payments & Invoices ledger and records a Refund reconciliation log', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { reference } = await seedPaidCareerOrderPayment();

      await loginAdminViaUi(page, 'FINANCE_ADMIN');
      await navigateAdminSection(page, /payments|finance|invoices|refunds/i, [
        '/payments',
        '/finance',
      ]);

      await expect(page.locator('body')).toContainText(new RegExp(`${reference}|INV-\\d{4}-`, 'i'));

      const paymentRow = await findScopedRow(page, new RegExp(`${reference}|INV-\\d{4}-`, 'i'));
      const refundBtn = paymentRow.getByRole('button', { name: /refund/i }).first();
      await expect(refundBtn).toBeVisible();
      await refundBtn.click();

      await fillRequiredFirstVisible(
        [
          page.getByLabel(/reason|notes/i).first(),
          page.getByPlaceholder(/reason/i).first(),
        ],
        `Customer requested duplicate charge refund (${uniqueId('ref')})`,
        'refund reason',
      );
      const amountInput = page.getByLabel(/amount/i).first();
      await expect(amountInput).toBeVisible();
      await amountInput.fill('5000');

      const submitRefundBtn = page
        .getByRole('button', { name: /confirm refund|submit refund|issue refund|process refund/i })
        .first();
      await expect(submitRefundBtn).toBeVisible();
      await submitRefundBtn.click();
      await page.waitForLoadState('networkidle').catch(() => undefined);

      await expect(page.locator('body')).toContainText(/REFUNDED|RECONCILED|RECORDED|PROCESSED/i);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(/REFUNDED|RECONCILED/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F22] Owner Analytics dashboard renders users, jobs, applications, employer activity, revenue, and conversions', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await loginAdminViaUi(page);
      await navigateAdminSection(page, /owner analytics|analytics/i, ['/analytics']);
      await expect(page.getByText(/loading executive platform analytics/i)).toBeHidden({
        timeout: 10_000,
      });
      await expect(page.locator('body')).toContainText(/conversion/i);

      const bodyText = await page.locator('body').innerText();
      expect(bodyText).toMatch(/users/i);
      expect(bodyText).toMatch(/jobs/i);
      expect(bodyText).toMatch(/applications/i);
      expect(bodyText).toMatch(/employer/i);
      expect(bodyText).toMatch(/revenue|NGN|₦/i);
      expect(bodyText).toMatch(/conversion/i);

      const audit = await auditPageBvodacBranding(page);
      expect(audit.violations).toEqual([]);
      expect(audit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Unauthenticated visitor accessing Admin Console sub-routes is gated to login without exposing admin records', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      for (const routePath of ['/employers', '/analytics', '/payments', '/users']) {
        await page.goto(`${env.adminUrl}${routePath}`, { waitUntil: 'domcontentloaded' });
        const emailVisible = await page.getByLabel(/email/i).first().isVisible().catch(() => false);
        const passwordVisible = await page
          .getByLabel(/password/i)
          .first()
          .isVisible()
          .catch(() => false);
        const hasLoginForm =
          /\/login/i.test(page.url()) || (emailVisible && passwordVisible);
        expect(hasLoginForm, `Admin route ${routePath} did not gate unauthenticated visitor`).toBe(
          true,
        );
        await expect(
          page.getByText(/total revenue|conversion events|pending verifications/i),
        ).toHaveCount(0);
      }
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Admin MFA gate rejects invalid 6-digit TOTP code and blocks dashboard access', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const candidate = await resolveWorkingCandidate('SUPER_ADMIN');
      await page.goto(env.adminUrl, { waitUntil: 'domcontentloaded' });
      await page.getByLabel(/email/i).first().fill(candidate.email);
      await page.getByLabel(/password/i).first().fill(candidate.password);
      await page
        .getByRole('button', { name: /sign in|log in|login|continue/i })
        .first()
        .click();

      const totpInput = page
        .getByLabel(/totp|mfa|authenticator|otp|verification code|6-digit/i)
        .or(page.getByPlaceholder(/000000|code|totp|otp/i))
        .first();
      const verifyButton = page
        .getByRole('button', { name: /verify|confirm|submit|sign in|complete/i })
        .first();
      await expect(totpInput).toBeVisible();
      await expect(verifyButton).toBeEnabled();
      await totpInput.fill('000000');
      await verifyButton.click();

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/invalid.*code|invalid.*totp|expired|incorrect|unauthorized/i))
          .first(),
      ).toBeVisible();

      await page.goto(`${env.adminUrl}/analytics`, { waitUntil: 'domcontentloaded' });
      const stillBlocked =
        /\/login|\/mfa/i.test(page.url()) ||
        (await page.getByLabel(/email|totp|otp/i).first().isVisible().catch(() => false));
      expect(stillBlocked).toBe(true);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Non-privileged CANDIDATE and EMPLOYER accounts are denied access to Admin Console', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const emp = buildEmployerRegistration('sme');
      const client = createApiClient(env.apiUrl);
      expect((await client.post('/api/v1/auth/register', cand)).ok).toBe(true);
      expect((await client.post('/api/v1/auth/register', emp)).ok).toBe(true);

      for (const nonAdmin of [cand, emp]) {
        await page.goto(env.adminUrl, { waitUntil: 'domcontentloaded' });
        await page.getByLabel(/email/i).first().fill(nonAdmin.email);
        await page.getByLabel(/password/i).first().fill(nonAdmin.password);
        await page
          .getByRole('button', { name: /sign in|log in|login|continue/i })
          .first()
          .click();

        await expect(
          page
            .getByRole('alert')
            .or(page.getByText(/forbidden|unauthorized|admin.*only|access denied|privileged/i))
            .first(),
        ).toBeVisible();
      }
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Strict RBAC separation in Admin Console: DEVELOPER_OPS cannot execute finance refund mutations', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { transactionId } = await seedPaidCareerOrderPayment();
      await loginAdminViaUi(page, 'DEVELOPER_OPS');
      await navigateAdminSection(page, /payments|finance/i, ['/payments', '/finance']);

      const refundControls = page.getByRole('button', {
        name: /issue refund|create refund|confirm refund|process refund|refund payment|submit refund|^refund$/i,
      });
      const count = await refundControls.count();
      if (count > 0) {
        const isDisabled = await refundControls.first().isDisabled().catch(() => false);
        if (isDisabled) {
          await expect(refundControls.first()).toBeDisabled();
        } else {
          await refundControls.first().click();
          await expect(
            page
              .getByRole('alert')
              .or(page.getByText(/forbidden|not permitted|finance.*only|403|denied/i))
              .first(),
          ).toBeVisible();
        }
      }

      const devOpsApi = await authenticateAdminApi('DEVELOPER_OPS');
      const refundAttempt = await devOpsApi.post('/api/v1/admin/refunds', {
        transactionId,
        amountMinor: 100_000,
        reason: 'RBAC boundary test',
      });
      expect(refundAttempt.status).toBe(403);

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Admin refund form rejects missing reason, non-positive amount, or amount exceeding payment total', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { reference, transactionId, amountMinor } = await seedPaidCareerOrderPayment();
      const financeApi = await authenticateAdminApi('FINANCE_ADMIN');

      await loginAdminViaUi(page, 'FINANCE_ADMIN');
      await navigateAdminSection(page, /payments|finance/i, ['/payments', '/finance']);

      await expect(page.locator('body')).toContainText(new RegExp(`${reference}|INV-\\d{4}-`, 'i'));
      const paymentRow = await findScopedRow(page, new RegExp(`${reference}|INV-\\d{4}-`, 'i'));
      const refundTrigger = paymentRow.getByRole('button', { name: /refund/i }).first();
      await expect(refundTrigger).toBeVisible();
      await refundTrigger.click();

      const amountInput = page.getByLabel(/amount/i).first();
      const reasonInput = page
        .getByLabel(/reason|notes/i)
        .or(page.getByPlaceholder(/reason/i))
        .first();
      const submitRefundBtn = page
        .getByRole('button', { name: /confirm refund|submit refund|issue refund|process refund/i })
        .first();

      await expect(amountInput).toBeVisible();
      await expect(reasonInput).toBeVisible();
      await expect(submitRefundBtn).toBeVisible();

      // Case 1: Non-positive amount (-500) + empty reason
      await amountInput.fill('-500');
      await reasonInput.fill('');
      await submitRefundBtn.click();
      await expect(
        page
          .getByRole('alert')
          .or(
            page.getByText(
              /reason.*required|provide.*reason|positive|greater than|must be.*0|invalid|cannot exceed/i,
            ),
          )
          .or(page.locator('input:invalid, textarea:invalid'))
          .first(),
      ).toBeVisible();
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: /refund accepted|refunded|refund.*success/i }),
      ).toHaveCount(0);
      await expect(page.getByRole('dialog')).toBeVisible();

      // Case 2: Amount exceeding payment total with valid reason
      await amountInput.fill(String(amountMinor + 999_999_999));
      await reasonInput.fill('Exceeding payment total boundary test');
      await submitRefundBtn.click();
      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/exceed|cannot exceed|greater than|max|invalid/i))
          .or(page.locator('input:invalid'))
          .first(),
      ).toBeVisible();
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: /refund accepted|refunded|refund.*success/i }),
      ).toHaveCount(0);
      await expect(page.getByRole('dialog')).toBeVisible();

      // Verify via API that the payment was NOT refunded
      const paymentsAfter = await financeApi.get<{
        transactions?: Array<{ id: string; reference?: string; status: string }>;
        refunds?: Array<{ transactionId: string }>;
      }>('/api/v1/admin/payments');
      expect(paymentsAfter.ok).toBe(true);
      const tx = (paymentsAfter.data?.transactions || []).find(
        (t) => t.id === transactionId || t.reference === reference,
      );
      expect(tx?.status).not.toBe('REFUNDED');
      expect(
        (paymentsAfter.data?.refunds || []).some((r) => r.transactionId === transactionId),
      ).toBe(false);

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Admin moderation rejects empty or invalid moderation reason cleanly without uncaught pageerrors', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { jobId, jobTitle } = await seedPendingJobForModeration();
      const adminApi = await authenticateAdminApi();

      await loginAdminViaUi(page);
      await navigateAdminSection(page, /job\s*approvals|job.*moderation|^jobs$/i, [
        '/jobs',
        '/moderation',
      ]);

      await expect(page.getByText(jobTitle).first()).toBeVisible();
      const jobRow = await findScopedRow(
        page,
        jobTitle,
        page.getByRole('button', { name: /reject|flag|decline/i }),
      );
      const rejectBtn = jobRow.getByRole('button', { name: /reject|flag|decline/i }).first();
      await expect(rejectBtn).toBeVisible();
      await rejectBtn.click();

      const reasonInput = page
        .getByLabel(/reason|notes|justification/i)
        .or(page.getByPlaceholder(/reason/i))
        .first();
      await expect(reasonInput).toBeVisible();
      await reasonInput.fill('   ');

      const confirmRejectBtn = page
        .getByRole('button', { name: /confirm|submit|reject/i })
        .last();
      await expect(confirmRejectBtn).toBeVisible();

      if (await confirmRejectBtn.isDisabled()) {
        await expect(confirmRejectBtn).toBeDisabled();
      } else {
        await confirmRejectBtn.click();
        await expect(
          page
            .getByRole('alert')
            .or(page.getByText(/reason.*required|cannot be empty|provide a reason|invalid/i))
            .or(page.locator('input:invalid, textarea:invalid'))
            .first(),
        ).toBeVisible();
      }

      // Verify via API that the pending job remained PENDING and was not rejected
      const pendingRes = await adminApi.get<{
        jobs?: Array<{ id: string }>;
        items?: Array<{ id: string }>;
        data?: Array<{ id: string }>;
      }>('/api/v1/admin/jobs/pending');
      expect(pendingRes.ok).toBe(true);
      const pendingList =
        pendingRes.data?.jobs || pendingRes.data?.items || pendingRes.data?.data || [];
      expect(pendingList.some((j) => j.id === jobId)).toBe(true);

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F22] Admin Console maintains BVODAC palette/fonts and zero horizontal overflow across Tablet (768px), Mobile (390px), and Desktop (1440px)', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await loginAdminViaUi(page);

      for (const vp of [VIEWPORTS.tablet, VIEWPORTS.mobile, VIEWPORTS.desktop]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`${env.adminUrl}/`, { waitUntil: 'networkidle' });
        const audit = await auditPageBvodacBranding(page);
        expect(audit.violations, `Brand violation at ${vp.name}`).toEqual([]);
        expect(audit.hasHorizontalOverflow, `Overflow at ${vp.name}`).toBe(false);
        expect(audit.passed, `BVODAC audit failed at ${vp.name}`).toBe(true);
      }

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });
});
