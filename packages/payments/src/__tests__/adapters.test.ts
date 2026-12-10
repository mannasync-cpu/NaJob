import { BRAND_CONFIG, CURRENCY_META } from "@xjobs/config";
import { describe, expect, it } from "vitest";
import {
  createPaymentAdapter,
  FlutterwaveAdapter,
  PaystackAdapter,
  PaymentConfigError,
  PaymentValidationError,
  SandboxPaymentAdapter,
  type FetchLike,
} from "../index.js";

describe("SandboxPaymentAdapter", () => {
  it("initializes deterministic checkout and verifies configurable statuses", async () => {
    const adapter = new SandboxPaymentAdapter({
      webhookSecret: "test-sandbox-secret",
      checkoutBaseUrl: "http://localhost:4000/sandbox/pay",
    });

    const init = await adapter.initializeCheckout({
      reference: "XJB-TEST-001",
      amountKobo: 250000,
      currency: "NGN",
      email: "candidate@example.ng",
      callbackUrl: "http://localhost:3000/callback",
    });

    expect(init.provider).toBe("sandbox");
    expect(init.reference).toBe("XJB-TEST-001");
    expect(init.authorizationUrl).toContain("http://localhost:4000/sandbox/pay?");
    expect(init.authorizationUrl).toContain("reference=XJB-TEST-001");

    const ok = await adapter.verifyTransaction("XJB-TEST-001");
    expect(ok.status).toBe("succeeded");
    expect(ok.amountKobo).toBe(250000);
    expect(ok.currency).toBe("NGN");
    expect(ok.paidAt).toBeInstanceOf(Date);

    adapter.setTransactionStatus("XJB-TEST-001", "pending");
    const pending = await adapter.verifyTransaction("XJB-TEST-001");
    expect(pending.status).toBe("pending");
    expect(pending.paidAt).toBeUndefined();

    adapter.setTransactionStatus("XJB-TEST-001", "failed");
    const failed = await adapter.verifyTransaction("XJB-TEST-001");
    expect(failed.status).toBe("failed");

    const missing = await adapter.verifyTransaction("XJB-DOES-NOT-EXIST");
    expect(missing.status).toBe("failed");
    expect(missing.amountKobo).toBe(0);
  });

  it("rejects invalid checkout amounts and verifies HMAC-SHA512 webhook signatures safely", async () => {
    const adapter = new SandboxPaymentAdapter({ webhookSecret: "sbx-secret-123" });

    await expect(
      adapter.initializeCheckout({
        reference: "XJB-BAD",
        amountKobo: 0,
        currency: "NGN",
        email: "a@example.ng",
      }),
    ).rejects.toThrow(PaymentValidationError);

    const payload = Buffer.from(
      JSON.stringify({
        id: "evt_sbx_1",
        event: "charge.success",
        data: { reference: "XJB-TEST-002", amountKobo: 50000, currency: "NGN" },
      }),
      "utf8",
    );
    const sig = adapter.signWebhookPayload(payload);

    expect(adapter.verifyWebhookSignature(payload, { "x-sandbox-signature": sig })).toBe(true);
    expect(adapter.verifyWebhookSignature(payload, { "X-Sandbox-Signature": sig.toUpperCase() })).toBe(
      true,
    );

    const tampered = Buffer.from(payload.toString("utf8").replace("50000", "50001"), "utf8");
    expect(adapter.verifyWebhookSignature(tampered, { "x-sandbox-signature": sig })).toBe(false);
    expect(adapter.verifyWebhookSignature(payload, {})).toBe(false);
    expect(adapter.verifyWebhookSignature(payload, { "x-sandbox-signature": "short-sig" })).toBe(
      false,
    );
    expect(
      adapter.verifyWebhookSignature(Buffer.alloc(0), { "x-sandbox-signature": sig }),
    ).toBe(false);

    const parsed = adapter.parseWebhookEvent(payload);
    expect(parsed).toMatchObject({
      eventId: "evt_sbx_1",
      eventType: "charge.success",
      reference: "XJB-TEST-002",
      status: "succeeded",
      amountKobo: 50000,
      currency: "NGN",
    });

    const refund = await adapter.refundTransaction({
      providerReference: "sbx_tx_XJB-TEST-002",
      amountKobo: 25000,
      reason: "Customer requested partial refund",
    });
    expect(refund.status).toBe("succeeded");
    expect(refund.refundReference).toMatch(/^sbx_ref_/);

    // Sandbox parseWebhookEvent rejects empty/id-less payloads and ignores id: null
    expect(() =>
      adapter.parseWebhookEvent(Buffer.from(JSON.stringify({ event: "", data: {} }), "utf8")),
    ).toThrow(PaymentValidationError);
    expect(() =>
      adapter.parseWebhookEvent(
        Buffer.from(JSON.stringify({ event: "charge.success", data: {} }), "utf8"),
      ),
    ).toThrow(PaymentValidationError);
    expect(
      adapter.parseWebhookEvent(
        Buffer.from(
          JSON.stringify({ id: null, event: "charge.success", data: { id: 333 } }),
          "utf8",
        ),
      ).eventId,
    ).toBe("charge.success:333");
  });
});

