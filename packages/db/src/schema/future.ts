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

export const academyPrograms = pgTable("academy_programs", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  title: varchar("title", { length: 180 }).notNull(),
  trainingArea: varchar("training_area", { length: 100 }).notNull(),
  deliveryModes: jsonb("delivery_modes").$type<string[]>().notNull().default([]),
  durationWeeks: integer("duration_weeks").notNull(),
  certificateType: varchar("certificate_type", { length: 80 }).notNull(),
  accreditationNote: text("accreditation_note").notNull(),
  description: text("description").notNull(),
  priceMinor: integer("price_minor"),
  currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hrPackages = pgTable("hr_packages", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  title: varchar("title", { length: 180 }).notNull(),
  targetSegment: varchar("target_segment", { length: 24 }).notNull(),
  scopePillars: jsonb("scope_pillars").$type<string[]>().notNull().default([]),
  description: text("description").notNull(),
  startingPriceMinor: integer("starting_price_minor"),
  currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const partnershipTiers = pgTable("partnership_tiers", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  title: varchar("title", { length: 180 }).notNull(),
  partnerType: varchar("partner_type", { length: 64 }).notNull(),
  benefits: jsonb("benefits").$type<string[]>().notNull().default([]),
  description: text("description").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const enquiriesBookings = pgTable(
  "enquiries_bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    domain: varchar("domain", { length: 32 }).notNull(),
    submissionType: varchar("submission_type", { length: 24 }).notNull(),
    referenceEntityId: uuid("reference_entity_id"),
    fullName: varchar("full_name", { length: 160 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    organisation: varchar("organisation", { length: 180 }),
    subject: varchar("subject", { length: 200 }),
    message: text("message"),
    preferredDate: timestamp("preferred_date", { withTimezone: true }),
    participantCount: integer("participant_count"),
    deliveryMode: varchar("delivery_mode", { length: 40 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    status: varchar("status", { length: 24 }).notNull().default("NEW"),
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_enquiries_domain_status").on(table.domain, table.status)],
);
