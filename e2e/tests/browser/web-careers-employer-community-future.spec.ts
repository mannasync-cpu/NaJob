import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { env } from '../../src/config/env';
import {
  createApiClient,
  uniqueId,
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
import {
  buildAcademyBooking,
  buildAcademyEnquiry,
  buildCandidateRegistration,
  buildCareerServiceOrder,
  buildEmployerRegistration,
  buildHrSolutionsBooking,
  buildHrSolutionsEnquiry,
  buildJobPosting,
  buildNdpaConsentPayload,
  buildPartnershipBooking,
  buildPartnershipEnquiry,
  CAREER_SERVICES_CATALOG_EXPECTATIONS,
} from '../../src/fixtures/nigerian-data';

test.use({
  baseURL: env.webUrl,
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

function resolveSuperAdminDefaults(): Array<{
  email: string;
  password: string;
  totpSecret: string;
}> {
  if (process.env.XJOBS_ADMIN_EMAIL || process.env.XJOBS_SUPER_ADMIN_EMAIL) {
    return [
      {
        email:
          process.env.XJOBS_ADMIN_EMAIL ||
          process.env.XJOBS_SUPER_ADMIN_EMAIL ||
          'superadmin@bvodac.internal',
        password:
          process.env.XJOBS_ADMIN_PASSWORD ||
          process.env.XJOBS_SUPER_ADMIN_PASSWORD ||
          'BvodacSeed!2026',
        totpSecret:
          process.env.XJOBS_ADMIN_TOTP_SECRET ||
          process.env.XJOBS_SUPER_ADMIN_TOTP_SECRET ||
          process.env.XJOBS_SUPERADMIN_TOTP_SECRET ||
          'JBSWY3DPEHPK3PXP',
      },
    ];
  }
  return [
    {
      email: 'superadmin@bvodac.internal',
      password: process.env.XJOBS_ADMIN_PASSWORD || 'BvodacSeed!2026',
      totpSecret: process.env.XJOBS_ADMIN_TOTP_SECRET || '',
    },
    {
      email: 'superadmin@xjobs.ng',
      password: process.env.XJOBS_ADMIN_PASSWORD || 'XjobsAdmin!2026',
      totpSecret: process.env.XJOBS_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXP',
    },
  ];
}

async function openMobileMenuIfCollapsed(page: Page): Promise<void> {
  const menuBtn = page
    .getByRole('button', { name: /menu|navigation|toggle|open nav/i })
    .first();
  if (await menuBtn.isVisible().catch(() => false)) {
    const expanded = await menuBtn.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menuBtn.click();
    }
  }
}

function getMainScope(page: Page): Locator {
  return page.locator('main, [role="main"]').first();
}

async function resolveContentScope(page: Page): Promise<Locator> {
  const main = getMainScope(page);
  return (await main.count()) > 0 ? main : page.locator('body');
}

async function navigateToRoute(
  page: Page,
  linkName: RegExp,
  candidatePaths: string[],
): Promise<void> {
  const prevPath = new URL(page.url()).pathname;
  const alreadyOnTarget = candidatePaths.some(
    (p) => prevPath === p || prevPath.startsWith(`${p}/`),
  );

  const clickAndWait = async (link: Locator): Promise<void> => {
    const href = await link.getAttribute('href').catch(() => null);
    await link.click();
    if (!alreadyOnTarget && href && href !== '#' && !href.startsWith('javascript:')) {
      await page
        .waitForURL((u) => u.pathname !== prevPath, { timeout: 5_000 })
        .catch(() => undefined);
    }
    await page.waitForLoadState('networkidle').catch(() => undefined);
  };

  const directLink = page.getByRole('link', { name: linkName }).first();
  if (await directLink.isVisible().catch(() => false)) {
    await clickAndWait(directLink);
    if (alreadyOnTarget || new URL(page.url()).pathname !== prevPath) {
      return;
    }
  }

  await openMobileMenuIfCollapsed(page);
  if (await directLink.isVisible().catch(() => false)) {
    await clickAndWait(directLink);
    if (alreadyOnTarget || new URL(page.url()).pathname !== prevPath) {
      return;
    }
  }

  for (const relPath of candidatePaths) {
    const response = await page.goto(relPath, { waitUntil: 'domcontentloaded' });
    if (!response || response.status() < 400) {
      await page.waitForLoadState('networkidle').catch(() => undefined);
      return;
    }
  }
}

async function fillFirstVisible(locators: Locator[], value: string): Promise<boolean> {
  for (const loc of locators) {
    if (await loc.isVisible().catch(() => false)) {
      await loc.fill(value);
      return true;
    }
  }
  return false;
}

async function requireFillFirstVisible(
  locators: Locator[],
  value: string,
  fieldLabel: string,
): Promise<void> {
  const filled = await fillFirstVisible(locators, value);
  expect(filled, `Required input field "${fieldLabel}" was not visible`).toBe(true);
}

async function submitBookingAndVerify(
  page: Page,
  submitBtn: Locator,
  bookingPathRegex: RegExp,
): Promise<void> {
  const confirmRegex = /booked|received|submitted|thank you|confirmed|scheduled/i;
  const bookingSpecificRegex =
    /booked|scheduled|booking\s*(?:confirmed|received|submitted|request)|consultation\s*(?:booked|confirmed|scheduled)|cohort\s*(?:booked|confirmed|reserved)|discovery\s*(?:booked|confirmed|scheduled)/i;

  const beforeConfirmCount = await page.getByText(confirmRegex).count();
  await expect(submitBtn).toBeVisible();

  const bookingResPromise = page
    .waitForResponse(
      (res) => bookingPathRegex.test(res.url()) && res.request().method() === 'POST',
      { timeout: 10_000 },
    )
    .catch(() => null);

  await submitBtn.click();
  const bookingRes = await bookingResPromise;
  if (bookingRes) {
    expect(bookingRes.ok(), `Booking POST failed: HTTP ${bookingRes.status()}`).toBe(true);
    await expect(page.locator('main')).toContainText(confirmRegex);
    return;
  }

  const bookingSection = submitBtn.locator('xpath=ancestor::*[self::section or self::form][1]');
  const sectionHasConfirm =
    (await bookingSection.count()) > 0 &&
    (await bookingSection.getByText(confirmRegex).first().isVisible().catch(() => false));
  const specificVisible = await page
    .getByText(bookingSpecificRegex)
    .first()
    .isVisible()
    .catch(() => false);

  if (!sectionHasConfirm && !specificVisible) {
    await expect
      .poll(async () => page.getByText(confirmRegex).count(), { timeout: 10_000 })
      .toBeGreaterThan(beforeConfirmCount);
  }
}

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const scope = await resolveContentScope(page);
  await scope.getByLabel(/email/i).first().fill(email);
  await scope.getByLabel(/password/i).first().fill(password);
  await scope.getByRole('button', { name: /sign in|log in|login/i }).first().click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

let cachedAdminToken: string | null = null;

async function authenticateAdminApi(): Promise<ApiClient> {
  if (cachedAdminToken) {
    const cachedClient = createApiClient(env.apiUrl);
    cachedClient.setToken(cachedAdminToken);
    return cachedClient;
  }

  for (const candidate of resolveSuperAdminDefaults()) {
    const admin = createApiClient(env.apiUrl);
    const loginRes = await admin.post<{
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

    if (loginRes.data?.accessToken || loginRes.data?.token) {
      const tok = (loginRes.data.accessToken || loginRes.data.token)!;
      cachedAdminToken = tok;
      admin.setToken(tok);
      return admin;
    }

    const challenge =
      loginRes.data?.mfaChallengeToken || loginRes.data?.challengeToken || '';
    const cached = readCachedTotpEntry(candidate.email);
    const needsSetup =
      loginRes.data?.mfaSetupRequired === true ||
      loginRes.data?.user?.mfaEnabled === false;

    let entry: CachedTotpEntry | undefined = candidate.totpSecret
      ? {
          secret: candidate.totpSecret,
          digits: 6,
          stepSeconds: 30,
          algorithm: 'sha1',
          updatedAt: '',
        }
      : !needsSetup
        ? cached
        : undefined;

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
      admin.setToken(challenge);
      const setupRes = await admin.post<{ secret?: string; otpauthUrl?: string }>(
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
      }
    }

    expect(entry, `Missing TOTP secret for ${candidate.email}`).toBeDefined();
    const code = generateTotp(entry!.secret, {
      digits: entry!.digits,
      stepSeconds: entry!.stepSeconds,
      algorithm: entry!.algorithm,
    });
    admin.setToken(challenge);
    const mfaRes = await admin.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/mfa/verify',
      {
        challengeToken: challenge,
        mfaChallengeToken: challenge,
        code,
        token: code,
      },
    );
    expect(mfaRes.ok, `Admin MFA verify failed: HTTP ${mfaRes.status}`).toBe(true);
    const accessToken = mfaRes.data?.accessToken || mfaRes.data?.token;
    expect(accessToken).toBeTruthy();
    cachedAdminToken = accessToken!;
    admin.setToken(accessToken!);
    return admin;
  }

  throw new Error('Unable to authenticate seeded SUPER_ADMIN credentials against API.');
}

async function registerAndLoginEmployerApi(
  tier: 'sme' | 'enterprise' = 'sme',
): Promise<{
  client: ApiClient;
  payload: ReturnType<typeof buildEmployerRegistration>;
  employerId: string;
}> {
  const payload = buildEmployerRegistration(tier);
  const client = createApiClient(env.apiUrl);
  const regRes = await client.post<{
    accessToken?: string;
    token?: string;
    user?: { id?: string; employerId?: string };
    employer?: { id?: string };
  }>('/api/v1/auth/register', payload);
  expect(regRes.ok, `Employer registration failed: HTTP ${regRes.status}`).toBe(true);

  if (regRes.data?.accessToken || regRes.data?.token) {
    client.setToken((regRes.data.accessToken || regRes.data.token)!);
  } else {
    const loginRes = await client.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/login',
      { email: payload.email, password: payload.password },
    );
    expect(loginRes.ok).toBe(true);
    client.setToken((loginRes.data.accessToken || loginRes.data.token)!);
  }

  const profileRes = await client.get<{
    id?: string;
    employer?: { id?: string };
    profile?: { id?: string };
  }>('/api/v1/employer/profile');
  const employerId =
    profileRes.data?.employer?.id ||
    profileRes.data?.profile?.id ||
    profileRes.data?.id ||
    regRes.data?.employer?.id ||
    regRes.data?.user?.employerId ||
    regRes.data?.user?.id ||
    '';

  return { client, payload, employerId };
}

