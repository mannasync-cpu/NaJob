import { createHash } from "node:crypto";
import { count, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbHandle, createDb } from "../client.js";
import {
  academyPrograms,
  applications,
  candidateProfiles,
  careerOrders,
  careerServices,
  communityPosts,
  cvFiles,
  employers,
  enquiriesBookings,
  hrPackages,
  invoices,
  jobs,
  ndpaDeletionLogs,
  partnershipTiers,
  paymentTransactions,
  paymentWebhookEvents,
  savedJobs,
  talentProfiles,
  userConsents,
  users,
} from "../schema/index.js";
import { seedDatabase } from "../seed.js";

const EXPECTED_TABLES = [
  "academy_programs",
  "applications",
  "audit_logs",
  "candidate_profiles",
  "career_orders",
  "career_services",
  "community_comments",
  "community_posts",
  "cv_files",
  "email_outbox",
  "employers",
  "enquiries_bookings",
  "hr_packages",
  "invoices",
  "job_alerts",
  "jobs",
  "mfa_secrets",
  "ndpa_deletion_logs",
  "partnership_tiers",
  "payment_transactions",
  "payment_webhook_events",
  "refund_logs",
  "saved_jobs",
  "talent_profiles",
  "user_consents",
  "users",
];

let handle: DbHandle;

beforeAll(async () => {
  handle = await createDb({ mode: "pglite" });
  await handle.migrate();
});

afterAll(async () => {
  await handle.close();
});

