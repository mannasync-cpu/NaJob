import {
  academyPrograms,
  applications,
  auditLogs,
  candidateProfiles,
  careerOrders,
  careerServices,
  communityComments,
  communityPosts,
  cvFiles,
  emailOutbox,
  employers,
  enquiriesBookings,
  hrPackages,
  invoices,
  jobAlerts,
  jobs,
  mfaSecrets,
  ndpaDeletionLogs,
  partnershipTiers,
  paymentTransactions,
  paymentWebhookEvents,
  refundLogs,
  savedJobs,
  talentProfiles,
  userConsents,
  users,
} from "../../packages/db/src/index.js";

/**
 * Exact parent-before-child topological order across all 26 tables in @xjobs/db.
 * Level 0: Independent root/catalog/log tables
 * Level 1: Direct dependents on users
 * Level 2: Dependents on Level 1 tables (employers, career_services, cv_files, community_posts, payment_transactions)
 * Level 3: Leaf junction/application tables (jobs + users + cv_files)
 */
const RAW_TABLE_SPECS = [
  // Level 0 (7 tables)
  {
    name: "users",
    table: users,
    dateColumns: ["retentionExpiresAt", "createdAt", "updatedAt"],
  },
  {
    name: "ndpa_deletion_logs",
    table: ndpaDeletionLogs,
    dateColumns: ["deletedAt"],
  },
  {
    name: "career_services",
    table: careerServices,
    dateColumns: ["createdAt"],
  },
  {
    name: "academy_programs",
    table: academyPrograms,
    dateColumns: ["createdAt"],
  },
  {
    name: "hr_packages",
    table: hrPackages,
    dateColumns: ["createdAt"],
  },
  {
    name: "partnership_tiers",
    table: partnershipTiers,
    dateColumns: ["createdAt"],
  },
  {
    name: "payment_webhook_events",
    table: paymentWebhookEvents,
    dateColumns: ["processedAt"],
  },

  // Level 1 (12 tables)
  {
    name: "mfa_secrets",
    table: mfaSecrets,
    dateColumns: ["verifiedAt", "createdAt", "updatedAt"],
  },
  {
    name: "user_consents",
    table: userConsents,
    dateColumns: ["grantedAt", "withdrawnAt"],
  },
  {
    name: "candidate_profiles",
    table: candidateProfiles,
    dateColumns: ["createdAt", "updatedAt"],
  },
  {
    name: "cv_files",
    table: cvFiles,
    dateColumns: ["uploadedAt"],
  },
  {
    name: "job_alerts",
    table: jobAlerts,
    dateColumns: ["lastTriggeredAt", "createdAt"],
  },
  {
    name: "employers",
    table: employers,
    dateColumns: ["verifiedAt", "createdAt", "updatedAt"],
  },
  {
    name: "talent_profiles",
    table: talentProfiles,
    dateColumns: ["createdAt", "updatedAt"],
  },
  {
    name: "community_posts",
    table: communityPosts,
    dateColumns: ["createdAt", "updatedAt"],
  },
  {
    name: "enquiries_bookings",
    table: enquiriesBookings,
    dateColumns: ["preferredDate", "createdAt", "updatedAt"],
  },
  {
    name: "payment_transactions",
    table: paymentTransactions,
    dateColumns: ["verifiedAt", "createdAt", "updatedAt"],
  },
  {
    name: "email_outbox",
    table: emailOutbox,
    dateColumns: ["sentAt", "createdAt"],
  },
  {
    name: "audit_logs",
    table: auditLogs,
    dateColumns: ["createdAt"],
  },

  // Level 2 (5 tables)
  {
    name: "jobs",
    table: jobs,
    dateColumns: ["applicationDeadline", "publishedAt", "createdAt", "updatedAt"],
  },
  {
    name: "career_orders",
    table: careerOrders,
    dateColumns: ["createdAt", "updatedAt"],
  },
  {
    name: "community_comments",
    table: communityComments,
    dateColumns: ["createdAt"],
  },
  {
    name: "invoices",
    table: invoices,
    dateColumns: ["anonymizedAt", "issuedAt"],
  },
  {
    name: "refund_logs",
    table: refundLogs,
    dateColumns: ["createdAt"],
  },

  // Level 3 (2 tables)
  {
    name: "saved_jobs",
    table: savedJobs,
    dateColumns: ["createdAt"],
  },
  {
    name: "applications",
    table: applications,
    dateColumns: ["appliedAt", "updatedAt"],
  },
] as const;

export type TableBackupSpec = (typeof RAW_TABLE_SPECS)[number];
export const TABLE_SPECS: readonly TableBackupSpec[] = RAW_TABLE_SPECS;

export const INSERT_ORDER: readonly TableBackupSpec[] = TABLE_SPECS;
export const DELETE_ORDER: readonly TableBackupSpec[] = [...TABLE_SPECS].reverse();

export function rehydrateRowDates(
  spec: TableBackupSpec,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  for (const col of spec.dateColumns) {
    const val = copy[col];
    if (typeof val === "string") {
      const parsed = new Date(val);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid ISO timestamp in ${spec.name}.${col}: ${val}`);
      }
      copy[col] = parsed;
    }
  }
  return copy;
}