describe("PaystackAdapter", () => {
  it("requires secretKey and calls Paystack REST endpoints with minor units", async () => {
    expect(() => new PaystackAdapter({ secretKey: "" })).toThrow(PaymentConfigError);

    const calls: Array<{ url: string; method: string; auth: string | null; body?: string }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("Authorization"),
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url.endsWith("/transaction/initialize")) {
        return new Response(
          JSON.stringify({
            status: true,
            message: "Authorization URL created",
            data: {
              authorization_url: "https://checkout.paystack.com/abc123",
              access_code: "acc_123",
              reference: "XJB-PSK-1",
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
              id: 987654321,
              status: "success",
              reference: "XJB-PSK-1",
              amount: 2500000,
              currency: "NGN",
              paid_at: "2026-11-27T07:00:00.000Z",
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
              id: 55501,
              reference: "PSK_REF_55501",
              status: "processed",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const adapter = new PaystackAdapter({
      secretKey: "psk-test-secret",
      webhookSecret: "psk-webhook-secret",
      fetchImpl,
    });

    const init = await adapter.initializeCheckout({
      reference: "XJB-PSK-1",
      amountKobo: 2500000,
      currency: "NGN",
      email: "user@example.ng",
      callbackUrl: "https://app.example.ng/cb",
    });
    expect(init).toEqual({
      reference: "XJB-PSK-1",
      authorizationUrl: "https://checkout.paystack.com/abc123",
      provider: "paystack",
      accessCode: "acc_123",
    });
    expect(JSON.parse(calls[0]!.body!)).toMatchObject({
      email: "user@example.ng",
      amount: 2500000,
      currency: "NGN",
      reference: "XJB-PSK-1",
      callback_url: "https://app.example.ng/cb",
    });
    expect(calls[0]!.auth).toBe("Bearer psk-test-secret");

    const verified = await adapter.verifyTransaction("XJB-PSK-1");
    expect(verified).toMatchObject({
      reference: "XJB-PSK-1",
      status: "succeeded",
      amountKobo: 2500000,
      currency: "NGN",
      providerReference: "987654321",
    });
    expect(verified.paidAt?.toISOString()).toBe("2026-11-27T07:00:00.000Z");

    const refund = await adapter.refundTransaction({
      providerReference: "987654321",
      amountKobo: 1000000,
      reason: "Partial service adjustment",
    });
    expect(refund).toMatchObject({
      refundReference: "55501",
      status: "succeeded",
    });
    expect(refund.raw).toMatchObject({
      status: true,
      data: {
        id: 55501,
        reference: "PSK_REF_55501",
      },
    });
    expect(JSON.parse(calls[2]!.body!)).toMatchObject({
      transaction: "987654321",
      amount: 1000000,
    });
  });

  it("falls back to Paystack refund data.reference when data.id is absent and guards webhook eventId edge cases", async () => {
    const adapter = new PaystackAdapter({
      secretKey: "psk-secret",
      webhookSecret: "psk-wh-secret",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: true,
            data: {
              reference: "PSK_REF_FALLBACK_1",
              status: "pending",
            },
          }),
          { status: 200 },
        ),
    });

    const fallbackRefund = await adapter.refundTransaction({
      providerReference: "112233",
      amountKobo: 50000,
    });
    expect(fallbackRefund).toMatchObject({
      refundReference: "PSK_REF_FALLBACK_1",
      status: "pending",
    });

    // JSON id: null must not become eventId "null"
    const nullId1 = adapter.parseWebhookEvent(
      Buffer.from(
        JSON.stringify({ id: null, event: "charge.success", data: { id: 111 } }),
        "utf8",
      ),
    );
    const nullId2 = adapter.parseWebhookEvent(
      Buffer.from(
        JSON.stringify({ id: null, event: "charge.success", data: { id: 222 } }),
        "utf8",
      ),
    );
    expect(nullId1.eventId).toBe("charge.success:111");
    expect(nullId2.eventId).toBe("charge.success:222");

    // Empty event or id-less payloads must be rejected
    expect(() =>
      adapter.parseWebhookEvent(Buffer.from(JSON.stringify({ event: "", data: {} }), "utf8")),
    ).toThrow(PaymentValidationError);
    expect(() =>
      adapter.parseWebhookEvent(
        Buffer.from(JSON.stringify({ event: "charge.success", data: {} }), "utf8"),
      ),
    ).toThrow(PaymentValidationError);
  });

  it("verifies Paystack raw-Buffer signatures case-insensitively and parses events", () => {
    const webhookSecret = "psk-wh-secret";
    const adapter = new PaystackAdapter({
      secretKey: "psk-secret",
      webhookSecret,
    });
    const helper = new SandboxPaymentAdapter({ webhookSecret });
    const rawBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        data: {
          id: 441122,
          reference: "XJB-PSK-EVT-1",
          amount: 150000,
          currency: "NGN",
          status: "success",
        },
      }),
      "utf8",
    );
    const sig = helper.signWebhookPayload(rawBody);

    expect(adapter.verifyWebhookSignature(rawBody, { "x-paystack-signature": sig })).toBe(true);
    expect(adapter.verifyWebhookSignature(rawBody, { "Paystack-Signature": sig })).toBe(true);
    expect(adapter.verifyWebhookSignature(rawBody, { "x-paystack-signature": "deadbeef" })).toBe(
      false,
    );
    expect(
      adapter.verifyWebhookSignature(
        Buffer.from(rawBody.toString("utf8").replace("150000", "150001"), "utf8"),
        { "x-paystack-signature": sig },
      ),
    ).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawBody);
    expect(parsed).toMatchObject({
      eventId: "charge.success:441122",
      eventType: "charge.success",
      reference: "XJB-PSK-EVT-1",
      status: "succeeded",
      amountKobo: 150000,
      currency: "NGN",
    });
  });
});

