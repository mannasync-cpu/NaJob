import { beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import { createApiClient, uniqueEmail } from '../../src/helpers/api-client';
import { generateTotp, parseOtpAuthUri } from '../../src/helpers/totp';
import {
  buildCandidateRegistration,
  buildEmployerRegistration,
  buildNdpaConsentPayload,
} from '../../src/fixtures/nigerian-data';

const PRIVILEGED_ROLES = new Set([
  'MODERATOR',
  'SUPPORT',
  'FINANCE_ADMIN',
  'DEVELOPER_OPS',
  'SUPER_ADMIN',
]);

const MFA_PRIMARY_EMAIL =
  process.env.XJOBS_E2E_MFA_EMAIL ||
  process.env.XJOBS_MODERATOR_EMAIL ||
  'moderator@bvodac.internal';
const MFA_PRIMARY_PASSWORD =
  process.env.XJOBS_E2E_MFA_PASSWORD ||
  process.env.XJOBS_MODERATOR_PASSWORD ||
  process.env.XJOBS_ADMIN_PASSWORD ||
  'BvodacSeed!2026';

const MFA_NEG_EMAIL =
  process.env.XJOBS_E2E_MFA_NEG_EMAIL ||
  process.env.XJOBS_SUPPORT_EMAIL ||
  'support@bvodac.internal';
const MFA_NEG_PASSWORD =
  process.env.XJOBS_E2E_MFA_NEG_PASSWORD ||
  process.env.XJOBS_SUPPORT_PASSWORD ||
  process.env.XJOBS_ADMIN_PASSWORD ||
  'BvodacSeed!2026';

function resolveMfaTotpSecret(
  explicitSecret: string | undefined,
  email: string,
): string {
  if (explicitSecret && explicitSecret.trim().length > 0) {
    return explicitSecret.trim();
  }
  const lower = email.toLowerCase();
  if (lower.includes('moderator') && process.env.XJOBS_MODERATOR_TOTP_SECRET) {
    return process.env.XJOBS_MODERATOR_TOTP_SECRET.trim();
  }
  if (lower.includes('support') && process.env.XJOBS_SUPPORT_TOTP_SECRET) {
    return process.env.XJOBS_SUPPORT_TOTP_SECRET.trim();
  }
  if (lower.includes('finance') && process.env.XJOBS_FINANCE_TOTP_SECRET) {
    return process.env.XJOBS_FINANCE_TOTP_SECRET.trim();
  }
  if (lower.includes('devops') && process.env.XJOBS_DEVOPS_TOTP_SECRET) {
    return process.env.XJOBS_DEVOPS_TOTP_SECRET.trim();
  }
  if (
    (lower.includes('superadmin') || lower.includes('admin')) &&
    (process.env.XJOBS_SUPER_ADMIN_TOTP_SECRET ||
      process.env.XJOBS_SUPERADMIN_TOTP_SECRET ||
      process.env.XJOBS_ADMIN_TOTP_SECRET)
  ) {
    return (
      process.env.XJOBS_SUPER_ADMIN_TOTP_SECRET ||
      process.env.XJOBS_SUPERADMIN_TOTP_SECRET ||
      process.env.XJOBS_ADMIN_TOTP_SECRET ||
      ''
    ).trim();
  }
  return (
    process.env.XJOBS_ADMIN_TOTP_SECRET || ''
  ).trim();
}

function getAuthorizedAdminRouteForRole(role: string): string {
  switch (role) {
    case 'SUPPORT':
      return '/api/v1/admin/career-orders';
    case 'FINANCE_ADMIN':
      return '/api/v1/admin/payments';
    case 'DEVELOPER_OPS':
      return '/api/v1/admin/users';
    case 'MODERATOR':
    case 'SUPER_ADMIN':
    default:
      return '/api/v1/admin/jobs/pending';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapBody<T extends Record<string, unknown>>(raw: unknown): T {
  if (!isRecord(raw)) {
    return {} as T;
  }
  const hasTopLevelAuthKeys =
    'accessToken' in raw ||
    'user' in raw ||
    'mfaRequired' in raw ||
    'secret' in raw ||
    'verified' in raw ||
    'permissions' in raw;

  if (!hasTopLevelAuthKeys && isRecord(raw.data)) {
    return raw.data as T;
  }
  return raw as T;
}

function assertNoPasswordLeak(record: Record<string, unknown> | undefined): void {
  if (!record) return;
  expect(record.password).toBeUndefined();
  expect(record.passwordHash).toBeUndefined();
}

describe('Marketplace & Portal Auth, Security & Privileged MFA (F8)', () => {
  beforeAll(async () => {
    await createApiClient().waitForHealthy(env.requestTimeoutMs);
  });

  describe('F8: Auth, password hashing, rate limiting & privileged MFA — Tier 1', () => {
    it('[Tier 1][F8] Candidate registration with explicit NDPA privacyNotice consent returns 201, accessToken, and sanitized user', async () => {
      const client = createApiClient();
      const payload = buildCandidateRegistration();

      const res = await client.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(res.status);

      const body = unwrapBody<{
        accessToken?: string;
        user?: Record<string, unknown>;
      }>(res.data);

      expect(typeof body.accessToken).toBe('string');
      expect((body.accessToken ?? '').length).toBeGreaterThan(10);
      expect(isRecord(body.user)).toBe(true);
      expect(body.user?.email).toBe(payload.email);
      expect(body.user?.role).toBe('CANDIDATE');
      expect(body.user?.mfaEnabled).toBe(false);
      assertNoPasswordLeak(body.user);
    });

    it('[Tier 1][F8] Employer registration with companyName and explicit NDPA consent returns 201 and EMPLOYER role', async () => {
      const client = createApiClient();
      const payload = buildEmployerRegistration('sme');

      const res = await client.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(res.status);

      const body = unwrapBody<{
        accessToken?: string;
        user?: Record<string, unknown>;
      }>(res.data);

      expect(typeof body.accessToken).toBe('string');
      expect((body.accessToken ?? '').length).toBeGreaterThan(10);
      expect(isRecord(body.user)).toBe(true);
      expect(body.user?.email).toBe(payload.email);
      expect(body.user?.role).toBe('EMPLOYER');
      assertNoPasswordLeak(body.user);
    });

    it('[Tier 1][F8] Password login verifies hashed password and returns accessToken with mfaRequired=false for standard user', async () => {
      const regClient = createApiClient();
      const payload = buildCandidateRegistration();
      const regRes = await regClient.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(regRes.status);

      const loginClient = createApiClient();
      const loginRes = await loginClient.post('/api/v1/auth/login', {
        email: payload.email,
        password: payload.password,
      });
      expect(loginRes.status).toBe(200);

      const body = unwrapBody<{
        mfaRequired?: boolean;
        accessToken?: string;
        user?: Record<string, unknown>;
      }>(loginRes.data);

      expect(body.mfaRequired).toBe(false);
      expect(typeof body.accessToken).toBe('string');
      expect((body.accessToken ?? '').length).toBeGreaterThan(10);
      expect(isRecord(body.user)).toBe(true);
      expect(body.user?.email).toBe(payload.email);
      expect(body.user?.role).toBe('CANDIDATE');
      assertNoPasswordLeak(body.user);
    });

    it('[Tier 1][F8] Authenticated GET /api/v1/auth/me returns current user identity, MFA flags, and RBAC permissions', async () => {
      const regClient = createApiClient();
      const payload = buildCandidateRegistration();
      const regRes = await regClient.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(regRes.status);

      const regBody = unwrapBody<{ accessToken?: string }>(regRes.data);
      expect(typeof regBody.accessToken).toBe('string');

      const meClient = createApiClient();
      meClient.setToken(regBody.accessToken ?? null);

      const meRes = await meClient.get('/api/v1/auth/me');
      expect(meRes.status).toBe(200);

      const meBody = unwrapBody<{
        user?: Record<string, unknown>;
        mfaEnabled?: boolean;
        mfaVerified?: boolean;
        permissions?: unknown;
      }>(meRes.data);

      expect(isRecord(meBody.user)).toBe(true);
      expect(meBody.user?.email).toBe(payload.email);
      expect(meBody.user?.role).toBe('CANDIDATE');
      expect(typeof meBody.mfaEnabled).toBe('boolean');
      expect(typeof meBody.mfaVerified).toBe('boolean');
      expect(Array.isArray(meBody.permissions)).toBe(true);
      assertNoPasswordLeak(meBody.user);
    });

    it('[Tier 1][F8] Privileged role login returns mfaRequired=true challenge, TOTP setup issues otpauthUrl, and TOTP verify grants full accessToken', async () => {
      const client = createApiClient();
      const loginRes = await client.post('/api/v1/auth/login', {
        email: MFA_PRIMARY_EMAIL,
        password: MFA_PRIMARY_PASSWORD,
      });
      expect(loginRes.status).toBe(200);

      const loginBody = unwrapBody<{
        mfaRequired?: boolean;
        mfaChallengeToken?: string;
        accessToken?: string;
        user?: Record<string, unknown>;
      }>(loginRes.data);

      expect(loginBody.mfaRequired).toBe(true);
      expect(typeof loginBody.mfaChallengeToken).toBe('string');
      expect((loginBody.mfaChallengeToken ?? '').length).toBeGreaterThan(10);
      expect(loginBody.accessToken).toBeUndefined();
      expect(isRecord(loginBody.user)).toBe(true);
      expect(PRIVILEGED_ROLES.has(String(loginBody.user?.role))).toBe(true);

      const challengeToken = loginBody.mfaChallengeToken!;
      client.setToken(challengeToken);

      const roleStr = String(loginBody.user?.role ?? 'MODERATOR').toUpperCase();
      const authorizedAdminRoute = getAuthorizedAdminRouteForRole(roleStr);

      // Pre-MFA challenge token must NOT grant access to role-authorized admin endpoints
      const preMfaAdminRes = await client.get(authorizedAdminRoute);
      expect([401, 403]).toContain(preMfaAdminRes.status);

      let totpSecret = resolveMfaTotpSecret(
        process.env.XJOBS_E2E_MFA_TOTP_SECRET,
        MFA_PRIMARY_EMAIL,
      );
      let digits = 6;
      let stepSeconds = 30;
      let algorithm: 'sha1' | 'sha256' | 'sha512' = 'sha1';

      if (loginBody.user?.mfaEnabled === true) {
        expect(
          totpSecret.length > 0,
          'Seeded privileged MFA account already has mfaEnabled=true; provide XJOBS_E2E_MFA_TOTP_SECRET or XJOBS_MODERATOR_TOTP_SECRET (or reset/re-seed DB)',
        ).toBe(true);
      } else {
        const setupRes = await client.post('/api/v1/auth/mfa/setup', {});
        expect(setupRes.status).toBe(200);

        const setupBody = unwrapBody<{
          secret?: string;
          otpauthUrl?: string;
          backupCodes?: unknown;
        }>(setupRes.data);

        expect(typeof setupBody.secret).toBe('string');
        expect((setupBody.secret ?? '').length).toBeGreaterThanOrEqual(16);
        expect(typeof setupBody.otpauthUrl).toBe('string');
        expect(setupBody.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
        expect(Array.isArray(setupBody.backupCodes)).toBe(true);
        expect((setupBody.backupCodes as unknown[]).length).toBeGreaterThanOrEqual(1);

        const parsed = parseOtpAuthUri(setupBody.otpauthUrl!);
        totpSecret = parsed.secret;
        digits = parsed.digits;
        stepSeconds = parsed.period;
        algorithm = parsed.algorithm;
      }

      const code = generateTotp(totpSecret, {
        digits,
        stepSeconds,
        algorithm,
      });

      const verifyRes = await client.post('/api/v1/auth/mfa/verify', {
        code,
        mfaChallengeToken: challengeToken,
      });
      expect(verifyRes.status).toBe(200);

      const verifyBody = unwrapBody<{
        verified?: boolean;
        accessToken?: string;
        user?: Record<string, unknown>;
      }>(verifyRes.data);

      expect(verifyBody.verified).toBe(true);
      expect(typeof verifyBody.accessToken).toBe('string');
      expect((verifyBody.accessToken ?? '').length).toBeGreaterThan(10);
      expect(verifyBody.user?.mfaEnabled).toBe(true);

      const fullClient = createApiClient();
      fullClient.setToken(verifyBody.accessToken ?? null);
      const meRes = await fullClient.get('/api/v1/auth/me');
      expect(meRes.status).toBe(200);

      const meBody = unwrapBody<{
        mfaEnabled?: boolean;
        mfaVerified?: boolean;
      }>(meRes.data);
      expect(meBody.mfaEnabled).toBe(true);
      expect(meBody.mfaVerified).toBe(true);

      // Post-MFA verified token MUST unlock the same role-authorized admin endpoint
      const postMfaAdminRes = await fullClient.get(authorizedAdminRoute);
      expect(postMfaAdminRes.status).toBe(200);
    });

    it('[Tier 1][F8] API responses enforce baseline HTTP security headers without framework leakage', async () => {
      const client = createApiClient();
      const healthRes = await client.get('/health');
      expect(healthRes.status).toBe(200);

      const noticeRes = await client.get('/api/v1/ndpa/privacy-notice');
      expect([200, 404]).toContain(noticeRes.status);

      for (const res of [healthRes, noticeRes]) {
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-powered-by')).toBeNull();

        const xFrame = res.headers.get('x-frame-options');
        const csp = res.headers.get('content-security-policy');
        const hasFrameProtection =
          (xFrame !== null && /^(DENY|SAMEORIGIN)$/i.test(xFrame.trim())) ||
          (csp !== null && /frame-ancestors/i.test(csp));
        expect(hasFrameProtection).toBe(true);
      }
    });
  });

  describe('F8: Auth, password hashing, rate limiting & privileged MFA — Tier 2', () => {
    it('[Tier 2][F8] Login with wrong password for an existing account returns 401 and zero token', async () => {
      const client = createApiClient();
      const payload = buildCandidateRegistration();
      const regRes = await client.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(regRes.status);

      const loginClient = createApiClient();
      const loginRes = await loginClient.post('/api/v1/auth/login', {
        email: payload.email,
        password: 'WrongPassword!999',
      });
      expect(loginRes.status).toBe(401);

      const body = unwrapBody<{
        accessToken?: string;
        mfaChallengeToken?: string;
      }>(loginRes.data);
      expect(body.accessToken).toBeUndefined();
      expect(body.mfaChallengeToken).toBeUndefined();
    });

    it('[Tier 2][F8] Registration with weak or short password (< 8 chars) is rejected with 400', async () => {
      const client = createApiClient();
      const payload = buildCandidateRegistration({ password: 'abc123' });

      const res = await client.post('/api/v1/auth/register', payload);
      expect([400, 422]).toContain(res.status);

      const body = unwrapBody<{ accessToken?: string }>(res.data);
      expect(body.accessToken).toBeUndefined();
    });

    it('[Tier 2][F8] Registration with consents.privacyNotice=false or omitted privacyNotice is rejected with 400', async () => {
      const client = createApiClient();

      const falseConsentPayload = buildCandidateRegistration({
        consents: buildNdpaConsentPayload({ privacyNotice: false }),
      });
      const resFalse = await client.post('/api/v1/auth/register', falseConsentPayload);
      expect([400, 422]).toContain(resFalse.status);
      expect(unwrapBody<{ accessToken?: string }>(resFalse.data).accessToken).toBeUndefined();

      const omittedConsentPayload = buildCandidateRegistration({
        consents: { talentNetwork: true, jobAlerts: true },
      });
      const resOmitted = await client.post('/api/v1/auth/register', omittedConsentPayload);
      expect([400, 422]).toContain(resOmitted.status);
      expect(unwrapBody<{ accessToken?: string }>(resOmitted.data).accessToken).toBeUndefined();
    });

    it('[Tier 2][F8] Duplicate email registration is rejected with 409 Conflict', async () => {
      const client = createApiClient();
      const payload = buildCandidateRegistration();

      const firstRes = await client.post('/api/v1/auth/register', payload);
      expect([200, 201]).toContain(firstRes.status);

      const secondRes = await createApiClient().post('/api/v1/auth/register', {
        ...buildCandidateRegistration(),
        email: payload.email,
      });
      expect(secondRes.status).toBe(409);
      expect(unwrapBody<{ accessToken?: string }>(secondRes.data).accessToken).toBeUndefined();

      const upperRes = await createApiClient().post('/api/v1/auth/register', {
        ...buildCandidateRegistration(),
        email: payload.email.toUpperCase(),
      });
      expect(upperRes.status).toBe(409);
      expect(unwrapBody<{ accessToken?: string }>(upperRes.data).accessToken).toBeUndefined();
    });

    it('[Tier 2][F8] Unauthenticated and malformed-Bearer requests to GET /api/v1/auth/me return 401', async () => {
      const unauthClient = createApiClient();
      const unauthRes = await unauthClient.get('/api/v1/auth/me');
      expect(unauthRes.status).toBe(401);

      const badTokenClient = createApiClient();
      badTokenClient.setToken('not-a-valid-jwt.header.sig');
      const badRes = await badTokenClient.get('/api/v1/auth/me');
      expect(badRes.status).toBe(401);
    });

    it('[Tier 2][F8] Privileged MFA verification rejects wrong and stale/expired TOTP codes', async () => {
      const client = createApiClient();
      const loginRes = await client.post('/api/v1/auth/login', {
        email: MFA_NEG_EMAIL,
        password: MFA_NEG_PASSWORD,
      });
      expect(loginRes.status).toBe(200);

      const loginBody = unwrapBody<{
        mfaRequired?: boolean;
        mfaChallengeToken?: string;
        user?: Record<string, unknown>;
      }>(loginRes.data);

      expect(loginBody.mfaRequired).toBe(true);
      expect(typeof loginBody.mfaChallengeToken).toBe('string');

      const challengeToken = loginBody.mfaChallengeToken!;
      client.setToken(challengeToken);

      let secret = resolveMfaTotpSecret(
        process.env.XJOBS_E2E_MFA_NEG_TOTP_SECRET,
        MFA_NEG_EMAIL,
      );
      let digits = 6;
      let stepSeconds = 30;
      let algorithm: 'sha1' | 'sha256' | 'sha512' = 'sha1';

      if (loginBody.user?.mfaEnabled !== true) {
        const setupRes = await client.post('/api/v1/auth/mfa/setup', {});
        expect(setupRes.status).toBe(200);

        const setupBody = unwrapBody<{
          secret?: string;
          otpauthUrl?: string;
        }>(setupRes.data);

        expect(typeof setupBody.secret).toBe('string');
        if (typeof setupBody.otpauthUrl === 'string' && setupBody.otpauthUrl.startsWith('otpauth://')) {
          const parsed = parseOtpAuthUri(setupBody.otpauthUrl);
          secret = parsed.secret;
          digits = parsed.digits;
          stepSeconds = parsed.period;
          algorithm = parsed.algorithm;
        } else {
          secret = setupBody.secret!;
        }
      }

      if (secret.length > 0) {
        const currentCode = generateTotp(secret, { digits, stepSeconds, algorithm });
        let staleOrWrongCode = generateTotp(secret, {
          timestampMs: Date.now() - 5 * 60_000,
          digits,
          stepSeconds,
          algorithm,
        });
        if (staleOrWrongCode === currentCode) {
          staleOrWrongCode = currentCode === '000000' ? '999999' : '000000';
        }

        const staleRes = await client.post('/api/v1/auth/mfa/verify', {
          code: staleOrWrongCode,
          mfaChallengeToken: challengeToken,
        });
        expect([400, 401]).toContain(staleRes.status);
        const staleBody = unwrapBody<{ verified?: boolean; accessToken?: string }>(staleRes.data);
        expect(staleBody.verified).not.toBe(true);
        expect(staleBody.accessToken).toBeUndefined();
      } else {
        // Account already had MFA enabled without an exported TOTP secret:
        // verify wrong 6-digit codes with a fresh login challenge per attempt.
        for (const wrongCode of ['000000', '999999']) {
          const attemptClient = createApiClient();
          const attemptLogin = await attemptClient.post('/api/v1/auth/login', {
            email: MFA_NEG_EMAIL,
            password: MFA_NEG_PASSWORD,
          });
          expect(attemptLogin.status).toBe(200);
          const attemptBody = unwrapBody<{ mfaChallengeToken?: string }>(attemptLogin.data);
          expect(typeof attemptBody.mfaChallengeToken).toBe('string');
          const attemptChallenge = attemptBody.mfaChallengeToken!;
          attemptClient.setToken(attemptChallenge);

          const wrongRes = await attemptClient.post('/api/v1/auth/mfa/verify', {
            code: wrongCode,
            mfaChallengeToken: attemptChallenge,
          });
          expect([400, 401]).toContain(wrongRes.status);
          const wrongBody = unwrapBody<{ verified?: boolean; accessToken?: string }>(wrongRes.data);
          expect(wrongBody.verified).not.toBe(true);
          expect(wrongBody.accessToken).toBeUndefined();
        }
      }

      const malformedRes = await client.post('/api/v1/auth/mfa/verify', {
        code: '12ab56',
        mfaChallengeToken: challengeToken,
      });
      expect([400, 401]).toContain(malformedRes.status);
      expect(
        unwrapBody<{ verified?: boolean; accessToken?: string }>(malformedRes.data).accessToken,
      ).toBeUndefined();
    });

    it('[Tier 2][F8] Public registration rejects privilege escalation to SUPER_ADMIN or FINANCE_ADMIN roles', async () => {
      const client = createApiClient();

      for (const forbiddenRole of ['SUPER_ADMIN', 'FINANCE_ADMIN']) {
        const payload = buildCandidateRegistration({ role: forbiddenRole });
        const res = await client.post('/api/v1/auth/register', payload);
        expect([400, 403, 422]).toContain(res.status);
        expect(unwrapBody<{ accessToken?: string }>(res.data).accessToken).toBeUndefined();
      }
    });
  });

  // Isolated at the end of the spec so triggering 429 does not affect earlier tests
  describe('F8: Rate limiting isolation — Tier 2', () => {
    it('[Tier 2][F8] Repeated failed login attempts trigger HTTP 429 rate limiting without affecting unrelated accounts', async () => {
      const targetEmail = uniqueEmail('ratelimit-f8');
      const maxAttempts = 130;
      const batchSize = 5;
      let observed429 = false;
      let attempts = 0;

      while (attempts < maxAttempts && !observed429) {
        const currentBatch = Math.min(batchSize, maxAttempts - attempts);
        const batchPromises = Array.from({ length: currentBatch }, () =>
          createApiClient().post('/api/v1/auth/login', {
            email: targetEmail,
            password: 'WrongPassword!123',
          }),
        );

        const responses = await Promise.all(batchPromises);
        attempts += currentBatch;

        for (const res of responses) {
          if (res.status === 429) {
            observed429 = true;
          } else {
            expect(res.status).toBe(401);
          }
        }
      }

      expect(
        observed429,
        `Expected HTTP 429 rate limit within ${maxAttempts} failed login attempts`,
      ).toBe(true);

      // Verify an unrelated freshly registered candidate account can still log in cleanly with 200
      const unrelatedPayload = buildCandidateRegistration();
      const regRes = await createApiClient().post('/api/v1/auth/register', unrelatedPayload);
      expect([200, 201]).toContain(regRes.status);

      const unrelatedLoginRes = await createApiClient().post('/api/v1/auth/login', {
        email: unrelatedPayload.email,
        password: unrelatedPayload.password,
      });
      expect(unrelatedLoginRes.status).toBe(200);
      const unrelatedBody = unwrapBody<{ accessToken?: string; mfaRequired?: boolean }>(
        unrelatedLoginRes.data,
      );
      expect(unrelatedBody.mfaRequired).toBe(false);
      expect(typeof unrelatedBody.accessToken).toBe('string');
      expect((unrelatedBody.accessToken ?? '').length).toBeGreaterThan(10);
    });
  });
});
