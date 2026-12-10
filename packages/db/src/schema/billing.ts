import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";

export interface InvoiceLineItemRow {
  description: string;
  quantity: number;
  unitPriceMinor: number;
  totalMinor: number;
}

export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    reference: varchar("reference", { length: 100 }).notNull().unique(),
    provider: varchar("provider", { length: 24 }).notNull(),
    providerReference: varchar("provider_reference", { length: 140 }),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    status: varchar("status", { length: 24 }).notNull().default("INITIALIZED"),
    authorizationUrl: text("authorization_url"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    rawResponse: jsonb("raw_response").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_pay_tx_user").on(table.userId),
    index("idx_pay_tx_entity").on(table.entityType, table.entityId),
    index("idx_pay_tx_status").on(table.status),
  ],
);

export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: varchar("provider", { length: 24 }).notNull(),
    eventId: varchar("event_id", { length: 191 }).notNull(),
    eventType: varchar("event_type", { length: 80 }).notNull(),
    reference: varchar("reference", { length: 100 }),
    signatureValid: boolean("signature_valid").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("uq_webhook_provider_event").on(table.provider, table.eventId)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transactionId: uuid("transaction_id")
      .notNull()
      .unique()
      .references(() => paymentTransactions.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    invoiceNumber: varchar("invoice_number", { length: 32 }).notNull().unique(),
    fiscalYear: integer("fiscal_year").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    customerName: varchar("customer_name", { length: 180 }).notNull(),
    customerEmail: varchar("customer_email", { length: 255 }).notNull(),
    lineItems: jsonb("line_items").$type<InvoiceLineItemRow[]>().notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    taxMinor: integer("tax_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    status: varchar("status", { length: 24 }).notNull().default("ISSUED"),
    isAnonymized: boolean("is_anonymized").notNull().default(false),
    anonymizedAt: timestamp("anonymized_at", { withTimezone: true }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("uq_invoices_year_seq").on(table.fiscalYear, table.sequenceNumber)],
);

export const refundLogs = pgTable(
  "refund_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => paymentTransactions.id, { onDelete: "restrict" }),
    processedByUserId: uuid("processed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    processedByRole: varchar("processed_by_role", { length: 32 }).notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    reason: text("reason").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("RECORDED"),
    providerRefundRef: varchar("provider_refund_ref", { length: 140 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_refund_logs_tx").on(table.transactionId)],
);
