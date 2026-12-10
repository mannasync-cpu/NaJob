import { BRAND_CONFIG } from "@xjobs/config";
import {
  computeHmacSha512Hex,
  getHeaderCaseInsensitive,
  timingSafeEqualHex,
  type WebhookHeaders,
} from "../crypto.js";
import { PaymentConfigError, PaymentGatewayError, PaymentValidationError } from "../errors.js";
import type {
  FetchLike,
  InitializeCheckoutInput,
  InitializeCheckoutResult,
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  RefundTransactionInput,
  RefundTransactionResult,
  VerifyTransactionResult,
} from "../types.js";

export interface PaystackAdapterOptions {
  secretKey: string;
  webhookSecret?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractNonEmptyId(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

export class PaystackAdapter implements PaymentGatewayAdapter {
  readonly provider = "paystack" as const;

  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: PaystackAdapterOptions) {
    const trimmedSecret = options.secretKey?.trim();
    if (!trimmedSecret) {
      throw new PaymentConfigError("Paystack secretKey is required");
    }

    this.secretKey = trimmedSecret;
    this.webhookSecret = options.webhookSecret?.trim() || trimmedSecret;
    this.baseUrl = (options.baseUrl ?? "https://api.paystack.co").replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  private async requestJson(
    path: string,
    init: { method: "GET" | "POST"; body?: Record<string, unknown> },
  ): Promise<Record<string, unknown>> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new PaymentGatewayError(`Paystack returned non-JSON response (HTTP ${response.status})`);
    }

    if (!isPlainRecord(json)) {
      throw new PaymentGatewayError("Paystack returned malformed response payload");
    }

    if (!response.ok || json.status !== true) {
      const message =
        typeof json.message === "string"
          ? json.message
          : `Paystack request failed (HTTP ${response.status})`;
      throw new PaymentGatewayError(message);
    }

    return json;
  }

