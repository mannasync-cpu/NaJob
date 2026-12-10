import type { AppEnv } from "@xjobs/config";
import type { PaymentProvider } from "@xjobs/contracts";
import type { WebhookHeaders } from "./crypto.js";

export type { PaymentProvider };

export type FetchLike = typeof fetch;

export interface InitializeCheckoutInput {
  reference: string;
  amountKobo: number;
  currency: string;
  email: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface InitializeCheckoutResult {
  reference: string;
  authorizationUrl: string;
  provider: PaymentProvider;
  accessCode?: string;
}

export interface VerifyTransactionResult {
  reference: string;
  status: "succeeded" | "failed" | "pending";
  amountKobo: number;
  currency: string;
  providerReference: string;
  paidAt?: Date;
  raw?: Record<string, unknown>;
}

export interface ParsedWebhookEvent {
  eventId: string;
  eventType: string;
  reference: string;
  status: "succeeded" | "failed" | "refunded" | "other";
  amountKobo?: number;
  currency?: string;
  raw: Record<string, unknown>;
}

export interface RefundTransactionInput {
  providerReference: string;
  amountKobo: number;
  currency?: string;
  reason?: string;
}

export interface RefundTransactionResult {
  refundReference: string;
  status: "succeeded" | "pending" | "failed";
  raw?: Record<string, unknown>;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentProvider;
  initializeCheckout(input: InitializeCheckoutInput): Promise<InitializeCheckoutResult>;
  verifyTransaction(reference: string): Promise<VerifyTransactionResult>;
  verifyWebhookSignature(rawBody: Buffer, headers: WebhookHeaders): boolean;
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent;
  refundTransaction(input: RefundTransactionInput): Promise<RefundTransactionResult>;
}

export type PaymentAdapterConfig = Partial<
  Pick<
    AppEnv,
    | "NODE_ENV"
    | "PAYMENT_PROVIDER"
    | "PAYSTACK_SECRET_KEY"
    | "PAYSTACK_WEBHOOK_SECRET"
    | "FLUTTERWAVE_SECRET_KEY"
    | "FLUTTERWAVE_WEBHOOK_HASH"
    | "SANDBOX_WEBHOOK_SECRET"
  >
>;
