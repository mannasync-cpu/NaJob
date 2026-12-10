import { randomUUID } from "node:crypto";
import {
  auditLogs,
  careerOrders,
  careerServices,
  createDb,
  employers,
  enquiriesBookings,
  invoices,
  paymentTransactions,
  paymentWebhookEvents,
  refundLogs,
  seedDatabase,
  users,
  type DbHandle,
} from "@xjobs/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_SUBSCRIPTION_PRICES_MINOR,
  PaymentConflictError,
  PaymentForbiddenError,
  PaymentGatewayError,
  PaymentNotFoundError,
  PaymentService,
  PaystackAdapter,
  SandboxPaymentAdapter,
  WebhookSignatureError,
  type PaymentGatewayAdapter,
} from "../index.js";

describe("PaymentService (Vitest + PGlite Integration)", () => {
  let dbHandle: DbHandle;
  let sandbox: SandboxPaymentAdapter;
  let service: PaymentService;

  let candidateId: string;
  let otherCandidateId: string;
  let employerOwnerId: string;
  let employerId: string;
  let financeAdminId: string;
  let superAdminId: string;
  let devOpsId: string;
  let moderatorId: string;
  let careerServiceId: string;
  let careerServicePriceMinor: number;

  beforeAll(async () => {
    dbHandle = await createDb({ mode: "pglite" });
    await dbHandle.migrate();
    await seedDatabase(dbHandle.db);

    const [candidate] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "adaeze.candidate@example.ng"))
      .limit(1);
    const [otherCandidate] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "musa.talent@example.ng"))
      .limit(1);
    const [empOwner] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "ops@abujaagrifoods.example.ng"))
      .limit(1);
    const [finance] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "finance@bvodac.internal"))
      .limit(1);
    const [superAdmin] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "superadmin@bvodac.internal"))
      .limit(1);
    const [devOps] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "devops@bvodac.internal"))
      .limit(1);
    const [moderator] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "moderator@bvodac.internal"))
      .limit(1);
    const [employer] = await dbHandle.db
      .select()
      .from(employers)
      .where(eq(employers.slug, "abuja-agrifoods-cooperative-ltd"))
      .limit(1);
    const [svc] = await dbHandle.db
      .select()
      .from(careerServices)
      .where(eq(careerServices.slug, "professional-cv-writing-optimisation"))
      .limit(1);

    candidateId = candidate!.id;
    otherCandidateId = otherCandidate!.id;
    employerOwnerId = empOwner!.id;
    employerId = employer!.id;
    financeAdminId = finance!.id;
    superAdminId = superAdmin!.id;
    devOpsId = devOps!.id;
    moderatorId = moderator!.id;
    careerServiceId = svc!.id;
    careerServicePriceMinor = svc!.priceMinor;
  });

  beforeEach(async () => {
    await dbHandle.db.delete(refundLogs);
    await dbHandle.db.delete(invoices);
    await dbHandle.db.delete(paymentWebhookEvents);
    await dbHandle.db.delete(paymentTransactions);
    await dbHandle.db.delete(auditLogs);
    await dbHandle.db.delete(careerOrders);

    sandbox = new SandboxPaymentAdapter({ webhookSecret: "pglite-sandbox-webhook-secret" });
    service = new PaymentService({
      db: dbHandle.db,
      adapters: sandbox,
    });
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  async function createCareerOrder(userId = candidateId, paymentStatus = "UNPAID") {
    const [order] = await dbHandle.db
      .insert(careerOrders)
      .values({
        orderNumber: `ORD-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        userId,
        serviceId: careerServiceId,
        amountMinor: careerServicePriceMinor,
        currency: "NGN",
        paymentStatus,
        deliveryStatus: "PENDING",
      })
      .returning();
    return order!;
  }

  async function createBulkBooking(userId = employerOwnerId) {
    const [booking] = await dbHandle.db
      .insert(enquiriesBookings)
      .values({
        userId,
        domain: "BULK_RECRUITMENT",
        submissionType: "BOOKING",
        fullName: "Zainab Bello",
        email: "ops@abujaagrifoods.example.ng",
        organisation: "Abuja AgriFoods Cooperative Ltd",
        subject: "Graduate Cohort Hiring Drive",
        metadata: { quotedAmountMinor: 5_000_000, currency: "NGN" },
      })
      .returning();
    return booking!;
  }

  it("initiates checkout with authoritative server-side pricing and transitions career order to PENDING", async () => {
    const order = await createCareerOrder();

    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
      amountMinor: 100, // tampered client value must be ignored
    });

    expect(checkout.provider).toBe("sandbox");
    expect(checkout.amountMinor).toBe(careerServicePriceMinor);
    expect(checkout.currency).toBe("NGN");
    expect(checkout.authorizationUrl).toContain(checkout.reference);

    const [updatedOrder] = await dbHandle.db
      .select()
      .from(careerOrders)
      .where(eq(careerOrders.id, order.id))
      .limit(1);
    expect(updatedOrder!.paymentStatus).toBe("PENDING");

    await expect(
      service.initiateCheckout({
        userId: otherCandidateId,
        entityType: "CAREER_ORDER",
        entityId: order.id,
      }),
    ).rejects.toThrow(PaymentForbiddenError);

    await expect(
      service.initiateCheckout({
        userId: candidateId,
        entityType: "CAREER_ORDER",
        entityId: randomUUID(),
      }),
    ).rejects.toThrow(PaymentNotFoundError);
  });

  it("verifies and settles CAREER_ORDER, EMPLOYER_SUBSCRIPTION, and BULK_RECRUITMENT with sequential invoices", async () => {
    const order = await createCareerOrder();
    const orderCheckout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });
    const orderResult = await service.verifyAndSettle(orderCheckout.reference);

    expect(orderResult.status).toBe("PAID");
    expect(orderResult.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-0001$/);
    expect(orderResult.invoice?.totalMinor).toBe(careerServicePriceMinor);

    const [settledOrder] = await dbHandle.db
      .select()
      .from(careerOrders)
      .where(eq(careerOrders.id, order.id))
      .limit(1);
    expect(settledOrder!.paymentStatus).toBe("PAID");
    expect(settledOrder!.deliveryStatus).toBe("IN_PROGRESS");

    const subCheckout = await service.initiateCheckout({
      userId: employerOwnerId,
      entityType: "EMPLOYER_SUBSCRIPTION",
      entityId: employerId,
      subscriptionTier: "ENTERPRISE_PRO",
    });
    expect(subCheckout.amountMinor).toBe(
      DEFAULT_SUBSCRIPTION_PRICES_MINOR.ENTERPRISE_PRO!.amountMinor,
    );
    const subResult = await service.verifyAndSettle(subCheckout.reference);
    expect(subResult.status).toBe("PAID");
    expect(subResult.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-0002$/);

    const [updatedEmployer] = await dbHandle.db
      .select()
      .from(employers)
      .where(eq(employers.id, employerId))
      .limit(1);
    expect(updatedEmployer!.subscriptionTier).toBe("ENTERPRISE_PRO");
    expect(updatedEmployer!.subscriptionStatus).toBe("ACTIVE");

    const booking = await createBulkBooking();
    const bulkCheckout = await service.initiateCheckout({
      userId: employerOwnerId,
      entityType: "BULK_RECRUITMENT",
      entityId: booking.id,
    });
    const bulkResult = await service.verifyAndSettle(bulkCheckout.reference);
    expect(bulkResult.status).toBe("PAID");
    expect(bulkResult.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-0003$/);

    const [updatedBooking] = await dbHandle.db
      .select()
      .from(enquiriesBookings)
      .where(eq(enquiriesBookings.id, booking.id))
      .limit(1);
    expect(updatedBooking!.status).toBe("IN_REVIEW");
    expect((updatedBooking!.metadata as Record<string, unknown>).paymentStatus).toBe("PAID");
  });

  it("rejects gateway underpayment or currency mismatch and handles failed/pending verify states", async () => {
    const order = await createCareerOrder();
    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });

    sandbox.setTransactionStatus(checkout.reference, "succeeded", {
      amountKobo: careerServicePriceMinor - 500,
    });
    await expect(service.verifyAndSettle(checkout.reference)).rejects.toThrow(
      PaymentConflictError,
    );

    const [txStillInit] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, checkout.reference))
      .limit(1);
    expect(txStillInit!.status).toBe("INITIALIZED");
    expect(await dbHandle.db.select().from(invoices)).toHaveLength(0);

    sandbox.setTransactionStatus(checkout.reference, "pending", {
      amountKobo: careerServicePriceMinor,
    });
    const pending = await service.verifyAndSettle(checkout.reference);
    expect(pending.status).toBe("INITIALIZED");
    expect(pending.invoice).toBeNull();

    sandbox.setTransactionStatus(checkout.reference, "failed", {
      amountKobo: careerServicePriceMinor,
    });
    const failed = await service.verifyAndSettle(checkout.reference);
    expect(failed.status).toBe("FAILED");
    expect(failed.invoice).toBeNull();

    const [revertedOrder] = await dbHandle.db
      .select()
      .from(careerOrders)
      .where(eq(careerOrders.id, order.id))
      .limit(1);
    expect(revertedOrder!.paymentStatus).toBe("UNPAID");
  });

  it("handles concurrent verifyAndSettle on same and distinct payments without duplicate/colliding invoices", async () => {
    const orders = await Promise.all([
      createCareerOrder(),
      createCareerOrder(),
      createCareerOrder(),
      createCareerOrder(),
      createCareerOrder(),
    ]);
    const checkouts = await Promise.all(
      orders.map((order) =>
        service.initiateCheckout({
          userId: candidateId,
          entityType: "CAREER_ORDER",
          entityId: order.id,
        }),
      ),
    );

    // Concurrent calls for the exact same reference
    const firstRef = checkouts[0]!.reference;
    const sameRefResults = await Promise.all([
      service.verifyAndSettle(firstRef),
      service.verifyAndSettle(firstRef),
      service.verifyAndSettle(firstRef),
    ]);
    const uniqueSameInvoiceIds = new Set(sameRefResults.map((r) => r.invoice!.id));
    expect(uniqueSameInvoiceIds.size).toBe(1);

    // Concurrent calls across 4 remaining distinct references (advisory lock check)
    const distinctResults = await Promise.all(
      checkouts.slice(1).map((c) => service.verifyAndSettle(c.reference)),
    );
    const allInvoices = await dbHandle.db.select().from(invoices);
    expect(allInvoices).toHaveLength(5);

    const sequenceNumbers = allInvoices.map((i) => i.sequenceNumber).sort((a, b) => a - b);
    expect(sequenceNumbers).toEqual([1, 2, 3, 4, 5]);
    expect(distinctResults.every((r) => r.status === "PAID" && r.invoice !== null)).toBe(true);
  });

  it("rejects invalid webhook signatures before DB insertion and guarantees duplicate-event idempotency", async () => {
    const order = await createCareerOrder();
    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });

    const rawBody = Buffer.from(
      JSON.stringify({
        id: "evt_wh_unique_001",
        event: "charge.success",
        data: {
          reference: checkout.reference,
          amountKobo: careerServicePriceMinor,
          currency: "NGN",
        },
      }),
      "utf8",
    );

    // Tampered / invalid signature must throw WebhookSignatureError and NOT insert into payment_webhook_events
    await expect(
      service.handleWebhook("sandbox", rawBody, { "x-sandbox-signature": "invalid-signature" }),
    ).rejects.toThrow(WebhookSignatureError);

    expect(await dbHandle.db.select().from(paymentWebhookEvents)).toHaveLength(0);
    const [txUnsettled] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, checkout.reference))
      .limit(1);
    expect(txUnsettled!.status).toBe("INITIALIZED");

    // Valid signature settles cleanly (even after invalid attempt using same eventId!)
    const sig = sandbox.signWebhookPayload(rawBody);
    const whResults = await Promise.all([
      service.handleWebhook("sandbox", rawBody, { "x-sandbox-signature": sig }),
      service.handleWebhook("sandbox", rawBody, { "x-sandbox-signature": sig }),
    ]);

    expect(whResults.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(whResults.filter((r) => r.duplicate)).toHaveLength(1);

    // Sequential replay also reports duplicate
    const replay = await service.handleWebhook("sandbox", rawBody, { "x-sandbox-signature": sig });
    expect(replay).toEqual({
      received: true,
      duplicate: true,
      eventId: "evt_wh_unique_001",
    });

    expect(await dbHandle.db.select().from(paymentWebhookEvents)).toHaveLength(1);
    expect(await dbHandle.db.select().from(invoices)).toHaveLength(1);

    // Out-of-order failed webhook must never downgrade already-PAID transaction
    const failedBody = Buffer.from(
      JSON.stringify({
        id: "evt_wh_late_fail_002",
        event: "charge.failed",
        data: { reference: checkout.reference },
      }),
      "utf8",
    );
    const failedSig = sandbox.signWebhookPayload(failedBody);
    await service.handleWebhook("sandbox", failedBody, { "x-sandbox-signature": failedSig });

    const [txAfterLateFail] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, checkout.reference))
      .limit(1);
    expect(txAfterLateFail!.status).toBe("PAID");
  });

  it("enforces RBAC on issueRefund, handles partial/full/over-refunds, and avoids webhook double-refunding", async () => {
    const order = await createCareerOrder();
    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });
    const settled = await service.verifyAndSettle(checkout.reference);

    // DEVELOPER_OPS and MODERATOR must be blocked from refund mutations
    await expect(
      service.issueRefund({
        paymentId: settled.transaction.id,
        amountKobo: 500_000,
        reason: "Unauthorized devops refund attempt",
        actorUserId: devOpsId,
      }),
    ).rejects.toThrow(PaymentForbiddenError);

    await expect(
      service.issueRefund({
        paymentId: settled.transaction.id,
        amountKobo: 500_000,
        reason: "Unauthorized moderator refund attempt",
        actorUserId: moderatorId,
      }),
    ).rejects.toThrow(PaymentForbiddenError);

    expect(await dbHandle.db.select().from(refundLogs)).toHaveLength(0);

    // Partial refund by FINANCE_ADMIN
    const partialAmount = 1_000_000;
    const partialRes = await service.issueRefund({
      paymentId: settled.transaction.id,
      amountKobo: partialAmount,
      reason: "Partial service scope reduction",
      actorUserId: financeAdminId,
    });
    expect(partialRes.refund.status).toBe("PROCESSED");
    expect(partialRes.refund.processedByRole).toBe("FINANCE_ADMIN");
    expect(partialRes.transaction.status).toBe("PARTIALLY_REFUNDED");

    const [invAfterPartial] = await dbHandle.db
      .select()
      .from(invoices)
      .where(eq(invoices.transactionId, settled.transaction.id))
      .limit(1);
    expect(invAfterPartial!.status).toBe("ISSUED");

    // Over-refund exceeding remaining balance must fail
    const remaining = careerServicePriceMinor - partialAmount;
    await expect(
      service.issueRefund({
        paymentId: settled.transaction.id,
        amountKobo: remaining + 1,
        reason: "Over-refund attempt",
        actorUserId: superAdminId,
      }),
    ).rejects.toThrow(PaymentConflictError);

    // Completing refund by SUPER_ADMIN transitions tx, invoice, and career order to REFUNDED
    const finalRes = await service.issueRefund({
      paymentId: settled.transaction.id,
      amountKobo: remaining,
      reason: "Remaining balance refunded on cancellation",
      actorUserId: superAdminId,
    });
    expect(finalRes.transaction.status).toBe("REFUNDED");
    expect(finalRes.refund.processedByRole).toBe("SUPER_ADMIN");

    const [invAfterFull] = await dbHandle.db
      .select()
      .from(invoices)
      .where(eq(invoices.transactionId, settled.transaction.id))
      .limit(1);
    expect(invAfterFull!.status).toBe("REFUNDED");

    const [orderAfterFull] = await dbHandle.db
      .select()
      .from(careerOrders)
      .where(eq(careerOrders.id, order.id))
      .limit(1);
    expect(orderAfterFull!.paymentStatus).toBe("REFUNDED");

    const logs = await dbHandle.db
      .select()
      .from(refundLogs)
      .where(eq(refundLogs.transactionId, settled.transaction.id));
    expect(logs).toHaveLength(2);

    // Subsequent gateway refund webhook for already-refunded payment must NOT double-refund
    const refundWhBody = Buffer.from(
      JSON.stringify({
        id: "evt_refund_echo_1",
        event: "refund.processed",
        data: {
          reference: checkout.reference,
          refund_reference: finalRes.refund.providerRefundRef,
          amountKobo: remaining,
          currency: "NGN",
        },
      }),
      "utf8",
    );
    const refundWhSig = sandbox.signWebhookPayload(refundWhBody);
    const whRefundRes = await service.handleWebhook("sandbox", refundWhBody, {
      "x-sandbox-signature": refundWhSig,
    });
    expect(whRefundRes).toEqual({
      received: true,
      duplicate: false,
      eventId: "evt_refund_echo_1",
    });
    expect(
      await dbHandle.db
        .select()
        .from(refundLogs)
        .where(eq(refundLogs.transactionId, settled.transaction.id)),
    ).toHaveLength(2);
  });

  it("handles subscription refund side effects, external gateway refund webhooks, and multi-provider routing", async () => {
    const subCheckout = await service.initiateCheckout({
      userId: employerOwnerId,
      entityType: "EMPLOYER_SUBSCRIPTION",
      entityId: employerId,
      subscriptionTier: "SME_GROWTH",
    });
    const settledSub = await service.verifyAndSettle(subCheckout.reference);

    // External gateway-initiated refund webhook (not previously logged via issueRefund)
    const extRefundBody = Buffer.from(
      JSON.stringify({
        id: "evt_ext_refund_1",
        event: "refund.processed",
        data: {
          reference: subCheckout.reference,
          refund_reference: "EXT-REF-100",
          amountKobo: settledSub.transaction.amountMinor,
          currency: "NGN",
        },
      }),
      "utf8",
    );
    const extSig = sandbox.signWebhookPayload(extRefundBody);
    await service.handleWebhook("sandbox", extRefundBody, { "x-sandbox-signature": extSig });

    const [subTx] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, settledSub.transaction.id))
      .limit(1);
    expect(subTx!.status).toBe("REFUNDED");

    const [cancelledEmp] = await dbHandle.db
      .select()
      .from(employers)
      .where(eq(employers.id, employerId))
      .limit(1);
    expect(cancelledEmp!.subscriptionStatus).toBe("CANCELLED");

    const extLogs = await dbHandle.db
      .select()
      .from(refundLogs)
      .where(eq(refundLogs.transactionId, settledSub.transaction.id));
    expect(extLogs).toHaveLength(1);
    expect(extLogs[0]!.processedByRole).toBe("GATEWAY_WEBHOOK");

    // Multi-provider adapter map routing for Paystack webhook
    const pskWebhookSecret = "multi-psk-wh-secret";
    const paystack = new PaystackAdapter({
      secretKey: "multi-psk-secret",
      webhookSecret: pskWebhookSecret,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: true,
            data: {
              id: 777111,
              status: "success",
              reference: "XJB-MULTI-PSK",
              amount: 2500000,
              currency: "NGN",
            },
          }),
          { status: 200 },
        ),
    });
    const multiService = new PaymentService({
      db: dbHandle.db,
      adapters: { sandbox, paystack },
      defaultProvider: "sandbox",
    });
    const pskBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        data: { id: 777111, reference: "XJB-MULTI-PSK", amount: 2500000, currency: "NGN" },
      }),
      "utf8",
    );
    const pskSig = new SandboxPaymentAdapter({ webhookSecret: pskWebhookSecret }).signWebhookPayload(
      pskBody,
    );
    const pskResult = await multiService.handleWebhook("paystack", pskBody, {
      "x-paystack-signature": pskSig,
    });
    expect(pskResult).toEqual({
      received: true,
      duplicate: false,
      eventId: "charge.success:777111",
    });
  });

  it("reserves refund balance before calling adapter to prevent concurrent 60%+60% double gateway refunds and releases on failure", async () => {
    const order = await createCareerOrder();
    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });
    const settled = await service.verifyAndSettle(checkout.reference);
    const sixtyPercent = Math.floor(settled.transaction.amountMinor * 0.6);

    let refundCallCount = 0;
    const spyAdapter: PaymentGatewayAdapter = {
      provider: "sandbox",
      initializeCheckout: sandbox.initializeCheckout.bind(sandbox),
      verifyTransaction: sandbox.verifyTransaction.bind(sandbox),
      verifyWebhookSignature: sandbox.verifyWebhookSignature.bind(sandbox),
      parseWebhookEvent: sandbox.parseWebhookEvent.bind(sandbox),
      refundTransaction: async (input) => {
        refundCallCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return sandbox.refundTransaction(input);
      },
    };
    const spyService = new PaymentService({ db: dbHandle.db, adapters: spyAdapter });

    const results = await Promise.allSettled([
      spyService.issueRefund({
        paymentId: settled.transaction.id,
        amountKobo: sixtyPercent,
        reason: "Concurrent refund attempt one",
        actorUserId: financeAdminId,
      }),
      spyService.issueRefund({
        paymentId: settled.transaction.id,
        amountKobo: sixtyPercent,
        reason: "Concurrent refund attempt two",
        actorUserId: superAdminId,
      }),
    ]);

    expect(refundCallCount).toBe(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(PaymentConflictError);

    const logs = await dbHandle.db
      .select()
      .from(refundLogs)
      .where(eq(refundLogs.transactionId, settled.transaction.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]!.status).toBe("PROCESSED");
    expect(logs[0]!.amountMinor).toBe(sixtyPercent);

    // Gateway throw during Phase 2 must mark reservation FAILED and release capacity for retry
    const order2 = await createCareerOrder();
    const checkout2 = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order2.id,
    });
    const settled2 = await service.verifyAndSettle(checkout2.reference);

    let shouldThrow = true;
    const flakyAdapter: PaymentGatewayAdapter = {
      provider: "sandbox",
      initializeCheckout: sandbox.initializeCheckout.bind(sandbox),
      verifyTransaction: sandbox.verifyTransaction.bind(sandbox),
      verifyWebhookSignature: sandbox.verifyWebhookSignature.bind(sandbox),
      parseWebhookEvent: sandbox.parseWebhookEvent.bind(sandbox),
      refundTransaction: async (input) => {
        if (shouldThrow) {
          throw new PaymentGatewayError("Simulated gateway timeout");
        }
        return sandbox.refundTransaction(input);
      },
    };
    const flakyService = new PaymentService({ db: dbHandle.db, adapters: flakyAdapter });

    await expect(
      flakyService.issueRefund({
        paymentId: settled2.transaction.id,
        amountKobo: settled2.transaction.amountMinor,
        reason: "First refund attempt hits gateway 502",
        actorUserId: financeAdminId,
      }),
    ).rejects.toThrow(PaymentGatewayError);

    shouldThrow = false;
    const retryRes = await flakyService.issueRefund({
      paymentId: settled2.transaction.id,
      amountKobo: settled2.transaction.amountMinor,
      reason: "Retry refund after transient failure",
      actorUserId: financeAdminId,
    });
    expect(retryRes.transaction.status).toBe("REFUNDED");
    expect(retryRes.refund.status).toBe("PROCESSED");

    const logs2 = await dbHandle.db
      .select()
      .from(refundLogs)
      .where(eq(refundLogs.transactionId, settled2.transaction.id));
    expect(logs2.map((l) => l.status).sort()).toEqual(["FAILED", "PROCESSED"]);
  });

  it("reconciles Paystack pending refund (data.id + data.reference) via refund.processed webhook without double-refunding", async () => {
    const pskWebhookSecret = "psk-refund-wh-secret";
    const paystack = new PaystackAdapter({
      secretKey: "psk-refund-secret",
      webhookSecret: pskWebhookSecret,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith("/transaction/initialize")) {
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                authorization_url: "https://checkout.paystack.com/psk-ref-1",
                access_code: "acc_psk_ref_1",
                reference: "XJB-PSK-REFUND-TEST",
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/transaction/verify/")) {
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                id: 551122,
                status: "success",
                reference: "XJB-PSK-REFUND-TEST",
                amount: careerServicePriceMinor,
                currency: "NGN",
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/refund")) {
          return new Response(
            JSON.stringify({
              status: true,
              data: {
                id: 999001,
                reference: "rf_psk_999001",
                status: "pending",
              },
            }),
            { status: 200 },
          );
        }
        return new Response("Not Found", { status: 404 });
      },
    });

    const pskService = new PaymentService({ db: dbHandle.db, adapters: paystack });
    const order = await createCareerOrder();
    const checkout = await pskService.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });
    const settled = await pskService.verifyAndSettle(checkout.reference);

    const halfMinor = Math.floor(settled.transaction.amountMinor / 2);
    const pendingRefund = await pskService.issueRefund({
      paymentId: settled.transaction.id,
      amountKobo: halfMinor,
      reason: "Paystack pending partial refund",
      actorUserId: financeAdminId,
    });
    expect(pendingRefund.refund.status).toBe("RECORDED");
    expect(pendingRefund.refund.providerRefundRef).toBe("999001");
    expect(pendingRefund.transaction.status).toBe("PARTIALLY_REFUNDED");

    // Paystack delivers refund.processed carrying data.id + transaction_reference
    const refundWebhookBody = Buffer.from(
      JSON.stringify({
        event: "refund.processed",
        data: {
          id: 999001,
          transaction_reference: checkout.reference,
          amount: halfMinor,
          currency: "NGN",
        },
      }),
      "utf8",
    );
    const sig = new SandboxPaymentAdapter({ webhookSecret: pskWebhookSecret }).signWebhookPayload(
      refundWebhookBody,
    );
    await pskService.handleWebhook("paystack", refundWebhookBody, { "x-paystack-signature": sig });

    const logs = await dbHandle.db
      .select()
      .from(refundLogs)
      .where(eq(refundLogs.transactionId, settled.transaction.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]!.status).toBe("PROCESSED");
    expect(logs[0]!.amountMinor).toBe(halfMinor);

    const [txAfter] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, settled.transaction.id))
      .limit(1);
    expect(txAfter!.status).toBe("PARTIALLY_REFUNDED");
  });

  it("rejects refund webhooks with mismatched currency or missing/zero amount and processes id: null webhooks distinctly", async () => {
    const order = await createCareerOrder();
    const checkout = await service.initiateCheckout({
      userId: candidateId,
      entityType: "CAREER_ORDER",
      entityId: order.id,
    });
    const settled = await service.verifyAndSettle(checkout.reference);

    // 1. Mismatched currency ("USD" on "NGN" tx) must audit and NOT mutate tx/invoice/refund_logs
    const badCurrencyBody = Buffer.from(
      JSON.stringify({
        id: "evt_bad_curr_1",
        event: "refund.processed",
        data: {
          reference: checkout.reference,
          refund_reference: "EXT-USD-1",
          amountKobo: settled.transaction.amountMinor,
          currency: "USD",
        },
      }),
      "utf8",
    );
    await service.handleWebhook("sandbox", badCurrencyBody, {
      "x-sandbox-signature": sandbox.signWebhookPayload(badCurrencyBody),
    });

    // 2. Missing amountKobo must audit and NOT blindly refund remainingMinor
    const missingAmountBody = Buffer.from(
      JSON.stringify({
        id: "evt_missing_amt_1",
        event: "refund.processed",
        data: {
          reference: checkout.reference,
          refund_reference: "EXT-NOAMT-1",
          currency: "NGN",
        },
      }),
      "utf8",
    );
    await service.handleWebhook("sandbox", missingAmountBody, {
      "x-sandbox-signature": sandbox.signWebhookPayload(missingAmountBody),
    });

    // 3. Zero amountKobo must audit and NOT refund
    const zeroAmountBody = Buffer.from(
      JSON.stringify({
        id: "evt_zero_amt_1",
        event: "refund.processed",
        data: {
          reference: checkout.reference,
          refund_reference: "EXT-ZERO-1",
          amountKobo: 0,
          currency: "NGN",
        },
      }),
      "utf8",
    );
    await service.handleWebhook("sandbox", zeroAmountBody, {
      "x-sandbox-signature": sandbox.signWebhookPayload(zeroAmountBody),
    });

    expect(
      await dbHandle.db
        .select()
        .from(refundLogs)
        .where(eq(refundLogs.transactionId, settled.transaction.id)),
    ).toHaveLength(0);

    const [txStillPaid] = await dbHandle.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, settled.transaction.id))
      .limit(1);
    expect(txStillPaid!.status).toBe("PAID");

    const audits = await dbHandle.db.select().from(auditLogs);
    expect(audits.some((a) => a.action === "payment.webhook.refund_mismatch")).toBe(true);
    expect(
      audits.filter((a) => a.action === "payment.webhook.refund_invalid_amount"),
    ).toHaveLength(2);

    // 4. Webhooks with JSON id: null and distinct data.id values must NOT collide as duplicates
    const nullIdWh1 = Buffer.from(
      JSON.stringify({
        id: null,
        event: "charge.success",
        data: { id: 101, reference: "XJB-NONEXISTENT-1" },
      }),
      "utf8",
    );
    const nullIdWh2 = Buffer.from(
      JSON.stringify({
        id: null,
        event: "charge.success",
        data: { id: 202, reference: "XJB-NONEXISTENT-2" },
      }),
      "utf8",
    );

    const res1 = await service.handleWebhook("sandbox", nullIdWh1, {
      "x-sandbox-signature": sandbox.signWebhookPayload(nullIdWh1),
    });
    const res2 = await service.handleWebhook("sandbox", nullIdWh2, {
      "x-sandbox-signature": sandbox.signWebhookPayload(nullIdWh2),
    });
    expect(res1).toEqual({
      received: true,
      duplicate: false,
      eventId: "charge.success:101",
    });
    expect(res2).toEqual({
      received: true,
      duplicate: false,
      eventId: "charge.success:202",
    });
  });
});
