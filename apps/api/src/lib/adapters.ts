import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAND_CONFIG, CURRENCY_META, type AppEnv, type Currency } from "@xjobs/config";
import type { PaymentProvider } from "@xjobs/contracts";
import type { XjobsDatabase } from "@xjobs/db";
import {
  createEmailAdapter,
  type EmailMessage,
  type EmailSendResult,
  type EmailTransportAdapter,
} from "@xjobs/email";
import {
  computeHmacSha512Hex,
  createPaymentAdapter,
  FlutterwaveAdapter,
  getHeaderCaseInsensitive,
  PaystackAdapter,
  PaymentService,
  SandboxPaymentAdapter,
  timingSafeEqualHex,
  type FetchLike,
  type ParsedWebhookEvent,
  type PaymentGatewayAdapter,
  type WebhookHeaders,
} from "@xjobs/payments";

export class SinkEmailAdapter implements EmailTransportAdapter {
  readonly provider: "smtp" | "sandbox";
  private readonly inner: EmailTransportAdapter;
  private readonly sinkDir: string;
  private readonly fromAddress: string;

  constructor(inner: EmailTransportAdapter, sinkDir: string, fromAddress: string) {
    this.inner = inner;
    this.provider = inner.provider;
    this.sinkDir = path.resolve(sinkDir);
    this.fromAddress = fromAddress;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const result = await this.inner.send(message);
    await mkdir(this.sinkDir, { recursive: true });
    const filename = `${Date.now()}-${randomUUID()}.json`;
    const targetPath = path.join(this.sinkDir, filename);
    const tmpPath = `${targetPath}.tmp`;
    const payload = {
      messageId: result.messageId,
      provider: result.provider,
      status: result.status,
      to: message.to,
      from: this.fromAddress,
      subject: message.subject,
      text: message.text,
      html: message.html,
      templateName: message.templateName ?? null,
      headers: {
        to: message.to,
        from: this.fromAddress,
        subject: message.subject,
      },
      sentAt: new Date().toISOString(),
    };
    await writeFile(tmpPath, JSON.stringify(payload, null, 2), "utf8");
    await rename(tmpPath, targetPath);
    return result;
  }
}

export function buildEmailAdapter(
  env: AppEnv,
  db: XjobsDatabase,
  options?: { emailAdapter?: EmailTransportAdapter; emailSinkDir?: string },
): EmailTransportAdapter {
  if (options?.emailAdapter) {
    if (options.emailSinkDir && env.NODE_ENV !== "production" && env.EMAIL_PROVIDER === "sandbox") {
      return new SinkEmailAdapter(options.emailAdapter, options.emailSinkDir, env.SMTP_FROM);
    }
    return options.emailAdapter;
  }

  const baseAdapter = createEmailAdapter(env, db);
  const sinkDir =
    options?.emailSinkDir?.trim() ||
    (env.NODE_ENV !== "production" && env.EMAIL_PROVIDER === "sandbox"
      ? process.env.XJOBS_EMAIL_SINK_DIR?.trim()
      : undefined);

  if (sinkDir && env.NODE_ENV !== "production" && env.EMAIL_PROVIDER === "sandbox") {
    return new SinkEmailAdapter(baseAdapter, sinkDir, env.SMTP_FROM);
  }
  return baseAdapter;
}

export async function safeSendEmail(
  adapter: EmailTransportAdapter,
  message: EmailMessage,
): Promise<void> {
  try {
    await adapter.send(message);
  } catch {
    // Non-fatal in request flow; SMTP failures are captured in email_outbox
  }
}

export interface SimTxState {
  reference: string;
  amountMinor: number;
  refundedMinor: number;
  currency: string;
  email: string;
  providerReference: string;
  status: "pending" | "succeeded" | "failed";
  paidAt?: Date;
}

function getMinorFactor(currency: string): number {
  const upper = currency.trim().toUpperCase();
  const meta = CURRENCY_META[upper as Currency];
  if (meta) {
    return meta.minorUnitFactor;
  }
  try {
    const decimals = new Intl.NumberFormat("en", {
      style: "currency",
      currency: upper,
    }).resolvedOptions().maximumFractionDigits;
    if (typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 4) {
      return 10 ** decimals;
    }
  } catch {
    // Unknown currency falls back to 2 decimals
  }
  return 100;
}

function findSimTx(store: Map<string, SimTxState>, key: string): SimTxState | undefined {
  const trimmed = key.trim();
  if (!trimmed) return undefined;
  const direct = store.get(trimmed);
  if (direct) return direct;
  for (const item of store.values()) {
    if (item.reference === trimmed || item.providerReference === trimmed) {
      return item;
    }
  }
  return undefined;
}

