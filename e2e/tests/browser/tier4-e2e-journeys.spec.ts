import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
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
import { scanTextForBrandViolations } from '../../src/helpers/color-brand';
import { createValidPdfBuffer } from '../../src/helpers/files';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import {
  findPackageDir,
  readJsonSafe,
  readTextSafe,
  walkWorkspaceFiles,
  type PackageManifest,
} from '../../src/helpers/workspace-discovery';
import {
  buildCandidateRegistration,
  buildCareerServiceOrder,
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

function failIfMissing(absPath: string, description: string): string {
  expect(fs.existsSync(absPath), `Missing ${description}: ${absPath}`).toBe(true);
  return absPath;
}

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

async function waitForPageSettlement(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page
    .locator('[role="progressbar"], [aria-busy="true"], .animate-spin')
    .first()
    .waitFor({ state: 'detached', timeout: 8_000 })
    .catch(() => undefined);
  await page
    .getByText(/^\s*loading(?:\.\.\.|…)?\s*$/i)
    .first()
    .waitFor({ state: 'detached', timeout: 8_000 })
    .catch(() => undefined);
}

async function openMenuIfCollapsed(page: Page): Promise<void> {
  const menuBtn = page
    .getByRole('button', { name: /menu|navigation|sidebar|more|drawer|toggle|open nav/i })
    .first();
  if (await menuBtn.isVisible().catch(() => false)) {
    const expanded = await menuBtn.getAttribute('aria-expanded');
    if (expanded !== 'true') {
      await menuBtn.click();
    }
  }
}

async function navigateToRoute(
  page: Page,
  baseUrl: string,
  linkName: RegExp,
  candidatePaths: string[],
): Promise<void> {
  const prevPath = new URL(page.url()).pathname;
  const alreadyOnTarget = candidatePaths.some(
    (p) => prevPath === p || prevPath.startsWith(`${p}/`),
  );

  const navTarget = page
    .getByRole('link', { name: linkName })
    .or(page.getByRole('button', { name: linkName }))
    .or(page.getByRole('tab', { name: linkName }))
    .first();

  const clickAndWait = async (): Promise<void> => {
    const href = await navTarget.getAttribute('href').catch(() => null);
    await navTarget.click();
    if (!alreadyOnTarget && href && href !== '#' && !href.startsWith('javascript:')) {
      await page
        .waitForURL((u) => u.pathname !== prevPath, { timeout: 5_000 })
        .catch(() => undefined);
    }
    await waitForPageSettlement(page);
  };

  if (await navTarget.isVisible().catch(() => false)) {
    await clickAndWait();
    if (alreadyOnTarget || new URL(page.url()).pathname !== prevPath) {
      return;
    }
  }

  await openMenuIfCollapsed(page);
  if (await navTarget.isVisible().catch(() => false)) {
    await clickAndWait();
    if (alreadyOnTarget || new URL(page.url()).pathname !== prevPath) {
      return;
    }
  }

  const failures: string[] = [];
  for (const relPath of candidatePaths) {
    const response = await page.goto(`${baseUrl}${relPath}`, {
      waitUntil: 'domcontentloaded',
    });
    if (!response || response.status() < 400) {
      await waitForPageSettlement(page);
      return;
    }
    failures.push(`${relPath} -> HTTP ${response.status()}`);
  }
  throw new Error(
    `Failed to navigate to route matching ${String(linkName)} on ${baseUrl}; candidatePaths failed: ${failures.join(', ')}`,
  );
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

async function verifyComputedBvodacPalettePresence(
  page: Page,
  routeLabel: string,
): Promise<void> {
  const paletteHits = await page.evaluate(() => {
    const colorProps = [
      'color',
      'backgroundColor',
      'borderTopColor',
      'borderRightColor',
      'borderBottomColor',
      'borderLeftColor',
      'fill',
      'stroke',
    ] as const;
    const foundNavy = new Set<string>();
    const foundCrimson = new Set<string>();
    const elements = Array.from(document.querySelectorAll('*')).slice(0, 1_500);

    for (const el of elements) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      for (const prop of colorProps) {
        const val = (style[prop] || '').replace(/\s+/g, '').toLowerCase();
        if (val.includes('rgb(20,39,78)') || val.includes('rgba(20,39,78,')) {
          foundNavy.add(prop);
        }
        if (val.includes('rgb(213,45,58)') || val.includes('rgba(213,45,58,')) {
          foundCrimson.add(prop);
        }
      }
    }
    return {
      hasNavy: foundNavy.size > 0,
      hasCrimson: foundCrimson.size > 0,
    };
  });

  expect(
    paletteHits.hasNavy,
    `Expected BVODAC deep navy #14274E (rgb(20, 39, 78)) in computed styles on ${routeLabel}`,
  ).toBe(true);
  expect(
    paletteHits.hasCrimson,
    `Expected BVODAC crimson #D52D3A (rgb(213, 45, 58)) in computed styles on ${routeLabel}`,
  ).toBe(true);
}

async function authenticateAdminApi(): Promise<{
  client: ApiClient;
  email: string;
  password: string;
  totpSecret: string;
}> {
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
      admin.setToken((loginRes.data.accessToken || loginRes.data.token)!);
      return {
        client: admin,
        email: candidate.email,
        password: candidate.password,
        totpSecret: candidate.totpSecret,
      };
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
    const verifyRes = await admin.post<{ accessToken?: string; token?: string }>(
      '/api/v1/auth/mfa/verify',
      {
        challengeToken: challenge,
        mfaChallengeToken: challenge,
        code,
        token: code,
      },
    );
    expect(verifyRes.ok, `Admin MFA verify failed: HTTP ${verifyRes.status}`).toBe(true);
    const accessToken = verifyRes.data?.accessToken || verifyRes.data?.token;
    expect(accessToken).toBeTruthy();
    admin.setToken(accessToken!);
    return {
      client: admin,
      email: candidate.email,
      password: candidate.password,
      totpSecret: entry!.secret,
    };
  }

  throw new Error('Unable to authenticate seeded SUPER_ADMIN credentials against API.');
}

