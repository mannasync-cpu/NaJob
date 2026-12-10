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
  type ApiClient,
} from '../../src/helpers/api-client';
import {
  attachErrorCollectors,
  auditPageBvodacBranding,
  VIEWPORTS,
} from '../../src/helpers/browser';
import {
  createDisguisedFileBuffer,
  createOversizedPdfBuffer,
  createValidPdfBuffer,
} from '../../src/helpers/files';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import {
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildJobPosting,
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

async function seedApprovedEmployerAndJobs(
  jobsSpec: Array<Record<string, unknown>>,
): Promise<{ jobIds: string[]; jobTitles: string[] }> {
  const employerPayload = buildEmployerRegistration('sme');
  const employerClient = createApiClient(env.apiUrl);
  const regRes = await employerClient.post<{
    accessToken?: string;
    token?: string;
    user?: { id?: string; employerId?: string };
    employer?: { id?: string };
  }>('/api/v1/auth/register', employerPayload);
  expect(regRes.ok, `Employer register failed: ${regRes.status}`).toBe(true);

  if (regRes.data?.accessToken || regRes.data?.token) {
    employerClient.setToken((regRes.data.accessToken || regRes.data.token)!);
  } else {
    const loginRes = await employerClient.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/login',
      { email: employerPayload.email, password: employerPayload.password },
    );
    expect(loginRes.ok).toBe(true);
    employerClient.setToken((loginRes.data.accessToken || loginRes.data.token)!);
  }

  const kybRes = await employerClient.post<{ employer?: { id?: string }; id?: string }>(
    '/api/v1/employer/verification',
    {
      companyName: employerPayload.companyName,
      cacNumber: employerPayload.cacNumber,
      contactPersonName: employerPayload.fullName,
      contactPhone: employerPayload.phone,
      industry: employerPayload.industry,
      location: employerPayload.location,
    },
  );
  expect(kybRes.ok, `Employer KYB submit failed: ${kybRes.status}`).toBe(true);

  const profileRes = await employerClient.get<{ id?: string; employer?: { id?: string } }>(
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

  const adminClient = await authenticateAdminApi();
  if (employerId) {
    const verifyRes = await adminClient.patch(`/api/v1/admin/employers/${employerId}/verify`, {
      status: 'VERIFIED',
      decision: 'VERIFIED',
      approved: true,
      notes: 'Approved for F19 browser test',
    });
    expect(verifyRes.ok, `Admin employer verify failed: ${verifyRes.status}`).toBe(true);
  } else {
    const pendingList = await adminClient.get<{
      employers?: Array<{ id: string; companyName?: string }>;
      items?: Array<{ id: string; companyName?: string }>;
    }>('/api/v1/admin/employers/pending');
    const items = pendingList.data?.employers || pendingList.data?.items || [];
    const target = items.find((e) => e.companyName === employerPayload.companyName);
    expect(target?.id).toBeTruthy();
    const verifyRes = await adminClient.patch(`/api/v1/admin/employers/${target!.id}/verify`, {
      status: 'VERIFIED',
      decision: 'VERIFIED',
      approved: true,
    });
    expect(verifyRes.ok).toBe(true);
  }

  const jobIds: string[] = [];
  const jobTitles: string[] = [];
  for (const spec of jobsSpec) {
    const posting = buildJobPosting(spec);
    const jobRes = await employerClient.post<{ id?: string; job?: { id?: string } }>(
      '/api/v1/employer/jobs',
      posting,
    );
    expect(jobRes.ok, `Create job failed: ${jobRes.status} ${jobRes.rawText}`).toBe(true);
    const jobId = jobRes.data?.job?.id || jobRes.data?.id;
    expect(jobId).toBeTruthy();

    const modRes = await adminClient.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
      status: 'APPROVED',
      decision: 'APPROVED',
      approved: true,
      reason: 'Compliant Nigerian job posting',
    });
    expect(modRes.ok, `Moderate job failed: ${modRes.status}`).toBe(true);
    jobIds.push(jobId!);
    jobTitles.push(posting.title);
  }

  return { jobIds, jobTitles };
}

