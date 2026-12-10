import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { BRAND_CONFIG } from "@xjobs/config";
import {
  emailOutbox,
  enquiriesBookings,
  invoices,
  ndpaDeletionLogs,
  talentProfiles,
  userConsents,
} from "@xjobs/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateTotpCode } from "../lib/totp.js";
import {
  buildMultipartFilePayload,
  createTestHarness,
  createTestPdfBuffer,
  loginAndVerifyPrivileged,
  nextUniqueEmail,
  registerCandidate,
  signSandboxWebhook,
  type TestHarness,
} from "./helpers.js";

describe("F8 & F18: Auth, TOTP MFA, Rate Limiting & NDPA 2023", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness({
      rateLimit: { max: 500, authMax: 5, windowMs: 60_000 },
    });
  });

  afterAll(async () => {
    await harness.close();
  });

  it("registers candidate and employer with scrypt hashing, NDPA privacy notice gate, and welcome email", async () => {
    const email = nextUniqueEmail("reg");
    const res = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email,
        password: "StrongPassword!2026",
        fullName: "Ngozi Okafor",
        role: "CANDIDATE",
        consents: { privacyNotice: true, talentNetwork: false, jobAlerts: true },
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ user: { id: string; email: string; role: string }; accessToken: string }>();
    expect(body.user.email).toBe(email);
    expect(body.user.role).toBe("CANDIDATE");
    expect(body.accessToken.length).toBeGreaterThan(20);

    // Duplicate email (case-insensitive) -> 409
    const dupRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: email.toUpperCase(),
        password: "StrongPassword!2026",
        fullName: "Ngozi Duplicate",
        role: "CANDIDATE",
        consents: { privacyNotice: true },
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Rejects privilege escalation & missing privacyNotice
    const privRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: nextUniqueEmail("priv"),
        password: "StrongPassword!2026",
        fullName: "Bad Actor",
        role: "SUPER_ADMIN",
        consents: { privacyNotice: true },
      },
    });
    expect(privRes.statusCode).toBe(400);

    const noConsentRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: nextUniqueEmail("noconsent"),
        password: "StrongPassword!2026",
        fullName: "No Consent",
        role: "CANDIDATE",
        consents: { privacyNotice: false },
      },
    });
    expect(noConsentRes.statusCode).toBe(400);

    // Verify welcome email recorded in SandboxEmailAdapter + email_outbox + sink dir
    const sent = harness.emailAdapter.getSentEmails();
    expect(
      sent.some(
        (m) => m.message.to === email && m.message.subject.includes(BRAND_CONFIG.productName),
      ),
    ).toBe(true);
    const outboxRows = await harness.db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.recipientEmail, email));
    expect(outboxRows.length).toBeGreaterThanOrEqual(1);
    expect(readdirSync(harness.emailSinkDir).length).toBeGreaterThanOrEqual(1);
  });

  it("handles login, wrong password, logout session revocation, and per-account rate limiting", async () => {
    const cand = await registerCandidate(harness.app);

    const wrongLogin = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: cand.email, password: "WrongPassword!1" },
    });
    expect(wrongLogin.statusCode).toBe(401);

    const okLogin = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: cand.email, password: cand.password },
    });
    expect(okLogin.statusCode).toBe(200);
    const loginToken = okLogin.json<{ accessToken: string }>().accessToken;

    const logoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { authorization: `Bearer ${loginToken}` },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogoutMe = await harness.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${loginToken}` },
    });
    expect(afterLogoutMe.statusCode).toBe(401);

    // Rate limit isolation on one email does not block unrelated account
    const targetEmail = nextUniqueEmail("ratelimit");
    let saw429 = false;
    for (let i = 0; i < 8; i += 1) {
      const attempt = await harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: targetEmail, password: "BadPassword!123" },
      });
      if (attempt.statusCode === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);

    const unrelated = await registerCandidate(harness.app);
    const unrelatedLogin = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: unrelated.email, password: unrelated.password },
    });
    expect(unrelatedLogin.statusCode).toBe(200);
  });

  it("enforces privileged TOTP MFA setup, verification, re-enrollment block, and single-use backup codes", async () => {
    const loginRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "moderator@bvodac.internal", password: "BvodacSeed!2026" },
    });
    expect(loginRes.statusCode).toBe(200);
    const challenge = loginRes.json<{
      mfaRequired: boolean;
      mfaChallengeToken: string;
    }>();
    expect(challenge.mfaRequired).toBe(true);

    // Challenge token cannot access admin endpoint
    const blockedAdmin = await harness.app.inject({
      method: "GET",
      url: "/api/v1/admin/jobs/pending",
      headers: { authorization: `Bearer ${challenge.mfaChallengeToken}` },
    });
    expect(blockedAdmin.statusCode).toBe(403);

    const setupRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { authorization: `Bearer ${challenge.mfaChallengeToken}` },
      payload: {},
    });
    expect(setupRes.statusCode).toBe(200);
    const setupBody = setupRes.json<{
      secret: string;
      otpauthUrl: string;
      backupCodes: string[];
    }>();
    expect(setupBody.otpauthUrl).toContain(encodeURIComponent(BRAND_CONFIG.productName));
    expect(setupBody.backupCodes).toHaveLength(8);

    // Wrong TOTP fails
    const badVerify = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      payload: { code: "000000", mfaChallengeToken: challenge.mfaChallengeToken },
    });
    expect(badVerify.statusCode).toBe(401);

    // Valid backup code verifies and is single-use
    const backupVerify = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      payload: {
        code: setupBody.backupCodes[0]!,
        mfaChallengeToken: challenge.mfaChallengeToken,
      },
    });
    expect(backupVerify.statusCode).toBe(200);
    const fullToken = backupVerify.json<{ accessToken: string }>().accessToken;

    // Consumed mfaChallengeToken jti cannot be replayed on /mfa/verify -> 401
    const replayChallenge = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      payload: {
        code: setupBody.backupCodes[1]!,
        mfaChallengeToken: challenge.mfaChallengeToken,
      },
    });
    expect(replayChallenge.statusCode).toBe(401);

    const meRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${fullToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json<{ mfaVerified: boolean }>().mfaVerified).toBe(true);

    // Reusing same backup code fails
    const login2 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "moderator@bvodac.internal", password: "BvodacSeed!2026" },
    });
    const challenge2 = login2.json<{ mfaChallengeToken: string }>().mfaChallengeToken;

    // Cannot re-enroll MFA via /mfa/setup with unverified challenge token once enabled
    const reSetupBlocked = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { authorization: `Bearer ${challenge2}` },
      payload: {},
    });
    expect(reSetupBlocked.statusCode).toBe(409);

    const reuseBackup = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      payload: { code: setupBody.backupCodes[0]!, mfaChallengeToken: challenge2 },
    });
    expect(reuseBackup.statusCode).toBe(401);

    // Normal TOTP verify works on second login
    const verified2 = await loginAndVerifyPrivileged(
      harness.app,
      "moderator@bvodac.internal",
      "BvodacSeed!2026",
      setupBody.secret,
    );
    expect(verified2.accessToken.length).toBeGreaterThan(20);

    // Scoped MFA verify rate limit throttles brute-force per (ip, user)
    const loginRl = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "support@bvodac.internal", password: "BvodacSeed!2026" },
    });
    const rlChallenge = loginRl.json<{ mfaChallengeToken: string }>().mfaChallengeToken;
    let sawMfa429 = false;
    for (let i = 0; i < 8; i += 1) {
      const attempt = await harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/mfa/verify",
        payload: { code: "000000", mfaChallengeToken: rlChallenge },
      });
      if (attempt.statusCode === 429) {
        sawMfa429 = true;
        break;
      }
    }
    expect(sawMfa429).toBe(true);
  });

  it("supports NDPA privacy notice, consent withdrawal hiding talent profile, and full account erasure", async () => {
    const noticeRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/ndpa/privacy-notice",
    });
    expect(noticeRes.statusCode).toBe(200);
    expect(noticeRes.json<{ controller: string }>().controller).toBe(BRAND_CONFIG.legalEntity);

    const candFullName = "Adaeze Erasure Victim";
    const cand = await registerCandidate(harness.app, {
      fullName: candFullName,
      consents: { privacyNotice: true, talentNetwork: true, jobAlerts: true },
    });

    // Submit an unauthenticated contact enquiry using the candidate's email (userId IS NULL)
    const anonEnquiryRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/enquiries/contact",
      payload: {
        fullName: candFullName,
        email: cand.email.toUpperCase(),
        subject: "Anonymous pre-erasure enquiry",
        message: "Testing NDPA email-based scrubbing on anonymous enquiry.",
      },
    });
    expect(anonEnquiryRes.statusCode).toBe(201);

    // Rejects withdrawing core privacyNotice
    const badConsent = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/ndpa/consents",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { privacyNotice: false },
    });
    expect(badConsent.statusCode).toBe(400);

    // Create visible talent profile
    const tpRes = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/talent-network/profile",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: {
        headline: "Backend Engineer",
        skills: ["TypeScript", "PostgreSQL"],
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        isVisible: true,
      },
    });
    expect(tpRes.statusCode).toBe(200);

    // Withdraw TALENT_NETWORK consent -> talent profile becomes hidden
    const withdrawRes = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/ndpa/consents",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { talentNetwork: false },
    });
    expect(withdrawRes.statusCode).toBe(200);

    const [tpRow] = await harness.db
      .select()
      .from(talentProfiles)
      .where(eq(talentProfiles.userId, cand.userId));
    expect(tpRow?.isVisible).toBe(false);

    const [consentRow] = await harness.db
      .select()
      .from(userConsents)
      .where(eq(userConsents.userId, cand.userId));
    expect(consentRow).toBeDefined();

    // Upload CV + create/pay career order so invoice exists to be anonymized
    const multipart = buildMultipartFilePayload(
      "my-cv.pdf",
      "application/pdf",
      createTestPdfBuffer(),
    );
    const cvRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${cand.accessToken}`,
        "content-type": multipart.contentType,
      },
      payload: multipart.payload,
    });
    expect(cvRes.statusCode).toBe(201);
    expect(readdirSync(path.join(harness.uploadDir, "cvs")).length).toBe(1);

    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;
    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { serviceId, targetRole: "Staff Engineer" },
    });
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    const checkoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
    });
    const checkout = checkoutRes.json<{ reference: string; amountMinor: number; currency: string }>();

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-del-${Date.now()}`,
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: "success",
        },
      }),
      "utf8",
    );
    const whRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: {
        "content-type": "application/json",
        "x-sandbox-signature": signSandboxWebhook(whBody),
      },
      payload: whBody,
    });
    expect(whRes.statusCode).toBe(200);

    // Wrong password rejected for account delete
    const wrongDel = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { password: "WrongPassword!1", confirmErasure: true },
    });
    expect(wrongDel.statusCode).toBe(401);

    // Actual deletion
    const delRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { password: cand.password, confirmErasure: true, reason: "NDPA test erasure" },
    });
    expect(delRes.statusCode).toBe(200);
    const delBody = delRes.json<{
      deleted: boolean;
      deletionReceiptId: string;
      anonymizedInvoicesCount: number;
    }>();
    expect(delBody.deleted).toBe(true);
    expect(delBody.anonymizedInvoicesCount).toBe(1);

    // JWT immediately rejected
    const postDelMe = await harness.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${cand.accessToken}` },
    });
    expect(postDelMe.statusCode).toBe(401);

    // CV file unlinked from disk
    const cvsDir = path.join(harness.uploadDir, "cvs");
    expect(existsSync(cvsDir) ? readdirSync(cvsDir).length : 0).toBe(0);

    // Invoice anonymized + deletion log recorded
    const allInvoices = await harness.db.select().from(invoices);
    const anonymized = allInvoices.find((inv) => inv.isAnonymized);
    expect(anonymized?.customerEmail).toContain("@anonymized.invalid");

    const delLogs = await harness.db
      .select()
      .from(ndpaDeletionLogs)
      .where(eq(ndpaDeletionLogs.id, delBody.deletionReceiptId));
    expect(delLogs).toHaveLength(1);

    // email_outbox must contain ZERO rows with the deleted user's plaintext email or full name
    const allOutbox = await harness.db.select().from(emailOutbox);
    const leakedOutbox = allOutbox.filter(
      (row) =>
        row.recipientEmail.toLowerCase() === cand.email.toLowerCase() ||
        row.bodyText.includes(cand.email) ||
        row.bodyHtml.includes(cand.email) ||
        row.bodyText.includes(candFullName) ||
        row.bodyHtml.includes(candFullName),
    );
    expect(leakedOutbox).toHaveLength(0);

    // Confirmation email still dispatched to SandboxEmailAdapter in-memory & emailSinkDir
    expect(
      harness.emailAdapter
        .getSentEmails()
        .some(
          (m) => m.message.templateName === "account_deletion" && m.message.to === cand.email,
        ),
    ).toBe(true);

    // Anonymous enquiries_bookings matching deleted email (userId IS NULL) also scrubbed
    const allEnquiries = await harness.db.select().from(enquiriesBookings);
    const leakedEnquiries = allEnquiries.filter(
      (row) =>
        row.email.toLowerCase() === cand.email.toLowerCase() || row.fullName === candFullName,
    );
    expect(leakedEnquiries).toHaveLength(0);
  });

  it("returns 401 cleanly (never 500) if login races concurrently with account deletion", async () => {
    const cand = await registerCandidate(harness.app, {
      email: "race-delete@example.com",
      fullName: "Race Delete Candidate",
    });

    const [delRes, loginRes] = await Promise.all([
      harness.app.inject({
        method: "POST",
        url: "/api/v1/account/delete",
        headers: { authorization: `Bearer ${cand.accessToken}` },
        payload: { password: cand.password, confirmErasure: true },
      }),
      harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: cand.email, password: cand.password },
      }),
    ]);

    expect(delRes.statusCode).toBe(200);
    expect([200, 401]).toContain(loginRes.statusCode);
    expect(loginRes.statusCode).not.toBe(500);

    const postDeleteLogin = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: cand.email, password: cand.password },
    });
    expect(postDeleteLogin.statusCode).toBe(401);
  });

  it("never returns 500 if logout, mfaSetup, mfaVerify, or ndpa/consents races with account deletion", async () => {
    // 1. logout vs account/delete (staggered so account/delete passes requireAuth and runs verifyPasswordScrypt -> DELETE)
    for (const delayMs of [0, 10, 25]) {
      const candLogout = await registerCandidate(harness.app, {
        email: nextUniqueEmail(`race-logout-${delayMs}`),
      });
      const delPromise = harness.app.inject({
        method: "POST",
        url: "/api/v1/account/delete",
        headers: { authorization: `Bearer ${candLogout.accessToken}` },
        payload: { password: candLogout.password, confirmErasure: true },
      });
      const logoutPromise = new Promise((resolve) => setTimeout(resolve, delayMs)).then(() =>
        harness.app.inject({
          method: "POST",
          url: "/api/v1/auth/logout",
          headers: { authorization: `Bearer ${candLogout.accessToken}` },
        }),
      );
      const [delLogout, logoutRes] = await Promise.all([delPromise, logoutPromise]);
      expect([200, 401]).toContain(delLogout.statusCode);
      expect([200, 401]).toContain(logoutRes.statusCode);
      expect(delLogout.statusCode).not.toBe(500);
      expect(logoutRes.statusCode).not.toBe(500);
    }

    // 2. mfa/setup vs account/delete (staggered to hit hashBackupCodes -> insert window)
    for (const delayMs of [0, 10, 25]) {
      const candSetup = await registerCandidate(harness.app, {
        email: nextUniqueEmail(`race-mfasetup-${delayMs}`),
      });
      const setupPromise = harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/mfa/setup",
        headers: { authorization: `Bearer ${candSetup.accessToken}` },
        payload: {},
      });
      const delSetupPromise = new Promise((resolve) => setTimeout(resolve, delayMs)).then(() =>
        harness.app.inject({
          method: "POST",
          url: "/api/v1/account/delete",
          headers: { authorization: `Bearer ${candSetup.accessToken}` },
          payload: { password: candSetup.password, confirmErasure: true },
        }),
      );
      const [setupRes, delSetupRes] = await Promise.all([setupPromise, delSetupPromise]);
      expect(delSetupRes.statusCode).toBe(200);
      expect([200, 401]).toContain(setupRes.statusCode);
      expect(setupRes.statusCode).not.toBe(500);
    }

    // 3a. mfa/verify (invalid code) vs account/delete
    for (const delayMs of [0, 10, 25]) {
      const candVerifyFail = await registerCandidate(harness.app, {
        email: nextUniqueEmail(`race-mfaverify-fail-${delayMs}`),
      });
      const setupFailRes = await harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/mfa/setup",
        headers: { authorization: `Bearer ${candVerifyFail.accessToken}` },
        payload: {},
      });
      expect(setupFailRes.statusCode).toBe(200);
      const delPromise = harness.app.inject({
        method: "POST",
        url: "/api/v1/account/delete",
        headers: { authorization: `Bearer ${candVerifyFail.accessToken}` },
        payload: { password: candVerifyFail.password, confirmErasure: true },
      });
      const verifyPromise = new Promise((resolve) => setTimeout(resolve, delayMs)).then(() =>
        harness.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          headers: { authorization: `Bearer ${candVerifyFail.accessToken}` },
          payload: { code: "000000" },
        }),
      );
      const [delVerifyFail, verifyFailRes] = await Promise.all([delPromise, verifyPromise]);
      expect(delVerifyFail.statusCode).toBe(200);
      expect(verifyFailRes.statusCode).toBe(401);
    }

    // 3b. mfa/verify (valid TOTP code) vs account/delete
    for (const delayMs of [0, 10, 25]) {
      const candVerifyOk = await registerCandidate(harness.app, {
        email: nextUniqueEmail(`race-mfaverify-ok-${delayMs}`),
      });
      const setupOkRes = await harness.app.inject({
        method: "POST",
        url: "/api/v1/auth/mfa/setup",
        headers: { authorization: `Bearer ${candVerifyOk.accessToken}` },
        payload: {},
      });
      expect(setupOkRes.statusCode).toBe(200);
      const { secret } = setupOkRes.json<{ secret: string }>();
      const validCode = generateTotpCode(secret);

      const delPromise = harness.app.inject({
        method: "POST",
        url: "/api/v1/account/delete",
        headers: { authorization: `Bearer ${candVerifyOk.accessToken}` },
        payload: { password: candVerifyOk.password, confirmErasure: true },
      });
      const verifyPromise = new Promise((resolve) => setTimeout(resolve, delayMs)).then(() =>
        harness.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          headers: { authorization: `Bearer ${candVerifyOk.accessToken}` },
          payload: { code: validCode },
        }),
      );
      const [delVerifyOk, verifyOkRes] = await Promise.all([delPromise, verifyPromise]);
      expect(delVerifyOk.statusCode).toBe(200);
      expect([200, 401]).toContain(verifyOkRes.statusCode);
      expect(verifyOkRes.statusCode).not.toBe(500);
    }

    // 4. ndpa/consents vs account/delete
    for (const delayMs of [0, 10, 25]) {
      const candConsents = await registerCandidate(harness.app, {
        email: nextUniqueEmail(`race-consents-${delayMs}`),
      });
      const delPromise = harness.app.inject({
        method: "POST",
        url: "/api/v1/account/delete",
        headers: { authorization: `Bearer ${candConsents.accessToken}` },
        payload: { password: candConsents.password, confirmErasure: true },
      });
      const consentsPromise = new Promise((resolve) => setTimeout(resolve, delayMs)).then(() =>
        harness.app.inject({
          method: "PUT",
          url: "/api/v1/ndpa/consents",
          headers: { authorization: `Bearer ${candConsents.accessToken}` },
          payload: { talentNetwork: true, jobAlerts: false },
        }),
      );
      const [delConsents, consentsRes] = await Promise.all([delPromise, consentsPromise]);
      expect(delConsents.statusCode).toBe(200);
      expect([200, 401]).toContain(consentsRes.statusCode);
      expect(consentsRes.statusCode).not.toBe(500);
    }
  });
});
