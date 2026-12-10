import { randomBytes } from "node:crypto";
import { BRAND_CONFIG } from "@xjobs/config";
import {
  computeHmacSha512Hex,
  getHeaderCaseInsensitive,
  timingSafeEqualHex,
  type WebhookHeaders,
} from "../crypto.js";
import { PaymentValidationError } from "../errors.js";
import type {
  InitializeCheckoutInput,
  InitializeCheckoutResult,
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  RefundTransactionInput,
  RefundTransactionResult,
  VerifyTransactionResult,
} from "../types.js";

export type SandboxVerifyStatus = "succeeded" | "failed" | "pending";
export type SandboxRefundStatus = "succeeded" | "pending" | "failed";

export interface SandboxTransactionRecord {
  reference: string;
  amountKobo: number;
  currency: string;
  email: string;
  providerReference: string;
  status: SandboxVerifyStatus;
  paidAt?: Date;
}

export interface SandboxPaymentAdapterOptions {
  webhookSecret?: string;
  checkoutBaseUrl?: string;
  defaultVerifyStatus?: SandboxVerifyStatus;
}

const DEFAULT_SANDBOX_WEBHOOK_SECRET = "sandbox-webhook-dev-secret";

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

export class SandboxPaymentAdapter implements PaymentGatewayAdapter {
  readonly provider = "sandbox" as const;

  private readonly webhookSecret: string;
  private readonly checkoutBaseUrl: string;
  private readonly defaultVerifyStatus: SandboxVerifyStatus;
  private readonly transactions = new Map<string, SandboxTransactionRecord>();
  private readonly refundStatusOverrides = new Map<string, SandboxRefundStatus>();

  constructor(options: SandboxPaymentAdapterOptions = {}) {
    this.webhookSecret = options.webhookSecret?.trim() || DEFAULT_SANDBOX_WEBHOOK_SECRET;
    this.checkoutBaseUrl = (
      options.checkoutBaseUrl ?? `${BRAND_CONFIG.domains.api}/sandbox/checkout`
    ).replace(/\/+$/, "");
    this.defaultVerifyStatus = options.defaultVerifyStatus ?? "succeeded";
  }

  setTransactionStatus(
    reference: string,
    status: SandboxVerifyStatus,
    overrides?: { amountKobo?: number; currency?: string; providerReference?: string },
  ): void {
    const existing = this.transactions.get(reference);
    this.transactions.set(reference, {
      reference,
      amountKobo: overrides?.amountKobo ?? existing?.amountKobo ?? 0,
      currency: (overrides?.currency ?? existing?.currency ?? BRAND_CONFIG.defaultCurrency).toUpperCase(),
      email: existing?.email ?? BRAND_CONFIG.supportEmail,
      providerReference:
        overrides?.providerReference ?? existing?.providerReference ?? `sbx_tx_${reference}`,
      status,
      paidAt: status === "succeeded" ? (existing?.paidAt ?? new Date()) : undefined,
    });
  }

  setRefundStatus(providerReference: string, status: SandboxRefundStatus): void {
    this.refundStatusOverrides.set(providerReference, status);
  }

  signWebhookPayload(rawBody: Buffer | string): string {
    return computeHmacSha512Hex(rawBody, this.webhookSecret);
  }

