import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { env, resolveE2ePath, resolveWorkspacePath } from '../../src/config/env';
import {
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import {
  decodeBase32,
  encodeBase32,
  generateHotp,
  generateTotp,
  parseOtpAuthUri,
  verifyTotp,
} from '../../src/helpers/totp';
import {
  buildFlutterwaveWebhook,
  buildPaystackWebhook,
  buildSandboxWebhook,
  signPaystackLegacy,
  signPaystackTimestamped,
} from '../../src/helpers/webhooks';
import {
  crc32,
  createDisguisedFileBuffer,
  createExactBoundaryPdfBuffer,
  createOversizedPdfBuffer,
  createValidDocxBuffer,
  createValidPdfBuffer,
} from '../../src/helpers/files';
import {
  BVODAC_HEX_LIST,
  BVODAC_PALETTE,
  isForbiddenGreenOrTealColor,
  parseColorToRgba,
  rgbToHsl,
  scanTextForBrandViolations,
  verifyPaletteCoverage,
  verifyTypographyTokens,
} from '../../src/helpers/color-brand';
import { resolveBrowserExecutable, VIEWPORTS } from '../../src/helpers/browser';
import {
  discoverTests,
  scanE2eOpaqueBoxViolations,
} from '../../src/helpers/test-discovery';
import {
  ALL_JOB_LOCATIONS,
  CAREER_SERVICES_CATALOG_EXPECTATIONS,
  NIGERIAN_INDUSTRIES,
  NIGERIAN_STATES,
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
} from '../../src/fixtures/nigerian-data';

describe('E2E Harness Offline Self-Tests', () => {
  it('[Self][F25] env.ts resolves Desktop(1) paths cleanly and normalizes default service URLs', () => {
    expect(fs.existsSync(env.e2eRoot)).toBe(true);
    expect(path.basename(env.e2eRoot)).toBe('e2e');
    expect(fs.existsSync(env.workspaceRoot)).toBe(true);
    expect(env.apiUrl).toBe(env.apiUrl.replace(/\/+$/, ''));
    expect(env.webUrl).toBe(env.webUrl.replace(/\/+$/, ''));
    expect(env.adminUrl).toBe(env.adminUrl.replace(/\/+$/, ''));
    expect(env.mobileUrl).toBe(env.mobileUrl.replace(/\/+$/, ''));
    expect(resolveE2ePath('package.json')).toBe(path.join(env.e2eRoot, 'package.json'));
    expect(resolveWorkspacePath('e2e')).toBe(env.e2eRoot);
  });

  it('[Self][F25] api-client unique generators produce distinct valid IDs, emails, and Nigerian phones', () => {
    const ids = new Set(Array.from({ length: 20 }, () => uniqueId('cand')));
    const emails = new Set(Array.from({ length: 20 }, () => uniqueEmail('cand')));
    const phones = new Set(Array.from({ length: 20 }, () => uniquePhone()));

    expect(ids.size).toBe(20);
    expect(emails.size).toBe(20);
    expect(phones.size).toBe(20);

    for (const email of emails) {
      expect(email).toMatch(/^cand-[a-z0-9-]+@xjobs-e2e\.test$/);
    }
    for (const phone of phones) {
      expect(phone).toMatch(/^\+23480\d{8}$/);
    }
  });

  it('[Self][F25] api-client handles JSON, bearer token, cookie jar, multipart upload, raw Buffer, and waitForHealthy over loopback', async () => {
    const receivedRequests: Array<{
      method: string | undefined;
      url: string | undefined;
      auth: string | undefined;
      cookie: string | undefined;
      contentType: string | undefined;
      body: Buffer;
    }> = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        receivedRequests.push({
          method: req.method,
          url: req.url,
          auth: req.headers.authorization,
          cookie: req.headers.cookie,
          contentType: req.headers['content-type'],
          body,
        });

        if (req.url === '/health') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok', productName: 'Xjobs' }));
          return;
        }

        if (req.url === '/login') {
          res.writeHead(200, {
            'content-type': 'application/json',
            'set-cookie': ['xjobs_sid=abc123; Path=/; HttpOnly'],
          });
          res.end(JSON.stringify({ token: 'tok_test_1' }));
          return;
        }

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, bytes: body.length }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to bind ephemeral loopback server');
      }
      const client = createApiClient(`http://127.0.0.1:${addr.port}`);
      const health = await client.waitForHealthy(3_000);
      expect(health.status).toBe(200);

      const login = await client.post<{ token: string }>('/login', { email: 'a@b.test' });
      expect(login.status).toBe(200);
      expect(login.cookies['xjobs_sid']).toBe('abc123');
      client.setToken(login.data.token);

      const pdf = createValidPdfBuffer('Loopback CV');
      const upload = await client.postMultipart('/cv', 'file', {
        buffer: pdf,
        filename: 'cv.pdf',
        contentType: 'application/pdf',
      });
      expect(upload.status).toBe(200);

      const rawPayload = Buffer.from('{"event":"charge.success"}', 'utf8');
      const webhook = await client.postRawBuffer('/webhook', rawPayload, {
        'x-paystack-signature': signPaystackLegacy(rawPayload, 'secret'),
      });
      expect(webhook.status).toBe(200);

      const cvReq = receivedRequests.find((r) => r.url === '/cv');
      expect(cvReq?.auth).toBe('Bearer tok_test_1');
      expect(cvReq?.cookie).toContain('xjobs_sid=abc123');
      expect(cvReq?.contentType).toMatch(/^multipart\/form-data; boundary=/);
      expect(cvReq?.body.includes(Buffer.from('%PDF-1.4'))).toBe(true);

      const whReq = receivedRequests.find((r) => r.url === '/webhook');
      expect(whReq?.body.equals(rawPayload)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('[Self][F25] totp.ts passes all official RFC 6238 SHA-1 test vectors and Base32 round-trips', () => {
    // Official RFC 6238 Appendix B ASCII secret "12345678901234567890"
    const rfcSecret = Buffer.from('12345678901234567890', 'ascii');
    const base32 = encodeBase32(rfcSecret);
    expect(decodeBase32(base32).equals(rfcSecret)).toBe(true);
    expect(() => decodeBase32('INVALID!1')).toThrow();

    const vectors: Array<[number, string]> = [
      [59, '94287082'],
      [1_111_111_109, '07081804'],
      [1_111_111_111, '14050471'],
      [1_234_567_890, '89005924'],
      [2_000_000_000, '69279037'],
      [20_000_000_000, '65353130'],
    ];

    for (const [unixSec, expected8Digit] of vectors) {
      const code = generateTotp(base32, {
        timestampMs: unixSec * 1000,
        stepSeconds: 30,
        digits: 8,
        algorithm: 'sha1',
      });
      expect(code).toBe(expected8Digit);
    }

    // RFC 4226 HOTP counter 0 check
    expect(generateHotp(rfcSecret, 0, 6, 'sha1')).toBe('755224');
  });

  it('[Self][F25] totp.ts verifyTotp enforces time-window bounds and parses otpauth:// URIs', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const baseMs = 1_700_000_000_000;
    const currentCode = generateTotp(secret, { timestampMs: baseMs });
    const prevStepCode = generateTotp(secret, { timestampMs: baseMs - 30_000 });
    const staleCode = generateTotp(secret, { timestampMs: baseMs - 120_000 });

    expect(verifyTotp(currentCode, secret, { timestampMs: baseMs, window: 1 })).toBe(true);
    expect(verifyTotp(prevStepCode, secret, { timestampMs: baseMs, window: 1 })).toBe(true);
    expect(verifyTotp(staleCode, secret, { timestampMs: baseMs, window: 1 })).toBe(false);
    expect(verifyTotp('12ab56', secret, { timestampMs: baseMs })).toBe(false);
    expect(verifyTotp('12345', secret, { timestampMs: baseMs })).toBe(false);

    const parsed = parseOtpAuthUri(
      `otpauth://totp/Xjobs:admin%40xjobs.ng?secret=${secret}&issuer=Xjobs&algorithm=SHA256&digits=6&period=30`,
    );
    expect(parsed.secret).toBe(secret);
    expect(parsed.issuer).toBe('Xjobs');
    expect(parsed.label).toBe('Xjobs:admin@xjobs.ng');
    expect(parsed.algorithm).toBe('sha256');
    expect(parsed.digits).toBe(6);
    expect(parsed.period).toBe(30);
  });

  it('[Self][F25] webhooks.ts generates valid Paystack, Flutterwave, and Sandbox signatures and detects tampering', () => {
    const payload = { event: 'charge.success', data: { reference: 'XJ-PAY-001', amount: 2500000 } };
    const secret = 'whsec_test_12345';
    const paystack = buildPaystackWebhook(payload, { secret, mode: 'both', timestampSec: 1700000100 });

    const expectedLegacy = crypto
      .createHmac('sha512', secret)
      .update(paystack.rawBody)
      .digest('hex');
    expect(paystack.headers['x-paystack-signature']).toBe(expectedLegacy);
    expect(paystack.headers['paystack-signature']).toMatch(/^t=1700000100,v1=[0-9a-f]{128}$/);
    expect(
      signPaystackTimestamped(paystack.rawBody, secret, 1700000100),
    ).toBe(paystack.headers['paystack-signature']);

    const tamperedBody = Buffer.from(paystack.rawBody.toString('utf8').replace('2500000', '100'));
    expect(signPaystackLegacy(tamperedBody, secret)).not.toBe(
      paystack.headers['x-paystack-signature'],
    );

    const flw = buildFlutterwaveWebhook(payload, 'flw_hash_test');
    expect(flw.headers['verif-hash']).toBe('flw_hash_test');

    const sandbox = buildSandboxWebhook(payload, 'sbx_secret');
    expect(sandbox.headers['x-sandbox-signature']).toMatch(/^[0-9a-f]{128}$/);
  });

  it('[Self][F25] files.ts produces valid PDF, valid DOCX ZIP archive, boundary sizes, and disguised magic-byte payloads', () => {
    const pdf = createValidPdfBuffer('Chidi Okafor CV');
    expect(pdf.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');
    expect(pdf.toString('utf8')).toContain('%%EOF');

    const docx = createValidDocxBuffer('Amina Bello Resume');
    expect(docx.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(docx.includes(Buffer.from('[Content_Types].xml', 'utf8'))).toBe(true);
    expect(docx.includes(Buffer.from('_rels/.rels', 'utf8'))).toBe(true);
    expect(docx.includes(Buffer.from('word/document.xml', 'utf8'))).toBe(true);
    expect(docx.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    expect(crc32(Buffer.from('123456789', 'ascii'))).toBe(0xcbf43926);

    const exact5Mb = createExactBoundaryPdfBuffer();
    expect(exact5Mb.length).toBe(5 * 1024 * 1024);
    expect(exact5Mb.subarray(0, 8).toString('ascii')).toBe('%PDF-1.4');

    const over5Mb = createOversizedPdfBuffer();
    expect(over5Mb.length).toBeGreaterThan(5 * 1024 * 1024);

    expect(createDisguisedFileBuffer('exe').subarray(0, 2).toString('ascii')).toBe('MZ');
    expect(createDisguisedFileBuffer('elf').subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))).toBe(true);
    expect(createDisguisedFileBuffer('png').subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    expect(createDisguisedFileBuffer('script').toString('utf8').startsWith('#!/bin/sh')).toBe(true);
  });

  it('[Self][F25] color-brand.ts permits all BVODAC palette colors and rejects green, teal, emerald, cyan, and lime tokens', () => {
    for (const hex of BVODAC_HEX_LIST) {
      expect(isForbiddenGreenOrTealColor(hex).forbidden, `Expected ${hex} to be allowed`).toBe(false);
    }
    expect(isForbiddenGreenOrTealColor('transparent').forbidden).toBe(false);
    expect(isForbiddenGreenOrTealColor('rgba(0, 0, 0, 0)').forbidden).toBe(false);

    const forbiddenSamples = [
      '#10B981', // emerald-500
      '#14B8A6', // teal-500
      '#22C55E', // green-500
      '#84CC16', // lime-500
      '#06B6D4', // cyan-500
      '#0891B2', // cyan-600
      'rgb(16, 185, 129)',
      'rgba(20 184 166 / 0.9)',
      'hsl(160, 84%, 39%)',
      'hsla(173 80% 40% / 1)',
      'green',
      'teal',
      'emerald',
      'cyan',
      'lime',
      'aqua',
    ];

    for (const sample of forbiddenSamples) {
      expect(
        isForbiddenGreenOrTealColor(sample).forbidden,
        `Expected ${sample} to be rejected`,
      ).toBe(true);
    }

    const navyRgba = parseColorToRgba(BVODAC_PALETTE.navy)!;
    expect(rgbToHsl(navyRgba.r, navyRgba.g, navyRgba.b).h).toBeGreaterThan(210);

    const twViolations = scanTextForBrandViolations(
      '<div class="bg-emerald-500 text-teal-600 border-cyan-500 ring-lime-400 bg-green-100"></div>',
    );
    expect(twViolations.length).toBe(5);

    expect(
      verifyPaletteCoverage('#14274E #D52D3A #FFFFFF #F3F5F8 #64748B #252B36').complete,
    ).toBe(true);
    expect(verifyTypographyTokens('font-heading: Poppins; font-body: Inter;').valid).toBe(true);
  });

  it('[Self][F25] browser.ts resolves local Windows Chromium executable and defines responsive viewports', () => {
    expect(VIEWPORTS.desktop.width).toBe(1440);
    expect(VIEWPORTS.mobile.width).toBe(390);
    expect(VIEWPORTS.smallAndroid.width).toBe(360);

    const exe = resolveBrowserExecutable();
    if (process.platform === 'win32') {
      expect(exe).toBeDefined();
      expect(fs.existsSync(exe!)).toBe(true);
    }
  });

  it('[Self][F25] nigerian-data.ts provides 37 states+FCT, 6 career services, unique factories, and zero live secrets', () => {
    expect(NIGERIAN_STATES).toHaveLength(37);
    expect(ALL_JOB_LOCATIONS).toHaveLength(39);
    expect(NIGERIAN_INDUSTRIES.length).toBeGreaterThanOrEqual(10);
    expect(CAREER_SERVICES_CATALOG_EXPECTATIONS).toHaveLength(6);

    const candA = buildCandidateRegistration();
    const candB = buildCandidateRegistration();
    expect(candA.email).not.toBe(candB.email);
    expect(candA.consents.privacyNotice).toBe(true);

    expect(buildEmployerRegistration('sme').role).toBe('EMPLOYER');
    expect(buildEmployerRegistration('enterprise').companySize).toBe('500+');
    expect(buildJobPosting().currency).toBe('NGN');
    expect(buildCareerServiceOrder().paymentProvider).toBe('SANDBOX');
    expect(buildNdpaConsentPayload().privacyNotice).toBe(true);
    expect(buildAcademyEnquiry().deliveryMode).toBeTruthy();
    expect(buildAcademyBooking().programSlug).toBeTruthy();
    expect(buildHrSolutionsEnquiry().serviceFocus).toBeTruthy();
    expect(buildHrSolutionsBooking().packageSlug).toBeTruthy();
    expect(buildPartnershipEnquiry().partnershipTier).toBeTruthy();
    expect(buildPartnershipBooking().tierSlug).toBeTruthy();
  });

  it('[Self][F25] run-e2e.mjs handles --list, --dry-run, and rejects invalid flags with exit code 1', () => {
    const runner = resolveE2ePath('scripts', 'run-e2e.mjs');
    expect(fs.existsSync(runner)).toBe(true);

    const dry = spawnSync(process.execPath, [runner, '--dry-run', '--json'], {
      cwd: env.e2eRoot,
      encoding: 'utf8',
      shell: false,
    });
    expect(dry.status).toBe(0);
    const dryJson = JSON.parse(dry.stdout) as {
      mode: string;
      discovery: { totalTests: number };
      plannedCommands: Array<{ step: string }>;
    };
    expect(dryJson.mode).toBe('dry-run');
    expect(dryJson.discovery.totalTests).toBeGreaterThanOrEqual(90);
    expect(dryJson.plannedCommands.map((c) => c.step)).toEqual([
      'typecheck',
      'self',
      'tier1_2',
      'tier3',
      'tier4',
      'browser',
    ]);

    const list = spawnSync(process.execPath, [runner, '--list', '--tier=self'], {
      cwd: env.e2eRoot,
      encoding: 'utf8',
      shell: false,
    });
    expect(list.status).toBe(0);
    expect(list.stdout).toContain('[Self][F25]');

    const badTier = spawnSync(process.execPath, [runner, '--tier=bogus'], {
      cwd: env.e2eRoot,
      encoding: 'utf8',
      shell: false,
    });
    expect(badTier.status).toBe(1);
    expect(badTier.stderr).toMatch(/Invalid --tier/i);

    const badFlag = spawnSync(process.execPath, [runner, '--unknown-flag'], {
      cwd: env.e2eRoot,
      encoding: 'utf8',
      shell: false,
    });
    expect(badFlag.status).toBe(1);
    expect(badFlag.stderr).toMatch(/Unknown CLI argument/i);
  });

  it('[Self][F25] AST audit confirms E2E-M1 foundation-brand-governance.spec.ts covers F1-F7, F24, F25 (>=5 T1 + >=5 T2 each) with zero skips or internal imports', () => {
    const summary = discoverTests(env.e2eRoot, 'tier1_2');
    const e2eM1Features = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F24', 'F25'];

    for (const feature of e2eM1Features) {
      const bucket = summary.countsByFeatureAndSubTier[feature];
      expect(bucket, `Missing bucket for ${feature}`).toBeDefined();
      expect(bucket!.tier1, `${feature} Tier 1 count`).toBeGreaterThanOrEqual(5);
      expect(bucket!.tier2, `${feature} Tier 2 count`).toBeGreaterThanOrEqual(5);
    }

    expect(summary.countsBySubTier['1']).toBeGreaterThanOrEqual(46);
    expect(summary.countsBySubTier['2']).toBeGreaterThanOrEqual(46);
    expect(summary.totalTests).toBeGreaterThanOrEqual(92);
    expect(summary.modifierViolations).toEqual([]);

    const allSelfAndTier = discoverTests(env.e2eRoot, 'all');
    expect(allSelfAndTier.modifierViolations).toEqual([]);

    const opaqueBoxViolations = scanE2eOpaqueBoxViolations(env.e2eRoot);
    expect(opaqueBoxViolations).toEqual([]);
  });

  it('[Self][F25] regression suite covers CSS4 hue units, #808000 olive vs amber, directional Tailwind, CSS shorthands, raw webhook HMAC, TOTP digits=12, and exact boundary PDFs', () => {
    // CSS4 hue units: turn, rad, grad
    expect(isForbiddenGreenOrTealColor('hsl(0.45turn 60% 45%)').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('hsl(2.79rad 60% 45%)').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('hsl(180grad 60% 45%)').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('hsl(0.99turn 67% 51%)').forbidden).toBe(false);

    // #808000 (olive) consistency while preserving warm amber/gold warning colors
    expect(isForbiddenGreenOrTealColor('olive').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('#808000').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('rgb(128, 128, 0)').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('#B45309').forbidden).toBe(false);
    expect(isForbiddenGreenOrTealColor('#FEF3C7').forbidden).toBe(false);
    expect(isForbiddenGreenOrTealColor('#F59E0B').forbidden).toBe(false);
    expect(isForbiddenGreenOrTealColor('#FFD700').forbidden).toBe(false);

    // Directional Tailwind utilities & CSS shorthand / custom property named colors
    expect(scanTextForBrandViolations('<div className="border-x-teal-500"></div>').length).toBe(1);
    expect(
      scanTextForBrandViolations('<div class="border-t-emerald-400 ring-offset-teal-500 divide-x-green-300 bg-teal-500/[0.2]"></div>').length,
    ).toBe(4);
    expect(scanTextForBrandViolations('div { border: 1px solid seagreen; }').length).toBe(1);
    expect(scanTextForBrandViolations('div { box-shadow: 0 0 4px emerald; }').length).toBe(1);
    expect(scanTextForBrandViolations(':root { --accent: teal; }').length).toBe(1);
    expect(scanTextForBrandViolations('<h1 style={{ border: "1px solid seagreen" }}>Hi</h1>').length).toBe(1);
    expect(scanTextForBrandViolations('div { border: 1px solid #14274E; color: navy; }')).toEqual([]);

    // Raw non-UTF-8 Paystack timestamped webhook HMAC-SHA512
    const rawNonUtf8 = Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x7b, 0x22, 0x61, 0x22, 0x3a, 0x31, 0x7d]);
    const whSecret = 'whsec_raw_binary_test';
    const ts = 1_700_000_123;
    const expectedRawHmac = crypto
      .createHmac('sha512', whSecret)
      .update(Buffer.concat([Buffer.from(`${ts}.`, 'utf8'), rawNonUtf8]))
      .digest('hex');
    expect(signPaystackTimestamped(rawNonUtf8, whSecret, ts)).toBe(`t=${ts},v1=${expectedRawHmac}`);

    // parseOtpAuthUri digits range enforcement (4..10)
    expect(() =>
      parseOtpAuthUri('otpauth://totp/Xjobs:a?secret=JBSWY3DPEHPK3PXP&digits=12'),
    ).toThrow(/Invalid OTP digits/i);
    expect(() =>
      parseOtpAuthUri('otpauth://totp/Xjobs:a?secret=JBSWY3DPEHPK3PXP&digits=3'),
    ).toThrow(/Invalid OTP digits/i);
    expect(
      parseOtpAuthUri('otpauth://totp/Xjobs:a?secret=JBSWY3DPEHPK3PXP&digits=8').digits,
    ).toBe(8);

    // Exact boundary PDF byte-length BVA (gap=0, gap=1, gap=2, and underflow guard)
    const minPdf = createValidPdfBuffer('Xjobs Exact Size Boundary CV');
    expect(createExactBoundaryPdfBuffer(minPdf.length).length).toBe(minPdf.length);
    const plus1 = createExactBoundaryPdfBuffer(minPdf.length + 1);
    expect(plus1.length).toBe(minPdf.length + 1);
    expect(plus1.toString('utf8')).toContain('%%EOF');
    const plus2 = createExactBoundaryPdfBuffer(minPdf.length + 2);
    expect(plus2.length).toBe(minPdf.length + 2);
    expect(plus2.toString('utf8')).toContain('%%EOF');
    expect(() => createExactBoundaryPdfBuffer(minPdf.length - 1)).toThrow(RangeError);
  });

  it('[Self][F25] regression suite covers multi-line CSS, Tailwind arbitrary colors, quoted CSS custom props, and dark Tailwind cyan shades with zero false positives', () => {
    // 1. Multi-line CSS declarations (CSS/SCSS and ; -terminated CSS blocks) without TS type false positives
    const multilineBoxShadow = `.card {\n  box-shadow:\n    0 2px 4px rgba(0,0,0,0.1),\n    0 0 8px emerald;\n}`;
    expect(scanTextForBrandViolations(multilineBoxShadow).length).toBeGreaterThanOrEqual(1);
    expect(scanTextForBrandViolations(multilineBoxShadow, 'apps/web/src/edge.css').length).toBeGreaterThanOrEqual(1);

    const multilineGradient = `background: linear-gradient(\n  to right,\n  #14274E,\n  teal\n);`;
    expect(scanTextForBrandViolations(multilineGradient).length).toBeGreaterThanOrEqual(1);
    expect(scanTextForBrandViolations(multilineGradient, 'apps/web/src/styles.scss').length).toBeGreaterThanOrEqual(1);

    const tsTypeAnnotations = `interface Props {\n  color: string\n  teal?: boolean;\n}\ntype Theme = {\n  background: string\n  emerald: boolean\n};`;
    expect(scanTextForBrandViolations(tsTypeAnnotations, 'apps/web/src/types.ts')).toEqual([]);

    // 2. Tailwind arbitrary color values & underscore-separated functional tokens
    expect(parseColorToRgba('rgb(0_128_128)')).toEqual({ r: 0, g: 128, b: 128, a: 1 });
    expect(isForbiddenGreenOrTealColor('hsl(160deg_50%_40%)').forbidden).toBe(true);

    const twArbitraryBad = scanTextForBrandViolations(
      '<div className="bg-[teal] bg-[rgb(0_128_128)] text-[hsl(160deg_50%_40%)] shadow-[0_0_8px_emerald]" />',
      'apps/web/src/EdgeColor.tsx',
    );
    expect(twArbitraryBad.filter((v) => v.kind === 'tailwind-class').length).toBe(4);
    expect(twArbitraryBad.filter((v) => v.kind === 'functional-color').length).toBe(2);

    expect(
      scanTextForBrandViolations(
        '<div className="bg-[#14274E] w-[100px] text-[14px] border-[1px_solid_#64748B]" />',
        'apps/web/src/Clean.tsx',
      ),
    ).toEqual([]);

    // 3. Quoted CSS custom properties in React inline styles
    expect(
      scanTextForBrandViolations(`<div style={{ '--accent': 'teal' }} />`, 'apps/web/src/EdgeColor.tsx').length,
    ).toBe(1);
    expect(
      scanTextForBrandViolations(`<div style={{ "--brand-secondary": "seagreen" }} />`, 'apps/web/src/EdgeColor.tsx').length,
    ).toBe(1);
    expect(
      scanTextForBrandViolations(`<div style={{ '--xjobs-slate': '#64748B' }} />`, 'apps/web/src/Clean.tsx'),
    ).toEqual([]);

    // 4. Dark Tailwind cyan hex shades (#0e7490, #155e75, #164e63) vs sky blue & BVODAC palette
    expect(isForbiddenGreenOrTealColor('#0e7490').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('#155e75').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('#164e63').forbidden).toBe(true);
    expect(isForbiddenGreenOrTealColor('#0284c7').forbidden).toBe(false);
    for (const allowedHex of [...BVODAC_HEX_LIST, '#B45309', '#FEF3C7', '#F59E0B', '#FFD700']) {
      expect(isForbiddenGreenOrTealColor(allowedHex).forbidden, `Expected ${allowedHex} to remain allowed`).toBe(false);
    }
  });
});