describe("@xjobs/db migrations & 26-table schema", () => {
  it("applies real SQL migrations creating all 26 PostgreSQL tables", async () => {
    const result = await handle.db.execute(
      sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    const tableNames = (result.rows as Array<{ table_name: string }>).map((r) => r.table_name);
    expect(tableNames).toEqual(EXPECTED_TABLES);
    expect(tableNames).toHaveLength(26);
  });
});

describe("@xjobs/db Nigerian seed data & idempotency", () => {
  it("seeds Nigerian employers, jobs, career services, academy, HR, partnerships idempotently", async () => {
    await seedDatabase(handle.db);
    await seedDatabase(handle.db);

    const [empCount] = await handle.db.select({ value: count() }).from(employers);
    const [jobCount] = await handle.db.select({ value: count() }).from(jobs);
    const [svcCount] = await handle.db.select({ value: count() }).from(careerServices);
    const [acadCount] = await handle.db.select({ value: count() }).from(academyPrograms);
    const [hrCount] = await handle.db.select({ value: count() }).from(hrPackages);
    const [partCount] = await handle.db.select({ value: count() }).from(partnershipTiers);
    const [talentCount] = await handle.db.select({ value: count() }).from(talentProfiles);
    const [postCount] = await handle.db.select({ value: count() }).from(communityPosts);

    expect(empCount?.value).toBe(4);
    expect(jobCount?.value).toBe(8);
    expect(svcCount?.value).toBe(8);
    expect(acadCount?.value).toBe(10);
    expect(hrCount?.value).toBe(8);
    expect(partCount?.value).toBe(6);
    expect(talentCount?.value).toBe(2);
    expect(postCount?.value).toBe(3);

    const nyscJobs = await handle.db
      .select()
      .from(jobs)
      .where(eq(jobs.employmentType, "NYSC"));
    expect(nyscJobs).toHaveLength(1);

    const intlJobs = await handle.db
      .select()
      .from(jobs)
      .where(eq(jobs.workMode, "INTERNATIONAL"));
    expect(intlJobs).toHaveLength(1);
    expect(intlJobs[0]?.salaryCurrency).toBe("USD");
  });

  it("refuses default test seeding when NODE_ENV=production", async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(seedDatabase(handle.db)).rejects.toThrow(/NODE_ENV=production/);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});

describe("@xjobs/db unique constraints, CRUD & NDPA erasure", () => {
  it("enforces unique constraints on payment_webhook_events, invoices, applications, and saved_jobs", async () => {
    const [candidate] = await handle.db
      .select()
      .from(users)
      .where(eq(users.email, "adaeze.candidate@example.ng"))
      .limit(1);
    const [job] = await handle.db.select().from(jobs).limit(1);
    expect(candidate).toBeDefined();
    expect(job).toBeDefined();

    await handle.db.insert(savedJobs).values({
      candidateId: candidate!.id,
      jobId: job!.id,
    });
    await expect(
      handle.db.insert(savedJobs).values({
        candidateId: candidate!.id,
        jobId: job!.id,
      }),
    ).rejects.toThrow();

    await handle.db.insert(applications).values({
      candidateId: candidate!.id,
      jobId: job!.id,
      coverNote: "Interested in Lagos role",
    });
    await expect(
      handle.db.insert(applications).values({
        candidateId: candidate!.id,
        jobId: job!.id,
        coverNote: "Duplicate application",
      }),
    ).rejects.toThrow();

    await handle.db.insert(paymentWebhookEvents).values({
      provider: "paystack",
      eventId: "evt_paystack_unique_001",
      eventType: "charge.success",
      reference: "XJB-REF-001",
      signatureValid: true,
      payload: { event: "charge.success" },
    });
    await expect(
      handle.db.insert(paymentWebhookEvents).values({
        provider: "paystack",
        eventId: "evt_paystack_unique_001",
        eventType: "charge.success",
        reference: "XJB-REF-001",
        signatureValid: true,
        payload: { event: "charge.success" },
      }),
    ).rejects.toThrow();

    const [tx1] = await handle.db
      .insert(paymentTransactions)
      .values({
        userId: candidate!.id,
        reference: "XJB-TX-001",
        provider: "paystack",
        entityType: "CAREER_ORDER",
        entityId: job!.id,
        amountMinor: 2500000,
        currency: "NGN",
        status: "PAID",
      })
      .returning();

    const [tx2] = await handle.db
      .insert(paymentTransactions)
      .values({
        userId: candidate!.id,
        reference: "XJB-TX-002",
        provider: "paystack",
        entityType: "CAREER_ORDER",
        entityId: job!.id,
        amountMinor: 2500000,
        currency: "NGN",
        status: "PAID",
      })
      .returning();

    await handle.db.insert(invoices).values({
      transactionId: tx1!.id,
      userId: candidate!.id,
      invoiceNumber: "INV-2026-0001",
      fiscalYear: 2026,
      sequenceNumber: 1,
      customerName: candidate!.fullName,
      customerEmail: candidate!.email,
      lineItems: [
        {
          description: "Professional CV Writing",
          quantity: 1,
          unitPriceMinor: 2500000,
          totalMinor: 2500000,
        },
      ],
      subtotalMinor: 2500000,
      taxMinor: 0,
      totalMinor: 2500000,
      currency: "NGN",
    });

    await expect(
      handle.db.insert(invoices).values({
        transactionId: tx2!.id,
        userId: candidate!.id,
        invoiceNumber: "INV-2026-0001",
        fiscalYear: 2026,
        sequenceNumber: 2,
        customerName: candidate!.fullName,
        customerEmail: candidate!.email,
        lineItems: [],
        subtotalMinor: 2500000,
        taxMinor: 0,
        totalMinor: 2500000,
        currency: "NGN",
      }),
    ).rejects.toThrow();

    await expect(
      handle.db.insert(invoices).values({
        transactionId: tx2!.id,
        userId: candidate!.id,
        invoiceNumber: "INV-2026-0099",
        fiscalYear: 2026,
        sequenceNumber: 1,
        customerName: candidate!.fullName,
        customerEmail: candidate!.email,
        lineItems: [],
        subtotalMinor: 2500000,
        taxMinor: 0,
        totalMinor: 2500000,
        currency: "NGN",
      }),
    ).rejects.toThrow();
  });

  it("supports NDPA user deletion cascading PII while preserving anonymized statutory invoices", async () => {
    const [erasureUser] = await handle.db
      .insert(users)
      .values({
        email: "ndpa.erasure@example.ng",
        passwordHash: "scrypt$00112233$44556677",
        fullName: "Chinedu Erasure Test",
        role: "CANDIDATE",
      })
      .returning();

    await handle.db.insert(userConsents).values({
      userId: erasureUser!.id,
      consentType: "PRIVACY_NOTICE",
      version: "1.0.0",
      granted: true,
    });

    await handle.db.insert(candidateProfiles).values({
      userId: erasureUser!.id,
      headline: "Accountant",
      location: "Abuja (FCT)",
      skills: ["IFRS", "Taxation"],
    });

    const [cv] = await handle.db
      .insert(cvFiles)
      .values({
        userId: erasureUser!.id,
        originalFilename: "chinedu-cv.pdf",
        storageKey: "cvs/chinedu-erasure-cv.pdf",
        mimeType: "application/pdf",
        sizeBytes: 120000,
        sha256: "a".repeat(64),
      })
      .returning();

    const [svc] = await handle.db.select().from(careerServices).limit(1);
    const [order] = await handle.db
      .insert(careerOrders)
      .values({
        orderNumber: "ORD-NDPA-001",
        userId: erasureUser!.id,
        serviceId: svc!.id,
        cvFileId: cv!.id,
        amountMinor: 2000000,
        currency: "NGN",
        paymentStatus: "PAID",
      })
      .returning();

    const [tx] = await handle.db
      .insert(paymentTransactions)
      .values({
        userId: erasureUser!.id,
        reference: "XJB-NDPA-TX-001",
        provider: "sandbox",
        entityType: "CAREER_ORDER",
        entityId: order!.id,
        amountMinor: 2000000,
        currency: "NGN",
        status: "PAID",
      })
      .returning();

    await handle.db.insert(invoices).values({
      transactionId: tx!.id,
      userId: erasureUser!.id,
      invoiceNumber: "INV-2026-0002",
      fiscalYear: 2026,
      sequenceNumber: 2,
      customerName: erasureUser!.fullName,
      customerEmail: erasureUser!.email,
      lineItems: [
        {
          description: "ATS-Friendly CV Rewrite",
          quantity: 1,
          unitPriceMinor: 2000000,
          totalMinor: 2000000,
        },
      ],
      subtotalMinor: 2000000,
      taxMinor: 0,
      totalMinor: 2000000,
      currency: "NGN",
    });

    await handle.db.insert(enquiriesBookings).values({
      userId: erasureUser!.id,
      domain: "ACADEMY",
      submissionType: "ENQUIRY",
      fullName: erasureUser!.fullName,
      email: erasureUser!.email,
      message: "Cohort inquiry",
    });

    const erasedAt = new Date();
    const anonymizedCount = await handle.db.transaction(async (trx) => {
      const anonymized = await trx
        .update(invoices)
        .set({
          customerName: "Anonymized User",
          customerEmail: "anonymized@ndpa.local",
          isAnonymized: true,
          anonymizedAt: erasedAt,
        })
        .where(eq(invoices.userId, erasureUser!.id))
        .returning({ id: invoices.id });

      await trx.insert(ndpaDeletionLogs).values({
        anonymizedUserHash: createHash("sha256")
          .update(`${erasureUser!.id}:${erasureUser!.email}`)
          .digest("hex"),
        roleAtDeletion: erasureUser!.role,
        reason: "Self-service NDPA erasure test",
        erasedEntitiesSummary: { userConsents: 1, candidateProfiles: 1, cvFiles: 1 },
        anonymizedInvoicesCount: anonymized.length,
        deletedAt: erasedAt,
      });

      await trx.delete(users).where(eq(users.id, erasureUser!.id));
      return anonymized.length;
    });

    expect(anonymizedCount).toBe(1);

    const remainingUser = await handle.db
      .select()
      .from(users)
      .where(eq(users.id, erasureUser!.id));
    expect(remainingUser).toHaveLength(0);

    const remainingConsents = await handle.db
      .select()
      .from(userConsents)
      .where(eq(userConsents.userId, erasureUser!.id));
    expect(remainingConsents).toHaveLength(0);

    const remainingCvs = await handle.db
      .select()
      .from(cvFiles)
      .where(eq(cvFiles.userId, erasureUser!.id));
    expect(remainingCvs).toHaveLength(0);

    const preservedInvoices = await handle.db
      .select()
      .from(invoices)
      .where(eq(invoices.invoiceNumber, "INV-2026-0002"));
    expect(preservedInvoices).toHaveLength(1);
    expect(preservedInvoices[0]?.userId).toBeNull();
    expect(preservedInvoices[0]?.isAnonymized).toBe(true);
    expect(preservedInvoices[0]?.customerName).toBe("Anonymized User");
    expect(preservedInvoices[0]?.customerEmail).toBe("anonymized@ndpa.local");

    const logs = await handle.db.select().from(ndpaDeletionLogs);
    expect(logs.length).toBeGreaterThanOrEqual(1);
  });
});
