import { BRAND_CONFIG, CURRENCY_META, type Currency } from "@xjobs/config";
import {
  getHeaderCaseInsensitive,
  timingSafeEqualUtf8,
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

export interface FlutterwaveAdapterOptions {
  secretKey: string;
  webhookHash?: string;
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

function getMinorUnitFactor(currency: string): number {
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
    // Unknown currency code falls back to 2 decimals
  }
  return 100;
}

function toMajorAmount(amountMinor: number, currency: string): number {
  const factor = getMinorUnitFactor(currency);
  const decimals = Math.max(0, Math.round(Math.log10(factor)));
  return Number((amountMinor / factor).toFixed(decimals));
}

function toMinorAmount(amountMajor: number, currency: string): number {
  const factor = getMinorUnitFactor(currency);
  return Math.round(amountMajor * factor);
}

export class FlutterwaveAdapter implements PaymentGatewayAdapter {
  readonly provider = "flutterwave" as const;

  private readonly secretKey: string;
  private readonly webhookHash: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: FlutterwaveAdapterOptions) {
    const trimmedSecret = options.secretKey?.trim();
    if (!trimmedSecret) {
      throw new PaymentConfigError("Flutterwave secretKey is required");
    }

    this.secretKey = trimmedSecret;
    this.webhookHash = options.webhookHash?.trim() ?? "";
    this.baseUrl = (options.baseUrl ?? "https://api.flutterwave.com/v3").replace(/\/+$/, "");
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
      throw new PaymentGatewayError(
        `Flutterwave returned non-JSON response (HTTP ${response.status})`,
      );
    }

    if (!isPlainRecord(json)) {
      throw new PaymentGatewayError("Flutterwave returned malformed response payload");
    }

    if (!response.ok || json.status !== "success") {
      const message =
        typeof json.message === "string"
          ? json.message
          : `Flutterwave request failed (HTTP ${response.status})`;
      throw new PaymentGatewayError(message);
    }

    return json;
  }

  async initializeCheckout(input: InitializeCheckoutInput): Promise<InitializeCheckoutResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("amountKobo must be a positive integer");
    }

    const currency = input.currency.toUpperCase();
    const payload: Record<string, unknown> = {
      tx_ref: input.reference,
      amount: toMajorAmount(input.amountKobo, currency),
      currency,
      customer: { email: input.email },
      customizations: {
        title: BRAND_CONFIG.productName,
      },
    };
    if (input.callbackUrl) {
      payload.redirect_url = input.callbackUrl;
    }
    if (input.metadata) {
      payload.meta = input.metadata;
    }

    const body = await this.requestJson("/payments", {
      method: "POST",
      body: payload,
    });

    const data = isPlainRecord(body.data) ? body.data : null;
    if (!data || typeof data.link !== "string") {
      throw new PaymentGatewayError("Flutterwave initialize response missing checkout link");
    }

    return {
      reference: input.reference,
      authorizationUrl: data.link,
      provider: this.provider,
    };
  }

  async verifyTransaction(reference: string): Promise<VerifyTransactionResult> {
    const body = await this.requestJson(
      `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
      { method: "GET" },
    );

    const data = isPlainRecord(body.data) ? body.data : null;
    if (!data) {
      throw new PaymentGatewayError("Flutterwave verify response missing data object");
    }

    const rawStatus = typeof data.status === "string" ? data.status.toLowerCase() : "";
    let status: VerifyTransactionResult["status"] = "pending";
    if (rawStatus === "successful") {
      status = "succeeded";
    } else if (rawStatus === "failed") {
      status = "failed";
    }

    const currency =
      typeof data.currency === "string"
        ? data.currency.toUpperCase()
        : BRAND_CONFIG.defaultCurrency;

    const paidAt =
      typeof data.created_at === "string" && !Number.isNaN(Date.parse(data.created_at))
        ? new Date(data.created_at)
        : undefined;

    return {
      reference: typeof data.tx_ref === "string" ? data.tx_ref : reference,
      status,
      amountKobo: toMinorAmount(Number(data.amount ?? 0), currency),
      currency,
      providerReference: data.id !== undefined ? String(data.id) : reference,
      paidAt,
      raw: body,
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || !this.webhookHash) {
      return false;
    }

    const verifHash = getHeaderCaseInsensitive(headers, "verif-hash");
    if (!verifHash) {
      return false;
    }

    return timingSafeEqualUtf8(verifHash, this.webhookHash);
  }

  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let parsedUnknown: unknown;
    try {
      parsedUnknown = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new PaymentValidationError("Invalid JSON payload in Flutterwave webhook");
    }

    if (!isPlainRecord(parsedUnknown)) {
      throw new PaymentValidationError("Flutterwave webhook payload must be a JSON object");
    }

    const eventType = typeof parsedUnknown.event === "string" ? parsedUnknown.event.trim() : "";
    const data = isPlainRecord(parsedUnknown.data) ? parsedUnknown.data : {};

    const reference =
      typeof data.tx_ref === "string" && data.tx_ref.trim().length > 0
        ? data.tx_ref.trim()
        : typeof data.reference === "string"
          ? data.reference.trim()
          : "";

    const currency =
      typeof data.currency === "string" && data.currency.trim().length > 0
        ? data.currency.trim().toUpperCase()
        : BRAND_CONFIG.defaultCurrency;

    const dataStatus = typeof data.status === "string" ? data.status.toLowerCase() : "";
    let status: ParsedWebhookEvent["status"] = "other";
    if (eventType === "charge.completed") {
      if (dataStatus === "successful") {
        status = "succeeded";
      } else if (dataStatus === "failed") {
        status = "failed";
      }
    } else if (eventType === "refund.completed") {
      if (dataStatus === "completed" || dataStatus === "successful" || dataStatus === "") {
        status = "refunded";
      }
    }

    const rawAmount =
      typeof data.amount_refunded === "number"
        ? data.amount_refunded
        : typeof data.amount === "number"
          ? data.amount
          : undefined;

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
      throw new PaymentValidationError("Flutterwave webhook payload is missing event identifier");
    }

    return {
      eventId,
      eventType,
      reference,
      status,
      amountKobo: rawAmount !== undefined ? toMinorAmount(rawAmount, currency) : undefined,
      currency,
      raw: parsedUnknown,
    };
  }

  async refundTransaction(input: RefundTransactionInput): Promise<RefundTransactionResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("Refund amountKobo must be a positive integer");
    }

    const currency = input.currency?.trim() || BRAND_CONFIG.defaultCurrency;
    const payload: Record<string, unknown> = {
      amount: toMajorAmount(input.amountKobo, currency),
    };
    if (input.reason) {
      payload.comments = input.reason;
    }

    const body = await this.requestJson(
      `/transactions/${encodeURIComponent(input.providerReference)}/refund`,
      {
        method: "POST",
        body: payload,
      },
    );

    const data = isPlainRecord(body.data) ? body.data : {};
    const rawStatus = typeof data.status === "string" ? data.status.toLowerCase() : "";

    let status: RefundTransactionResult["status"] = "pending";
    if (rawStatus === "completed" || rawStatus === "successful" || rawStatus === "succeeded") {
      status = "succeeded";
    } else if (rawStatus === "failed") {
      status = "failed";
    }

    const refundReference =
      typeof data.flw_ref === "string"
        ? data.flw_ref
        : data.id !== undefined
          ? String(data.id)
          : `flw_ref_${input.providerReference}`;

    return {
      refundReference,
      status,
      raw: body,
    };
  }
}
