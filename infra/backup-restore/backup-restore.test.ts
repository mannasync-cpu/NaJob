import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRAND_CONFIG } from "../../packages/config/src/index.js";
import {
  academyPrograms,
  applications,
  auditLogs,
  careerOrders,
  careerServices,
  communityComments,
  communityPosts,
  createDb,
  cvFiles,
  emailOutbox,
  employers,
  enquiriesBookings,
  invoices,
  jobAlerts,
  jobs,
  mfaSecrets,
  ndpaDeletionLogs,
  paymentTransactions,
  paymentWebhookEvents,
  refundLogs,
  savedJobs,
  seedDatabase,
  users,
} from "../../packages/db/src/index.js";
import { createEncryptedBackup, type UploadsBundlePayload } from "./backup.js";
import {
  ARCHIVE_MAGIC,
  BACKUP_MANIFEST_VERSION,
  HEADER_BYTES,
  UPLOADS_BUNDLE_FORMAT,
  buildManifest,
  encryptPayload,
  sha256Hex,
  verifyBackupFiles,
} from "./crypto-envelope.js";
import { restoreEncryptedBackup } from "./restore.js";
import { DELETE_ORDER, TABLE_SPECS } from "./schema-order.js";

const TEST_PASSPHRASE = "bvodac-m5-2-recovery-test-key-2026-strong";
const WRONG_PASSPHRASE = "wrong-recovery-key-9999999999999999999";

