import { BRAND_CONFIG, parseEnv } from "@xjobs/config";
import { careerOrders, careerServices, createDb, seedDatabase, users } from "@xjobs/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPaymentService } from "../src/lib/adapters.js";
import {
  createTestHarness,
  loginAndVerifyPrivileged,
  registerCandidate,
  TEST_FLW_VERIF_HASH,
  type TestHarness,
} from "../src/__tests__/helpers.js";

describe("Flutterwave local simulator refund route", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("handles POST /transactions/:id/refund via buildPaymentService in development mode", async () => {
    const dbHandle = await createDb({ mode: "pglite" });
    await dbHandle.migrate();
    await seedDatabase(dbHandle.db);

    try {
      const env = parseEnv({
        NODE_ENV: "development",
        APP_ENV: "local",
        PAYMENT_PROVIDER: "flutterwave",
        EMAIL_PROVIDER: "sandbox",
        FLUTTERWAVE_WEBHOOK_HASH: TEST_FLW_VERIF_HASH,
      });

      const paymentService = buildPaymentService(dbHandle.db, env);
      const [financeUser] = await dbHandle.db
        .select()
        .from(users)
        .where(eq(users.role, "FINANCE_ADMIN"))
        .limit(1);
      expect(financeUser).toBeDefined();

      const [service] = await dbHandle.db.select().from(careerServices).limit(1);
      expect(service).toBeDefined();

      const [order] = await dbHandle.db
        .insert(careerOrders)
        .values({
          orderNumber: `ORD-FLW-${Date.now()}`,
          userId: financeUser!.id,
          serviceId: service!.id,
          targetRole: "Staff Backend Engineer",
          amountMinor: service!.priceMinor,
          currency: service!.currency,
          paymentStatus: "UNPAID",
          deliveryStatus: "SUBMITTED",
        })
        .returning();
      expect(order).toBeDefined();

      const checkout = await paymentService.initiateCheckout({
        userId: financeUser!.id,
        entityType: "CAREER_ORDER",
        entityId: order!.id,
        email: financeUser!.email,
        provider: "flutterwave",
      });

      const rawWebhook = Buffer.from(
        JSON.stringify({
          event: "charge.completed",
          id: `evt-flw-sim-${Date.now()}`,
          data: {
            tx_ref: checkout.reference,
            amount: checkout.amountMinor / 100,
            currency: checkout.currency || BRAND_CONFIG.defaultCurrency,
            status: "successful",
          },
        }),
        "utf8",
      );

      const whResult = await paymentService.handleWebhook("flutterwave", rawWebhook, {
        "verif-hash": TEST_FLW_VERIF_HASH,
      });
      expect(whResult.duplicate).toBe(false);

      const verified = await paymentService.verifyAndSettle(checkout.reference);
      expect(verified.transaction.status).toBe("PAID");

      const refundResult = await paymentService.issueRefund({
        paymentId: verified.transaction.id,
        amountKobo: verified.transaction.amountMinor,
        reason: "Unit test verification for Flutterwave simulator /refund endpoint",
        actorUserId: financeUser!.id,
        actorRole: "FINANCE_ADMIN",
      });

      expect(refundResult.transaction.status).toBe("REFUNDED");
      expect(refundResult.transaction.provider).toBe("flutterwave");
      expect(refundResult.refund.status).toBe("PROCESSED");
      expect(refundResult.refund.providerRefundRef).toMatch(/^flw_ref_/);
    } finally {
      await dbHandle.close();
    }
  });

  it("settles a Flutterwave checkout and refunds it with HTTP 200 through POST /api/v1/admin/refunds", async () => {
    const payer = await registerCandidate(harness.app);
    const finance = await loginAndVerifyPrivileged(harness.app, "finance@bvodac.internal");

    const servicesRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/career-services",
    });
    expect(servicesRes.statusCode).toBe(200);
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${payer.accessToken}` },
      payload: { serviceId, targetRole: "Principal Systems Engineer" },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    const checkoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${payer.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "flutterwave" },
    });
    expect(checkoutRes.statusCode).toBe(201);
    const checkout = checkoutRes.json<{
      reference: string;
      amountMinor: number;
      currency: string;
    }>();

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.completed",
        id: `evt-flw-http-${Date.now()}`,
        data: {
          tx_ref: checkout.reference,
          amount: checkout.amountMinor / 100,
          currency: checkout.currency,
          status: "successful",
        },
      }),
      "utf8",
    );

    const whRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/flutterwave",
      headers: {
        "content-type": "application/json",
        "verif-hash": TEST_FLW_VERIF_HASH,
      },
      payload: whBody,
    });
    expect(whRes.statusCode).toBe(200);

    const verifyRes = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${checkout.reference}`,
      headers: { authorization: `Bearer ${payer.accessToken}` },
    });
    expect(verifyRes.statusCode).toBe(200);
    const txId = verifyRes.json<{ transaction: { id: string; status: string } }>().transaction.id;
    expect(verifyRes.json<{ transaction: { status: string } }>().transaction.status).toBe("PAID");

    const refundRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/admin/refunds",
      headers: { authorization: `Bearer ${finance.accessToken}` },
      payload: {
        transactionId: txId,
        amountMinor: checkout.amountMinor,
        reason: "Flutterwave refund simulator verification",
      },
    });
    expect(refundRes.statusCode).toBe(200);
    const refundBody = refundRes.json<{
      transaction: { status: string; provider: string };
      refund: { status: string; providerRefundRef: string | null };
    }>();
    expect(refundBody.transaction.status).toBe("REFUNDED");
    expect(refundBody.transaction.provider).toBe("flutterwave");
    expect(refundBody.refund.status).toBe("PROCESSED");
    expect(refundBody.refund.providerRefundRef).toMatch(/^flw_ref_/);
  });
});
