import { randomUUID } from "node:crypto";
import { BRAND_CONFIG } from "@xjobs/config";
import {
  careerOrders,
  careerServices,
  employers,
  invoices,
  jobs,
  paymentTransactions,
  paymentWebhookEvents,
  refundLogs,
  users,
} from "@xjobs/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mapErrorToApiResponse } from "../lib/errors.js";
import {
  createFlutterwaveSimFetch,
  createPaystackSimFetch,
  type SimTxState,
} from "../lib/adapters.js";
import {
  createTestHarness,
  loginAndVerifyPrivileged,
  nextUniqueEmail,
  registerCandidate,
  registerEmployer,
  signSandboxWebhook,
  type TestHarness,
} from "./helpers.js";

describe("Tier 5 Adversarial Hardening Regressions (F-01..F-07, F-12, F-13)", () => {
  let harness: TestHarness;
  let moderatorAccessToken: string;

  beforeAll(async () => {
    harness = await createTestHarness({
      rateLimit: { max: 500, authMax: 20, authIpMax: 100, windowMs: 60_000 },
    });
    const moderator = await loginAndVerifyPrivileged(harness.app, "moderator@bvodac.internal");
    moderatorAccessToken = moderator.accessToken;
  });

  afterAll(async () => {
    await harness.close();
  });

  it("[F-01] blocks self-modification and low-tier admin privilege escalation on PATCH /api/v1/admin/users/:id", async () => {
    const support = await loginAndVerifyPrivileged(harness.app, "support@bvodac.internal");
    const superAdmin = await loginAndVerifyPrivileged(harness.app, "superadmin@bvodac.internal");
    const cand = await registerCandidate(harness.app);
    const emp = await registerEmployer(harness.app);

    const [superAdminRow] = await harness.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "superadmin@bvodac.internal"))
      .limit(1);
    const [financeRow] = await harness.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "finance@bvodac.internal"))
      .limit(1);
    const [moderatorRow] = await harness.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "moderator@bvodac.internal"))
      .limit(1);
    const [supportRow] = await harness.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "support@bvodac.internal"))
      .limit(1);

    // MODERATOR and SUPPORT must get 403 targeting SUPER_ADMIN, FINANCE_ADMIN, peers, or themselves
    for (const actorToken of [moderatorAccessToken, support.accessToken]) {
      for (const targetId of [
        superAdminRow!.id,
        financeRow!.id,
        moderatorRow!.id,
        supportRow!.id,
      ]) {
        const res = await harness.app.inject({
          method: "PATCH",
          url: `/api/v1/admin/users/${targetId}`,
          headers: { authorization: `Bearer ${actorToken}` },
          payload: { status: "SUSPENDED" },
        });
        expect(res.statusCode).toBe(403);
      }
    }

    // SUPER_ADMIN cannot suspend or modify themselves either
    const selfSuperRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${superAdminRow!.id}`,
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: { status: "SUSPENDED" },
    });
    expect(selfSuperRes.statusCode).toBe(403);

    // SUPER_ADMIN still has valid session
    const superMe = await harness.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
    });
    expect(superMe.statusCode).toBe(200);

    // MODERATOR and SUPPORT can still manage CANDIDATE and EMPLOYER accounts
    const modSuspendCand = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${cand.userId}`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { status: "SUSPENDED" },
    });
    expect(modSuspendCand.statusCode).toBe(200);

    const supSuspendEmp = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${emp.userId}`,
      headers: { authorization: `Bearer ${support.accessToken}` },
      payload: { status: "SUSPENDED" },
    });
    expect(supSuspendEmp.statusCode).toBe(200);
  });

  it("[F-02] aggregates >32-bit revenue and PARTIALLY_REFUNDED net revenue accurately in GET /api/v1/admin/analytics", async () => {
    const isolated = await createTestHarness();
    try {
      const superAdmin = await loginAndVerifyPrivileged(isolated.app, "superadmin@bvodac.internal");
      const [financeRow] = await isolated.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, "finance@bvodac.internal"))
        .limit(1);

      const entityId = randomUUID();
      await isolated.db.insert(paymentTransactions).values([
        {
          reference: `XJB-BIG-1-${Date.now()}`,
          provider: "paystack",
          entityType: "CAREER_ORDER",
          entityId,
          amountMinor: 1_500_000_000,
          currency: "NGN",
          status: "PAID",
        },
        {
          reference: `XJB-BIG-2-${Date.now()}`,
          provider: "paystack",
          entityType: "CAREER_ORDER",
          entityId,
          amountMinor: 1_500_000_000,
          currency: "NGN",
          status: "PAID",
        },
        {
          reference: `XJB-GBP-REF-${Date.now()}`,
          provider: "flutterwave",
          entityType: "CAREER_ORDER",
          entityId,
          amountMinor: 5_000,
          currency: "GBP",
          status: "REFUNDED",
        },
      ]);

      const [usdTx] = await isolated.db
        .insert(paymentTransactions)
        .values({
          reference: `XJB-USD-PART-${Date.now()}`,
          provider: "flutterwave",
          entityType: "CAREER_ORDER",
          entityId,
          amountMinor: 10_000,
          currency: "USD",
          status: "PARTIALLY_REFUNDED",
        })
        .returning();

      await isolated.db.insert(refundLogs).values([
        {
          transactionId: usdTx!.id,
          processedByUserId: financeRow!.id,
          processedByRole: "FINANCE_ADMIN",
          amountMinor: 3_500,
          currency: "USD",
          reason: "Processed partial refund",
          status: "PROCESSED",
        },
        {
          transactionId: usdTx!.id,
          processedByUserId: financeRow!.id,
          processedByRole: "FINANCE_ADMIN",
          amountMinor: 2_000,
          currency: "USD",
          reason: "Failed refund must not be subtracted",
          status: "FAILED",
        },
      ]);

      const analyticsRes = await isolated.app.inject({
        method: "GET",
        url: "/api/v1/admin/analytics",
        headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      });
      expect(analyticsRes.statusCode).toBe(200);
      const body = analyticsRes.json<{
        revenueByCurrencyMinor: Record<string, number>;
        conversionEvents: { paidTransactions: number };
      }>();

      expect(body.revenueByCurrencyMinor.NGN).toBe(3_000_000_000);
      expect(body.revenueByCurrencyMinor.USD).toBe(6_500);
      expect(body.revenueByCurrencyMinor.GBP).toBeUndefined();
      expect(body.conversionEvents.paidTransactions).toBe(3);
    } finally {
      await isolated.close();
    }
  });

  it("[F-03] scrubs payment_transactions.raw_response PII and closes approved/pending employer jobs on account deletion", async () => {
    const candFullName = "Chinedu Privacy Scrub";
    const candEmail = nextUniqueEmail("ndpa-tx-scrub");
    const cand = await registerCandidate(harness.app, {
      email: candEmail,
      fullName: candFullName,
    });

    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { serviceId, targetRole: "Security Engineer" },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    const checkoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
    });
    expect(checkoutRes.statusCode).toBe(201);
    const checkout = checkoutRes.json<{ reference: string; amountMinor: number; currency: string }>();

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-f03-${Date.now()}`,
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: "success",
          customer: {
            email: candEmail,
            name: candFullName,
          },
        },
      }),
      "utf8",
    );
    await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: {
        "content-type": "application/json",
        "x-sandbox-signature": signSandboxWebhook(whBody),
      },
      payload: whBody,
    });

    const delCand = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { password: cand.password, confirmErasure: true },
    });
    expect(delCand.statusCode).toBe(200);

    const [txAfter] = await harness.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, checkout.reference))
      .limit(1);
    expect(txAfter).toBeDefined();
    const rawStr = JSON.stringify(txAfter!.rawResponse ?? {});
    expect(rawStr.toLowerCase()).not.toContain(candEmail.toLowerCase());
    expect(rawStr).not.toContain(candFullName);

    // Employer deletion must close their approved/pending jobs and remove them from public job APIs
    const emp = await registerEmployer(harness.app, {
      companyName: "Ephemeral Deleted Corp",
    });
    const empProfile = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    const employerId = empProfile.json<{ profile: { id: string } }>().profile.id;

    await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-776655",
        contactPersonName: "Tolu Ogunleye",
        contactPhone: "+2348092345678",
      },
    });
    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "VERIFIED" },
    });

    const createJobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Orphaned Job Deletion Test Role",
        description: "Ensure deleting an employer account removes this job from public listing.",
        requirements: "3+ years TypeScript and PostgreSQL.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(createJobRes.statusCode).toBe(201);
    const jobId = createJobRes.json<{ job: { id: string } }>().job.id;

    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });

    expect(
      (await harness.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` })).statusCode,
    ).toBe(200);

    const delEmp = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { password: emp.password, confirmErasure: true },
    });
    expect(delEmp.statusCode).toBe(200);

    expect(
      (await harness.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` })).statusCode,
    ).toBe(404);

    const publicJobs = await harness.app.inject({
      method: "GET",
      url: "/api/v1/jobs?q=Orphaned+Job+Deletion+Test+Role",
    });
    expect(publicJobs.statusCode).toBe(200);
    expect(publicJobs.json<{ items: Array<{ id: string }> }>().items).toHaveLength(0);

    const [jobDb] = await harness.db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    expect(jobDb!.status).toBe("CLOSED");

    const [empDb] = await harness.db
      .select()
      .from(employers)
      .where(eq(employers.id, employerId))
      .limit(1);
    expect(empDb!.companyName).toBe("Deleted Employer");
    expect(empDb!.contactPersonName).toBeNull();
    expect(empDb!.cacNumber).toBeNull();
  });

  it("[F-04] prevents MFA single-use backup code TOCTOU race under concurrent verification", async () => {
    const isolated = await createTestHarness({
      rateLimit: { max: 500, authMax: 50, authIpMax: 100, windowMs: 60_000 },
    });
    try {
      const login1 = await isolated.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "devops@bvodac.internal", password: "BvodacSeed!2026" },
      });
      const token1 = login1.json<{ mfaChallengeToken: string }>().mfaChallengeToken;

      const setupRes = await isolated.app.inject({
        method: "POST",
        url: "/api/v1/auth/mfa/setup",
        headers: { authorization: `Bearer ${token1}` },
        payload: {},
      });
      expect(setupRes.statusCode).toBe(200);
      const { backupCodes } = setupRes.json<{ backupCodes: string[] }>();

      // Case A: Concurrent replay with the SAME challenge token & SAME backup code
      const [resA1, resA2] = await Promise.all([
        isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          payload: { code: backupCodes[0]!, mfaChallengeToken: token1 },
        }),
        isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          payload: { code: backupCodes[0]!, mfaChallengeToken: token1 },
        }),
      ]);
      const statusesA = [resA1.statusCode, resA2.statusCode].sort();
      expect(statusesA).toEqual([200, 401]);

      // Case B: Concurrent replay with TWO DISTINCT challenge tokens & SAME backup code
      const login2 = await isolated.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "devops@bvodac.internal", password: "BvodacSeed!2026" },
      });
      const login3 = await isolated.app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "devops@bvodac.internal", password: "BvodacSeed!2026" },
      });
      const token2 = login2.json<{ mfaChallengeToken: string }>().mfaChallengeToken;
      const token3 = login3.json<{ mfaChallengeToken: string }>().mfaChallengeToken;

      const [resB1, resB2] = await Promise.all([
        isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          payload: { code: backupCodes[1]!, mfaChallengeToken: token2 },
        }),
        isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/verify",
          payload: { code: backupCodes[1]!, mfaChallengeToken: token3 },
        }),
      ]);
      const statusesB = [resB1.statusCode, resB2.statusCode].sort();
      expect(statusesB).toEqual([200, 401]);
    } finally {
      await isolated.close();
    }
  });

  it("[F-05] blocks X-Forwarded-For spoofing when TRUST_PROXY=false and caps single-IP spraying across emails & MFA challenges", async () => {
    const isolated = await createTestHarness({
      rateLimit: { max: 500, authMax: 3, authIpMax: 6, windowMs: 60_000 },
    });
    try {
      // 1. Rotating X-Forwarded-For on same email must still trigger 429 at authMax + 1
      const targetEmail = nextUniqueEmail("xff-victim");
      const sameEmailStatuses: number[] = [];
      for (let i = 1; i <= 5; i += 1) {
        const res = await isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          headers: { "x-forwarded-for": `203.0.113.${i}` },
          payload: { email: targetEmail, password: "WrongPassword!123" },
        });
        sameEmailStatuses.push(res.statusCode);
      }
      expect(sameEmailStatuses.slice(0, 3)).toEqual([401, 401, 401]);
      expect(sameEmailStatuses[3]).toBe(429);

      // 2. Spraying distinct emails from one IP must trigger 429 via per-IP auth ceiling (authIpMax=6)
      const sprayStatuses: number[] = [];
      for (let i = 1; i <= 4; i += 1) {
        const res = await isolated.app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          headers: { "x-forwarded-for": `198.51.100.${i}` },
          payload: { email: nextUniqueEmail(`spray-${i}`), password: "WrongPassword!123" },
        });
        sprayStatuses.push(res.statusCode);
      }
      expect(sprayStatuses).toContain(429);

      // 3. Per-IP MFA verify ceiling also blocks X-Forwarded-For rotation & multi-challenge spraying
      const mfaHarness = await createTestHarness({
        rateLimit: { max: 500, authMax: 2, authIpMax: 4, windowMs: 60_000 },
      });
      try {
        const modLogin = await mfaHarness.app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: "moderator@bvodac.internal", password: "BvodacSeed!2026" },
        });
        const modChallenge = modLogin.json<{ mfaChallengeToken: string }>().mfaChallengeToken;
        await mfaHarness.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/setup",
          headers: { authorization: `Bearer ${modChallenge}` },
          payload: {},
        });

        const supLogin = await mfaHarness.app.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: "support@bvodac.internal", password: "BvodacSeed!2026" },
        });
        const supChallenge = supLogin.json<{ mfaChallengeToken: string }>().mfaChallengeToken;
        await mfaHarness.app.inject({
          method: "POST",
          url: "/api/v1/auth/mfa/setup",
          headers: { authorization: `Bearer ${supChallenge}` },
          payload: {},
        });

        const mfaStatuses: number[] = [];
        for (let i = 0; i < 5; i += 1) {
          const challenge = i % 2 === 0 ? modChallenge : supChallenge;
          const res = await mfaHarness.app.inject({
            method: "POST",
            url: "/api/v1/auth/mfa/verify",
            headers: { "x-forwarded-for": `192.0.2.${i + 10}` },
            payload: { code: "000000", mfaChallengeToken: challenge },
          });
          mfaStatuses.push(res.statusCode);
        }
        expect(mfaStatuses).toContain(429);
      } finally {
        await mfaHarness.close();
      }
    } finally {
      await isolated.close();
    }
  });

  it("[F-06] blocks duplicate PENDING checkouts and prevents double invoicing for one CAREER_ORDER", async () => {
    const cand = await registerCandidate(harness.app);
    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { serviceId, targetRole: "Staff Platform Engineer" },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    // Concurrent checkouts on one CAREER_ORDER -> exactly one 201 and one 409
    const [co1, co2] = await Promise.all([
      harness.app.inject({
        method: "POST",
        url: "/api/v1/payments/checkout",
        headers: { authorization: `Bearer ${cand.accessToken}` },
        payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
      }),
      harness.app.inject({
        method: "POST",
        url: "/api/v1/payments/checkout",
        headers: { authorization: `Bearer ${cand.accessToken}` },
        payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
      }),
    ]);

    expect([co1.statusCode, co2.statusCode].sort()).toEqual([201, 409]);

    const winner = co1.statusCode === 201 ? co1 : co2;
    const checkout = winner.json<{ reference: string; amountMinor: number; currency: string }>();

    // Subsequent sequential checkout while still PENDING also gets 409
    const co3 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
    });
    expect(co3.statusCode).toBe(409);

    // Settle the single checkout and confirm exactly one invoice exists for this order
    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-f06-${Date.now()}`,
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

    const txsForOrder = await harness.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.entityId, orderId));
    expect(txsForOrder).toHaveLength(1);
    expect(txsForOrder[0]!.status).toBe("PAID");

    const invsForTx = await harness.db
      .select()
      .from(invoices)
      .where(eq(invoices.transactionId, txsForOrder[0]!.id));
    expect(invsForTx).toHaveLength(1);
  });

  it("[F-07] Paystack & Flutterwave sim fetchers enforce simStore lookup, settled status, and refundable balance", async () => {
    const store = new Map<string, SimTxState>();
    const pskFetch = createPaystackSimFetch(store);
    const flwFetch = createFlutterwaveSimFetch(store);

    // (a) Unknown reference -> 404
    const pskMissing = await pskFetch("https://api.paystack.co/refund", {
      method: "POST",
      body: JSON.stringify({ transaction: "nonexistent-psk-ref", amount: 1000 }),
    });
    expect(pskMissing.status).toBe(404);

    const flwMissing = await flwFetch("https://api.flutterwave.com/v3/transactions/nonexistent-flw-ref/refund", {
      method: "POST",
      body: JSON.stringify({ amount: 10 }),
    });
    expect(flwMissing.status).toBe(404);

    // (b) Pending / failed tx -> 400
    store.set("XJB-PENDING-1", {
      reference: "XJB-PENDING-1",
      amountMinor: 10_000,
      refundedMinor: 0,
      currency: "NGN",
      email: BRAND_CONFIG.supportEmail,
      providerReference: "psk_sim_XJB-PENDING-1",
      status: "pending",
    });
    store.set("XJB-FAILED-1", {
      reference: "XJB-FAILED-1",
      amountMinor: 10_000,
      refundedMinor: 0,
      currency: "NGN",
      email: BRAND_CONFIG.supportEmail,
      providerReference: "flw_sim_XJB-FAILED-1",
      status: "failed",
    });

    expect(
      (
        await pskFetch("https://api.paystack.co/refund", {
          method: "POST",
          body: JSON.stringify({ transaction: "psk_sim_XJB-PENDING-1", amount: 1000 }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await flwFetch("https://api.flutterwave.com/v3/transactions/flw_sim_XJB-FAILED-1/refund", {
          method: "POST",
          body: JSON.stringify({ amount: 10 }),
        })
      ).status,
    ).toBe(400);

    // (c) Over-refund & (d) two valid partial refunds + third over-refund
    store.set("XJB-PSK-OK", {
      reference: "XJB-PSK-OK",
      amountMinor: 10_000,
      refundedMinor: 0,
      currency: "NGN",
      email: BRAND_CONFIG.supportEmail,
      providerReference: "psk_sim_XJB-PSK-OK",
      status: "succeeded",
    });
    expect(
      (
        await pskFetch("https://api.paystack.co/refund", {
          method: "POST",
          body: JSON.stringify({ transaction: "psk_sim_XJB-PSK-OK", amount: 10_001 }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await pskFetch("https://api.paystack.co/refund", {
          method: "POST",
          body: JSON.stringify({ transaction: "psk_sim_XJB-PSK-OK", amount: 6_000 }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await pskFetch("https://api.paystack.co/refund", {
          method: "POST",
          body: JSON.stringify({ transaction: "psk_sim_XJB-PSK-OK", amount: 4_000 }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await pskFetch("https://api.paystack.co/refund", {
          method: "POST",
          body: JSON.stringify({ transaction: "psk_sim_XJB-PSK-OK", amount: 1 }),
        })
      ).status,
    ).toBe(400);

    store.set("XJB-FLW-OK", {
      reference: "XJB-FLW-OK",
      amountMinor: 10_000,
      refundedMinor: 0,
      currency: "NGN",
      email: BRAND_CONFIG.supportEmail,
      providerReference: "flw_sim_XJB-FLW-OK",
      status: "succeeded",
    });
    expect(
      (
        await flwFetch("https://api.flutterwave.com/v3/transactions/flw_sim_XJB-FLW-OK/refund", {
          method: "POST",
          body: JSON.stringify({ amount: 101 }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await flwFetch("https://api.flutterwave.com/v3/transactions/flw_sim_XJB-FLW-OK/refund", {
          method: "POST",
          body: JSON.stringify({ amount: 60 }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await flwFetch("https://api.flutterwave.com/v3/transactions/flw_sim_XJB-FLW-OK/refund", {
          method: "POST",
          body: JSON.stringify({ amount: 40 }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await flwFetch("https://api.flutterwave.com/v3/transactions/flw_sim_XJB-FLW-OK/refund", {
          method: "POST",
          body: JSON.stringify({ amount: 1 }),
        })
      ).status,
    ).toBe(400);
  });

  it("[F-12] rejects \\u0000 null bytes across API body and query inputs with 400 (never 500)", async () => {
    const regRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: nextUniqueEmail("nullbyte"),
        password: "SecurePass!2026",
        fullName: "Bad\u0000User",
        role: "CANDIDATE",
        consents: { privacyNotice: true },
      },
    });
    expect(regRes.statusCode).toBe(400);

    const searchRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/jobs?q=Engineer%00Drop",
    });
    expect(searchRes.statusCode).toBe(400);

    const contactRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/enquiries/contact",
      payload: {
        fullName: "Adaeze",
        email: nextUniqueEmail("null-contact"),
        subject: "Enquiry",
        message: "Hello\u0000World from null byte test",
      },
    });
    expect(contactRes.statusCode).toBe(400);
  });

  it("[F-13] enforces applicationDeadline on POST /api/v1/jobs/:id/apply", async () => {
    const emp = await registerEmployer(harness.app);
    const empProfile = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    const employerId = empProfile.json<{ profile: { id: string } }>().profile.id;

    await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-887766",
        contactPersonName: "Tolu Ogunleye",
        contactPhone: "+2348092345678",
      },
    });
    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "VERIFIED" },
    });

    const expiredJobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Expired Deadline Job Role",
        description: "This job has an application deadline in the past.",
        requirements: "3+ years TypeScript.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
        applicationDeadline: "2020-01-01T00:00:00.000Z",
      },
    });
    expect(expiredJobRes.statusCode).toBe(201);
    const expiredJobId = expiredJobRes.json<{ job: { id: string } }>().job.id;

    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${expiredJobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });

    const cand = await registerCandidate(harness.app);
    const applyExpiredRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${expiredJobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { coverNote: "Applying after deadline." },
    });
    expect(applyExpiredRes.statusCode).toBe(400);
    expect(applyExpiredRes.json<{ error: string }>().error).toBe("JOB_DEADLINE_PASSED");

    // Open future deadline succeeds with 201
    const openJobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Future Deadline Job Role",
        description: "This job has an application deadline in the future.",
        requirements: "3+ years TypeScript.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
        applicationDeadline: "2030-01-01T00:00:00.000Z",
      },
    });
    const openJobId = openJobRes.json<{ job: { id: string } }>().job.id;
    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${openJobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });

    const applyOpenRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${openJobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { coverNote: "Applying before deadline." },
    });
    expect(applyOpenRes.statusCode).toBe(201);
  });

  it("[N-01] scrubs payment_webhook_events.payload PII (email, first/last/full name, phone) on POST /api/v1/account/delete", async () => {
    const candFullName = "Ngozi Chukwuemeka";
    const candPhone = "+2348099887766";
    const candEmail = nextUniqueEmail("ndpa-webhook-scrub");
    const cand = await registerCandidate(harness.app, {
      email: candEmail,
      fullName: candFullName,
      phone: candPhone,
    });

    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { serviceId, targetRole: "Data Governance Lead" },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    const checkoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
    });
    expect(checkoutRes.statusCode).toBe(201);
    const checkout = checkoutRes.json<{ reference: string; amountMinor: number; currency: string }>();

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-n01-${Date.now()}`,
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: "success",
          customerPhone: candPhone,
          customer: {
            email: candEmail,
            first_name: "Ngozi",
            last_name: "Chukwuemeka",
            name: candFullName,
            phone: candPhone,
          },
          nested: [
            {
              phone_number: "08099887766",
              contactEmail: candEmail,
            },
          ],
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

    const delRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { password: cand.password, confirmErasure: true },
    });
    expect(delRes.statusCode).toBe(200);

    const [txAfter] = await harness.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, checkout.reference))
      .limit(1);
    expect(txAfter).toBeDefined();
    const txRawStr = JSON.stringify(txAfter!.rawResponse ?? {});
    expect(txRawStr.toLowerCase()).not.toContain(candEmail.toLowerCase());
    expect(txRawStr).not.toContain("Ngozi");
    expect(txRawStr).not.toContain("Chukwuemeka");
    expect(txRawStr).not.toContain("8099887766");

    const [evAfter] = await harness.db
      .select()
      .from(paymentWebhookEvents)
      .where(eq(paymentWebhookEvents.reference, checkout.reference))
      .limit(1);
    expect(evAfter).toBeDefined();
    const evPayloadStr = JSON.stringify(evAfter!.payload ?? {});
    expect(evPayloadStr.toLowerCase()).not.toContain(candEmail.toLowerCase());
    expect(evPayloadStr).not.toContain("Ngozi");
    expect(evPayloadStr).not.toContain("Chukwuemeka");
    expect(evPayloadStr).not.toContain("8099887766");
  });

  it("[N-02] returns 400 (never 500) on 32-bit integer overflow (3_000_000_000), boolean salary coercion, and PG 22003", async () => {
    const overInt32 = 3_000_000_000;

    // 1. Direct PG 22003 mapping check
    const mapped = mapErrorToApiResponse({
      code: "22003",
      message: 'value "3000000000" is out of range for type integer',
    });
    expect(mapped.statusCode).toBe(400);
    expect(mapped.error).toBe("VALIDATION_ERROR");

    // Prepare verified employer + approved job
    const emp = await registerEmployer(harness.app);
    const empProfile = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    const employerId = empProfile.json<{ profile: { id: string } }>().profile.id;
    await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-323232",
        contactPersonName: "Bola Ade",
        contactPhone: "+2348033334444",
      },
    });
    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "VERIFIED" },
    });

    // POST /api/v1/employer/jobs with 3_000_000_000 -> 400
    const postJobOverflow = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Overflow Salary Role",
        description: "Testing 32-bit integer overflow rejection on job creation.",
        requirements: "5+ years engineering.",
        industry: "Technology & Software",
        location: "Lagos",
        salaryMin: overInt32,
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(postJobOverflow.statusCode).toBe(400);

    // Create valid job then test boolean coercion on PATCH
    const validJobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Normal Salary Role",
        description: "Valid job for testing integer overflow on apply and PATCH.",
        requirements: "3+ years engineering.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        employmentType: "FULL_TIME",
        workMode: "REMOTE",
      },
    });
    expect(validJobRes.statusCode).toBe(201);
    const jobId = validJobRes.json<{ job: { id: string } }>().job.id;

    const patchBoolRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/employer/jobs/${jobId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { salaryMin: false },
    });
    expect(patchBoolRes.statusCode).toBe(400);

    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });

    // GET /api/v1/jobs?salaryMin=3000000000 -> 400
    const searchOverflow = await harness.app.inject({
      method: "GET",
      url: `/api/v1/jobs?salaryMin=${overInt32}`,
    });
    expect(searchOverflow.statusCode).toBe(400);

    const cand = await registerCandidate(harness.app);

    // PUT /api/v1/candidate/profile -> 400
    const profileOverflow = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/candidate/profile",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { expectedSalaryMin: overInt32 },
    });
    expect(profileOverflow.statusCode).toBe(400);

    // POST /api/v1/candidate/alerts -> 400
    const alertOverflow = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/alerts",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { name: "Overflow Alert", minSalaryNgn: overInt32 },
    });
    expect(alertOverflow.statusCode).toBe(400);

    // POST /api/v1/jobs/:id/apply -> 400
    const applyOverflow = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { expectedSalaryMinor: overInt32 },
    });
    expect(applyOverflow.statusCode).toBe(400);
  });

  it("[N-03] transitions APPROVED job to PENDING_APPROVAL on substantive PATCH edit and hides from public until re-approved, while allowing CLOSED", async () => {
    const emp = await registerEmployer(harness.app);
    const empProfile = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    const employerId = empProfile.json<{ profile: { id: string } }>().profile.id;

    await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-998877",
        contactPersonName: "Sadiq Bello",
        contactPhone: "+2348055556666",
      },
    });
    await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "VERIFIED" },
    });

    const createJobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Original Moderated Title",
        description: "Original legitimate job description approved by moderator.",
        requirements: "4+ years TypeScript.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(createJobRes.statusCode).toBe(201);
    const jobId = createJobRes.json<{ job: { id: string } }>().job.id;

    const approveRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(
      (await harness.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` })).statusCode,
    ).toBe(200);

    // Substantive edit on APPROVED job must revert to PENDING_APPROVAL and hide from public
    const editRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/employer/jobs/${jobId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { title: "Edited Post-Approval Title" },
    });
    expect(editRes.statusCode).toBe(200);
    expect(editRes.json<{ job: { status: string; title: string } }>().job.status).toBe(
      "PENDING_APPROVAL",
    );
    expect(editRes.json<{ job: { title: string } }>().job.title).toBe("Edited Post-Approval Title");
    expect(
      (await harness.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` })).statusCode,
    ).toBe(404);

    // Moderator re-approves -> public again
    const reapproveRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${moderatorAccessToken}` },
      payload: { decision: "APPROVED" },
    });
    expect(reapproveRes.statusCode).toBe(200);
    const publicAfterReapprove = await harness.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${jobId}`,
    });
    expect(publicAfterReapprove.statusCode).toBe(200);
    expect(publicAfterReapprove.json<{ job: { title: string } }>().job.title).toBe(
      "Edited Post-Approval Title",
    );

    // Closing an APPROVED job transitions cleanly to CLOSED
    const closeRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/employer/jobs/${jobId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { status: "CLOSED" },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json<{ job: { status: string } }>().job.status).toBe("CLOSED");
    expect(
      (await harness.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` })).statusCode,
    ).toBe(404);
  });
});
