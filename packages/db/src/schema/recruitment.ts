import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";
import { cvFiles } from "./candidate.js";

export const employers = pgTable(
  "employers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    companyName: varchar("company_name", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    industry: varchar("industry", { length: 100 }).notNull(),
    companySize: varchar("company_size", { length: 32 }).notNull().default("SME_11_50"),
    website: varchar("website", { length: 255 }),
    location: varchar("location", { length: 80 }).notNull(),
    description: text("description"),
    cacNumber: varchar("cac_number", { length: 40 }),
    tinNumber: varchar("tin_number", { length: 40 }),
    registrationDocRef: varchar("registration_doc_ref", { length: 255 }),
    contactPersonName: varchar("contact_person_name", { length: 140 }),
    contactPhone: varchar("contact_phone", { length: 32 }),
    verificationStatus: varchar("verification_status", { length: 24 })
      .notNull()
      .default("UNSUBMITTED"),
    verificationNotes: text("verification_notes"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    subscriptionTier: varchar("subscription_tier", { length: 32 }).notNull().default("SME_FREE"),
    subscriptionStatus: varchar("subscription_status", { length: 24 })
      .notNull()
      .default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_employers_verification").on(table.verificationStatus),
    index("idx_employers_owner").on(table.ownerUserId),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    employerId: uuid("employer_id")
      .notNull()
      .references(() => employers.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 220 }).notNull().unique(),
    description: text("description").notNull(),
    requirements: text("requirements").notNull(),
    industry: varchar("industry", { length: 100 }).notNull(),
    location: varchar("location", { length: 80 }).notNull(),
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    salaryCurrency: varchar("salary_currency", { length: 3 }).notNull().default("NGN"),
    salaryPeriod: varchar("salary_period", { length: 16 }).notNull().default("MONTHLY"),
    experienceLevel: varchar("experience_level", { length: 24 }).notNull(),
    employmentType: varchar("employment_type", { length: 24 }).notNull(),
    workMode: varchar("work_mode", { length: 24 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("PENDING_APPROVAL"),
    moderationReason: text("moderation_reason"),
    applicationDeadline: timestamp("application_deadline", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_jobs_status_published").on(table.status, table.publishedAt),
    index("idx_jobs_industry").on(table.industry),
    index("idx_jobs_location").on(table.location),
    index("idx_jobs_work_mode").on(table.workMode),
    index("idx_jobs_employment_type").on(table.employmentType),
    index("idx_jobs_experience_level").on(table.experienceLevel),
    index("idx_jobs_salary").on(table.salaryCurrency, table.salaryMin, table.salaryMax),
    index("idx_jobs_employer").on(table.employerId),
  ],
);

export const savedJobs = pgTable(
  "saved_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("uq_saved_jobs_candidate_job").on(table.candidateId, table.jobId)],
);

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cvFileId: uuid("cv_file_id").references(() => cvFiles.id, { onDelete: "set null" }),
    coverNote: text("cover_note"),
    expectedSalaryMinor: integer("expected_salary_minor"),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    status: varchar("status", { length: 24 }).notNull().default("SUBMITTED"),
    employerNotes: text("employer_notes"),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_applications_candidate_job").on(table.candidateId, table.jobId),
    index("idx_applications_job_status").on(table.jobId, table.status),
  ],
);
