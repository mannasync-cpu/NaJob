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
  buildAcademyEnquiry,
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
  CAREER_SERVICES_CATALOG_EXPECTATIONS,
} from '../../src/fixtures/nigerian-data';

test.use({
  baseURL: env.mobileUrl,
  viewport: { width: VIEWPORTS.mobile.width, height: VIEWPORTS.mobile.height },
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

async function openMobileNavIfNeeded(page: Page): Promise<void> {
  const menuBtn = page
    .getByRole('button', { name: /menu|navigation|more|drawer|toggle/i })
    .first();
  if (await menuBtn.isVisible().catch(() => false)) {
    const expanded = await menuBtn.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menuBtn.click();
    }
  }
}

async function navigateMobileScreen(
  page: Page,
  navPattern: RegExp,
  fallbackPaths: string[],
): Promise<void> {
  const navTarget = page
    .getByRole('link', { name: navPattern })
    .or(page.getByRole('button', { name: navPattern }))
    .or(page.getByRole('tab', { name: navPattern }))
    .first();

  if (await navTarget.isVisible().catch(() => false)) {
    await navTarget.click();
    await page.waitForLoadState('domcontentloaded');
    return;
  }

  await openMobileNavIfNeeded(page);
  if (await navTarget.isVisible().catch(() => false)) {
    await navTarget.click();
    await page.waitForLoadState('domcontentloaded');
    return;
  }

  for (const relPath of fallbackPaths) {
    const res = await page.goto(`${env.mobileUrl}${relPath}`, {
      waitUntil: 'domcontentloaded',
    });
    if (!res || res.status() < 400) {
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
  throw new Error(`Expected visible mobile input for "${fieldLabel}", but none were visible.`);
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

async function seedPublishedMobileJob(): Promise<{ jobId: string; jobTitle: string }> {
  const empPayload = buildEmployerRegistration('sme');
  const empClient = createApiClient(env.apiUrl);
  const regRes = await empClient.post<{
    accessToken?: string;
    token?: string;
    employer?: { id?: string };
    user?: { id?: string; employerId?: string };
  }>('/api/v1/auth/register', empPayload);
  expect(regRes.ok, `Employer register failed: ${regRes.status}`).toBe(true);
  if (regRes.data?.accessToken || regRes.data?.token) {
    empClient.setToken((regRes.data.accessToken || regRes.data.token)!);
  } else {
    const loginRes = await empClient.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/login',
      { email: empPayload.email, password: empPayload.password },
    );
    expect(loginRes.ok).toBe(true);
    empClient.setToken((loginRes.data.accessToken || loginRes.data.token)!);
  }

  const kybRes = await empClient.post<{ id?: string; employer?: { id?: string } }>(
    '/api/v1/employer/verification',
    {
      companyName: empPayload.companyName,
      cacNumber: empPayload.cacNumber,
      contactPersonName: empPayload.fullName,
      contactPhone: empPayload.phone,
      industry: empPayload.industry,
      location: empPayload.location,
    },
  );
  expect(kybRes.ok, `Employer KYB submit failed: ${kybRes.status}`).toBe(true);

  const profileRes = await empClient.get<{
    id?: string;
    employer?: { id?: string };
    profile?: { id?: string };
  }>('/api/v1/employer/profile');
  const employerId =
    kybRes.data?.employer?.id ||
    kybRes.data?.id ||
    profileRes.data?.employer?.id ||
    profileRes.data?.profile?.id ||
    profileRes.data?.id ||
    regRes.data?.employer?.id ||
    regRes.data?.user?.employerId ||
    regRes.data?.user?.id;

  const admin = await authenticateAdminApi();
  if (employerId) {
    const verifyRes = await admin.patch(`/api/v1/admin/employers/${employerId}/verify`, {
      status: 'VERIFIED',
      decision: 'VERIFIED',
      approved: true,
      notes: 'Approved for F23 mobile browser test',
    });
    expect(verifyRes.ok, `Admin employer verify failed: ${verifyRes.status}`).toBe(true);
  } else {
    const pendingList = await admin.get<{
      employers?: Array<{ id: string; companyName?: string }>;
      items?: Array<{ id: string; companyName?: string }>;
    }>('/api/v1/admin/employers/pending');
    const items = pendingList.data?.employers || pendingList.data?.items || [];
    const target = items.find((e) => e.companyName === empPayload.companyName);
    expect(target?.id).toBeTruthy();
    const verifyRes = await admin.patch(`/api/v1/admin/employers/${target!.id}/verify`, {
      status: 'VERIFIED',
      decision: 'VERIFIED',
      approved: true,
    });
    expect(verifyRes.ok, `Admin employer verify failed: ${verifyRes.status}`).toBe(true);
  }

  const jobSpec = buildJobPosting({
    title: `Mobile React Engineer ${uniqueId('mob')}`,
    location: 'Lagos',
    workMode: 'HYBRID',
  });
  const jobRes = await empClient.post<{ id?: string; job?: { id?: string } }>(
    '/api/v1/employer/jobs',
    jobSpec,
  );
  expect(jobRes.ok).toBe(true);
  const jobId = (jobRes.data?.job?.id || jobRes.data?.id)!;
  const modRes = await admin.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
    status: 'APPROVED',
    decision: 'APPROVED',
    approved: true,
    reason: 'Approved for mobile E2E test',
  });
  expect(modRes.ok).toBe(true);

  return { jobId, jobTitle: jobSpec.title };
}

test.describe('F23: Mobile App Web Preview UI (Android & iOS Capacitor Shell)', () => {
  test('[Tier 1][F23] Mobile app shell renders Xjobs/BVODAC branding and passes BVODAC audit at 390x844 and 360x800 viewports', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });
      await page.goto(env.mobileUrl, { waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(/Xjobs/i);
      await expect(page.locator('body')).toContainText(/BVODAC/i);

      const mobileAudit = await auditPageBvodacBranding(page);
      expect(mobileAudit.violations).toEqual([]);
      expect(mobileAudit.hasInterBodyFont).toBe(true);
      expect(mobileAudit.hasPoppinsHeadingFont).toBe(true);
      expect(mobileAudit.hasHorizontalOverflow).toBe(false);
      expect(mobileAudit.passed).toBe(true);

      await page.setViewportSize({
        width: VIEWPORTS.smallAndroid.width,
        height: VIEWPORTS.smallAndroid.height,
      });
      await page.reload({ waitUntil: 'networkidle' });
      const smallAndroidAudit = await auditPageBvodacBranding(page);
      expect(smallAndroidAudit.violations).toEqual([]);
      expect(smallAndroidAudit.hasHorizontalOverflow).toBe(false);
      expect(smallAndroidAudit.passed).toBe(true);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F23] Mobile Jobs search, filtering, detail view, and candidate application workflow succeed on mobile viewport', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const { jobTitle } = await seedPublishedMobileJob();
      const cand = buildCandidateRegistration();

      await page.goto(env.mobileUrl, { waitUntil: 'networkidle' });
      await navigateMobileScreen(page, /register|sign up|account|sign in/i, ['/register', '/account']);
      const createAccountTab = page
        .getByRole('button', { name: /create account|register/i })
        .first();
      if (await createAccountTab.isVisible().catch(() => false)) {
        await createAccountTab.click();
      }

      await fillRequiredFirstVisible(
        [page.getByLabel(/full name|name/i).first(), page.getByPlaceholder(/full name/i).first()],
        cand.fullName,
        'mobile registration full name',
      );
      await fillRequiredFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        cand.email,
        'mobile registration email',
      );
      await fillRequiredFirstVisible(
        [page.getByLabel(/phone/i).first(), page.getByPlaceholder(/phone/i).first()],
        cand.phone,
        'mobile registration phone',
      );
      await fillRequiredFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        cand.password,
        'mobile registration password',
      );
      const consent = page.getByRole('checkbox', { name: /privacy|ndpa|consent/i }).first();
      await expect(consent).toBeVisible();
      await consent.check();
      const regPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/auth/register') && res.request().method() === 'POST',
      );
      await page
        .locator('form button[type="submit"]')
        .or(page.getByRole('button', { name: /register|create.*account|sign up/i }).last())
        .first()
        .click();
      const regRes = await regPromise;
      expect(regRes.ok()).toBe(true);
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const navJobsBtn = page.locator('nav').getByRole('button', { name: /^jobs$/i }).first();
      if (await navJobsBtn.isVisible().catch(() => false)) {
        await navJobsBtn.click();
      } else {
        await navigateMobileScreen(page, /^jobs$|find jobs/i, ['/jobs']);
      }
      const searchBox = page
        .getByRole('searchbox')
        .or(page.getByPlaceholder(/search|job|keyword|role, skill/i))
        .or(page.getByLabel(/search/i))
        .first();
      await expect(searchBox).toBeVisible();
      await searchBox.fill(jobTitle);

      const searchBtn = page.getByRole('button', { name: /search|filter/i }).first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }
      await expect(page.getByText(jobTitle).first()).toBeVisible();
      await page.getByText(jobTitle).first().click();

      const saveBtn = page.getByRole('button', { name: /save/i }).first();
      await expect(saveBtn).toBeVisible();
      await saveBtn.click();

      const applyBtn = page.getByRole('button', { name: /apply/i }).first();
      await expect(applyBtn).toBeVisible();
      await applyBtn.click();
      await expect(
        page.getByText(/applied|submitted|application received/i).first(),
      ).toBeVisible();

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F23] Mobile Career Services, Employers, and Talent/Community screens render and execute core interactions', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto(env.mobileUrl, { waitUntil: 'networkidle' });

      await navigateMobileScreen(page, /career/i, ['/career-services', '/careers']);
      const careerText = (await page.locator('body').innerText()).toLowerCase();
      const hasAnyCareerService = CAREER_SERVICES_CATALOG_EXPECTATIONS.some((s) =>
        s.titleKeywords.some((kw) => careerText.includes(kw)),
      );
      expect(hasAnyCareerService).toBe(true);
      await expect(page.locator('body')).toContainText(/NGN|₦/i);

      await navigateMobileScreen(page, /employer/i, []);
      await expect(page.locator('body')).toContainText(/employer|company|post job|kyb/i);

      await navigateMobileScreen(page, /talent|community/i, ['/community', '/talent-network']);
      await expect(page.locator('body')).toContainText(/community|talent|BVODAC|Xjobs/i);

      const audit = await auditPageBvodacBranding(page);
      expect(audit.hasHorizontalOverflow).toBe(false);
      expect(audit.violations).toEqual([]);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F23] Mobile Future-Activation screens (Academy, HR Solutions, Partnerships) and NDPA Privacy/Account Deletion are accessible', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto(env.mobileUrl, { waitUntil: 'networkidle' });

      await navigateMobileScreen(page, /academy/i, ['/academy']);
      await expect(page.locator('body')).toContainText(/academy|training|certificate/i);

      const openEnquiryBtn = page
        .getByRole('button', { name: /send general enquiry|^enquire$/i })
        .first();
      if (await openEnquiryBtn.isVisible().catch(() => false)) {
        await openEnquiryBtn.click();
      }

      const enq = buildAcademyEnquiry();
      const dialogScope = page.getByRole('dialog');
      const formScope = (await dialogScope.count()) > 0 ? dialogScope : page;
      await fillRequiredFirstVisible(
        [
          formScope.getByLabel(/full name|name/i).first(),
          formScope.getByPlaceholder(/full name|name/i).first(),
        ],
        enq.fullName,
        'academy enquiry full name',
      );
      await fillRequiredFirstVisible(
        [
          formScope.getByLabel(/email/i).first(),
          formScope.getByPlaceholder(/email/i).first(),
        ],
        enq.email,
        'academy enquiry email',
      );
      await fillRequiredFirstVisible(
        [
          formScope.getByLabel(/phone/i).first(),
          formScope.getByPlaceholder(/phone/i).first(),
        ],
        enq.phone,
        'academy enquiry phone',
      );
      await fillRequiredFirstVisible(
        [
          formScope.getByLabel(/organisation|organization|company/i).first(),
          formScope.getByPlaceholder(/organisation|organization|company/i).first(),
        ],
        enq.organisation,
        'academy enquiry organisation',
      );
      await fillRequiredFirstVisible(
        [
          formScope.getByLabel(/message|details/i).first(),
          formScope.getByPlaceholder(/message|details|goals/i).first(),
        ],
        enq.message,
        'academy enquiry message',
      );
      const enqBtn = formScope
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first();
      await expect(enqBtn).toBeVisible();
      await enqBtn.click();
      await expect(
        formScope.getByText(/enquiry received|request received|received|submitted|thank you|confirmed/i).first(),
      ).toBeVisible();

      if ((await dialogScope.count()) > 0) {
        const closeDialogBtn = dialogScope.getByRole('button', { name: /^close$/i }).first();
        if (await closeDialogBtn.isVisible().catch(() => false)) {
          await closeDialogBtn.click();
        }
      }

      await navigateMobileScreen(page, /hr solutions|hr/i, ['/hr-solutions', '/hr']);
      await expect(page.locator('body')).toContainText(/HR|handbook|onboarding/i);

      await navigateMobileScreen(page, /partner/i, ['/partnerships']);
      await expect(page.locator('body')).toContainText(/partner/i);

      await navigateMobileScreen(page, /ndpa privacy|privacy/i, [
        '/privacy',
        '/account/privacy',
        '/settings',
      ]);
      await expect(page.locator('body')).toContainText(/NDPA|privacy|consent|delete/i);

      const audit = await auditPageBvodacBranding(page);
      expect(audit.hasHorizontalOverflow).toBe(false);
      expect(audit.violations).toEqual([]);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F23] Mobile registration and enquiry forms reject unchecked NDPA consent and invalid inputs without horizontal overflow', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const apiClient = createApiClient(env.apiUrl);

      // 1. Unchecked NDPA consent with valid email must be rejected
      await page.goto(`${env.mobileUrl}/register`, { waitUntil: 'domcontentloaded' });
      await fillRequiredFirstVisible(
        [page.getByLabel(/full name|name/i).first(), page.getByPlaceholder(/full name|name/i).first()],
        cand.fullName,
        'registration full name',
      );
      await fillRequiredFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        cand.email,
        'registration email',
      );
      await fillRequiredFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        cand.password,
        'registration password',
      );

      const consent = page.getByRole('checkbox', { name: /privacy|ndpa|consent/i }).first();
      await expect(consent).toBeVisible();
      if (await consent.isChecked()) {
        await consent.uncheck();
      }
      await expect(consent).not.toBeChecked();

      const registerBtn = page
        .getByRole('button', { name: /register|create account|sign up/i })
        .first();
      await expect(registerBtn).toBeVisible();
      const registerDisabled = await registerBtn.isDisabled().catch(() => false);
      if (!registerDisabled) {
        await registerBtn.click();
        await expect(
          page
            .getByRole('alert')
            .or(
              page.getByText(
                /must\s+(?:accept|agree|consent)|consent.*required|required.*consent|privacy.*required|please\s+(?:accept|agree)|cannot\s+proceed|is required/i,
              ),
            )
            .or(page.locator('input:invalid, input[type="checkbox"]:invalid'))
            .first(),
        ).toBeVisible();
      }
      await expect(
        page.getByText(/registration succeeded|account created|welcome to xjobs/i),
      ).toHaveCount(0);

      const uncheckedLogin = await apiClient.post('/api/v1/auth/login', {
        email: cand.email,
        password: cand.password,
      });
      expect(uncheckedLogin.ok).toBe(false);

      // 2. Invalid email format with checked NDPA consent must be rejected
      await consent.check();
      await fillRequiredFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        'bad-mobile-email',
        'registration invalid email',
      );
      await registerBtn.click();

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/invalid.*email|valid email|email.*invalid/i))
          .or(page.locator('input[type="email"]:invalid, input:invalid'))
          .first(),
      ).toBeVisible();
      await expect(
        page.getByText(/registration succeeded|account created|welcome to xjobs/i),
      ).toHaveCount(0);

      const badEmailLogin = await apiClient.post('/api/v1/auth/login', {
        email: 'bad-mobile-email',
        password: cand.password,
      });
      expect(badEmailLogin.ok).toBe(false);

      const regAudit = await auditPageBvodacBranding(page);
      expect(regAudit.hasHorizontalOverflow).toBe(false);

      // 3. Mobile enquiry form rejects invalid email / missing required inputs
      await navigateMobileScreen(page, /academy/i, ['/academy']);
      const openEnquiryBtn = page
        .getByRole('button', { name: /send general enquiry|^enquire$/i })
        .first();
      if (await openEnquiryBtn.isVisible().catch(() => false)) {
        await openEnquiryBtn.click();
      }
      const enquiryDialog = page.getByRole('dialog');
      const enquiryScope = (await enquiryDialog.count()) > 0 ? enquiryDialog : page;
      await fillRequiredFirstVisible(
        [enquiryScope.getByLabel(/email/i).first(), enquiryScope.getByPlaceholder(/email/i).first()],
        'bad-enquiry-email',
        'enquiry invalid email',
      );
      const enqBtn = enquiryScope
        .getByRole('button', { name: /submit enquiry|send enquiry|enquire/i })
        .first();
      await expect(enqBtn).toBeVisible();
      await enqBtn.click();

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/invalid|is required|required field|valid email|missing/i))
          .or(page.locator('input:invalid, textarea:invalid'))
          .first(),
      ).toBeVisible();
      await expect(
        page.getByText(/thank you|enquiry received|successfully submitted/i),
      ).toHaveCount(0);

      const enqAudit = await auditPageBvodacBranding(page);
      expect(enqAudit.hasHorizontalOverflow).toBe(false);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F23] Mobile Jobs search renders clean empty state for unmatched queries with zero overflow or JS errors', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto(`${env.mobileUrl}/jobs`, { waitUntil: 'networkidle' });
      const searchBox = page
        .getByRole('searchbox')
        .or(page.getByPlaceholder(/search|job|keyword/i))
        .or(page.getByLabel(/search|keyword/i))
        .first();
      await expect(searchBox).toBeVisible();
      await searchBox.fill('zzz_unmatched_mobile_999');

      const searchBtn = page.getByRole('button', { name: /search|filter/i }).first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }

      await expect(
        page.getByText(/no jobs found|no matching jobs|0 results|no results/i).first(),
      ).toBeVisible();
      const audit = await auditPageBvodacBranding(page);
      expect(audit.hasHorizontalOverflow).toBe(false);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F23] Mobile app gates unauthenticated protected candidate/employer actions cleanly to mobile sign-in', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      for (const routePath of ['/candidate/profile', '/candidate/applications', '/employer/jobs/new']) {
        await page.goto(`${env.mobileUrl}${routePath}`, { waitUntil: 'domcontentloaded' });
        const mainRegion = page.locator('main, [role="main"]').first();
        const hasMain = (await mainRegion.count()) > 0;
        const passwordVisible = await page.getByLabel(/password/i).first().isVisible().catch(() => false);
        const signInBtnVisible = await (hasMain ? mainRegion : page)
          .getByRole('button', { name: /sign in|log in/i })
          .first()
          .isVisible()
          .catch(() => false);
        const gated =
          /\/(login|auth|sign-in)/i.test(page.url()) ||
          (passwordVisible && signInBtnVisible) ||
          (hasMain &&
            (await mainRegion
              .getByText(/sign-?in required|sign in to continue|please sign in|authentication required|unauthorized|log in to access/i)
              .first()
              .isVisible()
              .catch(() => false)));
        expect(gated, `Mobile route ${routePath} did not gate unauthenticated user`).toBe(true);

        await expect(
          page.getByRole('button', {
            name: /publish job|create job|post job|save profile|upload cv|delete account/i,
          }),
        ).toHaveCount(0);
      }
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F23] Mobile app handles missing or invalid route navigation with a clean fallback screen and zero pageerrors', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto(`${env.mobileUrl}/non-existent-mobile-route-999`, {
        waitUntil: 'domcontentloaded',
      });
      const fallbackRegion = page.locator('main, [role="main"], body').first();
      await expect(fallbackRegion).toContainText(
        /404|not found|page.*(?:not|doesn't|does not)\s*exist|unknown route|return\s*(?:to\s*)?home|go\s*home|back\s*to\s*jobs/i,
      );
      const audit = await auditPageBvodacBranding(page, { requireHeadings: false });
      expect(audit.hasHorizontalOverflow).toBe(false);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F23] Mobile app handles aborted API network requests gracefully without uncaught runtime crashes', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.route('**/api/v1/**', (route) => route.abort('failed'));
      await page.goto(`${env.mobileUrl}/jobs`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/unable to load|network|offline|error|retry|try again/i))
          .first(),
      ).toBeVisible();
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });
});