describe("Encrypted backup & restore recovery drill (all 26 tables)", () => {
  let tempRoot: string;
  let dbDir: string;
  let uploadsDir: string;
  let restoredUploadsDir: string;
  let backupArchivePath: string;
  let backupManifestPath: string;
  let tamperedArchivePath: string;

  let expectedCounts: Record<string, number> = {};
  let expectedInvoiceNumber = "";
  let expectedInvoiceLineItemDesc = "";
  let expectedAuditAction = "";
  let expectedCvSha256 = "";

  beforeAll(async () => {
    tempRoot = mkdtempSync(join(tmpdir(), "xjobs-backup-restore-test-"));
    dbDir = join(tempRoot, "pglite-db");
    uploadsDir = join(tempRoot, "uploads");
    restoredUploadsDir = join(tempRoot, "restored-uploads");
    backupArchivePath = join(tempRoot, "artifacts", "snapshot.xjbak");
    backupManifestPath = `${backupArchivePath}.manifest.json`;
    tamperedArchivePath = join(tempRoot, "artifacts", "tampered.xjbak");

    mkdirSync(join(uploadsDir, "cvs"), { recursive: true });
    const samplePdf = Buffer.from("%PDF-1.4\n%BVODAC test CV payload\n%%EOF\n", "utf8");
    expectedCvSha256 = createHash("sha256").update(samplePdf).digest("hex");
    writeFileSync(join(uploadsDir, "cvs", "sample-cv.pdf"), samplePdf);

    const handle = await createDb({ mode: "pglite", dataDir: dbDir });
    try {
      await handle.migrate();
      await seedDatabase(handle.db);

      const allUsers = await handle.db.select().from(users);
      const superAdmin = allUsers.find((u) => u.role === "SUPER_ADMIN");
      const candidate = allUsers.find((u) => u.role === "CANDIDATE");
      const employerUser = allUsers.find((u) => u.role === "EMPLOYER");
      expect(superAdmin).toBeDefined();
      expect(candidate).toBeDefined();
      expect(employerUser).toBeDefined();

      const [firstJob] = await handle.db.select().from(jobs).limit(1);
      const [firstService] = await handle.db.select().from(careerServices).limit(1);
      const [firstPost] = await handle.db.select().from(communityPosts).limit(1);
      const [firstProgram] = await handle.db.select().from(academyPrograms).limit(1);
      expect(firstJob).toBeDefined();
      expect(firstService).toBeDefined();
      expect(firstPost).toBeDefined();
      expect(firstProgram).toBeDefined();

      await handle.db.insert(mfaSecrets).values({
        userId: superAdmin!.id,
        totpSecretEncrypted: "iv12:tag16:encryptedTotpSecretPayload",
        backupCodesHashes: ["scrypt$salt1$hash1", "scrypt$salt2$hash2"],
        verifiedAt: new Date("2026-10-01T08:00:00Z"),
      });

      await handle.db.insert(ndpaDeletionLogs).values({
        anonymizedUserHash: "a".repeat(64),
        roleAtDeletion: "CANDIDATE",
        reason: "User requested NDPA erasure",
        erasedEntitiesSummary: { cvFiles: 1, jobAlerts: 1, savedJobs: 1 },
        anonymizedInvoicesCount: 0,
      });

      const [cvRow] = await handle.db
        .insert(cvFiles)
        .values({
          userId: candidate!.id,
          originalFilename: "sample-cv.pdf",
          storageKey: "cvs/sample-cv.pdf",
          mimeType: "application/pdf",
          sizeBytes: samplePdf.length,
          sha256: expectedCvSha256,
          isPrimary: true,
        })
        .returning();

      await handle.db.insert(jobAlerts).values({
        candidateId: candidate!.id,
        name: "Lagos FinTech Engineering",
        keywords: "TypeScript",
        location: "Lagos",
        workMode: "HYBRID",
        employmentType: "FULL_TIME",
        minSalaryNgn: 600000,
        frequency: "DAILY",
        isActive: true,
      });

      await handle.db.insert(savedJobs).values({
        candidateId: candidate!.id,
        jobId: firstJob!.id,
      });

      await handle.db.insert(applications).values({
        jobId: firstJob!.id,
        candidateId: candidate!.id,
        cvFileId: cvRow!.id,
        coverNote: "Ready to contribute immediately.",
        expectedSalaryMinor: 90000000,
        currency: "NGN",
        status: "SUBMITTED",
      });

      const [orderRow] = await handle.db
        .insert(careerOrders)
        .values({
          orderNumber: "ORD-2026-0001",
          userId: candidate!.id,
          serviceId: firstService!.id,
          cvFileId: cvRow!.id,
          amountMinor: firstService!.priceMinor,
          currency: firstService!.currency,
          paymentStatus: "PAID",
          deliveryStatus: "IN_PROGRESS",
          targetRole: "Senior Backend Engineer",
        })
        .returning();

      await handle.db.insert(communityComments).values({
        postId: firstPost!.id,
        authorId: candidate!.id,
        authorNameSnapshot: candidate!.fullName,
        body: "Very helpful career guidance.",
        status: "PUBLISHED",
      });

      await handle.db.insert(enquiriesBookings).values({
        userId: employerUser!.id,
        domain: "ACADEMY",
        submissionType: "BOOKING",
        referenceEntityId: firstProgram!.id,
        fullName: employerUser!.fullName,
        email: employerUser!.email,
        organisation: "LagosPay Technologies",
        subject: "Cohort booking",
        preferredDate: new Date("2026-12-15T09:00:00Z"),
        participantCount: 12,
        deliveryMode: "HYBRID",
        metadata: { quotedAmountMinor: 25000000 },
        status: "SCHEDULED",
      });

      const [txRow] = await handle.db
        .insert(paymentTransactions)
        .values({
          userId: candidate!.id,
          reference: "XJ-DRILL-2026-0001",
          provider: "paystack",
          providerReference: "PSK-DRILL-001",
          entityType: "CAREER_ORDER",
          entityId: orderRow!.id,
          amountMinor: firstService!.priceMinor,
          currency: "NGN",
          status: "PAID",
          verifiedAt: new Date("2026-10-02T12:30:00Z"),
          rawResponse: { status: "success", channel: "card" },
        })
        .returning();

      await handle.db.insert(paymentWebhookEvents).values({
        provider: "paystack",
        eventId: "evt_drill_001",
        eventType: "charge.success",
        reference: "XJ-DRILL-2026-0001",
        signatureValid: true,
        payload: { event: "charge.success", data: { reference: "XJ-DRILL-2026-0001" } },
      });

      expectedInvoiceNumber = "INV-2026-0001";
      expectedInvoiceLineItemDesc = firstService!.title;
      await handle.db.insert(invoices).values({
        transactionId: txRow!.id,
        userId: candidate!.id,
        invoiceNumber: expectedInvoiceNumber,
        fiscalYear: 2026,
        sequenceNumber: 1,
        customerName: candidate!.fullName,
        customerEmail: candidate!.email,
        lineItems: [
          {
            description: expectedInvoiceLineItemDesc,
            quantity: 1,
            unitPriceMinor: firstService!.priceMinor,
            totalMinor: firstService!.priceMinor,
          },
        ],
        subtotalMinor: firstService!.priceMinor,
        taxMinor: 0,
        totalMinor: firstService!.priceMinor,
        currency: "NGN",
        status: "ISSUED",
        isAnonymized: false,
      });

      await handle.db.insert(refundLogs).values({
        transactionId: txRow!.id,
        processedByUserId: superAdmin!.id,
        processedByRole: "FINANCE_ADMIN",
        amountMinor: 500000,
        currency: "NGN",
        reason: "Goodwill partial refund drill",
        status: "RECORDED",
        providerRefundRef: "RF-DRILL-001",
      });

      await handle.db.insert(emailOutbox).values({
        userId: candidate!.id,
        recipientEmail: candidate!.email,
        templateKey: "payment_receipt",
        subject: `Receipt ${expectedInvoiceNumber}`,
        bodyText: "Thank you for your payment.",
        bodyHtml: "<p>Thank you for your payment.</p>",
        provider: "sandbox",
        status: "SENT",
        sentAt: new Date("2026-10-02T12:31:00Z"),
      });

      expectedAuditAction = "RECOVERY_DRILL_BASELINE";
      await handle.db.insert(auditLogs).values({
        actorUserId: superAdmin!.id,
        actorRole: superAdmin!.role,
        action: expectedAuditAction,
        resourceType: "system",
        resourceId: "drill-baseline",
        ipAddress: "127.0.0.1",
        details: { tableCount: TABLE_SPECS.length },
      });

      // Capture exact pre-backup row counts across all 26 tables
      for (const spec of TABLE_SPECS) {
        const rows = await handle.db.select().from(spec.table);
        expect(rows.length, `Table ${spec.name} should have >= 1 row`).toBeGreaterThanOrEqual(1);
        expectedCounts[spec.name] = rows.length;
      }
      expect(Object.keys(expectedCounts)).toHaveLength(26);
    } finally {
      await handle.close();
    }
  });

  afterAll(() => {
    if (tempRoot && existsSync(tempRoot)) {
      rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("creates an encrypted archive + SHA-256 manifest, rejects 1-byte tamper & wrong key, wipes all 26 tables, and restores 100% data integrity", async () => {
    // 1. Create encrypted backup of DB + uploads
    const backupRes = await createEncryptedBackup({
      engine: "logical-snapshot",
      dbMode: "pglite",
      pgliteDataDir: dbDir,
      outputPath: backupArchivePath,
      manifestPath: backupManifestPath,
      encryptionKey: TEST_PASSPHRASE,
      uploadsDir,
    });

    expect(existsSync(backupRes.archivePath)).toBe(true);
    expect(existsSync(backupRes.manifestPath)).toBe(true);
    expect(backupRes.uploadsArchivePath && existsSync(backupRes.uploadsArchivePath)).toBe(true);
    expect(backupRes.manifest.productName).toBe(BRAND_CONFIG.productName);
    expect(backupRes.manifest.cipher).toBe("aes-256-gcm");
    expect(backupRes.manifest.tableCounts).toEqual(expectedCounts);

    // Confirm ciphertext does not expose plaintext JSON or emails
    const rawArchive = readFileSync(backupArchivePath);
    expect(rawArchive.subarray(0, ARCHIVE_MAGIC.length).equals(ARCHIVE_MAGIC)).toBe(true);
    expect(rawArchive.includes(Buffer.from("Adaeze Nwachukwu"))).toBe(false);
    expect(rawArchive.includes(Buffer.from(expectedInvoiceNumber))).toBe(false);

    // Standalone verify helper passes
    const verified = verifyBackupFiles(backupArchivePath, backupManifestPath, TEST_PASSPHRASE);
    expect(verified.valid).toBe(true);
    expect(verified.manifest.totalRows).toBe(backupRes.manifest.totalRows);

    // 2. Tamper test: flip 1 byte in encrypted payload region & reject without mutating DB
    const tamperedBytes = Buffer.from(rawArchive);
    const flipIndex = Math.min(HEADER_BYTES + 10, tamperedBytes.length - 1);
    tamperedBytes[flipIndex] = (tamperedBytes[flipIndex]! ^ 0xff) & 0xff;
    writeFileSync(tamperedArchivePath, tamperedBytes);

    await expect(
      restoreEncryptedBackup({
        archivePath: tamperedArchivePath,
        manifestPath: backupManifestPath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: dbDir,
      }),
    ).rejects.toThrow(/integrity|authentication|tampered/i);

    // Wrong passphrase rejection
    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: backupManifestPath,
        encryptionKey: WRONG_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: dbDir,
      }),
    ).rejects.toThrow(/authentication|wrong encryption key/i);

    // 3. Disaster simulation: wipe all 26 tables and remove uploads
    const wipeHandle = await createDb({ mode: "pglite", dataDir: dbDir });
    try {
      await wipeHandle.db.transaction(async (tx) => {
        for (const spec of DELETE_ORDER) {
          await tx.delete(spec.table);
        }
      });
      for (const spec of TABLE_SPECS) {
        const remaining = await wipeHandle.db.select().from(spec.table);
        expect(remaining).toHaveLength(0);
      }
    } finally {
      await wipeHandle.close();
    }
    rmSync(uploadsDir, { recursive: true, force: true });
    expect(existsSync(uploadsDir)).toBe(false);

    // 4. Restore from encrypted backup
    const restoreRes = await restoreEncryptedBackup({
      archivePath: backupArchivePath,
      manifestPath: backupManifestPath,
      encryptionKey: TEST_PASSPHRASE,
      dbMode: "pglite",
      pgliteDataDir: dbDir,
      uploadsArchivePath: backupRes.uploadsArchivePath,
      uploadsRestoreDir: restoredUploadsDir,
    });

    expect(restoreRes.restoredCounts).toEqual(expectedCounts);
    expect(restoreRes.totalRestoredRows).toBe(backupRes.manifest.totalRows);
    expect(restoreRes.restoredUploadFiles).toBe(1);

    // 5. Deep verification of all 26 tables + JSONB + Date types + upload file SHA-256
    const verifyHandle = await createDb({ mode: "pglite", dataDir: dbDir });
    try {
      for (const spec of TABLE_SPECS) {
        const rows = await verifyHandle.db.select().from(spec.table);
        expect(rows.length, `Restored count mismatch for ${spec.name}`).toBe(
          expectedCounts[spec.name],
        );
      }

      const [restoredInvoice] = await verifyHandle.db.select().from(invoices).limit(1);
      expect(restoredInvoice?.invoiceNumber).toBe(expectedInvoiceNumber);
      expect(restoredInvoice?.issuedAt).toBeInstanceOf(Date);
      expect(restoredInvoice?.lineItems[0]?.description).toBe(expectedInvoiceLineItemDesc);

      const [restoredAudit] = await verifyHandle.db.select().from(auditLogs).limit(1);
      expect(restoredAudit?.action).toBe(expectedAuditAction);
      expect(restoredAudit?.createdAt).toBeInstanceOf(Date);

      const [restoredEmp] = await verifyHandle.db.select().from(employers).limit(1);
      expect(restoredEmp?.createdAt).toBeInstanceOf(Date);
    } finally {
      await verifyHandle.close();
    }

    const restoredPdf = readFileSync(join(restoredUploadsDir, "cvs", "sample-cv.pdf"));
    expect(createHash("sha256").update(restoredPdf).digest("hex")).toBe(expectedCvSha256);
  });

  it("rejects .manifest.json with missing or emptied plaintextSha256 / ciphertextSha256 without mutating target DB", async () => {
    const sentinelDbDir = join(tempRoot, "sentinel-sha-db");
    const sentinelAction = "SENTINEL_INTACT_SHA_CHECK";
    const sentinelHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      await sentinelHandle.migrate();
      await sentinelHandle.db.insert(auditLogs).values({
        actorRole: "SUPER_ADMIN",
        action: sentinelAction,
        resourceType: "system",
        resourceId: "sentinel-1",
      });
    } finally {
      await sentinelHandle.close();
    }

    const originalManifest = JSON.parse(readFileSync(backupManifestPath, "utf8")) as Record<
      string,
      unknown
    >;

    const strippedPlainManifestPath = join(tempRoot, "artifacts", "stripped-plain.manifest.json");
    const strippedPlain = { ...originalManifest };
    delete strippedPlain["plaintextSha256"];
    writeFileSync(strippedPlainManifestPath, JSON.stringify(strippedPlain, null, 2));

    const emptyCipherManifestPath = join(tempRoot, "artifacts", "empty-cipher.manifest.json");
    writeFileSync(
      emptyCipherManifestPath,
      JSON.stringify({ ...originalManifest, ciphertextSha256: "" }, null, 2),
    );

    expect(() =>
      verifyBackupFiles(backupArchivePath, strippedPlainManifestPath, TEST_PASSPHRASE),
    ).toThrow(/plaintextSha256/i);
    expect(() =>
      verifyBackupFiles(backupArchivePath, emptyCipherManifestPath, TEST_PASSPHRASE),
    ).toThrow(/ciphertextSha256/i);

    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: strippedPlainManifestPath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: sentinelDbDir,
      }),
    ).rejects.toThrow(/plaintextSha256/i);

    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: emptyCipherManifestPath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: sentinelDbDir,
      }),
    ).rejects.toThrow(/ciphertextSha256/i);

    // Confirm sentinel DB was never wiped or mutated
    const checkHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      const logs = await checkHandle.db.select().from(auditLogs);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.action).toBe(sentinelAction);
      const userRows = await checkHandle.db.select().from(users);
      expect(userRows).toHaveLength(0);
    } finally {
      await checkHandle.close();
    }
  });

  it("rejects .manifest.json with tampered tableCounts or totalRows without mutating target DB", async () => {
    const sentinelDbDir = join(tempRoot, "sentinel-counts-db");
    const sentinelAction = "SENTINEL_INTACT_COUNTS_CHECK";
    const sentinelHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      await sentinelHandle.migrate();
      await sentinelHandle.db.insert(auditLogs).values({
        actorRole: "SUPER_ADMIN",
        action: sentinelAction,
        resourceType: "system",
        resourceId: "sentinel-2",
      });
    } finally {
      await sentinelHandle.close();
    }

    const originalManifest = JSON.parse(readFileSync(backupManifestPath, "utf8")) as {
      tableCounts: Record<string, number>;
      totalRows: number;
      [k: string]: unknown;
    };

    // Case A: tableCounts.users altered alongside totalRows so manifest internal sum matches, but disagrees with snapshot
    const tamperedBothPath = join(tempRoot, "artifacts", "tampered-both.manifest.json");
    const tamperedCounts = { ...originalManifest.tableCounts, users: 99999 };
    const tamperedSum = Object.values(tamperedCounts).reduce((a, b) => a + b, 0);
    writeFileSync(
      tamperedBothPath,
      JSON.stringify(
        { ...originalManifest, tableCounts: tamperedCounts, totalRows: tamperedSum },
        null,
        2,
      ),
    );

    // Case B: totalRows alone altered (inconsistent with tableCounts)
    const tamperedTotalPath = join(tempRoot, "artifacts", "tampered-total.manifest.json");
    writeFileSync(
      tamperedTotalPath,
      JSON.stringify({ ...originalManifest, totalRows: originalManifest.totalRows + 1 }, null, 2),
    );

    // Case C: unknown extra table key in tableCounts
    const extraTablePath = join(tempRoot, "artifacts", "tampered-extra-table.manifest.json");
    writeFileSync(
      extraTablePath,
      JSON.stringify(
        {
          ...originalManifest,
          tableCounts: { ...originalManifest.tableCounts, rogue_table: 0 },
        },
        null,
        2,
      ),
    );

    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: tamperedBothPath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: sentinelDbDir,
      }),
    ).rejects.toThrow(/tableCounts mismatch/i);

    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: tamperedTotalPath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: sentinelDbDir,
      }),
    ).rejects.toThrow(/totalRows/i);

    await expect(
      restoreEncryptedBackup({
        archivePath: backupArchivePath,
        manifestPath: extraTablePath,
        encryptionKey: TEST_PASSPHRASE,
        dbMode: "pglite",
        pgliteDataDir: sentinelDbDir,
      }),
    ).rejects.toThrow(/Unknown table/i);

    // Confirm sentinel DB was never wiped or mutated
    const checkHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      const logs = await checkHandle.db.select().from(auditLogs);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.action).toBe(sentinelAction);
      const userRows = await checkHandle.db.select().from(users);
      expect(userRows).toHaveLength(0);
    } finally {
      await checkHandle.close();
    }
  });

  it("rejects upload bundle relativePath '' and '.' via assertContainedPath without mutating uploadsDir", async () => {
    const sentinelDbDir = join(tempRoot, "sentinel-uploads-db");
    const sentinelHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      await sentinelHandle.migrate();
    } finally {
      await sentinelHandle.close();
    }

    for (const [idx, badPath] of ["", ".", "   ", "../escape.txt"].entries()) {
      const payloadBytes = Buffer.from("malicious-upload-entry", "utf8");
      const bundle: UploadsBundlePayload = {
        format: UPLOADS_BUNDLE_FORMAT,
        version: BACKUP_MANIFEST_VERSION,
        formatVersion: "1.0.0",
        productName: BRAND_CONFIG.productName,
        createdAt: new Date().toISOString(),
        files: [
          {
            relativePath: badPath,
            sizeBytes: payloadBytes.length,
            sha256: sha256Hex(payloadBytes),
            contentBase64: payloadBytes.toString("base64"),
          },
        ],
      };
      const encrypted = encryptPayload(Buffer.from(JSON.stringify(bundle), "utf8"), TEST_PASSPHRASE);
      const uploadsArchive = join(tempRoot, "artifacts", `bad-upload-${idx}.uploads.xjbak`);
      const uploadsManifestPath = `${uploadsArchive}.manifest.json`;
      const uploadsManifest = buildManifest({
        engine: "logical-snapshot",
        dbMode: "uploads",
        plaintextBytes: encrypted.plaintextBytes,
        plaintextSha256: encrypted.plaintextSha256,
        ciphertextBytes: encrypted.archive.length,
        ciphertextSha256: encrypted.ciphertextSha256,
        tableCounts: { upload_files: 1 },
      });
      writeFileSync(uploadsArchive, encrypted.archive);
      writeFileSync(uploadsManifestPath, JSON.stringify(uploadsManifest, null, 2));

      const targetUploadsDir = join(tempRoot, `untouched-uploads-${idx}`);
      await expect(
        restoreEncryptedBackup({
          archivePath: backupArchivePath,
          manifestPath: backupManifestPath,
          encryptionKey: TEST_PASSPHRASE,
          dbMode: "pglite",
          pgliteDataDir: sentinelDbDir,
          uploadsArchivePath: uploadsArchive,
          uploadsManifestPath,
          uploadsRestoreDir: targetUploadsDir,
        }),
      ).rejects.toThrow(/Unsafe upload path traversal detected/i);

      expect(existsSync(targetUploadsDir)).toBe(false);
    }
  });

  it("CLI restore requires explicit --yes, --confirm, or CONFIRM_RESTORE=true before mutating target DB", async () => {
    const sentinelDbDir = join(tempRoot, "sentinel-cli-guard-db");
    const sentinelAction = "SENTINEL_CLI_GUARD_CHECK";
    const sentinelHandle = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      await sentinelHandle.migrate();
      await sentinelHandle.db.insert(auditLogs).values({
        actorRole: "SUPER_ADMIN",
        action: sentinelAction,
        resourceType: "system",
        resourceId: "sentinel-cli-1",
      });
    } finally {
      await sentinelHandle.close();
    }

    const require = createRequire(import.meta.url);
    const tsxCli = require.resolve("tsx/cli");
    const restoreScriptPath = resolve(dirname(fileURLToPath(import.meta.url)), "restore.ts");

    const blockedRun = spawnSync(
      process.execPath,
      [
        tsxCli,
        restoreScriptPath,
        "--archive",
        backupArchivePath,
        "--manifest",
        backupManifestPath,
        "--db-mode",
        "pglite",
        "--pglite-dir",
        sentinelDbDir,
        "--key",
        TEST_PASSPHRASE,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, CONFIRM_RESTORE: "" },
      },
    );

    expect(blockedRun.status).not.toBe(0);
    expect(blockedRun.stderr).toMatch(/--yes|--confirm|CONFIRM_RESTORE/i);

    const rejectedFlagVariants: string[][] = [
      ["--yes", "false"],
      ["--yes=false"],
      ["--yes", "0"],
      ["--confirm", "false"],
      ["--confirm=false"],
      ["--confirm", "0"],
    ];

    for (const extraArgs of rejectedFlagVariants) {
      const rejectedRun = spawnSync(
        process.execPath,
        [
          tsxCli,
          restoreScriptPath,
          "--archive",
          backupArchivePath,
          "--manifest",
          backupManifestPath,
          "--db-mode",
          "pglite",
          "--pglite-dir",
          sentinelDbDir,
          "--key",
          TEST_PASSPHRASE,
          ...extraArgs,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, CONFIRM_RESTORE: "" },
        },
      );
      expect(rejectedRun.status, `Expected non-zero exit for ${extraArgs.join(" ")}`).not.toBe(0);
      expect(rejectedRun.stderr).toMatch(/Safety guard/i);
    }

    const checkUnchanged = await createDb({ mode: "pglite", dataDir: sentinelDbDir });
    try {
      const logs = await checkUnchanged.db.select().from(auditLogs);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.action).toBe(sentinelAction);
    } finally {
      await checkUnchanged.close();
    }

    const confirmedRun = spawnSync(
      process.execPath,
      [
        tsxCli,
        restoreScriptPath,
        "--archive",
        backupArchivePath,
        "--manifest",
        backupManifestPath,
        "--db-mode",
        "pglite",
        "--pglite-dir",
        sentinelDbDir,
        "--key",
        TEST_PASSPHRASE,
        "--yes",
      ],
      {
        encoding: "utf8",
        env: { ...process.env, CONFIRM_RESTORE: "" },
      },
    );

    expect(confirmedRun.status).toBe(0);
    expect(confirmedRun.stdout).toContain("restore_complete");
  });
});
