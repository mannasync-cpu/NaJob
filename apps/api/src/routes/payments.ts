import type { Currency } from "@xjobs/config";
import {
  hasPermission,
  IdParamSchema,
  isPrivilegedRole,
  PaymentCheckoutSchema,
  ReferenceParamSchema,
  WebhookProviderParamSchema,
} from "@xjobs/contracts";
import {
  careerOrders,
  employers,
  enquiriesBookings,
  invoices,
  paymentTransactions,
} from "@xjobs/db";
import { paymentReceiptEmail } from "@xjobs/email";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import { toInvoiceDto } from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createRequireAuthHook } from "../plugins/auth.js";

const CheckoutBodySchema = PaymentCheckoutSchema.extend({
  subscriptionTier: z.enum(["SME_GROWTH", "ENTERPRISE_PRO"]).optional(),
});

function extractReferenceFromWebhookRaw(rawBody: Buffer): string | null {
  try {
    const parsed = JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>;
    const data = parsed.data;
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      const rec = data as Record<string, unknown>;
      if (typeof rec.transaction_reference === "string" && rec.transaction_reference.trim()) {
        return rec.transaction_reference.trim();
      }
      if (typeof rec.tx_ref === "string" && rec.tx_ref.trim()) {
        return rec.tx_ref.trim();
      }
      if (typeof rec.reference === "string" && rec.reference.trim()) {
        return rec.reference.trim();
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function registerPaymentsRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const requireAuth = createRequireAuthHook(ctx);

  app.post("/api/v1/payments/checkout", { preHandler: requireAuth }, async (req, reply) => {
    const body = parseWithSchema(CheckoutBodySchema, req.body, "Payment checkout");
    const principal = req.authUser!;

    if (body.entityType === "EMPLOYER_SUBSCRIPTION") {
      if (!hasPermission(principal.role, "employer:manage_own")) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Employer permission required for subscription checkout",
        );
      }
      const [employer] = await ctx.db
        .select({ id: employers.id, ownerUserId: employers.ownerUserId })
        .from(employers)
        .where(eq(employers.id, body.entityId))
        .limit(1);

      if (!employer) {
        throw new ApiHttpError(404, "EMPLOYER_NOT_FOUND", `Employer ${body.entityId} not found`);
      }
      if (employer.ownerUserId === null || employer.ownerUserId !== principal.id) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Cannot initiate subscription checkout for an employer you do not own",
        );
      }
    } else if (body.entityType === "CAREER_ORDER") {
      if (!hasPermission(principal.role, "career_orders:manage_own")) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Career order permission required for career order checkout",
        );
      }
      const [order] = await ctx.db
        .select({ id: careerOrders.id, userId: careerOrders.userId })
        .from(careerOrders)
        .where(eq(careerOrders.id, body.entityId))
        .limit(1);

      if (!order) {
        throw new ApiHttpError(
          404,
          "CAREER_ORDER_NOT_FOUND",
          `Career order ${body.entityId} not found`,
        );
      }
      if (order.userId === null || order.userId !== principal.id) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Cannot initiate checkout for a career order you do not own",
        );
      }
    } else if (body.entityType === "BULK_RECRUITMENT") {
      if (!hasPermission(principal.role, "employer:manage_own")) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Employer permission required for bulk recruitment checkout",
        );
      }
      const [enquiry] = await ctx.db
        .select({ id: enquiriesBookings.id, userId: enquiriesBookings.userId })
        .from(enquiriesBookings)
        .where(
          and(
            eq(enquiriesBookings.id, body.entityId),
            eq(enquiriesBookings.domain, "BULK_RECRUITMENT"),
          ),
        )
        .limit(1);

      if (!enquiry) {
        throw new ApiHttpError(
          404,
          "BOOKING_NOT_FOUND",
          `Bulk recruitment booking ${body.entityId} not found`,
        );
      }
      if (enquiry.userId === null || enquiry.userId !== principal.id) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Cannot initiate checkout for a bulk recruitment booking you do not own",
        );
      }
    }

    const result = await ctx.paymentService.initiateCheckout({
      userId: principal.id,
      entityType: body.entityType,
      entityId: body.entityId,
      provider: body.provider,
      currency: body.currency,
      callbackUrl: body.callbackUrl,
      email: principal.email,
      subscriptionTier: body.subscriptionTier,
    });

    return reply.code(201).send(result);
  });

  app.get(
    "/api/v1/payments/verify/:reference",
    { preHandler: requireAuth },
    async (req, reply) => {
      const params = parseWithSchema(ReferenceParamSchema, req.params, "Payment reference");
      const principal = req.authUser!;

      const [tx] = await ctx.db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.reference, params.reference))
        .limit(1);

      if (!tx) {
        throw new ApiHttpError(
          404,
          "PAYMENT_NOT_FOUND",
          `Payment transaction '${params.reference}' not found`,
        );
      }

      const isOwner = tx.userId === principal.id;
      const isFinanceAdmin =
        isPrivilegedRole(principal.role) &&
        principal.mfaVerified &&
        hasPermission(principal.role, "finance:payments_read");

      if (!isOwner && !isFinanceAdmin) {
        throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to verify this payment");
      }

      const wasPaidBefore = tx.status === "PAID";
      const result = await ctx.paymentService.verifyAndSettle(params.reference);

      if (!wasPaidBefore && result.status === "PAID" && result.invoice) {
        const rendered = paymentReceiptEmail({
          customerName: result.invoice.customerName,
          invoiceNumber: result.invoice.invoiceNumber,
          reference: result.reference,
          amountMinor: result.invoice.totalMinor,
          currency: result.invoice.currency,
          provider: result.transaction.provider,
          lineItems: result.invoice.lineItems,
          issuedAt: result.invoice.issuedAt,
          invoiceUrl: `${ctx.env.WEB_URL}/invoices/${result.invoice.id}`,
        });
        await safeSendEmail(ctx.emailAdapter, {
          to: result.invoice.customerEmail,
          ...rendered,
          templateName: "payment_receipt",
          metadata: { userId: result.invoice.userId, invoiceId: result.invoice.id },
        });
      }

      return reply.code(200).send(result);
    },
  );

  // Encapsulated raw-Buffer parser scope for cryptographic webhook signature verification
  app.register(async (webhookScope) => {
    webhookScope.removeContentTypeParser("application/json");
    webhookScope.addContentTypeParser(
      "application/json",
      { parseAs: "buffer" },
      (_req, body, done) => {
        done(null, body);
      },
    );
    webhookScope.addContentTypeParser(
      "application/octet-stream",
      { parseAs: "buffer" },
      (_req, body, done) => {
        done(null, body);
      },
    );

    webhookScope.post("/api/v1/payments/webhooks/:provider", async (req, reply) => {
      const params = parseWithSchema(
        WebhookProviderParamSchema,
        req.params,
        "Webhook provider",
      );
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(
            typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}),
            "utf8",
          );

      const ref = extractReferenceFromWebhookRaw(rawBody);
      let wasPaidBefore = false;
      if (ref) {
        const [preTx] = await ctx.db
          .select({ status: paymentTransactions.status })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.reference, ref))
          .limit(1);
        wasPaidBefore = preTx?.status === "PAID";
      }

      const result = await ctx.paymentService.handleWebhook(
        params.provider,
        rawBody,
        req.headers,
      );

      if (!result.duplicate && !wasPaidBefore && ref) {
        const [tx] = await ctx.db
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.reference, ref))
          .limit(1);

        if (tx && tx.status === "PAID") {
          const [inv] = await ctx.db
            .select()
            .from(invoices)
            .where(eq(invoices.transactionId, tx.id))
            .limit(1);

          if (inv) {
            const rendered = paymentReceiptEmail({
              customerName: inv.customerName,
              invoiceNumber: inv.invoiceNumber,
              reference: tx.reference,
              amountMinor: inv.totalMinor,
              currency: inv.currency as Currency,
              provider: tx.provider,
              lineItems: inv.lineItems,
              issuedAt: inv.issuedAt.toISOString(),
              invoiceUrl: `${ctx.env.WEB_URL}/invoices/${inv.id}`,
            });
            await safeSendEmail(ctx.emailAdapter, {
              to: inv.customerEmail,
              ...rendered,
              templateName: "payment_receipt",
              metadata: { userId: inv.userId, invoiceId: inv.id },
            });
          }
        }
      }

      return reply.code(200).send(result);
    });
  });

  app.get("/api/v1/invoices", { preHandler: requireAuth }, async (req, reply) => {
    const rows = await ctx.db
      .select()
      .from(invoices)
      .where(eq(invoices.userId, req.authUser!.id))
      .orderBy(desc(invoices.issuedAt));

    return reply.code(200).send({ items: rows.map(toInvoiceDto) });
  });

  app.get("/api/v1/invoices/:id", { preHandler: requireAuth }, async (req, reply) => {
    const params = parseWithSchema(IdParamSchema, req.params, "Invoice ID");
    const principal = req.authUser!;

    const [inv] = await ctx.db
      .select()
      .from(invoices)
      .where(eq(invoices.id, params.id))
      .limit(1);

    if (!inv) {
      throw new ApiHttpError(404, "INVOICE_NOT_FOUND", "Invoice not found");
    }

    const isOwner = inv.userId === principal.id;
    const isFinanceAdmin =
      isPrivilegedRole(principal.role) &&
      principal.mfaVerified &&
      hasPermission(principal.role, "finance:payments_read");

    if (!isOwner && !isFinanceAdmin) {
      throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to access this invoice");
    }

    return reply.code(200).send({ invoice: toInvoiceDto(inv) });
  });
}
