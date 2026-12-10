import { randomBytes } from "node:crypto";
import { BRAND_CONFIG, type Currency } from "@xjobs/config";
import {
  canMutateFinance,
  PaymentEntityTypeSchema,
  PaymentProviderSchema,
  RoleSchema,
  type CreateRefundResponse,
  type InvoiceDto,
  type InvoiceLineItem,
  type PaymentCheckoutResponse,
  type PaymentEntityType,
  type PaymentProvider,
  type PaymentTransactionDto,
  type PaymentTransactionStatus,
  type PaymentVerifyResponse,
  type RefundLogDto,
  type Role,
  type WebhookProcessResponse,
} from "@xjobs/contracts";
import {
  auditLogs,
  careerOrders,
  careerServices,
  employers,
  enquiriesBookings,
  invoices,
  paymentTransactions,
  paymentWebhookEvents,
  refundLogs,
  users,
  type XjobsDatabase,
} from "@xjobs/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { WebhookHeaders } from "../crypto.js";
import {
  PaymentConfigError,
  PaymentConflictError,
  PaymentError,
  PaymentForbiddenError,
  PaymentGatewayError,
  PaymentNotFoundError,
  PaymentValidationError,
  WebhookSignatureError,
} from "../errors.js";
import type {
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  RefundTransactionResult,
  VerifyTransactionResult,
} from "../types.js";

const MAX_PG_INT32 = 2_147_483_647;

type DbTransaction = Parameters<Parameters<XjobsDatabase["transaction"]>[0]>[0];
type PaymentTxRow = typeof paymentTransactions.$inferSelect;
type InvoiceRow = typeof invoices.$inferSelect;
type RefundLogRow = typeof refundLogs.$inferSelect;

export interface SubscriptionPlanPrice {
  amountMinor: number;
  currency: Currency;
  label: string;
}

export const DEFAULT_SUBSCRIPTION_PRICES_MINOR: Record<string, SubscriptionPlanPrice> = {
  SME_GROWTH: {
    amountMinor: 2_500_000,
    currency: BRAND_CONFIG.defaultCurrency,
    label: "SME Growth Monthly Subscription",
  },
  ENTERPRISE_PRO: {
    amountMinor: 15_000_000,
    currency: BRAND_CONFIG.defaultCurrency,
    label: "Enterprise Pro Monthly Subscription",
  },
};

export interface PaymentServiceOptions {
  db: XjobsDatabase;
  adapters: PaymentGatewayAdapter | Partial<Record<PaymentProvider, PaymentGatewayAdapter>>;
  defaultProvider?: PaymentProvider;
  subscriptionPricesMinor?: Record<string, SubscriptionPlanPrice>;
}

export interface InitiateCheckoutInput {
  userId?: string | null;
  entityType: PaymentEntityType;
  entityId: string;
  provider?: PaymentProvider;
  currency?: Currency;
  callbackUrl?: string;
  email?: string;
  subscriptionTier?: string;
  amountMinor?: number;
  description?: string;
}

export interface IssueRefundInput {
  paymentId: string;
  amountKobo: number;
  reason: string;
  actorUserId: string;
  actorRole?: Role;
}

