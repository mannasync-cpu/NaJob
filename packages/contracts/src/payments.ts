import { z } from "zod";
import { CurrencySchema, httpUrlSchema } from "./common.js";

export const PaymentProviderSchema = z.enum(["sandbox", "paystack", "flutterwave"]);
export type PaymentProvider = z.infer<typeof PaymentProviderSchema>;

export const PaymentEntityTypeSchema = z.enum([
  "CAREER_ORDER",
  "EMPLOYER_SUBSCRIPTION",
  "BULK_RECRUITMENT",
]);
export type PaymentEntityType = z.infer<typeof PaymentEntityTypeSchema>;

export const PaymentTransactionStatusSchema = z.enum([
  "INITIALIZED",
  "PAID",
  "FAILED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);
export type PaymentTransactionStatus = z.infer<typeof PaymentTransactionStatusSchema>;

export const PaymentCheckoutSchema = z.object({
  entityType: PaymentEntityTypeSchema,
  entityId: z.string().uuid(),
  provider: PaymentProviderSchema.optional(),
  currency: CurrencySchema.optional(),
  callbackUrl: httpUrlSchema.optional(),
});
export type PaymentCheckout = z.infer<typeof PaymentCheckoutSchema>;

export const PaymentCheckoutResponseSchema = z.object({
  reference: z.string(),
  authorizationUrl: z.string(),
  provider: PaymentProviderSchema,
  amountMinor: z.number().int().positive(),
  currency: CurrencySchema,
});
export type PaymentCheckoutResponse = z.infer<typeof PaymentCheckoutResponseSchema>;

export const PaymentTransactionDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  reference: z.string(),
  provider: PaymentProviderSchema,
  providerReference: z.string().nullable(),
  entityType: PaymentEntityTypeSchema,
  entityId: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  currency: CurrencySchema,
  status: PaymentTransactionStatusSchema,
  authorizationUrl: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PaymentTransactionDto = z.infer<typeof PaymentTransactionDtoSchema>;

export const InvoiceLineItemSchema = z.object({
  description: z.string(),
  quantity: z.number().int().positive(),
  unitPriceMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
});
export type InvoiceLineItem = z.infer<typeof InvoiceLineItemSchema>;

export const InvoiceDtoSchema = z.object({
  id: z.string().uuid(),
  transactionId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  invoiceNumber: z.string(),
  fiscalYear: z.number().int(),
  sequenceNumber: z.number().int().positive(),
  customerName: z.string(),
  customerEmail: z.string(),
  lineItems: z.array(InvoiceLineItemSchema),
  subtotalMinor: z.number().int().nonnegative(),
  taxMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  currency: CurrencySchema,
  status: z.enum(["ISSUED", "REFUNDED"]),
  isAnonymized: z.boolean(),
  anonymizedAt: z.string().nullable(),
  issuedAt: z.string(),
});
export type InvoiceDto = z.infer<typeof InvoiceDtoSchema>;

export const PaymentVerifyResponseSchema = z.object({
  status: PaymentTransactionStatusSchema,
  reference: z.string(),
  transaction: PaymentTransactionDtoSchema,
  invoice: InvoiceDtoSchema.nullable(),
});
export type PaymentVerifyResponse = z.infer<typeof PaymentVerifyResponseSchema>;

export const WebhookProviderParamSchema = z.object({
  provider: PaymentProviderSchema,
});

export const WebhookProcessResponseSchema = z.object({
  received: z.literal(true),
  duplicate: z.boolean(),
  eventId: z.string(),
});
export type WebhookProcessResponse = z.infer<typeof WebhookProcessResponseSchema>;

export const RefundLogDtoSchema = z.object({
  id: z.string().uuid(),
  transactionId: z.string().uuid(),
  processedByUserId: z.string().uuid().nullable(),
  processedByRole: z.string(),
  amountMinor: z.number().int().positive(),
  currency: CurrencySchema,
  reason: z.string(),
  status: z.enum(["RECORDED", "PROCESSED", "FAILED"]),
  providerRefundRef: z.string().nullable(),
  createdAt: z.string(),
});
export type RefundLogDto = z.infer<typeof RefundLogDtoSchema>;

export const EmployerBillingResponseSchema = z.object({
  subscriptionTier: z.string(),
  subscriptionStatus: z.string(),
  transactions: z.array(PaymentTransactionDtoSchema),
  invoices: z.array(InvoiceDtoSchema),
});
export type EmployerBillingResponse = z.infer<typeof EmployerBillingResponseSchema>;