export function createPaystackSimFetch(store: Map<string, SimTxState>): FetchLike {
  return async (url, init) => {
    const u = new URL(url);
    const bodyText = typeof init?.body === "string" ? init.body : "{}";
    const body = JSON.parse(bodyText) as Record<string, unknown>;

    if (u.pathname.endsWith("/transaction/initialize")) {
      const ref = String(body.reference ?? "");
      const amount = Number(body.amount ?? 0);
      const currency = String(body.currency ?? BRAND_CONFIG.defaultCurrency).toUpperCase();
      const email = String(body.email ?? BRAND_CONFIG.supportEmail);
      const existing = store.get(ref);
      store.set(ref, {
        reference: ref,
        amountMinor: Math.round(amount),
        refundedMinor: existing?.refundedMinor ?? 0,
        currency,
        email,
        providerReference: existing?.providerReference ?? `psk_sim_${ref}`,
        status: existing?.status ?? "pending",
        paidAt: existing?.paidAt,
      });
      return new Response(
        JSON.stringify({
          status: true,
          message: "Authorization URL created",
          data: {
            authorization_url: `${BRAND_CONFIG.domains.api}/sandbox/paystack/${encodeURIComponent(ref)}`,
            access_code: `psk_acc_${ref}`,
            reference: ref,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (u.pathname.includes("/transaction/verify/")) {
      const ref = decodeURIComponent(u.pathname.split("/transaction/verify/")[1] ?? "");
      const rec = store.get(ref);
      const pskStatus =
        rec?.status === "succeeded" ? "success" : rec?.status === "failed" ? "failed" : "pending";
      return new Response(
        JSON.stringify({
          status: true,
          message: "Verification retrieved",
          data: {
            id: rec?.providerReference ?? `psk_sim_${ref}`,
            reference: ref,
            status: pskStatus,
            amount: rec?.amountMinor ?? 0,
            currency: rec?.currency ?? BRAND_CONFIG.defaultCurrency,
            paid_at: rec?.paidAt?.toISOString() ?? null,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (u.pathname.endsWith("/refund")) {
      const txKey = String(body.transaction ?? "");
      const rec = findSimTx(store, txKey);
      if (!rec) {
        return new Response(
          JSON.stringify({ status: false, message: "Transaction not found" }),
          { status: 404, headers: { "content-type": "application/json" } },
        );
      }
      if (rec.status !== "succeeded") {
        return new Response(
          JSON.stringify({ status: false, message: "Transaction is not settled for refund" }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      const requestedMinor = Math.round(Number(body.amount ?? 0));
      if (
        !Number.isFinite(requestedMinor) ||
        requestedMinor <= 0 ||
        rec.refundedMinor + requestedMinor > rec.amountMinor
      ) {
        return new Response(
          JSON.stringify({ status: false, message: "Refund amount exceeds refundable balance" }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      rec.refundedMinor += requestedMinor;
      return new Response(
        JSON.stringify({
          status: true,
          message: "Refund queued",
          data: {
            id: `psk_ref_${randomUUID().slice(0, 8)}`,
            status: "processed",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ status: false, message: "Not found" }), { status: 404 });
  };
}

export function createFlutterwaveSimFetch(store: Map<string, SimTxState>): FetchLike {
  return async (url, init) => {
    const u = new URL(url);
    const bodyText = typeof init?.body === "string" ? init.body : "{}";
    const body = JSON.parse(bodyText) as Record<string, unknown>;

    if (u.pathname.endsWith("/payments")) {
      const ref = String(body.tx_ref ?? "");
      const amountMajor = Number(body.amount ?? 0);
      const currency = String(body.currency ?? BRAND_CONFIG.defaultCurrency).toUpperCase();
      const factor = getMinorFactor(currency);
      const customer = (body.customer as Record<string, unknown> | undefined) ?? {};
      const email = String(customer.email ?? BRAND_CONFIG.supportEmail);
      const existing = store.get(ref);
      store.set(ref, {
        reference: ref,
        amountMinor: Math.round(amountMajor * factor),
        refundedMinor: existing?.refundedMinor ?? 0,
        currency,
        email,
        providerReference: existing?.providerReference ?? `flw_sim_${ref}`,
        status: existing?.status ?? "pending",
        paidAt: existing?.paidAt,
      });
      return new Response(
        JSON.stringify({
          status: "success",
          message: "Hosted Link",
          data: {
            link: `${BRAND_CONFIG.domains.api}/sandbox/flutterwave/${encodeURIComponent(ref)}`,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (u.pathname.includes("/transactions/verify_by_reference")) {
      const ref = u.searchParams.get("tx_ref") ?? "";
      const rec = store.get(ref);
      const currency = rec?.currency ?? BRAND_CONFIG.defaultCurrency;
      const factor = getMinorFactor(currency);
      const flwStatus =
        rec?.status === "succeeded"
          ? "successful"
          : rec?.status === "failed"
            ? "failed"
            : "pending";
      return new Response(
        JSON.stringify({
          status: "success",
          message: "Transaction fetched successfully",
          data: {
            id: rec?.providerReference ?? `flw_sim_${ref}`,
            tx_ref: ref,
            status: flwStatus,
            amount: (rec?.amountMinor ?? 0) / factor,
            currency,
            created_at: (rec?.paidAt ?? new Date()).toISOString(),
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    if (u.pathname.endsWith("/refund") || u.pathname.includes("/refunds")) {
      const match = /\/transactions\/([^/]+)\/refund$/.exec(u.pathname);
      const txKey = match?.[1]
        ? decodeURIComponent(match[1])
        : String(body.id ?? body.tx_ref ?? body.reference ?? "");
      const rec = findSimTx(store, txKey);
      if (!rec) {
        return new Response(
          JSON.stringify({ status: "error", message: "Transaction not found" }),
          { status: 404, headers: { "content-type": "application/json" } },
        );
      }
      if (rec.status !== "succeeded") {
        return new Response(
          JSON.stringify({ status: "error", message: "Transaction is not settled for refund" }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      const factor = getMinorFactor(rec.currency);
      const requestedMinor = Math.round(Number(body.amount ?? 0) * factor);
      if (
        !Number.isFinite(requestedMinor) ||
        requestedMinor <= 0 ||
        rec.refundedMinor + requestedMinor > rec.amountMinor
      ) {
        return new Response(
          JSON.stringify({ status: "error", message: "Refund amount exceeds refundable balance" }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      rec.refundedMinor += requestedMinor;
      return new Response(
        JSON.stringify({
          status: "success",
          message: "Refund initiated",
          data: {
            id: `flw_ref_${randomUUID().slice(0, 8)}`,
            status: "completed",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ status: "error", message: "Not found" }), { status: 404 });
  };
}

class TimestampAwarePaystackAdapter extends PaystackAdapter {
  private readonly webhookSecretLocal: string;
  private readonly onVerifiedSuccess?: (event: ParsedWebhookEvent) => void;

  constructor(
    options: ConstructorParameters<typeof PaystackAdapter>[0] & {
      onVerifiedSuccess?: (event: ParsedWebhookEvent) => void;
    },
  ) {
    super(options);
    this.webhookSecretLocal = options.webhookSecret?.trim() || options.secretKey.trim();
    this.onVerifiedSuccess = options.onVerifiedSuccess;
  }

  override verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    let valid = super.verifyWebhookSignature(rawBody, headers);
    if (!valid && Buffer.isBuffer(rawBody) && rawBody.length > 0 && this.webhookSecretLocal) {
      const tsHeader = getHeaderCaseInsensitive(headers, "paystack-signature");
      if (tsHeader) {
        const match = /^t=(\d+),v1=([0-9a-fA-F]+)$/.exec(tsHeader.trim());
        if (match && match[1] && match[2]) {
          const signedPayload = Buffer.concat([Buffer.from(`${match[1]}.`, "utf8"), rawBody]);
          const expected = computeHmacSha512Hex(signedPayload, this.webhookSecretLocal);
          valid = timingSafeEqualHex(match[2], expected);
        }
      }
    }

    if (valid && this.onVerifiedSuccess) {
      try {
        const parsed = this.parseWebhookEvent(rawBody);
        if (parsed.status === "succeeded" && parsed.reference) {
          this.onVerifiedSuccess(parsed);
        }
      } catch {
        // Ignore parse error here; PaymentService.parseWebhookEvent will raise validation error
      }
    }
    return valid;
  }
}

function wrapLocalWebhookAuthorization(
  adapter: PaymentGatewayAdapter,
  authorizeSuccess: (event: ParsedWebhookEvent) => void,
): PaymentGatewayAdapter {
  return {
    provider: adapter.provider,
    initializeCheckout: (input) => adapter.initializeCheckout(input),
    verifyTransaction: (reference) => adapter.verifyTransaction(reference),
    parseWebhookEvent: (rawBody) => adapter.parseWebhookEvent(rawBody),
    refundTransaction: (input) => adapter.refundTransaction(input),
    verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
      const valid = adapter.verifyWebhookSignature(rawBody, headers);
      if (valid) {
        try {
          const parsed = adapter.parseWebhookEvent(rawBody);
          if (parsed.status === "succeeded" && parsed.reference) {
            authorizeSuccess(parsed);
          }
        } catch {
          // Let PaymentService handle malformed payload
        }
      }
      return valid;
    },
  };
}

export function buildPaymentService(
  db: XjobsDatabase,
  env: AppEnv,
  options?: {
    paymentAdapter?: PaymentGatewayAdapter | Partial<Record<PaymentProvider, PaymentGatewayAdapter>>;
  },
): PaymentService {
  if (options?.paymentAdapter) {
    return new PaymentService({
      db,
      adapters: options.paymentAdapter,
      defaultProvider: env.PAYMENT_PROVIDER,
    });
  }

  const sandboxSecret =
    env.SANDBOX_WEBHOOK_SECRET ||
    process.env.XJOBS_SANDBOX_WEBHOOK_SECRET ||
    "test_sandbox_webhook_secret";
  const paystackSecret = env.PAYSTACK_SECRET_KEY || "sk_test_local_sim_only";
  const paystackWebhookSecret =
    env.PAYSTACK_WEBHOOK_SECRET ||
    process.env.XJOBS_PAYSTACK_WEBHOOK_SECRET ||
    process.env.XJOBS_PAYSTACK_SECRET ||
    "test_paystack_webhook_secret";
  const flwSecret = env.FLUTTERWAVE_SECRET_KEY || "flw_test_local_sim_only";
  const flwWebhookHash =
    env.FLUTTERWAVE_WEBHOOK_HASH ||
    process.env.XJOBS_FLW_VERIF_HASH ||
    process.env.XJOBS_FLUTTERWAVE_SECRET_HASH ||
    "test_flutterwave_verif_hash";

  if (env.NODE_ENV === "production" || env.NODE_ENV === "staging") {
    const activeAdapter = createPaymentAdapter(env);
    return new PaymentService({
      db,
      adapters:
        activeAdapter.provider === "paystack"
          ? new TimestampAwarePaystackAdapter({
              secretKey: env.PAYSTACK_SECRET_KEY!,
              webhookSecret:
                env.PAYSTACK_WEBHOOK_SECRET ||
                process.env.XJOBS_PAYSTACK_WEBHOOK_SECRET ||
                process.env.XJOBS_PAYSTACK_SECRET ||
                undefined,
            })
          : activeAdapter,
      defaultProvider: env.PAYMENT_PROVIDER,
    });
  }

  const simStore = new Map<string, SimTxState>();
  const sandboxBase = new SandboxPaymentAdapter({
    webhookSecret: sandboxSecret,
    defaultVerifyStatus: "pending",
  });
  const sandboxAdapter = wrapLocalWebhookAuthorization(sandboxBase, (parsed) => {
    sandboxBase.setTransactionStatus(parsed.reference, "succeeded", {
      amountKobo: parsed.amountKobo,
      currency: parsed.currency,
    });
  });

  const paystackAdapter = new TimestampAwarePaystackAdapter({
    secretKey: paystackSecret,
    webhookSecret: paystackWebhookSecret,
    fetchImpl: createPaystackSimFetch(simStore),
    onVerifiedSuccess: (parsed) => {
      const existing = simStore.get(parsed.reference);
      simStore.set(parsed.reference, {
        reference: parsed.reference,
        amountMinor: parsed.amountKobo ?? existing?.amountMinor ?? 0,
        refundedMinor: existing?.refundedMinor ?? 0,
        currency: parsed.currency ?? existing?.currency ?? BRAND_CONFIG.defaultCurrency,
        email: existing?.email ?? BRAND_CONFIG.supportEmail,
        providerReference: existing?.providerReference ?? `psk_sim_${parsed.reference}`,
        status: "succeeded",
        paidAt: new Date(),
      });
    },
  });

  const flwBase = new FlutterwaveAdapter({
    secretKey: flwSecret,
    webhookHash: flwWebhookHash,
    fetchImpl: createFlutterwaveSimFetch(simStore),
  });
  const flutterwaveAdapter = wrapLocalWebhookAuthorization(flwBase, (parsed) => {
    const existing = simStore.get(parsed.reference);
    simStore.set(parsed.reference, {
      reference: parsed.reference,
      amountMinor: parsed.amountKobo ?? existing?.amountMinor ?? 0,
      refundedMinor: existing?.refundedMinor ?? 0,
      currency: parsed.currency ?? existing?.currency ?? BRAND_CONFIG.defaultCurrency,
      email: existing?.email ?? BRAND_CONFIG.supportEmail,
      providerReference: existing?.providerReference ?? `flw_sim_${parsed.reference}`,
      status: "succeeded",
      paidAt: new Date(),
    });
  });

  return new PaymentService({
    db,
    adapters: {
      sandbox: sandboxAdapter,
      paystack: paystackAdapter,
      flutterwave: flutterwaveAdapter,
    },
    defaultProvider: env.PAYMENT_PROVIDER,
  });
}
