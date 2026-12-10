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

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: varchar("full_name", { length: 160 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    role: varchar("role", { length: 32 }).notNull().default("CANDIDATE"),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
    mfaEnabled: boolean("mfa_enabled").notNull().default(false),
    sessionVersion: integer("session_version").notNull().default(1),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_users_role").on(table.role),
    index("idx_users_status").on(table.status),
  ],
);

export const mfaSecrets = pgTable("mfa_secrets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  totpSecretEncrypted: text("totp_secret_encrypted").notNull(),
  backupCodesHashes: jsonb("backup_codes_hashes").$type<string[]>().notNull().default([]),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userConsents = pgTable(
  "user_consents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    consentType: varchar("consent_type", { length: 64 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
    granted: boolean("granted").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
  },
  (table) => [uniqueIndex("uq_user_consent_type").on(table.userId, table.consentType)],
);

export const ndpaDeletionLogs = pgTable("ndpa_deletion_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  anonymizedUserHash: varchar("anonymized_user_hash", { length: 64 }).notNull(),
  roleAtDeletion: varchar("role_at_deletion", { length: 32 }).notNull(),
  reason: text("reason"),
  erasedEntitiesSummary: jsonb("erased_entities_summary")
    .$type<Record<string, number>>()
    .notNull(),
  anonymizedInvoicesCount: integer("anonymized_invoices_count").notNull().default(0),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});