async function approveEmployerAndJobViaAdminApi(
  employerId: string,
  companyName: string,
  jobId?: string,
): Promise<void> {
  const admin = await authenticateAdminApi();
  let targetEmployerId = employerId;
  if (!targetEmployerId) {
    const pendingRes = await admin.get<{
      employers?: Array<{ id: string; companyName?: string }>;
      items?: Array<{ id: string; companyName?: string }>;
    }>('/api/v1/admin/employers/pending');
    const items = pendingRes.data?.employers || pendingRes.data?.items || [];
    targetEmployerId = items.find((e) => e.companyName === companyName)?.id || '';
  }
  expect(targetEmployerId).toBeTruthy();

  const verifyRes = await admin.patch(`/api/v1/admin/employers/${targetEmployerId}/verify`, {
    status: 'VERIFIED',
    decision: 'VERIFIED',
    approved: true,
    notes: 'Approved via E2E-M4 admin helper',
  });
  expect(verifyRes.ok, `Employer verify failed: HTTP ${verifyRes.status}`).toBe(true);

  if (jobId) {
    const modRes = await admin.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
      status: 'APPROVED',
      decision: 'APPROVED',
      approved: true,
      reason: 'Approved for E2E-M4 browser test',
    });
    expect(modRes.ok, `Job moderate failed: HTTP ${modRes.status}`).toBe(true);
  }
}

