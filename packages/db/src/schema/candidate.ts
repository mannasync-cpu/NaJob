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

export const candidateProfiles = pgTable("candidate_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  headline: varchar("headline", { length: 180 }),
  summary: text("summary"),
  location: varchar("location", { length: 80 }),
  skills: jsonb("skills").$type<string[]>().notNull().default([]),
  yearsExperience: integer("years_experience").default(0),
  currentRole: varchar("current_role", { length: 140 }),
  preferredIndustries: jsonb("preferred_industries").$type<string[]>().notNull().default([]),
  expectedSalaryMin: integer("expected_salary_min"),
  expectedSalaryCurrency: varchar("expected_salary_currency", { length: 3 })
    .notNull()
    .default("NGN"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cvFiles = pgTable(
  "cv_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    originalFilename: varchar("original_filename", { length: 255 }).notNull(),
    storageKey: varchar("storage_key", { length: 255 }).notNull().unique(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_cv_files_user").on(table.userId)],
);

export const jobAlerts = pgTable(
  "job_alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    keywords: varchar("keywords", { length: 200 }),
    industry: varchar("industry", { length: 100 }),
    location: varchar("location", { length: 80 }),
    workMode: varchar("work_mode", { length: 24 }),
    employmentType: varchar("employment_type", { length: 24 }),
    minSalaryNgn: integer("min_salary_ngn"),
    frequency: varchar("frequency", { length: 16 }).notNull().default("DAILY"),
    isActive: boolean("is_active").notNull().default(true),
    lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_job_alerts_candidate").on(table.candidateId)],
);