  async initializeCheckout(input: InitializeCheckoutInput): Promise<InitializeCheckoutResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("amountKobo must be a positive integer");
    }

    const payload: Record<string, unknown> = {
      email: input.email,
      amount: input.amountKobo,
      currency: input.currency.toUpperCase(),
      reference: input.reference,
    };
    if (input.callbackUrl) {
      payload.callback_url = input.callbackUrl;
    }
    if (input.metadata) {
      payload.metadata = input.metadata;
    }

    const body = await this.requestJson("/transaction/initialize", {
      method: "POST",
      body: payload,
    });

    const data = isPlainRecord(body.data) ? body.data : null;
    if (!data || typeof data.authorization_url !== "string") {
      throw new PaymentGatewayError("Paystack initialize response missing authorization_url");
    }

    return {
      reference: typeof data.reference === "string" ? data.reference : input.reference,
      authorizationUrl: data.authorization_url,
      provider: this.provider,
      accessCode: typeof data.access_code === "string" ? data.access_code : undefined,
    };
  }

  async verifyTransaction(reference: string): Promise<VerifyTransactionResult> {
    const body = await this.requestJson(
      `/transaction/verify/${encodeURIComponent(reference)}`,
      { method: "GET" },
    );

    const data = isPlainRecord(body.data) ? body.data : null;
    if (!data) {
      throw new PaymentGatewayError("Paystack verify response missing data object");
    }

    const rawStatus = typeof data.status === "string" ? data.status.toLowerCase() : "";
    let status: VerifyTransactionResult["status"] = "pending";
    if (rawStatus === "success") {
      status = "succeeded";
    } else if (rawStatus === "failed" || rawStatus === "reversed") {
      status = "failed";
    }

    const paidAt =
      typeof data.paid_at === "string" && !Number.isNaN(Date.parse(data.paid_at))
        ? new Date(data.paid_at)
        : undefined;

    return {
      reference: typeof data.reference === "string" ? data.reference : reference,
      status,
      amountKobo: Math.round(Number(data.amount ?? 0)),
      currency:
        typeof data.currency === "string"
          ? data.currency.toUpperCase()
          : BRAND_CONFIG.defaultCurrency,
      providerReference: data.id !== undefined ? String(data.id) : reference,
      paidAt,
      raw: body,
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || !this.webhookSecret) {
      return false;
    }

    const signature =
      getHeaderCaseInsensitive(headers, "x-paystack-signature") ??
      getHeaderCaseInsensitive(headers, "paystack-signature");

    if (!signature) {
      return false;
    }

    const expected = computeHmacSha512Hex(rawBody, this.webhookSecret);
    return timingSafeEqualHex(signature, expected);
  }

  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let parsedUnknown: unknown;
    try {
      parsedUnknown = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new PaymentValidationError("Invalid JSON payload in Paystack webhook");
    }

    if (!isPlainRecord(parsedUnknown)) {
      throw new PaymentValidationError("Paystack webhook payload must be a JSON object");
    }

    const eventType = typeof parsedUnknown.event === "string" ? parsedUnknown.event.trim() : "";
    const data = isPlainRecord(parsedUnknown.data) ? parsedUnknown.data : {};

    const reference =
      typeof data.transaction_reference === "string" && data.transaction_reference.trim().length > 0
        ? data.transaction_reference.trim()
        : typeof data.reference === "string"
          ? data.reference.trim()
          : "";

    let status: ParsedWebhookEvent["status"] = "other";
    if (eventType === "charge.success") {
      const dataStatus = typeof data.status === "string" ? data.status.toLowerCase() : "success";
      status = dataStatus === "success" ? "succeeded" : "other";
    } else if (eventType === "charge.failed") {
      status = "failed";
    } else if (eventType === "refund.processed") {
      status = "refunded";
    }

    const topLevelId = extractNonEmptyId(parsedUnknown.id);
    const dataId = extractNonEmptyId(data.id);
    const nonEmptyRef = extractNonEmptyId(reference);

    let eventId: string;
    if (topLevelId !== null) {
      eventId = topLevelId;
    } else if (eventType.length > 0 && dataId !== null) {
      eventId = `${eventType}:${dataId}`;
    } else if (eventType.length > 0 && nonEmptyRef !== null) {
      eventId = `${eventType}:${nonEmptyRef}`;
    } else {
      throw new PaymentValidationError("Paystack webhook payload is missing event identifier");
    }

    return {
      eventId,
      eventType,
      reference,
      status,
      amountKobo: typeof data.amount === "number" ? Math.round(data.amount) : undefined,
      currency:
        typeof data.currency === "string" && data.currency.trim().length > 0
          ? data.currency.trim().toUpperCase()
          : undefined,
      raw: parsedUnknown,
    };
  }

  async refundTransaction(input: RefundTransactionInput): Promise<RefundTransactionResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("Refund amountKobo must be a positive integer");
    }

    const payload: Record<string, unknown> = {
      transaction: input.providerReference,
      amount: input.amountKobo,
    };
    if (input.reason) {
      payload.merchant_note = input.reason;
      payload.customer_note = input.reason;
    }

    const body = await this.requestJson("/refund", {
      method: "POST",
      body: payload,
    });

    const data = isPlainRecord(body.data) ? body.data : {};
    const rawStatus = typeof data.status === "string" ? data.status.toLowerCase() : "";

    let status: RefundTransactionResult["status"] = "pending";
    if (rawStatus === "processed" || rawStatus === "success" || rawStatus === "succeeded") {
      status = "succeeded";
    } else if (rawStatus === "failed") {
      status = "failed";
    }

    const refundId = extractNonEmptyId(data.id);
    const refundFallbackRef = extractNonEmptyId(data.reference);
    const refundReference =
      refundId ?? refundFallbackRef ?? `psk_ref_${input.providerReference}`;

    return {
      refundReference,
      status,
      raw: body,
    };
  }
}