describe("FlutterwaveAdapter", () => {
  it("requires secretKey and converts minor/major units via CURRENCY_META", async () => {
    expect(() => new FlutterwaveAdapter({ secretKey: " " })).toThrow(PaymentConfigError);

    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url.endsWith("/payments")) {
        return new Response(
          JSON.stringify({
            status: "success",
            message: "Hosted Link",
            data: { link: "https://checkout.flutterwave.com/v3/hosted/pay/xyz" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/transactions/verify_by_reference")) {
        return new Response(
          JSON.stringify({
            status: "success",
            data: {
              id: 882244,
              tx_ref: "XJB-FLW-1",
              amount: 25000.5,
              currency: "NGN",
              status: "successful",
              created_at: "2026-11-27T07:05:00.000Z",
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/transactions/882244/refund")) {
        return new Response(
          JSON.stringify({
            status: "success",
            data: {
              id: 9911,
              flw_ref: "FLW-REF-9911",
              status: "completed",
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const adapter = new FlutterwaveAdapter({
      secretKey: "flw-test-secret",
      webhookHash: "flw-hash-secret",
      fetchImpl,
    });

    const factor = CURRENCY_META.NGN.minorUnitFactor;
    const init = await adapter.initializeCheckout({
      reference: "XJB-FLW-1",
      amountKobo: 25000 * factor + 50,
      currency: "NGN",
      email: "employer@example.ng",
    });
    expect(init).toEqual({
      reference: "XJB-FLW-1",
      authorizationUrl: "https://checkout.flutterwave.com/v3/hosted/pay/xyz",
      provider: "flutterwave",
    });
    const initPayload = JSON.parse(calls[0]!.body!) as Record<string, unknown>;
    expect(initPayload.amount).toBe(25000.5);
    expect(initPayload.customizations).toEqual({ title: BRAND_CONFIG.productName });

    const verified = await adapter.verifyTransaction("XJB-FLW-1");
    expect(verified).toMatchObject({
      reference: "XJB-FLW-1",
      status: "succeeded",
      amountKobo: 2500050,
      currency: "NGN",
      providerReference: "882244",
    });

    const refund = await adapter.refundTransaction({
      providerReference: "882244",
      amountKobo: 1250025,
      reason: "Refund requested",
    });
    expect(refund).toMatchObject({
      refundReference: "FLW-REF-9911",
      status: "succeeded",
    });
    expect(JSON.parse(calls[2]!.body!)).toMatchObject({
      amount: 12500.25,
      comments: "Refund requested",
    });
  });

  it("verifies verif-hash with timingSafeEqual and parses Flutterwave webhook events", () => {
    const adapter = new FlutterwaveAdapter({
      secretKey: "flw-sec",
      webhookHash: "my-verif-hash-value",
    });
    const rawBody = Buffer.from(
      JSON.stringify({
        event: "charge.completed",
        data: {
          id: 77001,
          tx_ref: "XJB-FLW-EVT-1",
          amount: 1500,
          currency: "NGN",
          status: "successful",
        },
      }),
      "utf8",
    );

    expect(adapter.verifyWebhookSignature(rawBody, { "verif-hash": "my-verif-hash-value" })).toBe(
      true,
    );
    expect(adapter.verifyWebhookSignature(rawBody, { "Verif-Hash": "my-verif-hash-value" })).toBe(
      true,
    );
    expect(adapter.verifyWebhookSignature(rawBody, { "verif-hash": "wrong-hash" })).toBe(false);
    expect(adapter.verifyWebhookSignature(rawBody, {})).toBe(false);

    const noHashAdapter = new FlutterwaveAdapter({ secretKey: "flw-sec" });
    expect(noHashAdapter.verifyWebhookSignature(rawBody, { "verif-hash": "" })).toBe(false);

    const parsed = adapter.parseWebhookEvent(rawBody);
    expect(parsed).toMatchObject({
      eventId: "charge.completed:77001",
      eventType: "charge.completed",
      reference: "XJB-FLW-EVT-1",
      status: "succeeded",
      amountKobo: 150000,
      currency: "NGN",
    });

    // Flutterwave parseWebhookEvent handles id: null cleanly and rejects empty/id-less payloads
    const flwNullId = adapter.parseWebhookEvent(
      Buffer.from(
        JSON.stringify({ id: null, event: "charge.completed", data: { id: 888 } }),
        "utf8",
      ),
    );
    expect(flwNullId.eventId).toBe("charge.completed:888");
    expect(() =>
      adapter.parseWebhookEvent(Buffer.from(JSON.stringify({ event: "", data: {} }), "utf8")),
    ).toThrow(PaymentValidationError);
    expect(() =>
      adapter.parseWebhookEvent(
        Buffer.from(JSON.stringify({ event: "charge.completed", data: {} }), "utf8"),
      ),
    ).toThrow(PaymentValidationError);
  });
});

describe("createPaymentAdapter", () => {
  it("selects adapters cleanly and enforces production & credential guards", () => {
    const sbx = createPaymentAdapter({ NODE_ENV: "test" });
    expect(sbx).toBeInstanceOf(SandboxPaymentAdapter);

    expect(() =>
      createPaymentAdapter({ NODE_ENV: "production", PAYMENT_PROVIDER: "sandbox" }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      createPaymentAdapter({ NODE_ENV: "development", PAYMENT_PROVIDER: "paystack" }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      createPaymentAdapter({
        NODE_ENV: "production",
        PAYMENT_PROVIDER: "paystack",
        PAYSTACK_SECRET_KEY: "psk-sec",
      }),
    ).toThrow(PaymentConfigError);

    const psk = createPaymentAdapter({
      NODE_ENV: "production",
      PAYMENT_PROVIDER: "paystack",
      PAYSTACK_SECRET_KEY: "psk-sec",
      PAYSTACK_WEBHOOK_SECRET: "psk-wh",
    });
    expect(psk).toBeInstanceOf(PaystackAdapter);

    expect(() =>
      createPaymentAdapter({
        NODE_ENV: "development",
        PAYMENT_PROVIDER: "flutterwave",
        FLUTTERWAVE_SECRET_KEY: "flw-sec",
      }),
    ).toThrow(PaymentConfigError);

    const flw = createPaymentAdapter({
      NODE_ENV: "production",
      PAYMENT_PROVIDER: "flutterwave",
      FLUTTERWAVE_SECRET_KEY: "flw-sec",
      FLUTTERWAVE_WEBHOOK_HASH: "flw-hash",
    });
    expect(flw).toBeInstanceOf(FlutterwaveAdapter);
  });
});
