import { SandboxPaymentAdapter } from "@xjobs/payments";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import {
  createTestHarness,
  loginAndVerifyPrivileged,
  registerCandidate,
  registerEmployer,
  signPaystackLegacy,
  signPaystackTimestamped,
  signSandboxWebhook,
  TEST_FLW_VERIF_HASH,
  TEST_SANDBOX_WEBHOOK_SECRET,
  type TestHarness,
} from "./helpers.js";

describe("F16: Payments, Raw-Buffer Webhooks, Idempotency & Invoices", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  async function createCareerOrder(accessToken: string) {
    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const service = servicesRes.json<{ items: Array<{ id: string; priceMinor: number }> }>().items[0]!;
    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { serviceId: service.id, targetRole: "Backend Engineer" },
    });
    return {
      orderId: orderRes.json<{ order: { id: string } }>().order.id,
      priceMinor: service.priceMinor,
    };
  }

  it("authenticates raw-buffer webhooks across sandbox, paystack (legacy & timestamped), and flutterwave with idempotency & sequential invoices", async () => {
    const candA = await registerCandidate(harness.app);
    const candB = await registerCandidate(harness.app);

    // 1. Paystack legacy signature + tamper rejection + idempotency
    const order1 = await createCareerOrder(candA.accessToken);
    const checkout1 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${candA.accessToken}` },
      payload: {
        entityType: "CAREER_ORDER",
        entityId: order1.orderId,
        provider: "paystack",
        amountMinor: 1,
      },
    });
    expect(checkout1.statusCode).toBe(201);
    const c1 = checkout1.json<{ reference: string; amountMinor: number; currency: string }>();
    expect(c1.amountMinor).toBe(order1.priceMinor);

    // Unpaid verify stays INITIALIZED with null invoice
    const unpaidVerify = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${c1.reference}`,
      headers: { authorization: `Bearer ${candA.accessToken}` },
    });
    expect(unpaidVerify.statusCode).toBe(200);
    expect(unpaidVerify.json<{ status: string; invoice: unknown }>().status).toBe("INITIALIZED");
    expect(unpaidVerify.json<{ invoice: unknown }>().invoice).toBeNull();

    // Tampered 1-byte raw body rejected 401
    const rawPsk1 = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-psk-1-${Date.now()}`,
        data: { reference: c1.reference, amount: c1.amountMinor, currency: c1.currency, status: "success" },
      }),
      "utf8",
    );
    const validSig1 = signPaystackLegacy(rawPsk1);
    const tamperedRaw1 = Buffer.from(
      rawPsk1.toString("utf8").replace(String(c1.amountMinor), String(c1.amountMinor + 1)),
      "utf8",
    );
    const tamperRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": validSig1 },
      payload: tamperedRaw1,
    });
    expect(tamperRes.statusCode).toBe(401);

    // Valid Paystack legacy webhook settles and issues invoice #1
    const wh1 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": validSig1 },
      payload: rawPsk1,
    });
    expect(wh1.statusCode).toBe(200);
    expect(wh1.json<{ duplicate: boolean }>().duplicate).toBe(false);

    // Replay returns duplicate=true
    const wh1Replay = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": validSig1 },
      payload: rawPsk1,
    });
    expect(wh1Replay.statusCode).toBe(200);
    expect(wh1Replay.json<{ duplicate: boolean }>().duplicate).toBe(true);

    const v1 = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${c1.reference}`,
      headers: { authorization: `Bearer ${candA.accessToken}` },
    });
    expect(v1.statusCode).toBe(200);
    expect(v1.json<{ status: string }>().status).toBe("PAID");
    const inv1 = v1.json<{ invoice: { id: string; invoiceNumber: string; sequenceNumber: number } }>().invoice;
    expect(inv1.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);

    // Cross-user IDOR on verify & invoice -> 403
    const idorVerify = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${c1.reference}`,
      headers: { authorization: `Bearer ${candB.accessToken}` },
    });
    expect(idorVerify.statusCode).toBe(403);

    const idorInvoice = await harness.app.inject({
      method: "GET",
      url: `/api/v1/invoices/${inv1.id}`,
      headers: { authorization: `Bearer ${candB.accessToken}` },
    });
    expect(idorInvoice.statusCode).toBe(403);

    // 2. Paystack timestamped webhook (paystack-signature: t=...,v1=...)
    const order2 = await createCareerOrder(candB.accessToken);
    const checkout2 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${candB.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: order2.orderId, provider: "paystack" },
    });
    const c2 = checkout2.json<{ reference: string; amountMinor: number; currency: string }>();
    const rawPsk2 = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-psk-ts-${Date.now()}`,
        data: { reference: c2.reference, amount: c2.amountMinor, currency: c2.currency, status: "success" },
      }),
      "utf8",
    );
    const wh2 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/paystack",
      headers: { "content-type": "application/json", "paystack-signature": signPaystackTimestamped(rawPsk2) },
      payload: rawPsk2,
    });
    expect(wh2.statusCode).toBe(200);
    expect(wh2.json<{ duplicate: boolean }>().duplicate).toBe(false);

    // 3. Flutterwave verif-hash webhook + sequential invoice > inv1
    const order3 = await createCareerOrder(candB.accessToken);
    const checkout3 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${candB.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: order3.orderId, provider: "flutterwave" },
    });
    const c3 = checkout3.json<{ reference: string; amountMinor: number; currency: string }>();

    const rawFlw = Buffer.from(
      JSON.stringify({
        event: "charge.completed",
        id: `evt-flw-${Date.now()}`,
        data: { tx_ref: c3.reference, amount: c3.amountMinor / 100, currency: c3.currency, status: "successful" },
      }),
      "utf8",
    );
    const badFlw = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/flutterwave",
      headers: { "content-type": "application/json", "verif-hash": "wrong_hash" },
      payload: rawFlw,
    });
    expect(badFlw.statusCode).toBe(401);

    const goodFlw = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/flutterwave",
      headers: { "content-type": "application/json", "verif-hash": TEST_FLW_VERIF_HASH },
      payload: rawFlw,
    });
    expect(goodFlw.statusCode).toBe(200);
    const v3 = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${c3.reference}`,
      headers: { authorization: `Bearer ${candB.accessToken}` },
    });
    const inv3 = v3.json<{ invoice: { sequenceNumber: number } }>().invoice;
    expect(inv3.sequenceNumber).toBeGreaterThan(inv1.sequenceNumber);

    // Payment receipt email dispatched
    expect(
      harness.emailAdapter
        .getSentEmails()
        .some(
          (m) => m.message.to === candA.email && m.message.subject.includes(inv1.invoiceNumber),
        ),
    ).toBe(true);
  });

  it("handles EMPLOYER_SUBSCRIPTION and quoted BULK_RECRUITMENT checkouts while blocking untrusted client amountMinor", async () => {
    const emp = await registerEmployer(harness.app);
    const support = await loginAndVerifyPrivileged(harness.app, "support@bvodac.internal");

    // Get employer ID
    const empProfile = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    const employerId = empProfile.json<{ profile: { id: string } }>().profile.id;

    const subCheckout = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        entityType: "EMPLOYER_SUBSCRIPTION",
        entityId: employerId,
        subscriptionTier: "SME_GROWTH",
        provider: "sandbox",
      },
    });
    expect(subCheckout.statusCode).toBe(201);
    expect(subCheckout.json<{ amountMinor: number }>().amountMinor).toBe(2_500_000);

    const subRef = subCheckout.json<{ reference: string; amountMinor: number; currency: string }>();
    const sbxWh = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-sub-${Date.now()}`,
        data: { reference: subRef.reference, amount: subRef.amountMinor, currency: subRef.currency, status: "success" },
      }),
      "utf8",
    );
    await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: { "content-type": "application/json", "x-sandbox-signature": signSandboxWebhook(sbxWh) },
      payload: sbxWh,
    });

    const billingAfter = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/billing",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    expect(billingAfter.json<{ subscriptionTier: string }>().subscriptionTier).toBe("SME_GROWTH");

    // Bulk recruitment cannot use client-supplied amountMinor before admin quote
    const bulkRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/bulk-recruitment",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        mode: "PROJECT",
        rolesCount: 25,
        targetIndustries: ["Oil, Gas & Energy"],
        locations: ["Rivers"],
        timeline: "Q2 2026",
        brief: "Project hiring for Port Harcourt refinery turnaround team.",
      },
    });
    const bulkId = bulkRes.json<{ request: { id: string } }>().request.id;

    const unquotedCheckout = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        entityType: "BULK_RECRUITMENT",
        entityId: bulkId,
        amountMinor: 500,
      },
    });
    expect(unquotedCheckout.statusCode).toBe(400);

    // Admin sets quotedAmountMinor -> checkout uses authoritative quote
    const quoteRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/enquiries/${bulkId}`,
      headers: { authorization: `Bearer ${support.accessToken}` },
      payload: {
        status: "SCHEDULED",
        adminNotes: "Quoted ₦750,000 for 25-role project",
        quotedAmountMinor: 75_000_000,
      },
    });
    expect(quoteRes.statusCode).toBe(200);

    const quotedCheckout = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        entityType: "BULK_RECRUITMENT",
        entityId: bulkId,
        amountMinor: 1,
      },
    });
    expect(quotedCheckout.statusCode).toBe(201);
    expect(quotedCheckout.json<{ amountMinor: number }>().amountMinor).toBe(75_000_000);
  });

  it("blocks orphaned-entity checkout IDOR after owner account deletion and skips duplicate receipt emails on post-verify webhooks", async () => {
    // 1. Orphaned EMPLOYER_SUBSCRIPTION + BULK_RECRUITMENT + CAREER_ORDER checkout IDOR -> 403
    const victimEmp = await registerEmployer(harness.app);
    const victimProfileRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/profile",
      headers: { authorization: `Bearer ${victimEmp.accessToken}` },
    });
    const orphanEmployerId = victimProfileRes.json<{ profile: { id: string } }>().profile.id;

    const victimBulkRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/bulk-recruitment",
      headers: { authorization: `Bearer ${victimEmp.accessToken}` },
      payload: {
        mode: "BULK",
        rolesCount: 10,
        targetIndustries: ["Financial Services"],
        locations: ["Lagos"],
        timeline: "Q3 2026",
        brief: "Bulk analyst hiring wave for Lagos operations.",
      },
    });
    const orphanBulkId = victimBulkRes.json<{ request: { id: string } }>().request.id;

    const victimOrder = await createCareerOrder(victimEmp.accessToken);

    const delRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/account/delete",
      headers: { authorization: `Bearer ${victimEmp.accessToken}` },
      payload: { password: victimEmp.password, confirmErasure: true },
    });
    expect(delRes.statusCode).toBe(200);

    const attackerCand = await registerCandidate(harness.app);
    const attackerEmp = await registerEmployer(harness.app);

    // Candidate cannot initiate EMPLOYER_SUBSCRIPTION checkout for orphaned employer
    const candOrphanEmpRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerCand.accessToken}` },
      payload: {
        entityType: "EMPLOYER_SUBSCRIPTION",
        entityId: orphanEmployerId,
        subscriptionTier: "SME_GROWTH",
      },
    });
    expect(candOrphanEmpRes.statusCode).toBe(403);

    // Unrelated Employer cannot initiate EMPLOYER_SUBSCRIPTION checkout for orphaned employer
    const empOrphanEmpRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerEmp.accessToken}` },
      payload: {
        entityType: "EMPLOYER_SUBSCRIPTION",
        entityId: orphanEmployerId,
        subscriptionTier: "SME_GROWTH",
      },
    });
    expect(empOrphanEmpRes.statusCode).toBe(403);

    // Unrelated Employer cannot initiate BULK_RECRUITMENT checkout for orphaned booking
    const empOrphanBulkRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerEmp.accessToken}` },
      payload: {
        entityType: "BULK_RECRUITMENT",
        entityId: orphanBulkId,
      },
    });
    expect(empOrphanBulkRes.statusCode).toBe(403);

    // Unrelated Candidate cannot initiate CAREER_ORDER checkout for orphaned order
    const candOrphanOrderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerCand.accessToken}` },
      payload: {
        entityType: "CAREER_ORDER",
        entityId: victimOrder.orderId,
      },
    });
    expect(candOrphanOrderRes.statusCode).toBe(403);

    // Missing entityId -> 404
    const missingEmpRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerEmp.accessToken}` },
      payload: {
        entityType: "EMPLOYER_SUBSCRIPTION",
        entityId: "00000000-0000-4000-8000-000000000999",
        subscriptionTier: "SME_GROWTH",
      },
    });
    expect(missingEmpRes.statusCode).toBe(404);

    // 2. Duplicate receipt email guard when verify settles before webhook
    const order = await createCareerOrder(attackerCand.accessToken);
    const checkout = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${attackerCand.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: order.orderId, provider: "sandbox" },
    });
    const c = checkout.json<{ reference: string; amountMinor: number; currency: string }>();

    const preWebhookCount = harness.emailAdapter
      .getSentEmails()
      .filter((e) => e.message.templateName === "payment_receipt" && e.message.to === attackerCand.email).length;

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-dup-guard-${Date.now()}`,
        data: { reference: c.reference, amount: c.amountMinor, currency: c.currency, status: "success" },
      }),
      "utf8",
    );
    const wh1 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: { "content-type": "application/json", "x-sandbox-signature": signSandboxWebhook(whBody) },
      payload: whBody,
    });
    expect(wh1.statusCode).toBe(200);

    // Second distinct webhook event for already-PAID tx -> duplicate=false, but NO duplicate receipt email
    const whBody2 = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-dup-guard-2-${Date.now()}`,
        data: { reference: c.reference, amount: c.amountMinor, currency: c.currency, status: "success" },
      }),
      "utf8",
    );
    const wh2 = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: { "content-type": "application/json", "x-sandbox-signature": signSandboxWebhook(whBody2) },
      payload: whBody2,
    });
    expect(wh2.statusCode).toBe(200);
    expect(wh2.json<{ duplicate: boolean }>().duplicate).toBe(false);

    const postWebhookCount = harness.emailAdapter
      .getSentEmails()
      .filter((e) => e.message.templateName === "payment_receipt" && e.message.to === attackerCand.email).length;
    expect(postWebhookCount - preWebhookCount).toBe(1);

    // 2b. Verify settles first -> 1 receipt email; subsequent webhook -> 0 duplicate emails
    const immediateSandboxApp = await buildApp({
      db: harness.db,
      emailAdapter: harness.emailAdapter,
      uploadDir: harness.uploadDir,
      publicContentPath: harness.publicContentPath,
      paymentAdapter: new SandboxPaymentAdapter({
        webhookSecret: TEST_SANDBOX_WEBHOOK_SECRET,
        defaultVerifyStatus: "succeeded",
      }),
      env: {
        NODE_ENV: "test",
        APP_ENV: "local",
        PAYMENT_PROVIDER: "sandbox",
        EMAIL_PROVIDER: "sandbox",
        SANDBOX_WEBHOOK_SECRET: TEST_SANDBOX_WEBHOOK_SECRET,
      },
    });
    try {
      const vfCand = await registerCandidate(immediateSandboxApp);
      const servicesVfRes = await immediateSandboxApp.inject({
        method: "GET",
        url: "/api/v1/career-services",
      });
      const vfServiceId = servicesVfRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;
      const orderVfRes = await immediateSandboxApp.inject({
        method: "POST",
        url: "/api/v1/career-services/orders",
        headers: { authorization: `Bearer ${vfCand.accessToken}` },
        payload: { serviceId: vfServiceId, targetRole: "Backend Engineer" },
      });
      expect(orderVfRes.statusCode).toBe(201);
      const orderVerifyFirstId = orderVfRes.json<{ order: { id: string } }>().order.id;
      const checkoutVf = await immediateSandboxApp.inject({
        method: "POST",
        url: "/api/v1/payments/checkout",
        headers: { authorization: `Bearer ${vfCand.accessToken}` },
        payload: {
          entityType: "CAREER_ORDER",
          entityId: orderVerifyFirstId,
          provider: "sandbox",
        },
      });
      expect(checkoutVf.statusCode).toBe(201);
      const vf = checkoutVf.json<{ reference: string; amountMinor: number; currency: string }>();

      const beforeVfCount = harness.emailAdapter
        .getSentEmails()
        .filter((e) => e.message.templateName === "payment_receipt" && e.message.to === vfCand.email).length;

      const verifyRes = await immediateSandboxApp.inject({
        method: "GET",
        url: `/api/v1/payments/verify/${vf.reference}`,
        headers: { authorization: `Bearer ${vfCand.accessToken}` },
      });
      expect(verifyRes.statusCode).toBe(200);
      expect(verifyRes.json<{ status: string }>().status).toBe("PAID");

      const afterVfVerifyCount = harness.emailAdapter
        .getSentEmails()
        .filter((e) => e.message.templateName === "payment_receipt" && e.message.to === vfCand.email).length;
      expect(afterVfVerifyCount - beforeVfCount).toBe(1);

      const postVerifyWhBody = Buffer.from(
        JSON.stringify({
          event: "charge.success",
          id: `evt-post-verify-${Date.now()}`,
          data: { reference: vf.reference, amount: vf.amountMinor, currency: vf.currency, status: "success" },
        }),
        "utf8",
      );
      const postVerifyWh = await immediateSandboxApp.inject({
        method: "POST",
        url: "/api/v1/payments/webhooks/sandbox",
        headers: {
          "content-type": "application/json",
          "x-sandbox-signature": signSandboxWebhook(postVerifyWhBody),
        },
        payload: postVerifyWhBody,
      });
      expect(postVerifyWh.statusCode).toBe(200);
      expect(postVerifyWh.json<{ duplicate: boolean }>().duplicate).toBe(false);

      const afterVfWebhookCount = harness.emailAdapter
        .getSentEmails()
        .filter((e) => e.message.templateName === "payment_receipt" && e.message.to === vfCand.email).length;
      expect(afterVfWebhookCount - beforeVfCount).toBe(1);
    } finally {
      await immediateSandboxApp.close();
    }

    // 3. Staging fail-closed payment adapter check (mirrors production)
    await expect(
      buildApp({
        db: harness.db,
        env: {
          NODE_ENV: "staging",
          APP_ENV: "staging",
          PAYMENT_PROVIDER: "paystack",
          PAYSTACK_SECRET_KEY: "",
          JWT_SECRET: "staging-secret-with-more-than-32-chars-value-1",
          MFA_ENCRYPTION_KEY: "staging-mfa-key-with-more-than-32-chars-value-1",
        },
      }),
    ).rejects.toThrow();
  });
});