async function loginAdminViaUi(page: Page): Promise<void> {
  const adminCreds = await authenticateAdminApi();

  await page.goto(`${env.adminUrl}/login`, { waitUntil: 'domcontentloaded' });
  if (!(await page.getByLabel(/email/i).first().isVisible().catch(() => false))) {
    await page.goto(env.adminUrl, { waitUntil: 'domcontentloaded' });
  }
  await waitForPageSettlement(page);

  await requireFillFirstVisible(
    [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
    adminCreds.email,
    'Admin UI email',
  );
  await requireFillFirstVisible(
    [page.getByLabel(/password/i).first(), page.getByPlaceholder(/password/i).first()],
    adminCreds.password,
    'Admin UI password',
  );
  await page
    .getByRole('button', { name: /sign in|log in|login|continue/i })
    .first()
    .click();
  await waitForPageSettlement(page);

  const totpInput = page
    .getByLabel(/totp|mfa|authenticator|otp|verification code|6-digit/i)
    .or(page.getByPlaceholder(/000000|code|totp|otp/i))
    .first();

  await expect(totpInput).toBeVisible();
  const bodyText = await page.locator('body').innerText();
  let effectiveSecret =
    readCachedTotpEntry(adminCreds.email)?.secret || adminCreds.totpSecret;

  const otpUriMatch = /otpauth:\/\/totp\/[^\s"'<>]+/i.exec(bodyText);
  if (otpUriMatch) {
    effectiveSecret = parseOtpAuthUri(otpUriMatch[0]).secret;
  } else {
    const labeledSecretMatch =
      /(?:secret(?:\s*key)?|manual\s*(?:key|code|entry|setup))\s*[:\-]?\s*([A-Z2-7]{16,64})\b/i.exec(
        bodyText,
      );
    if (labeledSecretMatch?.[1]) {
      effectiveSecret = labeledSecretMatch[1].toUpperCase();
    }
  }

  const code = generateTotp(effectiveSecret);
  await totpInput.fill(code);
  await page
    .getByRole('button', { name: /verify|confirm|submit|sign in|complete/i })
    .first()
    .click();
  await waitForPageSettlement(page);
  await expect(totpInput).toBeHidden();
}

async function seedApprovedJobsForUi(
  jobsSpec: Array<Record<string, unknown>>,
): Promise<{ jobIds: string[]; jobTitles: string[] }> {
  const empPayload = buildEmployerRegistration('sme', {
    companySize: 'SME_11_50',
  });
  const empClient = createApiClient(env.apiUrl);
  const regRes = await empClient.post<{
    accessToken?: string;
    token?: string;
    employer?: { id?: string };
    user?: { id?: string; employerId?: string };
  }>('/api/v1/auth/register', empPayload);
  expect(regRes.ok, `Employer register failed: ${regRes.status}`).toBe(true);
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

  const { client: adminClient } = await authenticateAdminApi();
  const verifyRes = await adminClient.patch(
    `/api/v1/admin/employers/${employerId}/verify`,
    {
      status: 'VERIFIED',
      decision: 'VERIFIED',
      approved: true,
    },
  );
  expect(verifyRes.ok).toBe(true);

  const jobIds: string[] = [];
  const jobTitles: string[] = [];
  for (const spec of jobsSpec) {
    const { currency: rawCurrency, ...restSpec } = spec;
    const rawPosting = buildJobPosting({
      requirements: '3+ years TypeScript, PostgreSQL, and Nigerian FinTech APIs.',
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
    const jobRes = await empClient.post<{ id?: string; job?: { id?: string } }>(
      '/api/v1/employer/jobs',
      posting,
    );
    expect(jobRes.ok).toBe(true);
    const jobId = (jobRes.data?.job?.id || jobRes.data?.id)!;
    const modRes = await adminClient.patch(`/api/v1/admin/jobs/${jobId}/moderate`, {
      status: 'APPROVED',
      decision: 'APPROVED',
      approved: true,
    });
    expect(modRes.ok).toBe(true);
    jobIds.push(jobId);
    jobTitles.push(posting.title);
  }
  return { jobIds, jobTitles };
}

test.describe('Tier 4: Full Browser & Mobile Cross-Platform E2E Journeys', () => {
  test('[Tier 4][Scenario 11][F4][F5][F19][F20][F21][F22] Full Browser End-to-End UI Journey + BVODAC Brand & Low-Bandwidth Audit', async ({
    browser,
    page,
  }) => {
    test.setTimeout(120_000);
    const collectors = attachErrorCollectors(page);
    let adminContext: BrowserContext | null = null;
    let adminCollectors: ReturnType<typeof attachErrorCollectors> | null = null;

    const failedAssetResponses: string[] = [];
    const serverErrorResponses: string[] = [];
    const externalFontRequests: string[] = [];
    const homeAssetSizes: number[] = [];
    let recordingHomeBandwidth = false;

    const onRequest = (req: { url: () => string }) => {
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(req.url())) {
        externalFontRequests.push(req.url());
      }
    };

    const onResponse = async (res: {
      url: () => string;
      status: () => number;
      request: () => { resourceType: () => string };
      body: () => Promise<Buffer>;
    }) => {
      const status = res.status();
      if (status >= 500) {
        serverErrorResponses.push(`${status} ${res.url()}`);
      }
      const rType = res.request().resourceType();
      if (status >= 400 && (rType === 'stylesheet' || rType === 'font')) {
        failedAssetResponses.push(`${status} ${rType} ${res.url()}`);
      }
      if (recordingHomeBandwidth) {
        try {
          const buf = await res.body();
          homeAssetSizes.push(buf.length);
        } catch {
          // Ignore opaque/redirected bodies without readable buffer
        }
      }
    };

    page.on('request', onRequest);
    page.on('response', onResponse);

    try {
      await page.setViewportSize({
        width: VIEWPORTS.desktop.width,
        height: VIEWPORTS.desktop.height,
      });

      recordingHomeBandwidth = true;
      await page.goto(`${env.webUrl}/`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      recordingHomeBandwidth = false;

      expect(await page.title()).toMatch(/Xjobs/i);
      const totalHomeBytes = homeAssetSizes.reduce((acc, n) => acc + n, 0);
      expect(totalHomeBytes).toBeLessThan(3_500_000);
      for (const size of homeAssetSizes) {
        expect(size).toBeLessThanOrEqual(1_500_000);
      }

      const desktopRoutes = [
        '/',
        '/jobs',
        '/career-services',
        '/talent',
        '/academy',
        '/hr-solutions',
        '/partnerships',
        '/privacy',
      ];
      for (const route of desktopRoutes) {
        await page.goto(`${env.webUrl}${route}`, { waitUntil: 'networkidle' });
        await waitForPageSettlement(page);
        const bodyText = await page.locator('body').innerText();
        expect(bodyText).toMatch(/Xjobs/i);
        expect(bodyText).not.toMatch(/\b(?:Lorem\s+ipsum|TBD|FIXME)\b/i);

        if (route === '/talent') {
          expect(bodyText).toMatch(/Talent Network/i);
          expect(bodyText).toMatch(/Community/i);
          const communityTab = page.getByRole('button', { name: /community/i }).first();
          await expect(communityTab).toBeVisible();
          await communityTab.click();
          await waitForPageSettlement(page);
          await expect(page.locator('body')).toContainText(/Community/i);
          const directoryTab = page.getByRole('button', { name: /talent directory/i }).first();
          if (await directoryTab.isVisible().catch(() => false)) {
            await directoryTab.click();
            await waitForPageSettlement(page);
          }
        }
        if (route === '/' || route === '/privacy') {
          expect(bodyText).toMatch(/BVODAC/i);
        }
        if (route === '/' || route === '/jobs' || route === '/career-services') {
          const audit = await auditPageBvodacBranding(page);
          expect(audit.violations, `Brand violations on ${route}`).toEqual([]);
          expect(audit.hasInterBodyFont).toBe(true);
          expect(audit.hasPoppinsHeadingFont).toBe(true);
          expect(audit.hasHorizontalOverflow).toBe(false);
          expect(audit.passed).toBe(true);
        }
        if (route === '/' || route === '/jobs') {
          await verifyComputedBvodacPalettePresence(page, `web ${route}`);
        }
      }

      await page.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });
      for (const route of ['/', '/jobs', '/academy', '/hr-solutions', '/partnerships']) {
        await page.goto(`${env.webUrl}${route}`, { waitUntil: 'networkidle' });
        await waitForPageSettlement(page);
        const mobAudit = await auditPageBvodacBranding(page);
        expect(mobAudit.violations).toEqual([]);
        expect(mobAudit.hasHorizontalOverflow).toBe(false);
        expect(mobAudit.passed).toBe(true);
      }

      adminContext = await browser.newContext({
        baseURL: env.adminUrl,
        viewport: { width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height },
      });
      const adminPage = await adminContext.newPage();
      adminCollectors = attachErrorCollectors(adminPage);

      await loginAdminViaUi(adminPage);
      await waitForPageSettlement(adminPage);
      await expect(adminPage.locator('body')).toContainText(/Xjobs|BVODAC/i);

      const adminDesktopAudit = await auditPageBvodacBranding(adminPage);
      expect(adminDesktopAudit.violations).toEqual([]);
      expect(adminDesktopAudit.hasInterBodyFont).toBe(true);
      expect(adminDesktopAudit.hasPoppinsHeadingFont).toBe(true);
      expect(adminDesktopAudit.hasHorizontalOverflow).toBe(false);
      expect(adminDesktopAudit.passed).toBe(true);
      await verifyComputedBvodacPalettePresence(adminPage, 'admin desktop');

      await adminPage.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });
      await waitForPageSettlement(adminPage);
      const adminMobAudit = await auditPageBvodacBranding(adminPage);
      expect(adminMobAudit.violations).toEqual([]);
      expect(adminMobAudit.hasHorizontalOverflow).toBe(false);
      expect(adminMobAudit.passed).toBe(true);

      expect(externalFontRequests).toEqual([]);
      expect(serverErrorResponses).toEqual([]);
      expect(failedAssetResponses).toEqual([]);
      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
      expect(adminCollectors.consoleErrors).toEqual([]);
      expect(adminCollectors.pageErrors).toEqual([]);
    } finally {
      page.off('request', onRequest);
      page.off('response', onResponse);
      collectors.detach();
      adminCollectors?.detach();
      if (adminContext) {
        await adminContext.close();
      }
    }
  });

  test('[Tier 4][Scenario 12][F4][F5][F23] Mobile Capacitor 7 Cross-Platform Journey', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const mobileDir =
      findPackageDir(env.workspaceRoot, '@xjobs/mobile', 'apps/mobile') ??
      path.join(env.workspaceRoot, 'apps', 'mobile');
    failIfMissing(mobileDir, 'apps/mobile directory');

    const pkg = readJsonSafe<PackageManifest>(
      failIfMissing(path.join(mobileDir, 'package.json'), 'apps/mobile/package.json'),
    );
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    for (const capPkg of [
      '@capacitor/core',
      '@capacitor/cli',
      '@capacitor/android',
      '@capacitor/ios',
    ]) {
      expect(deps[capPkg]).toMatch(/(?:\^|~|>=)?\s*7(?:\.|\b)/);
    }

    const capConfig = [
      'capacitor.config.ts',
      'capacitor.config.js',
      'capacitor.config.mjs',
      'capacitor.config.json',
    ]
      .map((name) => path.join(mobileDir, name))
      .find((p) => fs.existsSync(p));
    expect(capConfig, 'Missing capacitor.config.*').toBeDefined();
    const capText = readTextSafe(capConfig!) ?? '';
    expect(capText).toMatch(/appName\s*[:=]\s*(?:['"`]Xjobs['"`]|BRAND_CONFIG\.productName)/);
    expect(capText).toMatch(/webDir\s*[:=]\s*['"`]dist['"`]/);
    expect(capText).not.toMatch(/com\.example|io\.ionic\.starter/i);

    const stringsXml = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'Android strings.xml',
    );
    expect(readTextSafe(stringsXml) ?? '').toMatch(/<string\s+name="app_name">Xjobs<\/string>/);

    const manifestPath = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'AndroidManifest.xml',
    );
    const manifestText = readTextSafe(manifestPath) ?? '';
    expect(manifestText).toContain('android.permission.INTERNET');
    expect(manifestText).toContain('@string/app_name');
    expect(manifestText).not.toMatch(/android:debuggable\s*=\s*["']true["']/i);

    const gradleCombined = [
      readTextSafe(
        failIfMissing(path.join(mobileDir, 'android', 'build.gradle'), 'android/build.gradle'),
      ) ?? '',
      readTextSafe(
        failIfMissing(
          path.join(mobileDir, 'android', 'app', 'build.gradle'),
          'android/app/build.gradle',
        ),
      ) ?? '',
      readTextSafe(path.join(mobileDir, 'android', 'app', 'capacitor.build.gradle')) ?? '',
      readTextSafe(path.join(mobileDir, 'android', 'variables.gradle')) ?? '',
      readTextSafe(path.join(mobileDir, 'android', 'gradle.properties')) ?? '',
    ].join('\n');
    expect(gradleCombined).toMatch(/(?:compileSdk|compileSdkVersion)\s*(?:=|\s)\s*36\b/);
    expect(gradleCombined).toMatch(/VERSION_21|JavaLanguageVersion\.of\(21\)/);

    const infoPlist = failIfMissing(
      path.join(mobileDir, 'ios', 'App', 'App', 'Info.plist'),
      'iOS Info.plist',
    );
    expect(readTextSafe(infoPlist) ?? '').toMatch(
      /<key>CFBundleDisplayName<\/key>\s*<string>Xjobs<\/string>/,
    );

    const iosFiles = walkWorkspaceFiles(path.join(mobileDir, 'ios'), {
      excludeDirs: ['node_modules', '.git', '.build', 'DerivedData'],
    });
    expect(iosFiles.some((f) => path.basename(f) === 'Package.swift')).toBe(true);
    expect(iosFiles.filter((f) => /^Podfile(?:\.lock)?$/i.test(path.basename(f)))).toEqual([]);

    const distIndex = failIfMissing(
      path.join(mobileDir, 'dist', 'index.html'),
      'apps/mobile/dist/index.html',
    );
    const androidIndex = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html'),
      'Android public/index.html',
    );
    const iosIndex = failIfMissing(
      path.join(mobileDir, 'ios', 'App', 'App', 'public', 'index.html'),
      'iOS public/index.html',
    );
    for (const htmlFile of [distIndex, androidIndex, iosIndex]) {
      expect(scanTextForBrandViolations(readTextSafe(htmlFile) ?? '', htmlFile)).toEqual([]);
    }

    const collectors = attachErrorCollectors(page);
    try {
      const marker = uniqueId('mobsc12');
      const { jobTitles } = await seedApprovedJobsForUi([
        {
          title: `Mobile Lagos Engineer ${marker}`,
          location: 'Lagos',
          workMode: 'HYBRID',
        },
      ]);
      const jobTitle = jobTitles[0]!;

      await page.setViewportSize({
        width: VIEWPORTS.mobile.width,
        height: VIEWPORTS.mobile.height,
      });
      await page.goto(env.mobileUrl, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);

      const mobAudit = await auditPageBvodacBranding(page);
      expect(mobAudit.violations).toEqual([]);
      expect(mobAudit.hasInterBodyFont).toBe(true);
      expect(mobAudit.hasPoppinsHeadingFont).toBe(true);
      expect(mobAudit.hasHorizontalOverflow).toBe(false);
      expect(mobAudit.passed).toBe(true);
      await verifyComputedBvodacPalettePresence(page, 'mobile preview home');

      const cand = buildCandidateRegistration();
      await navigateToRoute(page, env.mobileUrl, /register|sign up|account/i, [
        '/register',
        '/account',
      ]);
      const createAccountTab = page.getByRole('button', { name: /^create account$/i }).first();
      if (await createAccountTab.isVisible().catch(() => false)) {
        await createAccountTab.click();
        await waitForPageSettlement(page);
      }
      await requireFillFirstVisible(
        [page.getByLabel(/full name|name/i).first(), page.getByPlaceholder(/full name/i).first()],
        cand.fullName,
        'Mobile registration fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        cand.email,
        'Mobile registration email',
      );
      await fillFirstVisible(
        [page.getByLabel(/phone/i).first(), page.getByPlaceholder(/phone/i).first()],
        cand.phone,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        cand.password,
        'Mobile registration password',
      );
      const consentBox = page
        .getByRole('checkbox', { name: /privacy|ndpa|consent/i })
        .first();
      await expect(consentBox).toBeVisible();
      await consentBox.check();
      const mobileRegPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/auth/register') &&
          res.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: /register|create.*account|sign up/i })
        .last()
        .click();
      const mobileRegRes = await mobileRegPromise;
      expect(mobileRegRes.ok()).toBe(true);
      await waitForPageSettlement(page);

      const bottomNav = page.getByRole('navigation', { name: /primary mobile navigation/i });
      await bottomNav.getByRole('button', { name: /^jobs$/i }).click();
      await waitForPageSettlement(page);
      const searchBox = page
        .getByLabel(/search jobs/i)
        .or(page.getByRole('searchbox'))
        .or(page.getByPlaceholder(/title|search|job|keyword/i))
        .first();
      await expect(searchBox).toBeVisible();
      await searchBox.fill(marker);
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
      const mobileApplyDialog = page.getByRole('dialog');
      if (await mobileApplyDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await mobileApplyDialog
          .getByRole('button', { name: /submit application/i })
          .first()
          .click();
        await waitForPageSettlement(page);
      }
      await expect(
        page.getByText(/applied|submitted|application received/i).first(),
      ).toBeVisible();

      await page.setViewportSize({
        width: VIEWPORTS.smallAndroid.width,
        height: VIEWPORTS.smallAndroid.height,
      });

      const screens: Array<[RegExp, string[], RegExp]> = [
        [/career/i, ['/career-services', '/careers'], /NGN|₦/i],
        [/employer/i, ['/employers', '/employer'], /employer|company|kyb/i],
        [/academy/i, ['/academy'], /academy|training|certificate/i],
        [/hr solutions|hr/i, ['/hr-solutions', '/hr'], /HR|handbook|onboarding/i],
        [/partner/i, ['/partnerships'], /partner/i],
        [/ndpa privacy/i, ['/ndpa-privacy'], /NDPA|privacy|consent/i],
      ];

      for (const [navRx, paths, expectedRx] of screens) {
        await navigateToRoute(page, env.mobileUrl, navRx, paths);
        await expect(page.locator('body')).toContainText(expectedRx);
        const smallAudit = await auditPageBvodacBranding(page);
        expect(smallAudit.hasHorizontalOverflow).toBe(false);
        expect(smallAudit.violations).toEqual([]);
      }

      expect(collectors.consoleErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 4][Scenario 1][UI][F8][F9][F10][F18][F19] Full UI Candidate Job Hunt, Career Service Order & NDPA Account Deletion Journey on Web', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const collectors = attachErrorCollectors(page);
    try {
      const lagosTag = uniqueId('sc1ui-lag');
      const remoteTag = uniqueId('sc1ui-rem');
      const { jobIds, jobTitles } = await seedApprovedJobsForUi([
        {
          title: `Lagos FinTech Backend ${lagosTag}`,
          location: 'Lagos',
          industry: 'Fintech & Banking',
          workMode: 'HYBRID',
          salaryMin: 450_000,
          salaryMax: 850_000,
        },
        {
          title: `Remote ICT Architect ${remoteTag}`,
          location: 'Remote',
          industry: 'Telecommunications & ICT',
          workMode: 'REMOTE',
          salaryMin: 1_200_000,
          salaryMax: 2_000_000,
        },
      ]);
      const lagosJobId = jobIds[0]!;
      const lagosJobTitle = jobTitles[0]!;
      const remoteJobTitle = jobTitles[1]!;

      const candidate = buildCandidateRegistration();
      await page.goto(`${env.webUrl}/register`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);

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
        'Candidate fullName',
      );
      await requireFillFirstVisible(
        [page.getByLabel(/email/i).first(), page.getByPlaceholder(/email/i).first()],
        candidate.email,
        'Candidate email',
      );
      await fillFirstVisible(
        [page.getByLabel(/phone/i).first(), page.getByPlaceholder(/phone|\+234/i).first()],
        candidate.phone,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/^password/i).first(), page.getByPlaceholder(/password/i).first()],
        candidate.password,
        'Candidate password',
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
      await waitForPageSettlement(page);

      await navigateToRoute(page, env.webUrl, /profile|candidate/i, [
        '/candidate/profile',
        '/candidate',
      ]);
      const headline = `Senior FinTech Engineer ${uniqueId('hl')}`;
      await requireFillFirstVisible(
        [page.getByLabel(/headline|title|bio/i).first(), page.getByPlaceholder(/headline/i).first()],
        headline,
        'Candidate headline',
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
          await waitForPageSettlement(page);
        }
      }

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
        name: 'sc1-candidate-cv.pdf',
        mimeType: 'application/pdf',
        buffer: createValidPdfBuffer('Scenario 1 UI Candidate CV'),
      });

      if (savedProfileBeforeTabSwitch) {
        if ((await uploadOnlyBtn.count()) > 0 && (await uploadOnlyBtn.isVisible().catch(() => false))) {
          await uploadOnlyBtn.click();
        }
      } else if (await saveBtn.isVisible().catch(() => false)) {
        await saveBtn.click();
        if (await uploadOnlyBtn.isVisible().catch(() => false)) {
          await uploadOnlyBtn.click();
        }
      } else if (await uploadOnlyBtn.isVisible().catch(() => false)) {
        await uploadOnlyBtn.click();
      }
      const cvUploadRes = await cvUploadPromise;
      await waitForPageSettlement(page);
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
      await waitForPageSettlement(page);
      await expect(page.locator('body')).toContainText(headline);
      const cvLoadedText = await page.locator('body').textContent().catch(() => '');
      if (
        !/sc1-candidate-cv\.pdf|cv\s+uploaded|download\s+cv|view\s+cv|replace\s+cv/i.test(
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
          await waitForPageSettlement(page);
        }
      }
      await expect(page.locator('body')).toContainText(
        /sc1-candidate-cv\.pdf|cv\s+uploaded|download\s+cv|view\s+cv|replace\s+cv/i,
      );

      const apiCand = createApiClient(env.apiUrl);
      const apiLogin = await apiCand.post<{ accessToken?: string; token?: string }>(
        '/api/v1/auth/login',
        { email: candidate.email, password: candidate.password },
      );
      expect(apiLogin.ok).toBe(true);
      apiCand.setToken((apiLogin.data.accessToken || apiLogin.data.token)!);
      const profRes = await apiCand.get<{
        headline?: string | null;
        profile?: { headline?: string | null };
      }>('/api/v1/candidate/profile');
      expect(profRes.ok).toBe(true);
      const persistedHeadline = profRes.data?.profile?.headline ?? profRes.data?.headline;
      expect(persistedHeadline).toBe(headline);
      if (uploadedCvId) {
        const cvCheck = await apiCand.get(`/api/v1/candidate/cv/${uploadedCvId}`);
        expect(cvCheck.status).toBe(200);
      }

      await page.goto(`${env.webUrl}/jobs`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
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
      await expect(page.getByText(lagosJobTitle).first()).toBeVisible();
      await expect(page.getByText(remoteJobTitle)).toHaveCount(0);

      await page.goto(`${env.webUrl}/jobs/${lagosJobId}`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      await page.getByRole('button', { name: /save job|save|bookmark/i }).first().click();
      await waitForPageSettlement(page);

      await page.goto(`${env.webUrl}/candidate`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      const savedJobsTab = page.getByRole('button', { name: /^saved jobs/i }).first();
      await expect(savedJobsTab).toBeVisible();
      await savedJobsTab.click();
      await expect(page.getByText(lagosJobTitle).first()).toBeVisible();

      const alertsTab = page.getByRole('button', { name: /^job alerts/i }).first();
      await expect(alertsTab).toBeVisible();
      await alertsTab.click();
      await fillFirstVisible(
        [page.getByLabel(/alert name/i).first(), page.getByPlaceholder(/lagos fintech/i).first()],
        `Lagos FinTech Alert ${lagosTag}`,
      );
      await requireFillFirstVisible(
        [page.getByLabel(/keyword|query|role|title/i).first(), page.getByPlaceholder(/keyword/i).first()],
        lagosTag,
        'Job alert keyword',
      );
      const createAlertPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/candidate/alerts') &&
          res.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: /save job alert|create alert|add alert|save alert/i })
        .first()
        .click();
      const createAlertRes = await createAlertPromise;
      expect(createAlertRes.ok()).toBe(true);
      await expect(page.locator('body')).toContainText(new RegExp(lagosTag, 'i'));

      await page.goto(`${env.webUrl}/jobs/${lagosJobId}`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      await page.getByRole('button', { name: /apply now|apply/i }).first().click();
      const applyDialog = page.getByRole('dialog');
      const applyScope = (await applyDialog.isVisible({ timeout: 2_000 }).catch(() => false))
        ? applyDialog
        : page;
      const applyPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/jobs/${lagosJobId}/apply`) &&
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

      await navigateToRoute(page, env.webUrl, /applications/i, ['/candidate/applications']);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByText(lagosJobTitle).first()).toBeVisible();
      await expect(page.locator('body')).toContainText(/SUBMITTED|APPLIED|PENDING/i);

      await page.goto(`${env.webUrl}/career-services`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      const orderMarker = uniqueId('sc1cs');
      const orderSpec = buildCareerServiceOrder({
        targetRole: `Staff FinTech Engineer ${orderMarker}`,
      });
      const selectServiceBtn = page
        .getByRole('button', { name: /^order service$/i })
        .first();
      await expect(selectServiceBtn).toBeVisible();
      await selectServiceBtn.click();
      const orderDialog = page.getByRole('dialog');
      await expect(orderDialog).toBeVisible();
      const orderScope = orderDialog;
      await requireFillFirstVisible(
        [
          orderScope.getByLabel(/target role|role/i).first(),
          orderScope.getByPlaceholder(/target role|role|fintech/i).first(),
        ],
        orderSpec.targetRole,
        'Career service targetRole',
      );
      const createOrderPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/career-services/orders') &&
          res.request().method() === 'POST',
      );
      await orderScope
        .getByRole('button', { name: /confirm order|place order|submit order|checkout|pay|request/i })
        .first()
        .click();
      const createOrderRes = await createOrderPromise;
      expect(createOrderRes.ok()).toBe(true);
      await waitForPageSettlement(page);

      await page.goto(`${env.webUrl}/career-services`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      await expect(page.getByText(/My Career Service Orders/i).first()).toBeVisible();
      const orderRow = await findScopedRow(
        page,
        new RegExp(orderMarker, 'i'),
        page.getByText(/^(?:UNPAID|PENDING|PAID|IN_PROGRESS|PROCESSING)$/i),
      );
      await expect(
        orderRow.getByText(/^(?:UNPAID|PENDING|PAID|IN_PROGRESS|PROCESSING)$/i).first(),
      ).toBeVisible();

      await page.goto(`${env.webUrl}/candidate`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(page);
      const privacyTab = page
        .getByRole('button', { name: /ndpa privacy|privacy & deletion/i })
        .first();
      await expect(privacyTab).toBeVisible();
      await privacyTab.click();
      await waitForPageSettlement(page);

      const jobAlertsToggle = page.getByRole('checkbox', { name: /job alert/i }).first();
      if (await jobAlertsToggle.isVisible().catch(() => false)) {
        if (await jobAlertsToggle.isChecked()) {
          await jobAlertsToggle.uncheck();
        }
        await page
          .getByRole('button', { name: /save consent|update consent|save preferences/i })
          .first()
          .click();
        await waitForPageSettlement(page);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.getByRole('checkbox', { name: /job alert/i }).first()).not.toBeChecked();
      } else {
        const jobAlertCard = page
          .locator('div')
          .filter({ has: page.getByText(/^Job Alert Emails$/i) })
          .filter({ has: page.getByRole('button') })
          .last();
        const consentBtn = jobAlertCard.getByRole('button').first();
        await expect(consentBtn).toBeVisible();
        const initialConsentLabel = (await consentBtn.innerText()).trim();
        if (/opt in/i.test(initialConsentLabel)) {
          const grantPutPromise = page.waitForResponse(
            (res) =>
              res.url().includes('/api/v1/ndpa/consents') &&
              res.request().method() === 'PUT',
          );
          await consentBtn.click();
          const grantPutRes = await grantPutPromise;
          expect(grantPutRes.ok()).toBe(true);
          await expect(consentBtn).toHaveText(/granted|withdraw/i);
        }
        const consentPutPromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/ndpa/consents') &&
            res.request().method() === 'PUT',
        );
        await consentBtn.click();
        const consentPutRes = await consentPutPromise;
        expect(consentPutRes.ok()).toBe(true);
        await expect(consentBtn).toHaveText(/opt in/i);

        await page.reload({ waitUntil: 'networkidle' });
        await waitForPageSettlement(page);
        await privacyTab.click();
        const reloadedCard = page
          .locator('div')
          .filter({ has: page.getByText(/^Job Alert Emails$/i) })
          .filter({ has: page.getByRole('button') })
          .last();
        await expect(reloadedCard.getByRole('button').first()).toHaveText(/opt in/i);
      }

      const inlineDeletePwd = page
        .getByLabel(/confirm password|current password|password/i)
        .last();
      if (await inlineDeletePwd.isVisible().catch(() => false)) {
        await inlineDeletePwd.fill(candidate.password);
        await page.getByRole('button', { name: /delete.*account|erase.*account/i }).first().click();
      } else {
        await page
          .getByRole('button', { name: /delete.*account|erase.*personal data/i })
          .first()
          .click();
        const deleteDialog = page.getByRole('dialog');
        await expect(deleteDialog).toBeVisible();
        const modalPwdInput = deleteDialog
          .getByLabel(/confirm password|current password|password/i)
          .first();
        await expect(modalPwdInput).toBeVisible();
        await modalPwdInput.fill(candidate.password);
        const modalConfirmBox = deleteDialog.getByRole('checkbox').first();
        if (await modalConfirmBox.isVisible().catch(() => false)) {
          await modalConfirmBox.check();
        }
        const deletePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/account/delete') &&
            res.request().method() === 'POST',
        );
        await deleteDialog
          .getByRole('button', { name: /confirm erasure|delete|erase/i })
          .first()
          .click();
        const deleteRes = await deletePromise;
        expect(deleteRes.ok()).toBe(true);
      }
      await waitForPageSettlement(page);

      const postDeleteLogin = await createApiClient(env.apiUrl).post('/api/v1/auth/login', {
        email: candidate.email,
        password: candidate.password,
      });
      expect(postDeleteLogin.ok).toBe(false);
      expect([401, 403, 404]).toContain(postDeleteLogin.status);

      // Assert zero console errors prior to the deliberate post-deletion HTTP 401 login check
      expect(collectors.consoleErrors).toEqual([]);
      const preNegativeConsoleCount = collectors.consoleErrors.length;

      await page.goto(`${env.webUrl}/login`, { waitUntil: 'networkidle' });
      await page.getByLabel(/email/i).first().fill(candidate.email);
      await page.getByLabel(/password/i).first().fill(candidate.password);
      await page.locator('form').getByRole('button', { name: /sign in|log in|login/i }).first().click();
      await expect(
        page
          .getByRole('alert')
          .or(page.getByText(/invalid|incorrect|unauthorized|not found|failed/i))
          .first(),
      ).toBeVisible();

      const unexpectedPostDeleteErrors = collectors.consoleErrors
        .slice(preNegativeConsoleCount)
        .filter((msg) => !/Failed to load resource:.*40[134]/i.test(msg));
      expect(unexpectedPostDeleteErrors).toEqual([]);
      expect(collectors.pageErrors).toEqual([]);
    } finally {
      collectors.detach();
    }
  });

  test('[Tier 4][Scenario 2][UI][F8][F12][F15][F19][F20][F22] Full UI SME Employer KYB & Job Post -> Admin Console MFA Approve -> Candidate UI Apply Journey', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    let employerContext: BrowserContext | null = null;
    let adminContext: BrowserContext | null = null;
    let candidateContext: BrowserContext | null = null;
    let empCollectors: ReturnType<typeof attachErrorCollectors> | null = null;
    let adminCollectors: ReturnType<typeof attachErrorCollectors> | null = null;
    let candCollectors: ReturnType<typeof attachErrorCollectors> | null = null;

    try {
      employerContext = await browser.newContext({
        baseURL: env.webUrl,
        viewport: { width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height },
      });
      adminContext = await browser.newContext({
        baseURL: env.adminUrl,
        viewport: { width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height },
      });
      candidateContext = await browser.newContext({
        baseURL: env.webUrl,
        viewport: { width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height },
      });

      const empPage = await employerContext.newPage();
      const adminPage = await adminContext.newPage();
      const candPage = await candidateContext.newPage();

      empCollectors = attachErrorCollectors(empPage);
      adminCollectors = attachErrorCollectors(adminPage);
      candCollectors = attachErrorCollectors(candPage);

      const empPayload = buildEmployerRegistration('sme', {
        companySize: 'SME_11_50',
      });
      const empRegRes = await createApiClient(env.apiUrl).post(
        '/api/v1/auth/register',
        empPayload,
      );
      expect(empRegRes.ok).toBe(true);

      await empPage.goto(`${env.webUrl}/login`, { waitUntil: 'networkidle' });
      await empPage.getByLabel(/email/i).first().fill(empPayload.email);
      await empPage.getByLabel(/password/i).first().fill(empPayload.password);
      await empPage.locator('form').getByRole('button', { name: /sign in|log in|login/i }).first().click();
      await empPage.waitForURL(/\/employer/i, { timeout: 10_000 }).catch(() => undefined);
      await waitForPageSettlement(empPage);

      await empPage.goto(`${env.webUrl}/employer`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(empPage);
      await expect(
        empPage.getByLabel(/company overview|company description|about|summary/i).first(),
      ).toBeVisible({ timeout: 10_000 });
      const aboutText = `ZoboPay FinTech SME (${uniqueId('sc2ui')})`;
      await requireFillFirstVisible(
        [
          empPage.getByLabel(/company overview|company description|about|summary/i).first(),
          empPage.getByPlaceholder(/company description|about|overview/i).first(),
        ],
        aboutText,
        'Employer company description',
      );
      const saveEmpProfilePromise = empPage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/employer/profile') &&
          res.request().method() === 'PUT',
      );
      await empPage
        .getByRole('button', { name: /save company profile|save profile|update profile/i })
        .first()
        .click();
      const saveEmpProfileRes = await saveEmpProfilePromise;
      expect(saveEmpProfileRes.ok()).toBe(true);
      await waitForPageSettlement(empPage);

      await navigateToRoute(empPage, env.webUrl, /verification|kyb/i, [
        '/employer/verification',
        '/employer/kyb',
      ]);
      await requireFillFirstVisible(
        [empPage.getByLabel(/cac registration|cac|registration number/i).first(), empPage.getByPlaceholder(/RC-|CAC/i).first()],
        empPayload.cacNumber,
        'Employer CAC number',
      );
      const kybPhoneInput = empPage.getByLabel(/contact phone/i).first();
      if (await kybPhoneInput.isVisible().catch(() => false)) {
        const currentPhone = await kybPhoneInput.inputValue().catch(() => '');
        if (!currentPhone.trim()) {
          await kybPhoneInput.fill(empPayload.phone);
        }
      }
      await empPage
        .getByRole('button', { name: /submit.*verification|submit kyb|verify/i })
        .first()
        .click();
      await waitForPageSettlement(empPage);
      await expect(empPage.locator('body')).toContainText(/pending|submitted|review/i);

      await loginAdminViaUi(adminPage);
      await navigateToRoute(adminPage, env.adminUrl, /employer|verification|kyb/i, [
        '/employers',
        '/verifications',
      ]);
      await expect(adminPage.getByText(empPayload.companyName).first()).toBeVisible();
      const empRow = await findScopedRow(
        adminPage,
        empPayload.companyName,
        adminPage.getByRole('button', { name: /approve|verify/i }),
      );
      await empRow.getByRole('button', { name: /approve|verify/i }).first().click();
      const empVerifyDialog = adminPage.getByRole('dialog');
      if (await empVerifyDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await empVerifyDialog
          .getByRole('button', { name: /confirm verification|confirm/i })
          .first()
          .click();
        await expect(empVerifyDialog).toBeHidden();
      }
      await waitForPageSettlement(adminPage);

      const jobMarker = uniqueId('sc2job');
      const jobRequirements = '3+ years TypeScript, PostgreSQL, and FinTech APIs.';
      const jobSpec = buildJobPosting({
        title: `ZoboPay Fullstack Engineer ${jobMarker}`,
        location: 'Lagos',
        requirements: jobRequirements,
      });
      await empPage.goto(`${env.webUrl}/employer`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(empPage);
      const empJobsTab = empPage.getByRole('button', { name: /^jobs\b/i }).first();
      await expect(empJobsTab).toBeVisible();
      await empJobsTab.click();
      await waitForPageSettlement(empPage);
      await requireFillFirstVisible(
        [empPage.getByLabel(/job title|title/i).first(), empPage.getByPlaceholder(/title/i).first()],
        jobSpec.title,
        'Job title',
      );
      await fillFirstVisible(
        [empPage.getByLabel(/summary/i).first(), empPage.getByPlaceholder(/summary/i).first()],
        jobSpec.summary,
      );
      await requireFillFirstVisible(
        [empPage.getByLabel(/description/i).first(), empPage.getByPlaceholder(/description/i).first()],
        jobSpec.description,
        'Job description',
      );
      await fillFirstVisible(
        [empPage.getByLabel(/requirements/i).first(), empPage.getByPlaceholder(/requirements/i).first()],
        jobRequirements,
      );
      await fillFirstVisible(
        [empPage.getByLabel(/min.*salary|salary min/i).first(), empPage.getByPlaceholder(/min.*salary/i).first()],
        String(jobSpec.salaryMin),
      );
      await fillFirstVisible(
        [empPage.getByLabel(/max.*salary|salary max/i).first(), empPage.getByPlaceholder(/max.*salary/i).first()],
        String(jobSpec.salaryMax),
      );
      const postJobPromise = empPage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/employer/jobs') &&
          res.request().method() === 'POST',
      );
      await empPage
        .getByRole('button', { name: /submit vacancy|post job|create job|publish/i })
        .first()
        .click();
      const postJobRes = await postJobPromise;
      expect(postJobRes.ok()).toBe(true);
      await waitForPageSettlement(empPage);
      await expect(empPage.getByText(jobSpec.title).first()).toBeVisible();

      await navigateToRoute(adminPage, env.adminUrl, /job approvals|job.*moderation|^jobs$/i, [
        '/jobs',
        '/moderation/jobs',
      ]);
      await expect(adminPage.getByText(jobSpec.title).first()).toBeVisible();
      const jobRow = await findScopedRow(
        adminPage,
        jobSpec.title,
        adminPage.getByRole('button', { name: /approve|publish/i }),
      );
      await jobRow.getByRole('button', { name: /approve|publish/i }).first().click();
      const jobModDialog = adminPage.getByRole('dialog');
      if (await jobModDialog.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await jobModDialog
          .getByRole('button', { name: /confirm approved|confirm/i })
          .first()
          .click();
        await expect(jobModDialog).toBeHidden();
      }
      await waitForPageSettlement(adminPage);

      const candPayload = buildCandidateRegistration();
      const candReg = await createApiClient(env.apiUrl).post(
        '/api/v1/auth/register',
        candPayload,
      );
      expect(candReg.ok).toBe(true);

      await candPage.goto(`${env.webUrl}/login`, { waitUntil: 'networkidle' });
      await candPage.getByLabel(/email/i).first().fill(candPayload.email);
      await candPage.getByLabel(/password/i).first().fill(candPayload.password);
      await candPage.locator('form').getByRole('button', { name: /sign in|log in|login/i }).first().click();
      await candPage.waitForURL(/\/candidate/i, { timeout: 10_000 }).catch(() => undefined);
      await waitForPageSettlement(candPage);

      await candPage.goto(`${env.webUrl}/jobs`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(candPage);
      const searchBox = candPage
        .getByRole('searchbox')
        .or(candPage.getByPlaceholder(/search|job title|keyword/i))
        .first();
      await expect(searchBox).toBeVisible();
      await searchBox.fill(jobMarker);
      const searchBtn = candPage.getByRole('button', { name: /search|filter|apply/i }).first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.click();
      }
      await candPage.getByRole('link', { name: new RegExp(jobMarker, 'i') }).first().click();
      await waitForPageSettlement(candPage);
      await candPage.getByRole('button', { name: /apply now|apply/i }).first().click();
      const candApplyDialog = candPage.getByRole('dialog');
      const candApplyScope = (await candApplyDialog.isVisible({ timeout: 2_000 }).catch(() => false))
        ? candApplyDialog
        : candPage;
      await candApplyScope
        .getByRole('button', { name: /submit application|apply/i })
        .last()
        .click();
      await waitForPageSettlement(candPage);
      await expect(
        candPage.getByText(/applied|submitted|application received/i).first(),
      ).toBeVisible();

      await empPage.goto(`${env.webUrl}/employer`, { waitUntil: 'networkidle' });
      await waitForPageSettlement(empPage);
      await empPage.getByRole('button', { name: /^jobs\b/i }).first().click();
      await waitForPageSettlement(empPage);
      const empJobRow = await findScopedRow(
        empPage,
        jobSpec.title,
        empPage.getByRole('button', { name: /view applicants/i }),
      );
      const appsLink = empJobRow
        .getByRole('link', { name: /view applicants|applicant|application|view/i })
        .or(empJobRow.getByRole('button', { name: /view applicants|applicant|application|view/i }))
        .first();
      await expect(appsLink).toBeVisible();
      await appsLink.click();
      await waitForPageSettlement(empPage);

      await expect(empPage.getByText(candPayload.fullName).first()).toBeVisible();
      const candRow = await findScopedRow(
        empPage,
        candPayload.fullName,
        empPage.getByRole('button', { name: /shortlist/i }),
      );
      const shortlistPromise = empPage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/employer/applications/') &&
          res.request().method() === 'PATCH',
      );
      await candRow.getByRole('button', { name: /shortlist/i }).first().click();
      const shortlistRes = await shortlistPromise;
      expect(shortlistRes.ok()).toBe(true);
      await waitForPageSettlement(empPage);

      await empPage.reload({ waitUntil: 'networkidle' });
      await waitForPageSettlement(empPage);
      const applicantInboxTab = empPage.getByRole('button', { name: /applicant inbox/i }).first();
      if (await applicantInboxTab.isVisible().catch(() => false)) {
        await applicantInboxTab.click();
        await waitForPageSettlement(empPage);
      }
      const jobSelect = empPage.getByLabel(/select job posting/i).first();
      if (await jobSelect.isVisible().catch(() => false)) {
        await jobSelect.selectOption({ label: jobSpec.title }).catch(() => undefined);
        await waitForPageSettlement(empPage);
      }
      await expect(empPage.locator('body')).toContainText(/SHORTLISTED/i);

      expect(empCollectors.consoleErrors).toEqual([]);
      expect(empCollectors.pageErrors).toEqual([]);
      expect(adminCollectors.consoleErrors).toEqual([]);
      expect(adminCollectors.pageErrors).toEqual([]);
      expect(candCollectors.consoleErrors).toEqual([]);
      expect(candCollectors.pageErrors).toEqual([]);
    } finally {
      empCollectors?.detach();
      adminCollectors?.detach();
      candCollectors?.detach();
      await employerContext?.close();
      await adminContext?.close();
      await candidateContext?.close();
    }
  });
});