test.describe('F20: Responsive Web App — Career Services, Employers, Talent Network & Community', () => {
  test('[Tier 1][F20] Career Services catalogue displays all 6 required services with NGN pricing and passes BVODAC brand audit', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await navigateToRoute(page, /career services|careers/i, [
        '/career-services',
        '/careers',
      ]);

      await expect(page.getByRole('heading').first()).toBeVisible();
      const bodyText = (await page.locator('body').innerText()).toLowerCase();

      for (const expected of CAREER_SERVICES_CATALOG_EXPECTATIONS) {
        const matched = expected.titleKeywords.some((kw) => bodyText.includes(kw));
        expect(matched, `Missing career service matching ${expected.key}`).toBe(true);
      }

      await expect(page.locator('body')).toContainText(/NGN|₦/i);

      const audit = await auditPageBvodacBranding(page);
      expect(audit.violations).toEqual([]);
      expect(audit.hasInterBodyFont).toBe(true);
      expect(audit.hasPoppinsHeadingFont).toBe(true);
      expect(audit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F20] Authenticated user creates a Career Service order, completes sandbox checkout, and views delivery tracking status', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginViaUi(page, cand.email, cand.password);
      await navigateToRoute(page, /career services|careers/i, [
        '/career-services',
        '/careers',
      ]);

      const orderMarker = uniqueId('csrole');
      const orderSpec = buildCareerServiceOrder({
        targetRole: `Senior Backend Engineer ${orderMarker}`,
      });
      const selectServiceBtn = page
        .getByRole('button', { name: /order service|order|select|book|request/i })
        .first();
      await expect(selectServiceBtn).toBeVisible({ timeout: 10_000 });
      await selectServiceBtn.click();

      const orderDialog = page.getByRole('dialog');
      await expect(orderDialog).toBeVisible();
      await requireFillFirstVisible(
        [
          orderDialog.getByLabel(/target role|role/i).first(),
          orderDialog.getByPlaceholder(/target role|role/i).first(),
        ],
        orderSpec.targetRole,
        'Career Service targetRole',
      );
      await fillFirstVisible(
        [
          orderDialog.getByLabel(/brief|notes|requirements|details/i).first(),
          orderDialog.getByPlaceholder(/target companies|notes|requirements|details/i).first(),
        ],
        orderSpec.notes,
      );

      const createOrderPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/career-services/orders') &&
          res.request().method() === 'POST',
      );
      await orderDialog
        .getByRole('button', { name: /confirm order|place order|submit order|checkout|pay|request/i })
        .first()
        .click();
      const createOrderRes = await createOrderPromise;
      expect(createOrderRes.ok(), `Create career order failed: HTTP ${createOrderRes.status()}`).toBe(true);
      await expect(orderDialog).toBeHidden();

      const payOrderBtn = page.getByRole('button', { name: /^pay\s/i }).first();
      if (await payOrderBtn.isVisible().catch(() => false)) {
        const checkoutPromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/payments/checkout') &&
            res.request().method() === 'POST',
        );
        await payOrderBtn.click();
        const checkoutRes = await checkoutPromise;
        expect(checkoutRes.ok(), `Checkout failed: HTTP ${checkoutRes.status()}`).toBe(true);
      }

      const sandboxPayBtn = page
        .getByRole('button', { name: /verify payment|complete.*sandbox|pay now|simulate/i })
        .first();
      if (await sandboxPayBtn.isVisible().catch(() => false)) {
        const verifyPromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/payments/verify/') &&
            res.request().method() === 'GET',
        );
        await sandboxPayBtn.click();
        const verifyRes = await verifyPromise;
        expect(verifyRes.ok(), `Payment verify failed: HTTP ${verifyRes.status()}`).toBe(true);
      }

      await page.reload({ waitUntil: 'networkidle' });

      await expect(page.locator('body')).toContainText(
        new RegExp(`${orderMarker}|${orderSpec.targetRole}`, 'i'),
      );
      await expect(page.locator('body')).toContainText(/PENDING|PAID|IN_PROGRESS|PROCESSING/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F20] Employer updates company profile, submits CAC/KYB verification, and posts and edits a job after approval', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { payload, employerId } = await registerAndLoginEmployerApi('sme');
      const jobSpec = buildJobPosting();
      const editedTitle = `Updated ${jobSpec.title}`;

      await loginViaUi(page, payload.email, payload.password);
      await navigateToRoute(page, /employer|company|dashboard/i, [
        '/employer',
        '/employer/profile',
        '/employer/dashboard',
      ]);

      const companyAbout = `Verified Nigerian SME fintech employer compliant with NDPA (${uniqueId('empbio')}).`;
      await requireFillFirstVisible(
        [
          page.getByLabel(/company overview|company description|about|summary/i).first(),
          page.getByPlaceholder(/company overview|company description|about/i).first(),
        ],
        companyAbout,
        'Employer company description',
      );
      const saveProfileBtn = page.getByRole('button', { name: /save company profile|save profile|update profile/i }).first();
      await expect(saveProfileBtn).toBeVisible();
      const saveProfilePromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/employer/profile') && res.request().method() === 'PUT',
      );
      await saveProfileBtn.click();
      const saveProfileRes = await saveProfilePromise;
      expect(saveProfileRes.ok()).toBe(true);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(companyAbout);

      const kybTabBtn = page.getByRole('button', { name: /kyb verification|verification/i }).first();
      await expect(kybTabBtn).toBeVisible();
      await kybTabBtn.click();
      await requireFillFirstVisible(
        [
          page.getByLabel(/cac|registration number/i).first(),
          page.getByPlaceholder(/RC-|CAC/i).first(),
        ],
        payload.cacNumber,
        'Employer CAC number',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/authorized contact person|contact person/i).first()],
        payload.fullName,
        'Employer contact person',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/contact phone|phone/i).first()],
        payload.phone,
        'Employer contact phone',
      );
      const kybSubmitPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/employer/verification') && res.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: /submit kyb verification|submit.*verification|verify/i })
        .first()
        .click();
      const kybSubmitRes = await kybSubmitPromise;
      expect(kybSubmitRes.ok()).toBe(true);
      await expect(page.locator('body')).toContainText(/pending|submitted|review/i);

      await approveEmployerAndJobViaAdminApi(employerId, payload.companyName);
      await page.reload({ waitUntil: 'networkidle' });

      const jobsTabBtn = page.getByRole('button', { name: /^jobs\s*\(/i }).first();
      await expect(jobsTabBtn).toBeVisible();
      await jobsTabBtn.click();

      await requireFillFirstVisible(
        [page.getByLabel(/job title|title/i).first(), page.getByPlaceholder(/title/i).first()],
        jobSpec.title,
        'Job title',
      );
      await fillFirstVisible(
        [page.getByLabel(/summary/i).first(), page.getByPlaceholder(/summary/i).first()],
        jobSpec.summary,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/job description|description/i).first(), page.getByPlaceholder(/description/i).first()],
        jobSpec.description,
        'Job description',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/requirements/i).first(), page.getByPlaceholder(/requirements/i).first()],
        jobSpec.requirements,
        'Job requirements',
      );
      await fillFirstVisible(
        [
          page.getByLabel(/min.*salary|salary min/i).first(),
          page.getByPlaceholder(/min.*salary/i).first(),
        ],
        String(jobSpec.salaryMin),
      );
      await fillFirstVisible(
        [
          page.getByLabel(/max.*salary|salary max/i).first(),
          page.getByPlaceholder(/max.*salary/i).first(),
        ],
        String(jobSpec.salaryMax),
      );

      const postJobPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/employer/jobs') && res.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /submit vacancy|post job|create job|publish|submit/i }).first().click();
      const postJobRes = await postJobPromise;
      expect(postJobRes.ok()).toBe(true);

      await expect(page.getByText(jobSpec.title).first()).toBeVisible();

      const jobRow = page
        .locator('tr, article, li, div')
        .filter({ hasText: jobSpec.title })
        .filter({ has: page.getByRole('button', { name: /^edit$/i }) })
        .last();
      const editLinkOrBtn = jobRow.getByRole('button', { name: /^edit$/i }).first();
      await expect(editLinkOrBtn).toBeVisible();
      await editLinkOrBtn.click();

      const editDialog = page.getByRole('dialog');
      await expect(editDialog).toBeVisible();
      await requireFillFirstVisible(
        [editDialog.getByLabel(/job title|title/i).first()],
        editedTitle,
        'Edited job title',
      );
      const saveEditBtn = editDialog.getByRole('button', { name: /save changes|save|update/i }).first();
      await expect(saveEditBtn).toBeVisible();
      const patchJobPromise = page.waitForResponse(
        (res) => res.url().includes('/api/v1/employer/jobs/') && res.request().method() === 'PATCH',
      );
      await saveEditBtn.click();
      const patchJobRes = await patchJobPromise;
      expect(patchJobRes.ok()).toBe(true);
      await expect(editDialog).toBeHidden();

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^jobs\s*\(/i }).first().click();
      await expect(page.getByText(editedTitle).first()).toBeVisible();

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F20] Employer reviews applicants, shortlists a candidate, submits bulk recruitment request, and views billing overview', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { client: empClient, payload, employerId } = await registerAndLoginEmployerApi('enterprise');
      const kybRes = await empClient.post('/api/v1/employer/verification', {
        companyName: payload.companyName,
        cacNumber: payload.cacNumber,
        contactPersonName: payload.fullName,
        contactPhone: payload.phone,
        industry: payload.industry,
        location: payload.location,
      });
      expect(kybRes.ok, `Employer KYB submit failed: ${kybRes.status}`).toBe(true);
      await approveEmployerAndJobViaAdminApi(employerId, payload.companyName);

      const jobSpec = buildJobPosting({ title: `Enterprise Cloud Lead ${uniqueId('bulk')}` });
      const jobRes = await empClient.post<{ id?: string; job?: { id?: string } }>(
        '/api/v1/employer/jobs',
        jobSpec,
      );
      expect(jobRes.ok).toBe(true);
      const jobId = (jobRes.data?.job?.id || jobRes.data?.id)!;
      await approveEmployerAndJobViaAdminApi(employerId, payload.companyName, jobId);

      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const candReg = await candClient.post<{ accessToken?: string; token?: string }>(
        '/api/v1/auth/register',
        cand,
      );
      expect(candReg.ok).toBe(true);
      candClient.setToken((candReg.data.accessToken || candReg.data.token)!);
      const applyRes = await candClient.post(`/api/v1/jobs/${jobId}/apply`, {
        coverLetter: 'Excited to lead Nigerian enterprise cloud infrastructure.',
      });
      expect(applyRes.ok, `Candidate apply failed: HTTP ${applyRes.status}`).toBe(true);

      await loginViaUi(page, payload.email, payload.password);
      await page.goto('/employer', { waitUntil: 'networkidle' });
      const applicantsTabBtn = page.getByRole('button', { name: /applicant inbox/i }).first();
      await expect(applicantsTabBtn).toBeVisible();
      await applicantsTabBtn.click();
      const jobSelector = page.getByLabel(/select job posting/i).first();
      if (await jobSelector.isVisible().catch(() => false)) {
        await jobSelector.selectOption(jobId).catch(() => undefined);
      }
      await expect(page.getByText(cand.fullName).first()).toBeVisible();

      const shortlistBtn = page.getByRole('button', { name: /shortlist/i }).first();
      await expect(shortlistBtn).toBeVisible();
      const shortlistPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/employer/applications/') &&
          res.request().method() === 'PATCH',
      );
      await shortlistBtn.click();
      const shortlistRes = await shortlistPromise;
      expect(shortlistRes.ok()).toBe(true);
      await expect(page.locator('body')).toContainText(/SHORTLISTED/i);

      await page.getByRole('button', { name: /bulk recruitment/i }).first().click();
      await requireFillFirstVisible(
        [page.getByLabel(/number of roles|roles|headcount|count/i).first(), page.getByPlaceholder(/headcount|roles/i).first()],
        '25',
        'Bulk recruitment headcount',
      );
      await requireFillFirstVisible(
        [
          page.getByLabel(/project brief|requirements|notes|project/i).first(),
          page.getByPlaceholder(/describe role profiles|requirements|notes|project/i).first(),
        ],
        'Nationwide graduate and senior engineering recruitment drive across Lagos and Abuja.',
        'Bulk recruitment requirements',
      );
      const bulkPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/employer/bulk-recruitment') &&
          res.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /submit bulk recruitment request|submit|request|send/i }).first().click();
      const bulkRes = await bulkPromise;
      expect(bulkRes.ok()).toBe(true);
      await expect(page.getByText(/submitted|received|request/i).first()).toBeVisible();

      await page.getByRole('button', { name: /billing/i }).first().click();
      await expect(page.locator('body')).toContainText(/NGN|₦|plan|subscription|billing/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F20] Talent Network opt-in profile and BVODAC Community post and comment flow work end-to-end', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('talent');
      const cand = buildCandidateRegistration({
        fullName: `Kemi Adebayo ${marker}`,
        consents: buildNdpaConsentPayload({ talentNetwork: true }),
      });
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginViaUi(page, cand.email, cand.password);

      await navigateToRoute(page, /talent & community|talent network|talent/i, ['/talent-network', '/talent']);
      const myTalentTabBtn = page.getByRole('button', { name: /my talent profile/i }).first();
      await expect(myTalentTabBtn).toBeVisible();
      await myTalentTabBtn.click();

      const saveTalentBtn = page
        .getByRole('button', { name: /save talent profile|join|update.*talent|save.*profile/i })
        .first();
      await expect(saveTalentBtn).toBeVisible();
      const talentHeadline = `Product Design Lead ${marker}`;
      await requireFillFirstVisible(
        [
          page.getByLabel(/headline|specialty|bio/i).first(),
          page.getByPlaceholder(/headline|specialty/i).first(),
        ],
        talentHeadline,
        'Talent Network headline',
      );
      const skillsInput = page.getByLabel(/skills/i).first();
      if (await skillsInput.isVisible().catch(() => false)) {
        await skillsInput.fill('Product Design, Figma, Design Systems');
      }
      const saveTalentPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/talent-network/profile') &&
          res.request().method() === 'PUT',
      );
      await saveTalentBtn.click();
      const saveTalentRes = await saveTalentPromise;
      expect(saveTalentRes.ok()).toBe(true);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(new RegExp(talentHeadline, 'i'));

      const communityTabBtn = page.getByRole('button', { name: /community/i }).first();
      await expect(communityTabBtn).toBeVisible();
      await communityTabBtn.click();
      await expect(page.locator('body')).toContainText(/BVODAC|Xjobs/i);

      const postTitle = `Nigerian Tech Career Discussion ${marker}`;
      await requireFillFirstVisible(
        [page.getByLabel(/post title|title|topic/i).first(), page.getByPlaceholder(/title|topic/i).first()],
        postTitle,
        'Community post title',
      );
      await requireFillFirstVisible(
        [
          page.getByLabel(/discussion content|^content$|^body$|^message$/i).first(),
          page.getByPlaceholder(/share|write|discussion/i).first(),
        ],
        `Sharing lessons on Nigerian remote fintech engineering interviews (${marker}).`,
        'Community post body',
      );
      const createPostPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/community/posts') &&
          res.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /publish post|publish|submit/i }).first().click();
      const createPostRes = await createPostPromise;
      expect(createPostRes.ok()).toBe(true);
      await expect(page.getByText(postTitle).first()).toBeVisible();

      const commentInput = page
        .getByLabel(/comment|reply/i)
        .or(page.getByPlaceholder(/comment|reply/i))
        .first();
      if (!(await commentInput.isVisible().catch(() => false))) {
        const postDetailTrigger = page
          .getByRole('link', { name: new RegExp(postTitle, 'i') })
          .or(
            page
              .locator('article, li, div')
              .filter({ hasText: postTitle })
              .getByRole('link', { name: /view|comment|discuss|read/i }),
          )
          .or(
            page
              .locator('article, li, div')
              .filter({ hasText: postTitle })
              .getByRole('button', { name: /view|comment|discuss|reply/i }),
          )
          .first();
        await expect(postDetailTrigger).toBeVisible();
        await postDetailTrigger.click();
        await page.waitForLoadState('networkidle').catch(() => undefined);
      }

      const postCard = page
        .locator('article, li, div')
        .filter({ hasText: postTitle })
        .filter({ has: page.getByRole('button', { name: /^reply$/i }) })
        .last();
      const scopedCommentInput = postCard
        .getByLabel(/comment|reply/i)
        .or(postCard.getByPlaceholder(/comment|reply/i))
        .first();
      await expect(scopedCommentInput).toBeVisible();
      const commentBody = `Great insights for Lagos candidates (${marker})!`;
      await scopedCommentInput.fill(commentBody);
      const commentBtn = postCard.getByRole('button', { name: /comment|reply|add/i }).first();
      await expect(commentBtn).toBeVisible();
      const commentPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/community/posts/') &&
          res.url().includes('/comments') &&
          res.request().method() === 'POST',
      );
      await commentBtn.click();
      const commentRes = await commentPromise;
      expect(commentRes.ok()).toBe(true);
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /community/i }).first().click();
      await expect(page.locator('body')).toContainText(
        new RegExp(`Great insights for Lagos candidates \\(${marker}\\)`, 'i'),
      );

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Unverified employer is gated from publishing live jobs until KYB verification is approved', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { client, payload } = await registerAndLoginEmployerApi('sme');
      await loginViaUi(page, payload.email, payload.password);

      await page.goto('/employer', { waitUntil: 'networkidle' });
      const jobsTabBtn = page.getByRole('button', { name: /^jobs\s*\(/i }).first();
      if (await jobsTabBtn.isVisible().catch(() => false)) {
        await jobsTabBtn.click();
      }
      const contentScope = await resolveContentScope(page);
      const submitBtn = page
        .getByRole('button', { name: /post job|publish job|create job|submit vacancy|submit/i })
        .first();
      const submitActive =
        (await submitBtn.isVisible().catch(() => false)) &&
        (await submitBtn.isEnabled().catch(() => false));

      if (submitActive) {
        const jobSpec = buildJobPosting({
          title: `Unverified Blocked Job ${uniqueId('unverified')}`,
        });
        await requireFillFirstVisible(
          [page.getByLabel(/job title|title/i).first(), page.getByPlaceholder(/title/i).first()],
          jobSpec.title,
          'Unverified job title',
        );
        await requireFillFirstVisible(
          [page.getByLabel(/description/i).first(), page.getByPlaceholder(/description/i).first()],
          jobSpec.description,
          'Unverified job description',
        );
        await requireFillFirstVisible(
          [page.getByLabel(/requirements/i).first(), page.getByPlaceholder(/requirements/i).first()],
          jobSpec.requirements,
          'Unverified job requirements',
        );
        await submitBtn.click();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await expect(
          contentScope
            .getByRole('alert')
            .or(
              contentScope.getByText(
                /kyb|verification required|unverified|forbidden|not approved|must be verified/i,
              ),
            )
            .first(),
        ).toBeVisible();
      } else {
        const redirectedToKyb = /\/verification|\/kyb/i.test(page.url());
        const gateNoticeVisible = await contentScope
          .getByRole('alert')
          .or(
            contentScope.getByText(
              /verification required|kyb.*required|pending.*approval|must.*verif|not.*verified|unverified/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false);
        expect(
          redirectedToKyb || gateNoticeVisible,
          'Unverified employer neither redirected to KYB nor saw a gating notice',
        ).toBe(true);
      }

      const empJobsRes = await client.get<{
        jobs?: Array<{ id: string }>;
        items?: Array<{ id: string }>;
      }>('/api/v1/employer/jobs');
      const empJobs = empJobsRes.data?.jobs || empJobsRes.data?.items || [];
      expect(empJobs).toHaveLength(0);

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Career Service order flow gates unauthenticated users or rejects empty required order inputs', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const createdOrderStatuses: number[] = [];
      const onResponse = (res: {
        url: () => string;
        request: () => { method: () => string };
        status: () => number;
      }) => {
        if (
          /\/api\/v1\/career-services\/orders/i.test(res.url()) &&
          res.request().method() === 'POST'
        ) {
          createdOrderStatuses.push(res.status());
        }
      };
      page.on('response', onResponse);
      try {
        await page.goto('/career-services', { waitUntil: 'networkidle' });
        const orderBtn = page
          .getByRole('button', { name: /order|select|book|place order/i })
          .first();
        await expect(orderBtn).toBeVisible();
        await orderBtn.click();
        await page.waitForLoadState('networkidle').catch(() => undefined);

        const contentScope = await resolveContentScope(page);
        const redirectedToLogin = /\/login|\/auth/i.test(page.url());
        const loginFormVisible =
          (await page.getByLabel(/password/i).first().isVisible().catch(() => false)) &&
          (await page
            .getByRole('button', { name: /sign in|log in/i })
            .first()
            .isVisible()
            .catch(() => false));
        const authGateAlertVisible = await contentScope
          .getByRole('alert')
          .or(
            contentScope.getByText(
              /authentication required|please sign in|sign in to (?:order|continue)|log in to (?:order|continue)|unauthorized/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false);

        const gatedToAuth = redirectedToLogin || loginFormVisible || authGateAlertVisible;

        if (!gatedToAuth) {
          const placeOrderBtn = page
            .getByRole('button', { name: /place order|submit order|checkout/i })
            .first();
          await expect(placeOrderBtn).toBeVisible();
          await placeOrderBtn.click();
          await page.waitForLoadState('networkidle').catch(() => undefined);

          const hasErrorFeedback =
            (await contentScope
              .getByRole('alert')
              .or(
                contentScope.getByText(
                  /is required|required field|cannot be empty|authentication required|please sign in|unauthorized|invalid/i,
                ),
              )
              .first()
              .isVisible()
              .catch(() => false)) ||
            (await page.evaluate(
              () => document.querySelectorAll('input:invalid, textarea:invalid').length > 0,
            ));

          expect(hasErrorFeedback).toBe(true);
          expect(await contentScope.innerText()).not.toMatch(
            /order created|order confirmed|order placed|payment successful/i,
          );
        }

        for (const status of createdOrderStatuses) {
          expect(status).toBeGreaterThanOrEqual(400);
        }
      } finally {
        page.off('response', onResponse);
      }

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Employer job form rejects invalid salary bounds (salaryMax < salaryMin or negative salary)', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { client, payload, employerId } = await registerAndLoginEmployerApi('sme');
      const kybRes = await client.post('/api/v1/employer/verification', {
        companyName: payload.companyName,
        cacNumber: payload.cacNumber,
        contactPersonName: payload.fullName,
        contactPhone: payload.phone,
        industry: payload.industry,
        location: payload.location,
      });
      expect(kybRes.ok, `Employer KYB submit failed: ${kybRes.status}`).toBe(true);
      await approveEmployerAndJobViaAdminApi(employerId, payload.companyName);

      await loginViaUi(page, payload.email, payload.password);
      await page.goto('/employer', { waitUntil: 'networkidle' });
      const jobsTabBtn = page.getByRole('button', { name: /^jobs\s*\(/i }).first();
      await expect(jobsTabBtn).toBeVisible();
      await jobsTabBtn.click();

      const badJobTitle = `Invalid Salary Job ${uniqueId('badsalary')}`;
      await requireFillFirstVisible(
        [page.getByLabel(/job title|title/i).first(), page.getByPlaceholder(/title/i).first()],
        badJobTitle,
        'Invalid salary job title',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/description/i).first(), page.getByPlaceholder(/description/i).first()],
        'Testing invalid salary bounds with full description.',
        'Invalid salary job description',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/requirements/i).first(), page.getByPlaceholder(/requirements/i).first()],
        '3+ years TypeScript and PostgreSQL engineering experience.',
        'Invalid salary job requirements',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/min.*salary|salary min/i).first()],
        '900000',
        'Invalid salary minimum',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/max.*salary|salary max/i).first()],
        '300000',
        'Invalid salary maximum',
      );

      await page.getByRole('button', { name: /post job|create job|publish|submit vacancy|submit/i }).first().click();
      await expect(
        page
          .getByRole('alert')
          .or(
            page.getByText(
              /must be greater|cannot exceed|invalid salary|salary.*invalid|minimum.*maximum|less than/i,
            ),
          )
          .first(),
      ).toBeVisible();

      const jobsListRes = await client.get<{ jobs?: Array<{ title: string }>; items?: Array<{ title: string }> }>(
        '/api/v1/employer/jobs',
      );
      const created = (jobsListRes.data?.jobs || jobsListRes.data?.items || []).some(
        (j) => j.title === badJobTitle,
      );
      expect(created).toBe(false);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Candidate with Talent Network consent disabled is excluded from public Talent Network directory', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const hiddenMarker = uniqueId('hidden-talent');
      const cand = buildCandidateRegistration({
        fullName: `Private Candidate ${hiddenMarker}`,
        consents: buildNdpaConsentPayload({ talentNetwork: false }),
      });
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await page.goto('/talent', { waitUntil: 'networkidle' });
      await expect(page.getByText(hiddenMarker)).toHaveCount(0);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Community post and comment forms reject whitespace-only input and escape HTML/script markup safely', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginViaUi(page, cand.email, cand.password);
      await page.goto('/talent', { waitUntil: 'networkidle' });
      const communityTabBtn = page.getByRole('button', { name: /community/i }).first();
      await expect(communityTabBtn).toBeVisible();
      await communityTabBtn.click();

      await requireFillFirstVisible(
        [page.getByLabel(/title|topic/i).first(), page.getByPlaceholder(/title|topic/i).first()],
        '   ',
        'Community whitespace title',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/content|body|post/i).first(), page.getByPlaceholder(/share|write|post/i).first()],
        '   ',
        'Community whitespace body',
      );
      await page.getByRole('button', { name: /publish|post|submit/i }).first().click();
      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/required|empty|cannot be blank|invalid/i))
          .first(),
      ).toBeVisible();

      const xssPayload = '<img src=x onerror="window.__f20Xss=1">';
      await requireFillFirstVisible(
        [page.getByLabel(/title|topic/i).first(), page.getByPlaceholder(/title|topic/i).first()],
        `Safe XSS Check ${uniqueId('xss')}`,
        'Community XSS title',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/content|body|post/i).first(), page.getByPlaceholder(/share|write|post/i).first()],
        xssPayload,
        'Community XSS body',
      );
      await page.getByRole('button', { name: /publish|post|submit/i }).first().click();
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const xssFlag = await page.evaluate(
        () => (window as unknown as { __f20Xss?: unknown }).__f20Xss,
      );
      expect(xssFlag).toBeUndefined();
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F20] Candidate account is blocked from accessing Employer job posting UI and controls', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginViaUi(page, cand.email, cand.password);
      await page.goto('/employer', { waitUntil: 'networkidle' });
      await page
        .getByText(/^\s*loading\b/i)
        .first()
        .waitFor({ state: 'detached', timeout: 5_000 })
        .catch(() => undefined);
      await page
        .waitForFunction(
          () => !/^\s*loading\b/i.test((document.querySelector('main') || document.body).innerText),
          null,
          { timeout: 5_000 },
        )
        .catch(() => undefined);
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const currentPath = new URL(page.url()).pathname;
      const contentScope = await resolveContentScope(page);
      const blocked =
        !/\/employer\/jobs/i.test(currentPath) ||
        /\/login|\/auth|\/forbidden|\/403/i.test(currentPath) ||
        (await contentScope
          .getByText(/employer role required|forbidden|employer.*only|access denied|unauthorized|not authorized/i)
          .first()
          .isVisible()
          .catch(() => false));

      expect(blocked).toBe(true);
      await expect(
        page.getByRole('button', { name: /post job|publish job|create job|submit/i }),
      ).toHaveCount(0);
      await expect(
        contentScope
          .getByLabel(/job title|\btitle\b|job description/i)
          .or(contentScope.getByPlaceholder(/job title|\btitle\b|job description/i)),
      ).toHaveCount(0);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });
});

