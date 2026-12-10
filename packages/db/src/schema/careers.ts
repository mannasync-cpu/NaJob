import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";
import { cvFiles } from "./candidate.js";

export const careerServices = pgTable("career_services", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  title: varchar("title", { length: 160 }).notNull(),
  category: varchar("category", { length: 64 }).notNull(),
  description: text("description").notNull(),
  deliverables: jsonb("deliverables").$type<string[]>().notNull().default([]),
  priceMinor: integer("price_minor").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
  turnaroundDays: integer("turnaround_days").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const careerOrders = pgTable(
  "career_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderNumber: varchar("order_number", { length: 32 }).notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => careerServices.id, { onDelete: "restrict" }),
    cvFileId: uuid("cv_file_id").references(() => cvFiles.id, { onDelete: "set null" }),
    amountMinor: integer("amount_minor").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    paymentStatus: varchar("payment_status", { length: 24 }).notNull().default("UNPAID"),
    deliveryStatus: varchar("delivery_status", { length: 24 }).notNull().default("PENDING"),
    targetRole: varchar("target_role", { length: 160 }),
    notes: text("notes"),
    deliveryNotes: text("delivery_notes"),
    deliverableUrl: varchar("deliverable_url", { length: 500 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_career_orders_user").on(table.userId),
    index("idx_career_orders_status").on(table.paymentStatus, table.deliveryStatus),
  ],
);
