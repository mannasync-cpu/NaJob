import {
  careerOrders,
  careerServices,
  createDb,
  invoices,
  paymentTransactions,
  seedDatabase,
  users,
  type DbHandle,
} from "@xjobs/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  FlutterwaveAdapter,
  PaymentConflictError,
  PaymentService,
  SandboxPaymentAdapter,
} from "../index.js";

describe("Tier 5 Payment Hardening Regressions (F-06, F-08)", () => {
  let dbHandle: DbHandle;
  let sandbox: SandboxPaymentAdapter;
  let service: PaymentService;
  let candidateId: string;
  let financeAdminId: string;
  let careerServiceId: string;
  let careerServicePriceMinor: number;

  beforeAll(async () => {
    dbHandle = await createDb({ mode: "pglite" });
    await dbHandle.migrate();
    await seedDatabase(dbHandle.db);

    const [cand] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "adaeze.candidate@example.ng"))
      .limit(1);
    const [finance] = await dbHandle.db
      .select()
      .from(users)
      .where(eq(users.email, "finance@bvodac.internal"))
      .limit(1);
    const [svc] = await dbHandle.db.select().from(careerServices).limit(1);

    candidateId = cand!.id;
    financeAdminId = finance!.id;
    careerServiceId = svc!.id;
    careerServicePriceMinor = svc!.priceMinor;
  });

  beforeEach(async () => {
    await dbHandle.db.delete(invoices);
    await dbHandle.db.delete(paymentTransactions);
    await dbHandle.db.delete(careerOrders);
    sandbox = new SandboxPaymentAdapter({ webhookSecret: "tier5-sandbox-secret" });
    service = new PaymentService({ db: dbHandle.db, adapters: sandbox });
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it("[F-06] blocks concurrent/duplicate PENDING checkouts and duplicate CAREER_ORDER settlement", async () => {
    const [order] = await dbHandle.db
      .insert(careerOrders)
      .values({
        orderNumber: `ORD-T5-${Date.now()}`,
        userId: candidateId,
        serviceId: careerServiceId,
        amountMinor: careerServicePriceMinor,
        currency: "NGN",
        paymentStatus: "UNPAID",
        deliveryStatus: "PENDING",
      })
      .returning();

    const outcomes = await Promise.allSettled([
      service.initiateCheckout({
        userId: candidateId,
        entityType: "CAREER_ORDER",
        entityId: order!.id,
      }),
      service.initiateCheckout({
        userId: candidateId,
        entityType: "CAREER_ORDER",
        entityId: order!.id,
      }),
    ]);

    const fulfilled = outcomes.filter((r) => r.status === "fulfilled");
    const rejected = outcomes.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(PaymentConflictError);

    // Even if a stray second INITIALIZED tx row existed in DB, settleTransactionInTx blocks second invoice
    const strayRef = `XJB-STRAY-${Date.now()}`;
    await dbHandle.db.insert(paymentTransactions).values({
      userId: candidateId,
      reference: strayRef,
      provider: "sandbox",
      entityType: "CAREER_ORDER",
      entityId: order!.id,
      amountMinor: careerServicePriceMinor,
      currency: "NGN",
      status: "INITIALIZED",
    });

    const firstRef = fulfilled[0]!.value.reference;
    await service.verifyAndSettle(firstRef);
    sandbox.setTransactionStatus(strayRef, "succeeded", {
      amountKobo: careerServicePriceMinor,
      currency: "NGN",
    });
    await expect(service.verifyAndSettle(strayRef)).rejects.toThrow(PaymentConflictError);

    expect(await dbHandle.db.select().from(invoices)).toHaveLength(1);
  });

  it("[F-08] FlutterwaveAdapter.refundTransaction converts minor amounts using transaction currency decimals (JPY/BHD/NGN)", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const flw = new FlutterwaveAdapter({
      secretKey: "flw-test-secret",
      fetchImpl: async (_url, init) => {
        capturedBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            status: "success",
            data: { id: 42, flw_ref: "flw_ref_42", status: "completed" },
          }),
          { status: 200 },
        );
      },
    });

    await flw.refundTransaction({ providerReference: "123", amountKobo: 5000, currency: "JPY" });
    await flw.refundTransaction({ providerReference: "123", amountKobo: 5000, currency: "BHD" });
    await flw.refundTransaction({ providerReference: "123", amountKobo: 5000, currency: "NGN" });

    expect(capturedBodies.map((b) => b.amount)).toEqual([5000, 5, 50]);

    // PaymentService.issueRefund forwards lockedTx.currency to adapter.refundTransaction
    const [order] = await dbHandle.db
      .insert(careerOrders)
      .values({
        orderNumber: `ORD-FLW-CURR-${Date.now()}`,
        userId: candidateId,
        serviceId: careerServiceId,
        amountMinor: 5000,
        currency: "USD",
        paymentStatus: "PAID",
        deliveryStatus: "IN_PROGRESS",
      })
      .returning();

    const [tx] = await dbHandle.db
      .insert(paymentTransactions)
      .values({
        userId: candidateId,
        reference: `XJB-USD-REF-${Date.now()}`,
        provider: "flutterwave",
        providerReference: "flw_tx_usd_1",
        entityType: "CAREER_ORDER",
        entityId: order!.id,
        amountMinor: 5000,
        currency: "USD",
        status: "PAID",
      })
      .returning();

    let receivedCurrency: string | undefined;
    const svcWithSpy = new PaymentService({
      db: dbHandle.db,
      adapters: {
        flutterwave: {
          provider: "flutterwave",
          initializeCheckout: flw.initializeCheckout.bind(flw),
          verifyTransaction: flw.verifyTransaction.bind(flw),
          verifyWebhookSignature: flw.verifyWebhookSignature.bind(flw),
          parseWebhookEvent: flw.parseWebhookEvent.bind(flw),
          refundTransaction: async (input) => {
            receivedCurrency = input.currency;
            return flw.refundTransaction(input);
          },
        },
      },
    });

    await svcWithSpy.issueRefund({
      paymentId: tx!.id,
      amountKobo: 2500,
      reason: "Verify currency propagation",
      actorUserId: financeAdminId,
    });
    expect(receivedCurrency).toBe("USD");
  });
});