  async initializeCheckout(input: InitializeCheckoutInput): Promise<InitializeCheckoutResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("amountKobo must be a positive integer");
    }

    const providerReference = `sbx_tx_${input.reference}`;
    const existing = this.transactions.get(input.reference);
    const status = existing?.status ?? this.defaultVerifyStatus;

    this.transactions.set(input.reference, {
      reference: input.reference,
      amountKobo: input.amountKobo,
      currency: input.currency.toUpperCase(),
      email: input.email,
      providerReference,
      status,
      paidAt: status === "succeeded" ? new Date() : undefined,
    });

    const query = new URLSearchParams({
      reference: input.reference,
      amount: String(input.amountKobo),
      currency: input.currency.toUpperCase(),
    });
    if (input.callbackUrl) {
      query.set("callbackUrl", input.callbackUrl);
    }

    return {
      reference: input.reference,
      authorizationUrl: `${this.checkoutBaseUrl}?${query.toString()}`,
      provider: this.provider,
      accessCode: `sbx_acc_${input.reference}`,
    };
  }

  async verifyTransaction(reference: string): Promise<VerifyTransactionResult> {
    const record = this.transactions.get(reference);
    if (!record) {
      return {
        reference,
        status: "failed",
        amountKobo: 0,
        currency: BRAND_CONFIG.defaultCurrency,
        providerReference: `sbx_tx_${reference}`,
        raw: { gateway: "sandbox", found: false, reference },
      };
    }

    return {
      reference: record.reference,
      status: record.status,
      amountKobo: record.amountKobo,
      currency: record.currency,
      providerReference: record.providerReference,
      paidAt: record.status === "succeeded" ? (record.paidAt ?? new Date()) : undefined,
      raw: {
        gateway: "sandbox",
        found: true,
        reference: record.reference,
        status: record.status,
        amountKobo: record.amountKobo,
        currency: record.currency,
      },
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || !this.webhookSecret) {
      return false;
    }

    const signature =
      getHeaderCaseInsensitive(headers, "x-sandbox-signature") ??
      getHeaderCaseInsensitive(headers, "sandbox-signature");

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
      throw new PaymentValidationError("Invalid JSON payload in sandbox webhook");
    }

    if (!isPlainRecord(parsedUnknown)) {
      throw new PaymentValidationError("Sandbox webhook payload must be a JSON object");
    }

    const eventType =
      typeof parsedUnknown.event === "string"
        ? parsedUnknown.event.trim()
        : typeof parsedUnknown.eventType === "string"
          ? parsedUnknown.eventType.trim()
          : "";

    const data = isPlainRecord(parsedUnknown.data) ? parsedUnknown.data : {};
    const reference =
      typeof data.transaction_reference === "string" && data.transaction_reference.trim().length > 0
        ? data.transaction_reference.trim()
        : typeof data.reference === "string"
          ? data.reference.trim()
          : "";

    let status: ParsedWebhookEvent["status"] = "other";
    if (eventType === "charge.success" || eventType === "payment.succeeded") {
      status = "succeeded";
    } else if (eventType === "charge.failed" || eventType === "payment.failed") {
      status = "failed";
    } else if (eventType === "refund.processed" || eventType === "refund.completed") {
      status = "refunded";
    }

    const topLevelId =
      extractNonEmptyId(parsedUnknown.id) ?? extractNonEmptyId(parsedUnknown.eventId);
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
      throw new PaymentValidationError("Sandbox webhook payload is missing event identifier");
    }

    const rawAmount =
      typeof data.amountKobo === "number"
        ? data.amountKobo
        : typeof data.amountMinor === "number"
          ? data.amountMinor
          : typeof data.amount === "number"
            ? data.amount
            : undefined;

    return {
      eventId,
      eventType,
      reference,
      status,
      amountKobo: rawAmount !== undefined ? Math.round(rawAmount) : undefined,
      currency: typeof data.currency === "string" ? data.currency.toUpperCase() : undefined,
      raw: parsedUnknown,
    };
  }

  async refundTransaction(input: RefundTransactionInput): Promise<RefundTransactionResult> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0) {
      throw new PaymentValidationError("Refund amountKobo must be a positive integer");
    }

    const status = this.refundStatusOverrides.get(input.providerReference) ?? "succeeded";
    const refundReference = `sbx_ref_${randomBytes(6).toString("hex")}`;

    return {
      refundReference,
      status,
      raw: {
        gateway: "sandbox",
        providerReference: input.providerReference,
        amountKobo: input.amountKobo,
        reason: input.reason ?? null,
        status,
      },
    };
  }
}