async function loginCandidateViaUi(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const scope = await resolveContentScope(page);
  await scope.getByLabel(/email/i).first().fill(email);
  await scope.getByLabel(/password/i).first().fill(password);
  await scope.getByRole('button', { name: /sign in|log in|login/i }).first().click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

test.describe('F19: Responsive Web App — Public Pages, Jobs Marketplace & Candidate Portal', () => {
  test('[Tier 1][F19] Public pages (Home, Pricing, FAQ, About BVODAC, Terms, Privacy) render Xjobs/BVODAC branding and pass BVODAC palette/font audit', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(/Xjobs/i);
      await expect(page.locator('body')).toContainText(/BVODAC/i);

      const homeAudit = await auditPageBvodacBranding(page);
      expect(homeAudit.violations).toEqual([]);
      expect(homeAudit.hasInterBodyFont).toBe(true);
      expect(homeAudit.hasPoppinsHeadingFont).toBe(true);
      expect(homeAudit.hasHorizontalOverflow).toBe(false);
      expect(homeAudit.passed).toBe(true);

      const publicPages: Array<{ name: RegExp; paths: string[]; expectedText: RegExp; audit: boolean }> = [
        { name: /pricing/i, paths: ['/pricing'], expectedText: /NGN|₦|pricing|plan/i, audit: true },
        { name: /faq/i, paths: ['/faq'], expectedText: /frequently asked|faq|question/i, audit: false },
        { name: /about/i, paths: ['/about', '/about-bvodac'], expectedText: /BVODAC/i, audit: false },
        { name: /terms/i, paths: ['/terms'], expectedText: /terms/i, audit: false },
        { name: /privacy/i, paths: ['/privacy'], expectedText: /privacy|NDPA/i, audit: true },
      ];

      for (const target of publicPages) {
        await navigateToRoute(page, target.name, target.paths);
        const currentPath = new URL(page.url()).pathname;
        expect(
          target.paths.some((p) => currentPath === p || currentPath.startsWith(`${p}/`)),
          `Expected URL path in [${target.paths.join(', ')}], got ${currentPath}`,
        ).toBe(true);

        const contentScope = await resolveContentScope(page);
        await expect(contentScope.getByRole('heading').first()).toBeVisible();
        await expect(contentScope).toContainText(target.expectedText);
        if (target.audit) {
          const res = await auditPageBvodacBranding(page);
          expect(res.violations).toEqual([]);
          expect(res.passed).toBe(true);
        }
      }

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F19] Public Contact Us page submits an enquiry and displays confirmation feedback', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('contact');
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await navigateToRoute(page, /contact/i, ['/contact', '/contact-us']);

      await expect(page.getByRole('heading').first()).toBeVisible();

      await requireFillFirstVisible(
        [
          page.getByLabel(/full name|your name|^name$/i).first(),
          page.getByPlaceholder(/name/i).first(),
        ],
        `Chinedu Okonkwo ${marker}`,
        'Contact Us fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        uniqueEmail('contact'),
        'Contact Us email',
      );
      await fillFirstVisible(
        [
          page.getByLabel(/subject|topic/i).first(),
          page.getByPlaceholder(/subject|topic/i).first(),
        ],
        `SME Hiring Enquiry ${marker}`,
      );
      await requireFillFirstVisible(
        [
          page.getByLabel(/message|enquiry|details/i).first(),
          page.getByPlaceholder(/message|enquiry/i).first(),
        ],
        `Requesting Nigerian SME onboarding details for ${marker}.`,
        'Contact Us message',
      );

      await page.getByRole('button', { name: /send|submit|contact/i }).first().click();
      await expect(
        page.getByText(/thank you|received|submitted|sent|confirmation|we will respond/i).first(),
      ).toBeVisible();

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F19] Jobs marketplace searches and filters seeded Nigerian jobs by keyword, location, work mode, and salary', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const lagosTag = uniqueId('lagosjob');
      const remoteTag = uniqueId('remotejob');
      const { jobTitles } = await seedApprovedEmployerAndJobs([
        {
          title: `Fintech Backend Engineer ${lagosTag}`,
          location: 'Lagos',
          industry: 'Fintech & Banking',
          workMode: 'HYBRID',
          salaryMin: 450_000,
          salaryMax: 850_000,
        },
        {
          title: `Cloud Platform Architect ${remoteTag}`,
          location: 'Remote',
          industry: 'Telecommunications & ICT',
          workMode: 'REMOTE',
          salaryMin: 1_200_000,
          salaryMax: 2_000_000,
        },
      ]);

      const lagosTitle = jobTitles[0]!;
      const remoteTitle = jobTitles[1]!;

      await page.goto('/jobs', { waitUntil: 'networkidle' });
      const searchBox = page
        .getByRole('searchbox')
        .or(page.getByPlaceholder(/search|job title|keyword/i))
        .or(page.getByLabel(/search|keyword/i))
        .first();
      await expect(searchBox).toBeVisible();

      await searchBox.fill(lagosTag);
      const searchBtn = page.getByRole('button', { name: /search|filter|apply/i }).first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }
      await expect(page.getByText(lagosTitle).first()).toBeVisible();
      await expect(page.getByText(remoteTitle)).toHaveCount(0);

      await searchBox.fill('');
      const workModeSelect = page.getByLabel(/work mode|mode/i).first();
      if (await workModeSelect.isVisible().catch(() => false)) {
        await workModeSelect.selectOption('REMOTE').catch(async () => {
          await searchBox.fill(remoteTag);
        });
      } else {
        await searchBox.fill(remoteTag);
      }
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }
      await expect(page.getByText(remoteTitle).first()).toBeVisible();

      if (await workModeSelect.isVisible().catch(() => false)) {
        await workModeSelect.selectOption('').catch(() => undefined);
      }
      await searchBox.fill(lagosTag);
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }
      await page.getByRole('link', { name: new RegExp(lagosTag, 'i') }).first().click();
      await page.waitForLoadState('domcontentloaded');

      await expect(page.getByRole('heading', { name: new RegExp(lagosTag, 'i') })).toBeVisible();
      await expect(page.locator('body')).toContainText(/Lagos/i);
      await expect(page.locator('body')).toContainText(/450,?000|NGN|₦/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F19] Candidate registers with explicit NDPA consent, updates profile, and uploads valid PDF CV', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const candidate = buildCandidateRegistration();
      const updatedHeadline = `Principal FinTech Engineer ${uniqueId('headline')}`;

      await page.goto('/register', { waitUntil: 'domcontentloaded' });
      const candidateRoleControl = page
        .getByRole('radio', { name: /candidate|job seeker/i })
        .or(page.getByRole('button', { name: /candidate|job seeker/i }))
        .first();
      if (await candidateRoleControl.isVisible().catch(() => false)) {
        await candidateRoleControl.click();
      }

      await requireFillFirstVisible(
        [page.getByLabel(/full name|name/i).first(), page.getByPlaceholder(/full name/i).first()],
        candidate.fullName,
        'Candidate registration fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        candidate.email,
        'Candidate registration email',
      );
      await fillFirstVisible(
        [page.getByLabel(/phone/i).first(), page.getByPlaceholder(/phone|\+234/i).first()],
        candidate.phone,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        candidate.password,
        'Candidate registration password',
      );

      const privacyCheckbox = page
        .getByRole('checkbox', { name: /privacy|ndpa|consent/i })
        .first();
      await expect(privacyCheckbox).toBeVisible();
      await privacyCheckbox.check();

      await page
        .getByRole('button', { name: /register|create.*account|sign up/i })
        .first()
        .click();
      await page.waitForLoadState('networkidle').catch(() => undefined);

      if (/\/register|\/login/i.test(page.url())) {
        const loginInput = page.getByLabel(/email/i).first();
        if (await loginInput.isVisible().catch(() => false)) {
          await loginCandidateViaUi(page, candidate.email, candidate.password);
        }
      }

      await navigateToRoute(page, /profile|candidate/i, [
        '/candidate/profile',
        '/candidate',
        '/profile',
      ]);

      await requireFillFirstVisible(
        [
          page.getByLabel(/headline|title|bio/i).first(),
          page.getByPlaceholder(/headline/i).first(),
        ],
        updatedHeadline,
        'Candidate profile headline',
      );

      const actionButtonSelector =
        'button:not([type="file"]), input[type="submit"], [role="button"]:not(input[type="file"])';
      const saveBtn = page
        .locator(actionButtonSelector)
        .filter({ hasText: /^save profile$|^update profile$/i })
        .first();
      const uploadOnlyBtn = page
        .locator(actionButtonSelector)
        .filter({ hasText: /upload/i })
        .filter({ hasNotText: /save|update/i })
        .first();

      let savedProfileBeforeTabSwitch = false;
      if ((await page.locator('input[type="file"]').count()) === 0) {
        if ((await saveBtn.count()) > 0 && (await saveBtn.isVisible().catch(() => false))) {
          const profilePutPromise = page.waitForResponse(
            (res) =>
              res.url().includes('/api/v1/candidate/profile') &&
              res.request().method() === 'PUT',
          );
          await saveBtn.click();
          const profilePutRes = await profilePutPromise;
          expect(profilePutRes.ok()).toBe(true);
          savedProfileBeforeTabSwitch = true;
        }
        const cvTabBtn = page
          .getByRole('button', { name: /cv\s*manager|manage\s*cv/i })
          .first();
        if ((await cvTabBtn.count()) > 0 && (await cvTabBtn.isVisible().catch(() => false))) {
          await cvTabBtn.click();
        }
      }

      const hasUploadOnlyBtn =
        (await uploadOnlyBtn.count()) > 0 &&
        (await uploadOnlyBtn.isVisible().catch(() => false));
      const hasInlineSaveBtn =
        !savedProfileBeforeTabSwitch &&
        (await saveBtn.count()) > 0 &&
        (await saveBtn.isVisible().catch(() => false));

      const cvUploadPromise = page
        .waitForResponse(
          (res) =>
            res.url().includes('/api/v1/candidate/cv') &&
            res.request().method() === 'POST',
          { timeout: 10_000 },
        )
        .catch(() => null);

      const fileInput = page.locator('input[type="file"]').first();
      await expect(fileInput).toBeAttached();
      await fileInput.setInputFiles({
        name: 'f19-candidate-cv.pdf',
        mimeType: 'application/pdf',
        buffer: createValidPdfBuffer('F19 Candidate Resume'),
      });

      if (hasUploadOnlyBtn) {
        await uploadOnlyBtn.click();
      } else if (hasInlineSaveBtn) {
        await saveBtn.click();
        if (
          (await uploadOnlyBtn.count()) > 0 &&
          (await uploadOnlyBtn.isVisible().catch(() => false))
        ) {
          await uploadOnlyBtn.click();
        }
      }

      const cvUploadRes = await cvUploadPromise;
      await page.waitForLoadState('networkidle').catch(() => undefined);
      let uploadedCvId: string | undefined;
      if (cvUploadRes) {
        expect([200, 201]).toContain(cvUploadRes.status());
        const cvBody = (await cvUploadRes.json().catch(() => null)) as {
          id?: string;
          cv?: { id?: string };
        } | null;
        uploadedCvId = cvBody?.cv?.id ?? cvBody?.id;
      }

      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('body')).toContainText(updatedHeadline);
      const cvLoadedText = await page.locator('body').textContent().catch(() => '');
      if (
        !/f19-candidate-cv\.pdf|cv\s+uploaded|download\s+cv|view\s+cv|replace\s+cv/i.test(
          cvLoadedText ?? '',
        )
      ) {
        const cvTabAfterReload = page
          .getByRole('button', { name: /cv\s*manager|manage\s*cv/i })
          .first();
        if (
          (await cvTabAfterReload.count()) > 0 &&
          (await cvTabAfterReload.isVisible().catch(() => false))
        ) {
          await cvTabAfterReload.click();
        }
      }
      await expect(page.locator('body')).toContainText(
        /f19-candidate-cv\.pdf|cv\s+uploaded|download\s+cv|view\s+cv|replace\s+cv/i,
      );

      if (!uploadedCvId) {
        const cvHref = await page
          .locator('a[href*="/api/v1/candidate/cv/"]')
          .first()
          .getAttribute('href')
          .catch(() => null);
        const match = cvHref?.match(/\/api\/v1\/candidate\/cv\/([0-9a-f-]+)/i);
        if (match?.[1]) {
          uploadedCvId = match[1];
        }
      }

      const candApi = createApiClient(env.apiUrl);
      const apiLogin = await candApi.post<{ accessToken?: string; token?: string }>(
        '/api/v1/auth/login',
        { email: candidate.email, password: candidate.password },
      );
      expect(apiLogin.ok).toBe(true);
      candApi.setToken((apiLogin.data.accessToken || apiLogin.data.token)!);
      const profileRes = await candApi.get<{
        headline?: string | null;
        profile?: { headline?: string | null };
      }>('/api/v1/candidate/profile');
      expect(profileRes.ok).toBe(true);
      const persistedHeadline =
        profileRes.data?.profile?.headline ?? profileRes.data?.headline;
      expect(persistedHeadline).toBe(updatedHeadline);
      expect(
        uploadedCvId,
        'Expected uploaded CV ID from POST /api/v1/candidate/cv or rendered CV link',
      ).toBeTruthy();
      const cvCheck = await candApi.get(`/api/v1/candidate/cv/${uploadedCvId}`);
      expect(cvCheck.status).toBe(200);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F19] Candidate saves a job, creates a job alert, applies to a job, and tracks application status', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('apply');
      const { jobIds, jobTitles } = await seedApprovedEmployerAndJobs([
        {
          title: `Payments Product Engineer ${marker}`,
          location: 'Lagos',
          industry: 'Fintech & Banking',
        },
      ]);
      const jobId = jobIds[0]!;
      const jobTitle = jobTitles[0]!;

      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await page.goto('/login', { waitUntil: 'domcontentloaded' });
      await loginCandidateViaUi(page, cand.email, cand.password);

      await page.goto(`/jobs/${jobId}`, { waitUntil: 'networkidle' });
      await expect(page.getByText(jobTitle).first()).toBeVisible();

      await page.getByRole('button', { name: /save job|save|bookmark/i }).first().click();
      await page.goto('/candidate', { waitUntil: 'networkidle' });
      const savedJobsTabBtn = page.getByRole('button', { name: /^saved jobs/i }).first();
      await expect(savedJobsTabBtn).toBeVisible();
      await savedJobsTabBtn.click();
      await expect(page.getByText(jobTitle).first()).toBeVisible();

      const alertsTabBtn = page.getByRole('button', { name: /^job alerts/i }).first();
      await expect(alertsTabBtn).toBeVisible();
      await alertsTabBtn.click();
      await fillFirstVisible(
        [page.getByLabel(/alert name/i).first(), page.getByPlaceholder(/lagos fintech/i).first()],
        `Lagos Payments Alert ${marker}`,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/keyword|query|role|title/i).first(), page.getByPlaceholder(/keyword|typescript/i).first()],
        'Payments',
        'Candidate job alert keyword',
      );
      const createAlertBtn = page
        .getByRole('button', { name: /save job alert|create alert|add alert|save alert/i })
        .first();
      await expect(createAlertBtn).toBeVisible();
      const createAlertPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/candidate/alerts') &&
          res.request().method() === 'POST',
      );
      await createAlertBtn.click();
      const createAlertRes = await createAlertPromise;
      expect(createAlertRes.ok()).toBe(true);
      await expect(page.locator('body')).toContainText(/Payments|Lagos/i);

      await page.goto(`/jobs/${jobId}`, { waitUntil: 'networkidle' });
      const applyTrigger = page.getByRole('button', { name: /apply now|apply/i }).first();
      await expect(applyTrigger).toBeVisible();
      await applyTrigger.click();
      const applyDialog = page.getByRole('dialog');
      const applyScope = (await applyDialog.isVisible({ timeout: 2_000 }).catch(() => false))
        ? applyDialog
        : page;
      const coverNote = applyScope.getByLabel(/cover|note|message/i).first();
      if (await coverNote.isVisible().catch(() => false)) {
        await coverNote.fill(`Experienced Nigerian payments engineer (${marker}).`);
      }
      const applyPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/jobs/${jobId}/apply`) &&
          res.request().method() === 'POST',
      );
      await applyScope
        .getByRole('button', { name: /submit application|apply/i })
        .last()
        .click();
      const applyRes = await applyPromise;
      expect(applyRes.ok()).toBe(true);
      await expect(
        page.getByText(/applied|submitted|application received/i).first(),
      ).toBeVisible();

      await page.goto('/candidate', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^applications/i }).first().click();
      await expect(page.getByText(jobTitle).first()).toBeVisible();
      await expect(page.locator('body')).toContainText(/SUBMITTED|APPLIED|PENDING/i);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 1][F19] Responsive layout across desktop and mobile viewports and NDPA consent/account-deletion lifecycle', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.setViewportSize({
        width: VIEWPORTS.desktop.width,
        height: VIEWPORTS.desktop.height,
      });
      await page.goto('/', { waitUntil: 'networkidle' });
      const desktopAudit = await auditPageBvodacBranding(page);
      expect(desktopAudit.hasHorizontalOverflow).toBe(false);
      expect(desktopAudit.passed).toBe(true);

      await page.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });
      await page.goto('/jobs', { waitUntil: 'networkidle' });
      const mobileAudit = await auditPageBvodacBranding(page);
      expect(mobileAudit.hasHorizontalOverflow).toBe(false);
      expect(mobileAudit.violations).toEqual([]);
      expect(mobileAudit.passed).toBe(true);

      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginCandidateViaUi(page, cand.email, cand.password);
      await page.goto('/candidate', { waitUntil: 'networkidle' });
      const privacyTab = page
        .getByRole('button', { name: /ndpa privacy|privacy & deletion/i })
        .first();
      if (await privacyTab.isVisible().catch(() => false)) {
        await privacyTab.click();
      }

      const jobAlertsToggle = page.getByRole('checkbox', { name: /job alert/i }).first();
      if (await jobAlertsToggle.isVisible().catch(() => false)) {
        const initialAlertsChecked = await jobAlertsToggle.isChecked();
        await jobAlertsToggle.click();
        expect(await jobAlertsToggle.isChecked()).toBe(!initialAlertsChecked);

        const saveConsentsBtn = page
          .getByRole('button', { name: /save consent|update consent|save preferences/i })
          .first();
        await expect(saveConsentsBtn).toBeVisible();
        await saveConsentsBtn.click();
        await page.waitForLoadState('networkidle').catch(() => undefined);

        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.getByRole('checkbox', { name: /job alert/i }).first()).toBeChecked({
          checked: !initialAlertsChecked,
        });
      } else {
        const jobAlertCard = page
          .locator('div')
          .filter({ has: page.getByText(/^Job Alert Emails$/i) })
          .filter({ has: page.getByRole('button') })
          .last();
        const consentBtn = jobAlertCard.getByRole('button').first();
        await expect(consentBtn).toBeVisible();
        const initialLabel = (await consentBtn.innerText()).trim();
        const expectedToggledRegex = /withdraw|granted/i.test(initialLabel)
          ? /opt in/i
          : /withdraw|granted/i;
        await consentBtn.click();
        await expect(consentBtn).toHaveText(expectedToggledRegex);

        await page.reload({ waitUntil: 'networkidle' });
        if (await privacyTab.isVisible().catch(() => false)) {
          await privacyTab.click();
        }
        const reloadedCard = page
          .locator('div')
          .filter({ has: page.getByText(/^Job Alert Emails$/i) })
          .filter({ has: page.getByRole('button') })
          .last();
        await expect(reloadedCard.getByRole('button').first()).toHaveText(expectedToggledRegex);
      }

      const inlinePasswordInput = page
        .getByLabel(/confirm password|current password|password/i)
        .last();
      if (await inlinePasswordInput.isVisible().catch(() => false)) {
        await inlinePasswordInput.fill(cand.password);
        await page.getByRole('button', { name: /delete.*account|erase.*account/i }).first().click();
      } else {
        await page
          .getByRole('button', { name: /delete.*account|erase.*personal data/i })
          .first()
          .click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const modalPasswordInput = dialog
          .getByLabel(/confirm password|current password|password/i)
          .first();
        await expect(modalPasswordInput).toBeVisible();
        await modalPasswordInput.fill(cand.password);
        const modalConfirmCheckbox = dialog.getByRole('checkbox').first();
        if (await modalConfirmCheckbox.isVisible().catch(() => false)) {
          await modalConfirmCheckbox.check();
        }
        const deletePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/account/delete') &&
            res.request().method() === 'POST',
        );
        await dialog.getByRole('button', { name: /confirm erasure|delete|erase/i }).first().click();
        const deleteRes = await deletePromise;
        expect(deleteRes.ok()).toBe(true);
      }
      await page.waitForLoadState('networkidle').catch(() => undefined);

      const postDeleteLogin = await candClient.post('/api/v1/auth/login', {
        email: cand.email,
        password: cand.password,
      });
      expect(postDeleteLogin.ok).toBe(false);
      expect([401, 403, 404]).toContain(postDeleteLogin.status);

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Registration form blocks submission when required NDPA privacy notice consent checkbox is unchecked', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const candidate = buildCandidateRegistration();
      await page.goto('/register', { waitUntil: 'domcontentloaded' });

      await requireFillFirstVisible(
        [page.getByLabel(/full name|name/i).first(), page.getByPlaceholder(/full name/i).first()],
        candidate.fullName,
        'Blocked registration fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        candidate.email,
        'Blocked registration email',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        candidate.password,
        'Blocked registration password',
      );

      const privacyCheckbox = page
        .getByRole('checkbox', { name: /privacy|ndpa|consent/i })
        .first();
      await expect(privacyCheckbox).toBeVisible();
      if (await privacyCheckbox.isChecked()) {
        await privacyCheckbox.uncheck();
      }

      const submitBtn = page
        .getByRole('button', { name: /register|create.*account|sign up/i })
        .first();
      await expect(submitBtn).toBeVisible();
      const submitDisabled = await submitBtn.isDisabled().catch(() => false);
      if (!submitDisabled) {
        await submitBtn.click();
      }

      const hasValidationFeedback =
        submitDisabled ||
        (await page
          .getByRole('alert')
          .or(
            page.getByText(
              /must\s+(?:accept|agree|consent)|consent.*required|required.*consent|privacy.*required|please\s+(?:accept|agree)|cannot\s+proceed|is required/i,
            ),
          )
          .or(page.locator('input:invalid, input[type="checkbox"]:invalid'))
          .first()
          .isVisible()
          .catch(() => false));
      expect(/\/register/i.test(page.url()) && hasValidationFeedback).toBe(true);
      await expect(
        page.getByText(/registration succeeded|account created|welcome to xjobs/i),
      ).toHaveCount(0);

      const client = createApiClient(env.apiUrl);
      const checkLogin = await client.post('/api/v1/auth/login', {
        email: candidate.email,
        password: candidate.password,
      });
      expect(checkLogin.ok).toBe(false);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Login form rejects invalid credentials with accessible error feedback and sets no auth session', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      await page.goto('/login', { waitUntil: 'domcontentloaded' });
      await page.getByLabel(/email/i).first().fill(uniqueEmail('nonexistent'));
      await page.getByLabel(/password/i).first().fill('WrongPassword#999!');
      await page.getByRole('button', { name: /sign in|log in|login/i }).first().click();

      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/invalid|incorrect|unauthorized|failed/i))
          .first(),
      ).toBeVisible();

      await page.goto('/candidate', { waitUntil: 'networkidle' });
      const contentScope = await resolveContentScope(page);
      const redirectedOrPrompted =
        /\/login|\/auth/i.test(page.url()) ||
        (await page.getByLabel(/password/i).first().isVisible().catch(() => false)) ||
        (await contentScope
          .getByRole('alert')
          .or(
            contentScope.getByText(
              /sign-?in required|authentication required|please sign in|unauthorized|access denied/i,
            ),
          )
          .first()
          .isVisible()
          .catch(() => false));
      expect(redirectedOrPrompted).toBe(true);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Jobs search shows clear empty state for no-match query and neutralizes XSS-like search text safely', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const payload = '<script>window.__f19Xss=1</script>__no_such_role_999';
      await page.goto('/jobs', { waitUntil: 'networkidle' });

      const searchBox = page
        .getByRole('searchbox')
        .or(page.getByPlaceholder(/search|job title|keyword/i))
        .or(page.getByLabel(/search|keyword/i))
        .first();
      await searchBox.fill(payload);

      const searchBtn = page.getByRole('button', { name: /search|filter|apply/i }).first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }

      await expect(
        page.getByText(/no jobs found|no matching jobs|0 results|no results/i).first(),
      ).toBeVisible();

      const xssTriggered = await page.evaluate(
        () => (window as unknown as { __f19Xss?: unknown }).__f19Xss,
      );
      expect(xssTriggered).toBeUndefined();
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Candidate CV upload UI rejects disguised executable (.exe as .pdf) and oversized (>5MB) files', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginCandidateViaUi(page, cand.email, cand.password);
      await navigateToRoute(page, /profile|candidate/i, ['/candidate/profile', '/candidate']);

      if ((await page.locator('input[type="file"]').count()) === 0) {
        const cvTabBtn = page
          .getByRole('button', { name: /cv\s*manager|manage\s*cv/i })
          .first();
        if ((await cvTabBtn.count()) > 0 && (await cvTabBtn.isVisible().catch(() => false))) {
          await cvTabBtn.click();
        }
      }

      const fileInput = page.locator('input[type="file"]').first();
      await expect(fileInput).toBeAttached();

      const actionButtonSelector =
        'button:not([type="file"]), input[type="submit"], [role="button"]:not(input[type="file"])';
      const uploadOnlyBtn = page
        .locator(actionButtonSelector)
        .filter({ hasText: /upload/i })
        .filter({ hasNotText: /save|update/i })
        .first();
      const saveBtn = page
        .locator(actionButtonSelector)
        .filter({ hasText: /save|update/i })
        .first();

      const disguisedAlertPattern =
        /invalid|unsupported|does not match|magic|corrupt|not a valid pdf|only pdf|rejected|failed|error/i;
      const disguisedTextPattern =
        /invalid.*(?:file|pdf|signature|format|type)|unsupported|does not match.*(?:pdf|magic)|corrupt|not a valid pdf|rejected|failed to upload|upload.*failed/i;
      const disguisedFeedback = page
        .getByRole('alert')
        .filter({ hasText: disguisedAlertPattern })
        .or(page.getByText(disguisedTextPattern))
        .first();

      const hasUploadOnlyBtn =
        (await uploadOnlyBtn.count()) > 0 &&
        (await uploadOnlyBtn.isVisible().catch(() => false));

      const disguisedResPromise = page
        .waitForResponse(
          (res) =>
            res.url().includes('/api/v1/candidate/cv') &&
            res.request().method() === 'POST',
          { timeout: 3_000 },
        )
        .catch(() => null);

      await fileInput.setInputFiles({
        name: 'disguised-malware.pdf',
        mimeType: 'application/pdf',
        buffer: createDisguisedFileBuffer('exe'),
      });

      let disguisedRes: Awaited<typeof disguisedResPromise> = null;
      if (hasUploadOnlyBtn) {
        await uploadOnlyBtn.click();
        disguisedRes = await disguisedResPromise;
        expect(
          disguisedRes,
          'Expected POST /api/v1/candidate/cv request when clicking Upload button',
        ).not.toBeNull();
      } else {
        disguisedRes = await Promise.race([
          disguisedResPromise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_000)),
        ]);
        if (!disguisedRes) {
          const hasClientRejection = await disguisedFeedback.isVisible().catch(() => false);
          if (
            !hasClientRejection &&
            (await saveBtn.count()) > 0 &&
            (await saveBtn.isVisible().catch(() => false))
          ) {
            await saveBtn.click();
            disguisedRes = await disguisedResPromise;
          }
        }
      }
      if (disguisedRes) {
        expect(disguisedRes.ok()).toBe(false);
        expect([400, 413, 415, 422]).toContain(disguisedRes.status());
      }
      await expect(disguisedFeedback).toBeVisible();

      const oversizedAlertPattern =
        /too large|exceeds|5\s*mb|file.*(?:too big|large)|maximum|oversiz|size.*limit|payload too large|413/i;
      const oversizedTextPattern =
        /too large|exceeds.*(?:5\s*mb|limit|size|bytes)|file.*(?:too big|too large)|maximum.*exceeded|oversiz|payload too large/i;
      const oversizedFeedback = page
        .getByRole('alert')
        .filter({ hasText: oversizedAlertPattern })
        .or(page.getByText(oversizedTextPattern))
        .first();

      const hasUploadOnlyBtnOversized =
        (await uploadOnlyBtn.count()) > 0 &&
        (await uploadOnlyBtn.isVisible().catch(() => false));

      const oversizedResPromise = page
        .waitForResponse(
          (res) =>
            res.url().includes('/api/v1/candidate/cv') &&
            res.request().method() === 'POST',
          { timeout: 3_000 },
        )
        .catch(() => null);

      await fileInput.setInputFiles({
        name: 'oversized-cv.pdf',
        mimeType: 'application/pdf',
        buffer: createOversizedPdfBuffer(),
      });

      let oversizedRes: Awaited<typeof oversizedResPromise> = null;
      if (hasUploadOnlyBtnOversized) {
        await uploadOnlyBtn.click();
        oversizedRes = await oversizedResPromise;
      } else {
        oversizedRes = await Promise.race([
          oversizedResPromise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_000)),
        ]);
        if (!oversizedRes) {
          const hasClientRejection = await oversizedFeedback.isVisible().catch(() => false);
          if (
            !hasClientRejection &&
            (await saveBtn.count()) > 0 &&
            (await saveBtn.isVisible().catch(() => false))
          ) {
            await saveBtn.click();
            oversizedRes = await oversizedResPromise;
          }
        }
      }
      if (oversizedRes) {
        expect(oversizedRes.ok()).toBe(false);
        expect([400, 413, 415, 422]).toContain(oversizedRes.status());
      }
      await expect(oversizedFeedback).toBeVisible();

      await page.reload({ waitUntil: 'networkidle' });
      const cvTabAfterReload = page
        .getByRole('button', { name: /cv\s*manager|manage\s*cv/i })
        .first();
      if (
        (await cvTabAfterReload.count()) > 0 &&
        (await cvTabAfterReload.isVisible().catch(() => false))
      ) {
        await cvTabAfterReload.click();
      }
      await expect(page.locator('body')).not.toContainText(
        /disguised-malware\.pdf|oversized-cv\.pdf|cv\s+uploaded|download\s+cv/i,
      );

      candClient.setToken(
        (regRes.data as { accessToken?: string; token?: string })?.accessToken || '',
      );
      if (!candClient.getToken()) {
        const loginRes = await candClient.post<{ accessToken?: string; token?: string }>(
          '/api/v1/auth/login',
          { email: cand.email, password: cand.password },
        );
        expect(loginRes.ok).toBe(true);
        candClient.setToken((loginRes.data.accessToken || loginRes.data.token)!);
      }
      const profileCheck = await candClient.get('/api/v1/candidate/profile');
      expect(profileCheck.status).toBe(200);

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Unauthenticated visitor accessing protected Candidate portal routes is gated to login without leaking private data', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const protectedRoutes = [
        '/candidate',
        '/candidate/applications',
      ];

      for (const routePath of protectedRoutes) {
        await page.goto(routePath, { waitUntil: 'networkidle' });
        const contentScope = await resolveContentScope(page);
        const gated =
          /\/login|\/auth/i.test(page.url()) ||
          (await page.getByLabel(/password/i).first().isVisible().catch(() => false)) ||
          (await contentScope
            .getByRole('alert')
            .or(
              contentScope.getByText(
                /sign-?in required|unauthorized|authentication required|please sign in|sign in to continue|log in to continue|access denied/i,
              ),
            )
            .first()
            .isVisible()
            .catch(() => false));
        expect(gated, `Route ${routePath} did not gate unauthenticated visitor`).toBe(true);
        await expect(
          page.getByRole('button', { name: /delete.*account|erase.*account/i }),
        ).toHaveCount(0);
      }

      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Account deletion UI rejects incorrect password confirmation and keeps candidate account active', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const cand = buildCandidateRegistration();
      const candClient = createApiClient(env.apiUrl);
      const regRes = await candClient.post('/api/v1/auth/register', cand);
      expect(regRes.ok).toBe(true);

      await loginCandidateViaUi(page, cand.email, cand.password);
      await page.goto('/candidate', { waitUntil: 'networkidle' });
      const privacyTab = page
        .getByRole('button', { name: /ndpa privacy|privacy & deletion/i })
        .first();
      await expect(privacyTab).toBeVisible();
      await privacyTab.click();

      const openDeleteModalBtn = page
        .getByRole('button', { name: /delete account & erase personal data/i })
        .first();
      await expect(openDeleteModalBtn).toBeVisible();
      await openDeleteModalBtn.click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const deletePasswordInput = dialog
        .getByLabel(/confirm password|current password|password/i)
        .first();
      await expect(deletePasswordInput).toBeVisible();
      await deletePasswordInput.fill('WrongConfirmation#123');
      const modalConfirmCheckbox = dialog.getByRole('checkbox').first();
      if (await modalConfirmCheckbox.isVisible().catch(() => false)) {
        await modalConfirmCheckbox.check();
      }
      await dialog.getByRole('button', { name: /confirm erasure|delete|erase/i }).first().click();

      await expect(
        dialog
          .getByRole('alert')
          .or(dialog.getByText(/incorrect|invalid|wrong password|failed/i))
          .first(),
      ).toBeVisible();

      const stillActiveRes = await candClient.post('/api/v1/auth/login', {
        email: cand.email,
        password: cand.password,
      });
      expect(stillActiveRes.ok).toBe(true);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 2][F19] Non-existent job detail route renders clean 404 state without uncaught pageerror', async ({
    page,
  }) => {
    const collectors = attachErrorCollectors(page);
    try {
      const missingSlug = uniqueId('missing-job-999');
      await page.goto(`/jobs/${missingSlug}`, { waitUntil: 'domcontentloaded' });
      await expect(
        page.getByText(/404|not found|job.*unavailable|does not exist/i).first(),
      ).toBeVisible();
      await expect(page.locator('body')).toContainText(/Xjobs/i);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });
});