test.describe('F21: Responsive Web App — Academy, HR Solutions & Partnerships (Future Activation)', () => {
  test('[Tier 1][F21] Academy landing page presents training areas, delivery modes, certificate of participation framing, and passes BVODAC brand audit', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await navigateToRoute(page, /academy/i, ['/academy']);

      await expect(page.getByRole('heading').first()).toBeVisible();
      await expect(page.locator('body')).toContainText(/virtual|hybrid|in-person/i);
      await expect(page.locator('body')).toContainText(
        /certificate of (?:participation|completion)/i,
      );

      const audit = await auditPageBvodacBranding(page);
      expect(audit.violations).toEqual([]);
      expect(audit.hasInterBodyFont).toBe(true);
      expect(audit.hasPoppinsHeadingFont).toBe(true);
      expect(audit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F21] Academy enquiry and cohort booking workflows submit successfully and render confirmation', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const enquiry = buildAcademyEnquiry();
      const booking = buildAcademyBooking();

      await page.goto('/academy', { waitUntil: 'networkidle' });

      await requireFillFirstVisible(
        [page.getByLabel(/full name|contact name|^name$/i).first(), page.getByPlaceholder(/full name/i).first()],
        enquiry.fullName,
        'Academy enquiry fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        enquiry.email,
        'Academy enquiry email',
      );
      await fillFirstVisible(
        [page.getByLabel(/phone/i).first(), page.getByPlaceholder(/phone/i).first()],
        enquiry.phone,
      );
      await fillFirstVisible(
        [
          page.getByLabel(/organisation|organization|company/i).first(),
          page.getByPlaceholder(/organisation|company/i).first(),
        ],
        enquiry.organisation,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/message|details/i).first(), page.getByPlaceholder(/message/i).first()],
        enquiry.message,
        'Academy enquiry message',
      );

      await page
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first()
        .click();
      await expect(page.getByText(/received|submitted|thank you|confirmed/i).first()).toBeVisible();

      const bookingTabOrSection = page
        .getByRole('tab', { name: /book|cohort/i })
        .or(page.getByRole('button', { name: /book.*cohort|booking/i }))
        .first();
      if (await bookingTabOrSection.isVisible().catch(() => false)) {
        await bookingTabOrSection.click();
      }

      await requireFillFirstVisible(
        [page.getByLabel(/full name|name/i).last(), page.getByPlaceholder(/name/i).last()],
        booking.fullName,
        'Academy booking fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).last(), page.getByPlaceholder(/email/i).last()],
        booking.email,
        'Academy booking email',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/preferred date|date/i).first()],
        booking.preferredDate,
        'Academy booking preferredDate',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/attendees|participants|seats/i).first()],
        String(booking.attendees),
        'Academy booking attendees',
      );

      await submitBookingAndVerify(
        page,
        page
          .getByRole('button', { name: /request booking|submit booking|book cohort/i })
          .first(),
        /\/api\/v1\/academy\/bookings/i,
      );

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F21] HR Solutions landing page presents SME/enterprise HR setup, policies, handbooks, onboarding, performance, and workforce planning', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await navigateToRoute(page, /hr solutions|hr advisory/i, ['/hr-solutions', '/hr']);

      await expect(page.getByRole('heading').first()).toBeVisible();
      await expect(page.locator('body')).toContainText(/SME/i);
      await expect(page.locator('body')).toContainText(/handbook/i);
      await expect(page.locator('body')).toContainText(/onboarding/i);
      await expect(page.locator('body')).toContainText(/performance/i);
      await expect(page.locator('body')).toContainText(/workforce planning/i);

      const audit = await auditPageBvodacBranding(page);
      expect(audit.violations).toEqual([]);
      expect(audit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F21] HR Solutions enquiry and consultation booking workflows submit successfully with confirmation', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const enquiry = buildHrSolutionsEnquiry();
      const booking = buildHrSolutionsBooking();

      await page.goto('/hr-solutions', { waitUntil: 'networkidle' });

      await requireFillFirstVisible(
        [page.getByLabel(/contact name|full name|^name$/i).first()],
        enquiry.contactName,
        'HR Solutions enquiry contactName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first()],
        enquiry.email,
        'HR Solutions enquiry email',
      );
      await fillFirstVisible([page.getByLabel(/phone/i).first()], enquiry.phone);
      await requireFillFirstVisible(
        [page.getByLabel(/company|organisation/i).first()],
        enquiry.companyName,
        'HR Solutions enquiry companyName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/message|details/i).first()],
        enquiry.message,
        'HR Solutions enquiry message',
      );

      await page
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first()
        .click();
      await expect(page.getByText(/received|submitted|thank you|confirmed/i).first()).toBeVisible();

      const bookTab = page
        .getByRole('tab', { name: /book|consultation/i })
        .or(page.getByRole('button', { name: /book.*consultation|^booking$/i }))
        .first();
      if (await bookTab.isVisible().catch(() => false)) {
        await bookTab.click();
      }
      await requireFillFirstVisible(
        [page.getByLabel(/contact name|full name|^name$/i).last()],
        booking.contactName,
        'HR Solutions booking contactName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).last()],
        booking.email,
        'HR Solutions booking email',
      );
      await fillFirstVisible(
        [page.getByLabel(/company|organisation/i).last()],
        booking.companyName,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/preferred date|date/i).first()],
        booking.preferredDate,
        'HR Solutions booking preferredDate',
      );
      await fillFirstVisible(
        [page.getByLabel(/headcount|staff|employees/i).first()],
        String(booking.headcount),
      );

      await submitBookingAndVerify(
        page,
        page
          .getByRole('button', { name: /request booking|request consultation|submit booking/i })
          .first(),
        /\/api\/v1\/hr-solutions\/bookings/i,
      );

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F21] Partnerships landing, enquiry, and booking workflows pass BVODAC brand audit across desktop and mobile viewports', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const enquiry = buildPartnershipEnquiry();
      const booking = buildPartnershipBooking();

      await page.goto('/partnerships', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading').first()).toBeVisible();
      await expect(page.locator('body')).toContainText(/partner|BVODAC|Xjobs/i);

      await requireFillFirstVisible(
        [page.getByLabel(/contact name|full name|^name$/i).first()],
        enquiry.contactName,
        'Partnerships enquiry contactName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first()],
        enquiry.email,
        'Partnerships enquiry email',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/organisation|organization|company/i).first()],
        enquiry.organisation,
        'Partnerships enquiry organisation',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/message|details|inquiry|enquiry|proposal/i).first()],
        enquiry.message,
        'Partnerships enquiry message',
      );

      await page
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first()
        .click();
      await expect(page.getByText(/received|submitted|thank you|confirmed/i).first()).toBeVisible();

      const bookTab = page
        .getByRole('tab', { name: /book|discovery/i })
        .or(page.getByRole('button', { name: /book.*discovery|^booking$/i }))
        .first();
      if (await bookTab.isVisible().catch(() => false)) {
        await bookTab.click();
      }
      await requireFillFirstVisible(
        [page.getByLabel(/contact name|full name|^name$/i).last()],
        booking.contactName,
        'Partnerships booking contactName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).last()],
        booking.email,
        'Partnerships booking email',
      );
      await fillFirstVisible(
        [page.getByLabel(/organisation|organization|company/i).last()],
        booking.organisation,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/preferred date|date/i).first()],
        booking.preferredDate,
        'Partnerships booking preferredDate',
      );
      await submitBookingAndVerify(
        page,
        page
          .getByRole('button', { name: /request booking|submit booking|schedule/i })
          .first(),
        /\/api\/v1\/partnerships\/bookings/i,
      );

      const desktopAudit = await auditPageBvodacBranding(page);
      expect(desktopAudit.passed).toBe(true);

      await page.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });

      for (const futurePath of ['/academy', '/hr-solutions', '/partnerships']) {
        await page.goto(futurePath, { waitUntil: 'networkidle' });
        const mobileAudit = await auditPageBvodacBranding(page);
        expect(
          mobileAudit.hasHorizontalOverflow,
          `Horizontal overflow on ${futurePath} at 390x844`,
        ).toBe(false);
        expect(mobileAudit.violations).toEqual([]);
        expect(mobileAudit.passed).toBe(true);
      }

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F21] Academy enquiry and booking forms reject invalid email, empty required fields, and non-positive attendees', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/academy', { waitUntil: 'domcontentloaded' });
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        'not-a-valid-email',
        'Academy invalid email',
      );
      await fillFirstVisible([page.getByLabel(/attendees|participants/i).first()], '-3');

      await page
        .getByRole('button', { name: /submit enquiry|book|send/i })
        .first()
        .click();

      const hasValidationFeedback =
        (await page
          .getByRole('alert')
          .or(
            page.getByText(
              /invalid|is required|required field|must be|cannot be|enter a valid|please provide|positive/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false)) ||
        (await page.evaluate(() => {
          const invalidInputs = document.querySelectorAll('input:invalid, textarea:invalid');
          return invalidInputs.length > 0;
        }));

      expect(hasValidationFeedback).toBe(true);
      expect(await page.locator('body').innerText()).not.toMatch(
        /thank you|enquiry received|booking confirmed|successfully submitted/i,
      );
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F21] Academy page frames participation/completion certificates without claiming unaccredited university degrees', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/academy', { waitUntil: 'networkidle' });
      const text = await page.locator('body').innerText();
      expect(text).toMatch(/certificate/i);
      expect(text).toMatch(/participation|completion/i);
      expect(text).not.toMatch(
        /\b(?:NUC\s+accredited\s+degree|government\s+accredited\s+degree|bachelor'?s\s+degree|master'?s\s+degree|accredited\s+university\s+degree|diploma\s+guaranteed)\b/i,
      );
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F21] HR Solutions enquiry and booking forms reject missing company name, malformed email, and negative headcount', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/hr-solutions', { waitUntil: 'domcontentloaded' });
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        'bad-hr-email',
        'HR Solutions invalid email',
      );
      await fillFirstVisible([page.getByLabel(/headcount|staff|employees/i).first()], '-1');

      await page
        .getByRole('button', { name: /submit enquiry|book|send/i })
        .first()
        .click();

      const hasValidationFeedback =
        (await page
          .getByRole('alert')
          .or(
            page.getByText(
              /invalid|is required|required field|must be|cannot be|enter a valid|please provide|positive/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false)) ||
        (await page.evaluate(
          () => document.querySelectorAll('input:invalid, textarea:invalid').length > 0,
        ));

      expect(hasValidationFeedback).toBe(true);
      expect(await page.locator('body').innerText()).not.toMatch(
        /thank you|enquiry received|booking confirmed|successfully submitted/i,
      );
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F21] Partnerships enquiry and booking forms reject missing organisation, invalid email, and missing preferred date', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/partnerships', { waitUntil: 'domcontentloaded' });
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        'invalid-partner-email',
        'Partnerships invalid email',
      );

      await page
        .getByRole('button', { name: /submit enquiry|book|send/i })
        .first()
        .click();

      const hasValidationFeedback =
        (await page
          .getByRole('alert')
          .or(
            page.getByText(
              /invalid|is required|required field|must be|cannot be|enter a valid|please provide|positive/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false)) ||
        (await page.evaluate(
          () => document.querySelectorAll('input:invalid, textarea:invalid').length > 0,
        ));

      expect(hasValidationFeedback).toBe(true);
      expect(await page.locator('body').innerText()).not.toMatch(
        /thank you|enquiry received|booking confirmed|successfully submitted/i,
      );
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F21] Future-activation pages contain zero placeholder stubs and handle server errors cleanly without double-submit crashes', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      for (const futurePath of ['/academy', '/hr-solutions', '/partnerships']) {
        await page.goto(futurePath, { waitUntil: 'networkidle' });
        const text = await page.locator('body').innerText();
        expect(text).not.toMatch(/\b(?:Lorem\s+ipsum|TBD|FIXME|TODO|under\s+construction)\b/i);
      }

      await page.route('**/api/v1/academy/**', async (route) => {
        if (route.request().method() === 'POST') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Simulated service error' }),
          });
          return;
        }
        await route.continue();
      });

      const enquiry = buildAcademyEnquiry();
      await page.goto('/academy', { waitUntil: 'domcontentloaded' });
      await requireFillFirstVisible(
        [page.getByLabel(/full name|contact name|^name$/i).first()],
        enquiry.fullName,
        'Academy 500 enquiry fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first()],
        enquiry.email,
        'Academy 500 enquiry email',
      );
      await fillFirstVisible([page.getByLabel(/phone/i).first()], enquiry.phone);
      await fillFirstVisible(
        [page.getByLabel(/organisation|organization|company/i).first()],
        enquiry.organisation,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/message|details/i).first()],
        enquiry.message,
        'Academy 500 enquiry message',
      );

      const submitBtn = page
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first();
      await submitBtn.dblclick();

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/error|failed|unable|try again/i))
          .first(),
      ).toBeVisible();
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });
});