interface StoredCheckoutMeta {
  subscriptionTier?: string;
  customerName?: string;
  customerEmail?: string;
  lineItems?: InvoiceLineItem[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAdapter(
  value: PaymentGatewayAdapter | Partial<Record<PaymentProvider, PaymentGatewayAdapter>>,
): value is PaymentGatewayAdapter {
  return (
    typeof (value as PaymentGatewayAdapter).provider === "string" &&
    typeof (value as PaymentGatewayAdapter).initializeCheckout === "function"
  );
}

function toTransactionDto(row: PaymentTxRow): PaymentTransactionDto {
  return {
    id: row.id,
    userId: row.userId ?? null,
    reference: row.reference,
    provider: row.provider as PaymentProvider,
    providerReference: row.providerReference ?? null,
    entityType: row.entityType as PaymentEntityType,
    entityId: row.entityId,
    amountMinor: row.amountMinor,
    currency: row.currency as Currency,
    status: row.status as PaymentTransactionStatus,
    authorizationUrl: row.authorizationUrl ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toInvoiceDto(row: InvoiceRow): InvoiceDto {
  return {
    id: row.id,
    transactionId: row.transactionId,
    userId: row.userId ?? null,
    invoiceNumber: row.invoiceNumber,
    fiscalYear: row.fiscalYear,
    sequenceNumber: row.sequenceNumber,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    lineItems: row.lineItems,
    subtotalMinor: row.subtotalMinor,
    taxMinor: row.taxMinor,
    totalMinor: row.totalMinor,
    currency: row.currency as Currency,
    status: row.status as InvoiceDto["status"],
    isAnonymized: row.isAnonymized,
    anonymizedAt: row.anonymizedAt ? row.anonymizedAt.toISOString() : null,
    issuedAt: row.issuedAt.toISOString(),
  };
}

function toRefundDto(row: RefundLogRow): RefundLogDto {
  return {
    id: row.id,
    transactionId: row.transactionId,
    processedByUserId: row.processedByUserId ?? null,
    processedByRole: row.processedByRole,
    amountMinor: row.amountMinor,
    currency: row.currency as Currency,
    reason: row.reason,
    status: row.status as RefundLogDto["status"],
    providerRefundRef: row.providerRefundRef ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function extractCheckoutMeta(rawResponse: Record<string, unknown> | null): StoredCheckoutMeta {
  if (!rawResponse || !isPlainRecord(rawResponse.checkout)) {
    return {};
  }
  const checkout = rawResponse.checkout;
  return {
    subscriptionTier:
      typeof checkout.subscriptionTier === "string" ? checkout.subscriptionTier : undefined,
    customerName: typeof checkout.customerName === "string" ? checkout.customerName : undefined,
    customerEmail: typeof checkout.customerEmail === "string" ? checkout.customerEmail : undefined,
    lineItems: Array.isArray(checkout.lineItems)
      ? (checkout.lineItems as InvoiceLineItem[])
      : undefined,
  };
}

function isSettledStatus(status: string): boolean {
  return status === "PAID" || status === "REFUNDED" || status === "PARTIALLY_REFUNDED";
}

export class PaymentService {
  private readonly db: XjobsDatabase;
  private readonly adapterMap: Partial<Record<PaymentProvider, PaymentGatewayAdapter>>;
  private readonly defaultProvider: PaymentProvider;
  private readonly subscriptionPricesMinor: Record<string, SubscriptionPlanPrice>;

  constructor(options: PaymentServiceOptions) {
    this.db = options.db;
    this.subscriptionPricesMinor =
      options.subscriptionPricesMinor ?? DEFAULT_SUBSCRIPTION_PRICES_MINOR;

    if (isAdapter(options.adapters)) {
      this.adapterMap = { [options.adapters.provider]: options.adapters };
      this.defaultProvider = options.defaultProvider ?? options.adapters.provider;
    } else {
      this.adapterMap = { ...options.adapters };
      const firstProvider = (Object.keys(this.adapterMap) as PaymentProvider[])[0];
      if (!firstProvider && !options.defaultProvider) {
        throw new PaymentConfigError("At least one payment adapter must be configured");
      }
      this.defaultProvider = options.defaultProvider ?? firstProvider!;
    }
  }

  private getAdapter(provider: PaymentProvider): PaymentGatewayAdapter {
    const parsed = PaymentProviderSchema.safeParse(provider);
    if (!parsed.success) {
      throw new PaymentValidationError(`Unsupported payment provider: ${String(provider)}`);
    }
    const adapter = this.adapterMap[parsed.data];
    if (!adapter) {
      throw new PaymentConfigError(`No adapter registered for payment provider '${parsed.data}'`);
    }
    return adapter;
  }

  async initiateCheckout(input: InitiateCheckoutInput): Promise<PaymentCheckoutResponse> {
    const parsedEntityType = PaymentEntityTypeSchema.safeParse(input.entityType);
    if (!parsedEntityType.success) {
      throw new PaymentValidationError(`Invalid entityType: ${String(input.entityType)}`);
    }
    if (!input.entityId || input.entityId.trim().length === 0) {
      throw new PaymentValidationError("entityId is required");
    }

    const provider = input.provider ?? this.defaultProvider;
    const adapter = this.getAdapter(provider);

    let customerName = "";
    let customerEmail = input.email?.trim() ?? "";

    if (input.userId) {
      const [user] = await this.db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
        })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      if (!user) {
        throw new PaymentNotFoundError(`User ${input.userId} not found`);
      }

      customerName = user.fullName;
      customerEmail = user.email;
    }

    const { createdTx, reference, amountMinor, currency, checkoutPayload } =
      await this.db.transaction(async (trx) => {
        let txAmountMinor = 0;
        let txCurrency: Currency = input.currency ?? BRAND_CONFIG.defaultCurrency;
        let txDescription = input.description?.trim() ?? "";
        let subscriptionTier: string | undefined;

        if (parsedEntityType.data === "CAREER_ORDER") {
          const [orderRow] = await trx
            .select()
            .from(careerOrders)
            .where(eq(careerOrders.id, input.entityId))
            .for("update");

          if (!orderRow) {
            throw new PaymentNotFoundError(`Career order ${input.entityId} not found`);
          }
          if (input.userId && orderRow.userId && orderRow.userId !== input.userId) {
            throw new PaymentForbiddenError(
              "Cannot initiate checkout for another user's career order",
            );
          }
          if (
            orderRow.paymentStatus === "PAID" ||
            orderRow.paymentStatus === "REFUNDED" ||
            orderRow.paymentStatus === "PENDING"
          ) {
            throw new PaymentConflictError(
              `Career order ${input.entityId} is already ${orderRow.paymentStatus}`,
            );
          }

          const [existingPendingTx] = await trx
            .select({ id: paymentTransactions.id })
            .from(paymentTransactions)
            .where(
              and(
                eq(paymentTransactions.entityType, "CAREER_ORDER"),
                eq(paymentTransactions.entityId, input.entityId),
                eq(paymentTransactions.status, "INITIALIZED"),
              ),
            )
            .limit(1);

          if (existingPendingTx) {
            throw new PaymentConflictError(
              `Career order ${input.entityId} already has a pending checkout`,
            );
          }

          const [svc] = await trx
            .select({ title: careerServices.title })
            .from(careerServices)
            .where(eq(careerServices.id, orderRow.serviceId))
            .limit(1);

          txAmountMinor = orderRow.amountMinor;
          txCurrency = orderRow.currency as Currency;
          txDescription = svc?.title ?? "Career Service Order";
        } else if (parsedEntityType.data === "EMPLOYER_SUBSCRIPTION") {
          const [employer] = await trx
            .select({
              id: employers.id,
              ownerUserId: employers.ownerUserId,
              companyName: employers.companyName,
            })
            .from(employers)
            .where(eq(employers.id, input.entityId))
            .for("update");

          if (!employer) {
            throw new PaymentNotFoundError(`Employer ${input.entityId} not found`);
          }
          if (input.userId && employer.ownerUserId && employer.ownerUserId !== input.userId) {
            throw new PaymentForbiddenError(
              "Cannot initiate subscription checkout for an employer you do not own",
            );
          }

          const [existingPendingTx] = await trx
            .select({ id: paymentTransactions.id })
            .from(paymentTransactions)
            .where(
              and(
                eq(paymentTransactions.entityType, "EMPLOYER_SUBSCRIPTION"),
                eq(paymentTransactions.entityId, input.entityId),
                eq(paymentTransactions.status, "INITIALIZED"),
              ),
            )
            .limit(1);

          if (existingPendingTx) {
            throw new PaymentConflictError(
              `Employer ${input.entityId} already has a pending subscription checkout`,
            );
          }

          subscriptionTier = input.subscriptionTier?.trim();
          if (!subscriptionTier || !this.subscriptionPricesMinor[subscriptionTier]) {
            throw new PaymentValidationError(
              `Unknown or unsupported subscriptionTier: ${String(input.subscriptionTier ?? "")}`,
            );
          }

          const plan = this.subscriptionPricesMinor[subscriptionTier]!;
          txAmountMinor = plan.amountMinor;
          txCurrency = plan.currency;
          txDescription = `${plan.label} — ${employer.companyName}`;
        } else {
          const [enquiry] = await trx
            .select({
              id: enquiriesBookings.id,
              userId: enquiriesBookings.userId,
              domain: enquiriesBookings.domain,
              fullName: enquiriesBookings.fullName,
              email: enquiriesBookings.email,
              subject: enquiriesBookings.subject,
              metadata: enquiriesBookings.metadata,
            })
            .from(enquiriesBookings)
            .where(
              and(
                eq(enquiriesBookings.id, input.entityId),
                eq(enquiriesBookings.domain, "BULK_RECRUITMENT"),
              ),
            )
            .for("update");

          if (!enquiry) {
            throw new PaymentNotFoundError(`Bulk recruitment booking ${input.entityId} not found`);
          }
          if (input.userId && enquiry.userId && enquiry.userId !== input.userId) {
            throw new PaymentForbiddenError("Cannot initiate checkout for another user's booking");
          }

          const meta = isPlainRecord(enquiry.metadata) ? enquiry.metadata : {};
          if (meta.paymentStatus === "PAID") {
            throw new PaymentConflictError(
              `Bulk recruitment booking ${input.entityId} is already PAID`,
            );
          }

          const [existingPendingTx] = await trx
            .select({ id: paymentTransactions.id })
            .from(paymentTransactions)
            .where(
              and(
                eq(paymentTransactions.entityType, "BULK_RECRUITMENT"),
                eq(paymentTransactions.entityId, input.entityId),
                eq(paymentTransactions.status, "INITIALIZED"),
              ),
            )
            .limit(1);

          if (existingPendingTx) {
            throw new PaymentConflictError(
              `Bulk recruitment booking ${input.entityId} already has a pending checkout`,
            );
          }

          if (!customerName) {
            customerName = enquiry.fullName;
          }
          if (!customerEmail) {
            customerEmail = enquiry.email;
          }

          const quotedMinor =
            typeof meta.quotedAmountMinor === "number" ? meta.quotedAmountMinor : undefined;
          txAmountMinor = quotedMinor ?? input.amountMinor ?? 0;

          if (typeof meta.currency === "string") {
            txCurrency = meta.currency.toUpperCase() as Currency;
          }
          txDescription = txDescription || enquiry.subject || "Bulk Recruitment Project";
        }

        if (!customerEmail) {
          throw new PaymentValidationError("Customer email is required for payment checkout");
        }
        if (!customerName) {
          customerName = customerEmail;
        }
        if (!Number.isInteger(txAmountMinor) || txAmountMinor <= 0 || txAmountMinor > MAX_PG_INT32) {
          throw new PaymentValidationError(
            "Checkout amountMinor must be a positive 32-bit integer",
          );
        }

        const txReference = `XJB-${Date.now()}-${randomBytes(4).toString("hex").toUpperCase()}`;
        const lineItems: InvoiceLineItem[] = [
          {
            description: txDescription,
            quantity: 1,
            unitPriceMinor: txAmountMinor,
            totalMinor: txAmountMinor,
          },
        ];
        const payload: Record<string, unknown> = {
          checkout: {
            ...(subscriptionTier ? { subscriptionTier } : {}),
            customerName,
            customerEmail,
            lineItems,
          },
        };

        const [inserted] = await trx
          .insert(paymentTransactions)
          .values({
            userId: input.userId ?? null,
            reference: txReference,
            provider: adapter.provider,
            entityType: parsedEntityType.data,
            entityId: input.entityId,
            amountMinor: txAmountMinor,
            currency: txCurrency,
            status: "INITIALIZED",
            rawResponse: payload,
          })
          .returning();

        if (!inserted) {
          throw new PaymentConflictError("Failed to create payment transaction");
        }

        if (parsedEntityType.data === "CAREER_ORDER") {
          const updatedOrders = await trx
            .update(careerOrders)
            .set({
              paymentStatus: "PENDING",
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(careerOrders.id, input.entityId),
                eq(careerOrders.paymentStatus, "UNPAID"),
              ),
            )
            .returning({ id: careerOrders.id });

          if (updatedOrders.length === 0) {
            throw new PaymentConflictError(
              `Career order ${input.entityId} is no longer UNPAID`,
            );
          }
        }

        return {
          createdTx: inserted,
          reference: txReference,
          amountMinor: txAmountMinor,
          currency: txCurrency,
          checkoutPayload: payload,
        };
      });

    const checkoutMetaObj = extractCheckoutMeta(checkoutPayload);

    let initResult;
    try {
      initResult = await adapter.initializeCheckout({
        reference,
        amountKobo: amountMinor,
        currency,
        email: customerEmail,
        callbackUrl: input.callbackUrl,
        metadata: {
          entityType: parsedEntityType.data,
          entityId: input.entityId,
          ...(checkoutMetaObj.subscriptionTier
            ? { subscriptionTier: checkoutMetaObj.subscriptionTier }
            : {}),
        },
      });
    } catch (error) {
      await this.db.transaction(async (trx) => {
        await trx
          .update(paymentTransactions)
          .set({
            status: "FAILED",
            updatedAt: new Date(),
          })
          .where(eq(paymentTransactions.id, createdTx.id));

        if (parsedEntityType.data === "CAREER_ORDER") {
          await trx
            .update(careerOrders)
            .set({
              paymentStatus: "UNPAID",
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(careerOrders.id, input.entityId),
                eq(careerOrders.paymentStatus, "PENDING"),
              ),
            );
        }
      });

      if (error instanceof PaymentGatewayError || error instanceof PaymentValidationError) {
        throw error;
      }
      throw new PaymentGatewayError(
        error instanceof Error ? error.message : "Payment gateway initialization failed",
      );
    }

    await this.db
      .update(paymentTransactions)
      .set({
        authorizationUrl: initResult.authorizationUrl,
        rawResponse: {
          ...checkoutPayload,
          initialize: {
            accessCode: initResult.accessCode ?? null,
          },
        },
        updatedAt: new Date(),
      })
      .where(eq(paymentTransactions.id, createdTx.id));

    return {
      reference,
      authorizationUrl: initResult.authorizationUrl,
      provider: adapter.provider,
      amountMinor,
      currency,
    };
  }

  async verifyAndSettle(reference: string): Promise<PaymentVerifyResponse> {
    const [existing] = await this.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference))
      .limit(1);

    if (!existing) {
      throw new PaymentNotFoundError(`Payment transaction '${reference}' not found`);
    }

    if (isSettledStatus(existing.status)) {
      const [existingInvoice] = await this.db
        .select()
        .from(invoices)
        .where(eq(invoices.transactionId, existing.id))
        .limit(1);

      return {
        status: existing.status as PaymentTransactionStatus,
        reference: existing.reference,
        transaction: toTransactionDto(existing),
        invoice: existingInvoice ? toInvoiceDto(existingInvoice) : null,
      };
    }

    const adapter = this.getAdapter(existing.provider as PaymentProvider);
    const verified = await adapter.verifyTransaction(reference);

    if (verified.status === "succeeded") {
      await this.assertVerifiedAmountAndCurrency(existing, verified, "payment.verify.mismatch");
    }

    return this.db.transaction((trx) => this.settleTransactionInTx(trx, reference, verified));
  }

  private async assertVerifiedAmountAndCurrency(
    tx: PaymentTxRow,
    verified: VerifyTransactionResult,
    auditAction: string,
  ): Promise<void> {
    const currencyMatches = verified.currency.toUpperCase() === tx.currency.toUpperCase();
    const amountSufficient = verified.amountKobo >= tx.amountMinor;

    if (!currencyMatches || !amountSufficient) {
      await this.db.insert(auditLogs).values({
        actorUserId: tx.userId ?? null,
        actorRole: null,
        action: auditAction,
        resourceType: "payment_transaction",
        resourceId: tx.id,
        details: {
          reference: tx.reference,
          expectedMinor: tx.amountMinor,
          expectedCurrency: tx.currency,
          verifiedMinor: verified.amountKobo,
          verifiedCurrency: verified.currency,
        },
      });
      throw new PaymentConflictError(
        `Verified payment mismatch for ${tx.reference}: expected ${tx.amountMinor} ${tx.currency}, got ${verified.amountKobo} ${verified.currency}`,
      );
    }
  }

  async settleTransactionInTx(
    trx: DbTransaction,
    reference: string,
    verified: VerifyTransactionResult,
  ): Promise<PaymentVerifyResponse> {
    const [lockedTx] = await trx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference))
      .for("update");

    if (!lockedTx) {
      throw new PaymentNotFoundError(`Payment transaction '${reference}' not found`);
    }

    if (isSettledStatus(lockedTx.status)) {
      const [existingInvoice] = await trx
        .select()
        .from(invoices)
        .where(eq(invoices.transactionId, lockedTx.id))
        .limit(1);

      return {
        status: lockedTx.status as PaymentTransactionStatus,
        reference: lockedTx.reference,
        transaction: toTransactionDto(lockedTx),
        invoice: existingInvoice ? toInvoiceDto(existingInvoice) : null,
      };
    }

    if (verified.status === "pending") {
      return {
        status: lockedTx.status as PaymentTransactionStatus,
        reference: lockedTx.reference,
        transaction: toTransactionDto(lockedTx),
        invoice: null,
      };
    }

    const now = new Date();
    const existingRaw = isPlainRecord(lockedTx.rawResponse) ? lockedTx.rawResponse : {};

    if (verified.status === "failed") {
      const [updatedFailed] = await trx
        .update(paymentTransactions)
        .set({
          status: "FAILED",
          providerReference: verified.providerReference || lockedTx.providerReference,
          rawResponse: {
            ...existingRaw,
            verification: verified.raw ?? {},
          },
          updatedAt: now,
        })
        .where(eq(paymentTransactions.id, lockedTx.id))
        .returning();

      if (lockedTx.entityType === "CAREER_ORDER") {
        await trx
          .update(careerOrders)
          .set({
            paymentStatus: "UNPAID",
            updatedAt: now,
          })
          .where(
            and(
              eq(careerOrders.id, lockedTx.entityId),
              eq(careerOrders.paymentStatus, "PENDING"),
            ),
          );
      }

      return {
        status: "FAILED",
        reference: lockedTx.reference,
        transaction: toTransactionDto(updatedFailed ?? lockedTx),
        invoice: null,
      };
    }

    if (
      verified.currency.toUpperCase() !== lockedTx.currency.toUpperCase() ||
      verified.amountKobo < lockedTx.amountMinor
    ) {
      throw new PaymentConflictError(
        `Verified payment mismatch for ${lockedTx.reference} inside settlement lock`,
      );
    }

    const paidAt = verified.paidAt ?? now;
    const checkoutMeta = extractCheckoutMeta(lockedTx.rawResponse);

    if (lockedTx.entityType === "CAREER_ORDER") {
      const [lockedOrder] = await trx
        .select({ id: careerOrders.id, paymentStatus: careerOrders.paymentStatus })
        .from(careerOrders)
        .where(eq(careerOrders.id, lockedTx.entityId))
        .for("update");

      if (
        lockedOrder &&
        (lockedOrder.paymentStatus === "PAID" || lockedOrder.paymentStatus === "REFUNDED")
      ) {
        throw new PaymentConflictError(
          `Career order ${lockedTx.entityId} is already ${lockedOrder.paymentStatus}; duplicate settlement blocked`,
        );
      }
    } else if (lockedTx.entityType === "BULK_RECRUITMENT") {
      const [lockedEnquiry] = await trx
        .select({ metadata: enquiriesBookings.metadata })
        .from(enquiriesBookings)
        .where(eq(enquiriesBookings.id, lockedTx.entityId))
        .for("update");

      const prevMeta = isPlainRecord(lockedEnquiry?.metadata) ? lockedEnquiry.metadata : {};
      if (prevMeta.paymentStatus === "PAID") {
        throw new PaymentConflictError(
          `Bulk recruitment booking ${lockedTx.entityId} is already PAID; duplicate settlement blocked`,
        );
      }
    }

    const [updatedPaid] = await trx
      .update(paymentTransactions)
      .set({
        status: "PAID",
        providerReference: verified.providerReference || lockedTx.providerReference,
        verifiedAt: paidAt,
        rawResponse: {
          ...existingRaw,
          verification: verified.raw ?? {},
        },
        updatedAt: now,
      })
      .where(eq(paymentTransactions.id, lockedTx.id))
      .returning();

    const settledTx = updatedPaid ?? lockedTx;

    if (lockedTx.entityType === "CAREER_ORDER") {
      await trx
        .update(careerOrders)
        .set({
          paymentStatus: "PAID",
          deliveryStatus: sql`CASE WHEN ${careerOrders.deliveryStatus} = 'PENDING' THEN 'IN_PROGRESS' ELSE ${careerOrders.deliveryStatus} END`,
          updatedAt: now,
        })
        .where(eq(careerOrders.id, lockedTx.entityId));
    } else if (lockedTx.entityType === "EMPLOYER_SUBSCRIPTION") {
      const targetTier = checkoutMeta.subscriptionTier;
      if (targetTier) {
        await trx
          .update(employers)
          .set({
            subscriptionTier: targetTier,
            subscriptionStatus: "ACTIVE",
            updatedAt: now,
          })
          .where(eq(employers.id, lockedTx.entityId));
      } else {
        await trx
          .update(employers)
          .set({
            subscriptionStatus: "ACTIVE",
            updatedAt: now,
          })
          .where(eq(employers.id, lockedTx.entityId));
      }
    } else if (lockedTx.entityType === "BULK_RECRUITMENT") {
      const [enquiry] = await trx
        .select({ metadata: enquiriesBookings.metadata })
        .from(enquiriesBookings)
        .where(eq(enquiriesBookings.id, lockedTx.entityId))
        .limit(1);

      const prevMeta = isPlainRecord(enquiry?.metadata) ? enquiry.metadata : {};
      await trx
        .update(enquiriesBookings)
        .set({
          status: "IN_REVIEW",
          metadata: {
            ...prevMeta,
            paymentStatus: "PAID",
            transactionId: lockedTx.id,
            reference: lockedTx.reference,
          },
          updatedAt: now,
        })
        .where(eq(enquiriesBookings.id, lockedTx.entityId));
    }

    const [alreadyIssued] = await trx
      .select()
      .from(invoices)
      .where(eq(invoices.transactionId, lockedTx.id))
      .limit(1);

    let invoiceRow = alreadyIssued;
    if (!invoiceRow) {
      const fiscalYear = paidAt.getUTCFullYear();
      await trx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`invoices:${fiscalYear}`}))`,
      );

      const [maxSeqRow] = await trx
        .select({
          maxSeq: sql<number>`COALESCE(MAX(${invoices.sequenceNumber}), 0)::int`,
        })
        .from(invoices)
        .where(eq(invoices.fiscalYear, fiscalYear));
      const maxSeq = Number(maxSeqRow?.maxSeq ?? 0);
      const sequenceNumber = maxSeq + 1;
      const invoiceNumber = `INV-${fiscalYear}-${String(sequenceNumber).padStart(4, "0")}`;

      let customerName = checkoutMeta.customerName;
      let customerEmail = checkoutMeta.customerEmail;
      if ((!customerName || !customerEmail) && lockedTx.userId) {
        const [user] = await trx
          .select({ fullName: users.fullName, email: users.email })
          .from(users)
          .where(eq(users.id, lockedTx.userId))
          .limit(1);
        if (user) {
          customerName = customerName ?? user.fullName;
          customerEmail = customerEmail ?? user.email;
        }
      }

      const lineItems: InvoiceLineItem[] =
        checkoutMeta.lineItems && checkoutMeta.lineItems.length > 0
          ? checkoutMeta.lineItems
          : [
              {
                description: `${BRAND_CONFIG.productName} Payment (${lockedTx.entityType})`,
                quantity: 1,
                unitPriceMinor: lockedTx.amountMinor,
                totalMinor: lockedTx.amountMinor,
              },
            ];

      const [createdInvoice] = await trx
        .insert(invoices)
        .values({
          transactionId: lockedTx.id,
          userId: lockedTx.userId ?? null,
          invoiceNumber,
          fiscalYear,
          sequenceNumber,
          customerName: customerName ?? BRAND_CONFIG.legalEntity,
          customerEmail: customerEmail ?? BRAND_CONFIG.supportEmail,
          lineItems,
          subtotalMinor: lockedTx.amountMinor,
          taxMinor: 0,
          totalMinor: lockedTx.amountMinor,
          currency: lockedTx.currency,
          status: "ISSUED",
          issuedAt: paidAt,
        })
        .returning();

      invoiceRow = createdInvoice;
    }

    return {
      status: "PAID",
      reference: settledTx.reference,
      transaction: toTransactionDto(settledTx),
      invoice: invoiceRow ? toInvoiceDto(invoiceRow) : null,
    };
  }

  async handleWebhook(
    provider: PaymentProvider,
    rawBody: Buffer,
    headers: WebhookHeaders,
  ): Promise<WebhookProcessResponse> {
    if (!Buffer.isBuffer(rawBody)) {
      throw new PaymentValidationError("Webhook rawBody must be a Buffer");
    }

    const adapter = this.getAdapter(provider);

    if (!adapter.verifyWebhookSignature(rawBody, headers)) {
      await this.db.insert(auditLogs).values({
        actorUserId: null,
        actorRole: null,
        action: "payment.webhook.invalid_signature",
        resourceType: "payment_webhook",
        resourceId: null,
        details: { provider },
      });
      throw new WebhookSignatureError(`Invalid webhook signature for provider '${provider}'`);
    }

    const parsed = adapter.parseWebhookEvent(rawBody);
    if (!parsed.eventId) {
      throw new PaymentValidationError("Webhook event is missing eventId");
    }

    const [existingWebhook] = await this.db
      .select({ id: paymentWebhookEvents.id })
      .from(paymentWebhookEvents)
      .where(
        and(
          eq(paymentWebhookEvents.provider, provider),
          eq(paymentWebhookEvents.eventId, parsed.eventId),
        ),
      )
      .limit(1);

    if (existingWebhook) {
      return {
        received: true,
        duplicate: true,
        eventId: parsed.eventId,
      };
    }

    let verified: VerifyTransactionResult | null = null;
    if (parsed.status === "succeeded" && parsed.reference) {
      const [tx] = await this.db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.reference, parsed.reference))
        .limit(1);

      if (tx && !isSettledStatus(tx.status)) {
        verified = await adapter.verifyTransaction(parsed.reference);
        if (verified.status === "succeeded") {
          await this.assertVerifiedAmountAndCurrency(
            tx,
            verified,
            "payment.webhook.amount_mismatch",
          );
        }
      }
    }

    return this.db.transaction(async (trx) => {
      const inserted = await trx
        .insert(paymentWebhookEvents)
        .values({
          provider,
          eventId: parsed.eventId,
          eventType: parsed.eventType,
          reference: parsed.reference || null,
          signatureValid: true,
          payload: parsed.raw,
        })
        .onConflictDoNothing({
          target: [paymentWebhookEvents.provider, paymentWebhookEvents.eventId],
        })
        .returning({ id: paymentWebhookEvents.id });

      if (inserted.length === 0) {
        return {
          received: true as const,
          duplicate: true,
          eventId: parsed.eventId,
        };
      }

      if (parsed.status === "succeeded" && parsed.reference && verified) {
        const [txExists] = await trx
          .select({ id: paymentTransactions.id })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.reference, parsed.reference))
          .limit(1);

        if (txExists) {
          await this.settleTransactionInTx(trx, parsed.reference, verified);
        }
      } else if (parsed.status === "failed" && parsed.reference) {
        const [tx] = await trx
          .select({ id: paymentTransactions.id, currency: paymentTransactions.currency })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.reference, parsed.reference))
          .limit(1);

        if (tx) {
          await this.settleTransactionInTx(trx, parsed.reference, {
            reference: parsed.reference,
            status: "failed",
            amountKobo: parsed.amountKobo ?? 0,
            currency: parsed.currency ?? tx.currency,
            providerReference: "",
            raw: parsed.raw,
          });
        }
      } else if (parsed.status === "refunded" && parsed.reference) {
        await this.reconcileWebhookRefundInTx(trx, parsed);
      }

      return {
        received: true as const,
        duplicate: false,
        eventId: parsed.eventId,
      };
    });
  }

  private async reconcileWebhookRefundInTx(
    trx: DbTransaction,
    parsed: ParsedWebhookEvent,
  ): Promise<void> {
    const [lockedTx] = await trx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, parsed.reference))
      .for("update");

    if (!lockedTx) {
      return;
    }

    if (
      lockedTx.status !== "PAID" &&
      lockedTx.status !== "PARTIALLY_REFUNDED" &&
      lockedTx.status !== "REFUNDED"
    ) {
      return;
    }

    if (parsed.currency && parsed.currency.toUpperCase() !== lockedTx.currency.toUpperCase()) {
      await trx.insert(auditLogs).values({
        actorUserId: null,
        actorRole: "GATEWAY_WEBHOOK",
        action: "payment.webhook.refund_mismatch",
        resourceType: "payment_transaction",
        resourceId: lockedTx.id,
        details: {
          eventId: parsed.eventId,
          expectedCurrency: lockedTx.currency,
          receivedCurrency: parsed.currency,
          receivedAmountMinor: parsed.amountKobo ?? null,
        },
      });
      return;
    }

    const data = isPlainRecord(parsed.raw.data) ? parsed.raw.data : {};
    const candidateRefundRefs: string[] = [];
    const addCandidateRefundRef = (val: unknown): void => {
      if (typeof val === "string" || (typeof val === "number" && Number.isFinite(val))) {
        const trimmed = String(val).trim();
        if (trimmed.length > 0 && !candidateRefundRefs.includes(trimmed)) {
          candidateRefundRefs.push(trimmed);
        }
      }
    };

    if (typeof data.refund_reference === "string") {
      addCandidateRefundRef(data.refund_reference);
    }
    if (typeof data.flw_ref === "string") {
      addCandidateRefundRef(data.flw_ref);
    }
    addCandidateRefundRef(data.id);
    if (
      typeof data.transaction_reference === "string" &&
      data.transaction_reference.trim().length > 0 &&
      typeof data.reference === "string"
    ) {
      addCandidateRefundRef(data.reference);
    }

    const providerRefundRef = candidateRefundRefs[0] ?? null;

    if (candidateRefundRefs.length > 0) {
      const [matchingLog] = await trx
        .select()
        .from(refundLogs)
        .where(
          and(
            eq(refundLogs.transactionId, lockedTx.id),
            inArray(refundLogs.providerRefundRef, candidateRefundRefs),
          ),
        )
        .limit(1);

      if (matchingLog) {
        if (matchingLog.status === "RECORDED") {
          await trx
            .update(refundLogs)
            .set({ status: "PROCESSED" })
            .where(eq(refundLogs.id, matchingLog.id));
        }
        return;
      }
    }

    if (lockedTx.status === "REFUNDED") {
      return;
    }

    if (
      parsed.amountKobo === undefined ||
      !Number.isInteger(parsed.amountKobo) ||
      parsed.amountKobo <= 0
    ) {
      await trx.insert(auditLogs).values({
        actorUserId: null,
        actorRole: "GATEWAY_WEBHOOK",
        action: "payment.webhook.refund_invalid_amount",
        resourceType: "payment_transaction",
        resourceId: lockedTx.id,
        details: {
          eventId: parsed.eventId,
          receivedAmountMinor: parsed.amountKobo ?? null,
          receivedCurrency: parsed.currency ?? null,
          candidateRefundRefs,
        },
      });
      return;
    }

    const existingLogs = await trx
      .select({ amountMinor: refundLogs.amountMinor })
      .from(refundLogs)
      .where(
        and(
          eq(refundLogs.transactionId, lockedTx.id),
          inArray(refundLogs.status, ["RECORDED", "PROCESSED"]),
        ),
      );

    const alreadyRefundedMinor = existingLogs.reduce((sum, item) => sum + item.amountMinor, 0);
    const remainingMinor = lockedTx.amountMinor - alreadyRefundedMinor;
    if (remainingMinor <= 0) {
      return;
    }

    const refundAmountMinor = Math.min(parsed.amountKobo, remainingMinor);

    const now = new Date();
    const [refundRow] = await trx
      .insert(refundLogs)
      .values({
        transactionId: lockedTx.id,
        processedByUserId: null,
        processedByRole: "GATEWAY_WEBHOOK",
        amountMinor: refundAmountMinor,
        currency: lockedTx.currency,
        reason: `Gateway refund webhook (${parsed.eventType})`,
        status: "PROCESSED",
        providerRefundRef,
      })
      .returning();

    const isFullRefund = alreadyRefundedMinor + refundAmountMinor >= lockedTx.amountMinor;
    await trx
      .update(paymentTransactions)
      .set({
        status: isFullRefund ? "REFUNDED" : "PARTIALLY_REFUNDED",
        updatedAt: now,
      })
      .where(eq(paymentTransactions.id, lockedTx.id));

    if (isFullRefund) {
      await this.applyFullRefundSideEffects(trx, lockedTx, now);
    }

    await trx.insert(auditLogs).values({
      actorUserId: null,
      actorRole: "GATEWAY_WEBHOOK",
      action: isFullRefund ? "payment.refund.webhook.full" : "payment.refund.webhook.partial",
      resourceType: "payment_transaction",
      resourceId: lockedTx.id,
      details: {
        refundLogId: refundRow?.id ?? null,
        eventId: parsed.eventId,
        amountMinor: refundAmountMinor,
        currency: lockedTx.currency,
        providerRefundRef,
      },
    });
  }

  private async applyFullRefundSideEffects(
    trx: DbTransaction,
    tx: PaymentTxRow,
    now: Date,
  ): Promise<void> {
    await trx
      .update(invoices)
      .set({ status: "REFUNDED" })
      .where(eq(invoices.transactionId, tx.id));

    if (tx.entityType === "CAREER_ORDER") {
      await trx
        .update(careerOrders)
        .set({
          paymentStatus: "REFUNDED",
          updatedAt: now,
        })
        .where(eq(careerOrders.id, tx.entityId));
    } else if (tx.entityType === "EMPLOYER_SUBSCRIPTION") {
      await trx
        .update(employers)
        .set({
          subscriptionStatus: "CANCELLED",
          updatedAt: now,
        })
        .where(eq(employers.id, tx.entityId));
    }
  }

  async issueRefund(input: IssueRefundInput): Promise<CreateRefundResponse> {
    if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0 || input.amountKobo > MAX_PG_INT32) {
      throw new PaymentValidationError("Refund amountKobo must be a positive 32-bit integer");
    }
    const trimmedReason = input.reason?.trim() ?? "";
    if (trimmedReason.length < 5) {
      throw new PaymentValidationError("Refund reason must be at least 5 characters");
    }

    const [actor] = await this.db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, input.actorUserId))
      .limit(1);

    if (!actor) {
      throw new PaymentForbiddenError("Refund actor user not found");
    }

    const parsedRole = RoleSchema.safeParse(actor.role);
    if (!parsedRole.success || !canMutateFinance(parsedRole.data)) {
      throw new PaymentForbiddenError(
        `Role '${actor.role}' is not permitted to issue payment refunds`,
      );
    }
    if (input.actorRole !== undefined && input.actorRole !== parsedRole.data) {
      throw new PaymentForbiddenError("Provided actorRole does not match user's database role");
    }

    // Phase 1: Short transaction — lock transaction row, validate refundable balance,
    // and reserve the refund amount before any external gateway HTTP call.
    const { lockedTx, reservationLog } = await this.db.transaction(async (trx) => {
      const [txRow] = await trx
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, input.paymentId))
        .for("update");

      if (!txRow) {
        throw new PaymentNotFoundError(`Payment transaction '${input.paymentId}' not found`);
      }

      if (txRow.status !== "PAID" && txRow.status !== "PARTIALLY_REFUNDED") {
        throw new PaymentConflictError(`Cannot refund payment in status '${txRow.status}'`);
      }

      const priorRefunds = await trx
        .select({ amountMinor: refundLogs.amountMinor })
        .from(refundLogs)
        .where(
          and(
            eq(refundLogs.transactionId, txRow.id),
            inArray(refundLogs.status, ["RECORDED", "PROCESSED"]),
          ),
        );

      const refundedOrReservedMinor = priorRefunds.reduce(
        (sum, item) => sum + item.amountMinor,
        0,
      );
      const remainingMinor = txRow.amountMinor - refundedOrReservedMinor;
      if (input.amountKobo > remainingMinor) {
        throw new PaymentConflictError(
          `Refund amount ${input.amountKobo} exceeds remaining refundable balance ${remainingMinor}`,
        );
      }

      const [reserved] = await trx
        .insert(refundLogs)
        .values({
          transactionId: txRow.id,
          processedByUserId: actor.id,
          processedByRole: parsedRole.data,
          amountMinor: input.amountKobo,
          currency: txRow.currency,
          reason: trimmedReason,
          status: "RECORDED",
          providerRefundRef: null,
        })
        .returning();

      if (!reserved) {
        throw new PaymentConflictError("Failed to reserve refund log");
      }

      return { lockedTx: txRow, reservationLog: reserved };
    });

    // Phase 2: Execute external gateway refund outside DB lock; release reservation on throw.
    let refundResult: RefundTransactionResult;
    try {
      const adapter = this.getAdapter(lockedTx.provider as PaymentProvider);
      refundResult = await adapter.refundTransaction({
        providerReference: lockedTx.providerReference ?? lockedTx.reference,
        amountKobo: input.amountKobo,
        currency: lockedTx.currency,
        reason: trimmedReason,
      });
    } catch (error) {
      await this.db.transaction(async (trx) => {
        await trx
          .update(refundLogs)
          .set({ status: "FAILED" })
          .where(eq(refundLogs.id, reservationLog.id));

        await trx.insert(auditLogs).values({
          actorUserId: actor.id,
          actorRole: parsedRole.data,
          action: "payment.refund.failed",
          resourceType: "payment_transaction",
          resourceId: lockedTx.id,
          details: {
            refundLogId: reservationLog.id,
            amountMinor: input.amountKobo,
            currency: lockedTx.currency,
            reason: trimmedReason,
            error: error instanceof Error ? error.message : "Payment gateway refund failed",
            refundStatus: "FAILED",
          },
        });
      });

      if (error instanceof PaymentError) {
        throw error;
      }
      throw new PaymentGatewayError(
        error instanceof Error ? error.message : "Payment gateway refund failed",
      );
    }

    const mappedStatus: RefundLogDto["status"] =
      refundResult.status === "succeeded"
        ? "PROCESSED"
        : refundResult.status === "failed"
          ? "FAILED"
          : "RECORDED";

    // Phase 3: Short transaction — lock tx, finalize reservation row, recompute refunded total,
    // update tx status / full-refund side effects, and record audit log.
    return this.db.transaction(async (trx) => {
      const [txRow] = await trx
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, lockedTx.id))
        .for("update");

      if (!txRow) {
        throw new PaymentNotFoundError(`Payment transaction '${input.paymentId}' not found`);
      }

      const [updatedRefundRow] = await trx
        .update(refundLogs)
        .set({
          status: mappedStatus,
          providerRefundRef: refundResult.refundReference,
        })
        .where(eq(refundLogs.id, reservationLog.id))
        .returning();

      if (!updatedRefundRow) {
        throw new PaymentConflictError("Failed to update refund log");
      }

      const activeRefunds = await trx
        .select({
          status: refundLogs.status,
          amountMinor: refundLogs.amountMinor,
          providerRefundRef: refundLogs.providerRefundRef,
        })
        .from(refundLogs)
        .where(
          and(
            eq(refundLogs.transactionId, txRow.id),
            inArray(refundLogs.status, ["RECORDED", "PROCESSED"]),
          ),
        );

      const confirmedRefundedMinor = activeRefunds
        .filter(
          (item) =>
            item.status === "PROCESSED" ||
            (item.status === "RECORDED" && item.providerRefundRef !== null),
        )
        .reduce((sum, item) => sum + item.amountMinor, 0);

      const now = new Date();
      let updatedTx = txRow;
      const isFullRefund =
        mappedStatus !== "FAILED" && confirmedRefundedMinor >= txRow.amountMinor;

      if (mappedStatus !== "FAILED" && confirmedRefundedMinor > 0) {
        const [savedTx] = await trx
          .update(paymentTransactions)
          .set({
            status: isFullRefund ? "REFUNDED" : "PARTIALLY_REFUNDED",
            updatedAt: now,
          })
          .where(eq(paymentTransactions.id, txRow.id))
          .returning();

        if (savedTx) {
          updatedTx = savedTx;
        }

        if (isFullRefund) {
          await this.applyFullRefundSideEffects(trx, txRow, now);
        }
      }

      await trx.insert(auditLogs).values({
        actorUserId: actor.id,
        actorRole: parsedRole.data,
        action:
          mappedStatus === "FAILED"
            ? "payment.refund.failed"
            : isFullRefund
              ? "payment.refund.full"
              : "payment.refund.partial",
        resourceType: "payment_transaction",
        resourceId: txRow.id,
        details: {
          refundLogId: updatedRefundRow.id,
          amountMinor: input.amountKobo,
          currency: txRow.currency,
          reason: trimmedReason,
          providerRefundRef: refundResult.refundReference,
          refundStatus: mappedStatus,
        },
      });

      return {
        refund: toRefundDto(updatedRefundRow),
        transaction: toTransactionDto(updatedTx),
      };
    });
  }
}
