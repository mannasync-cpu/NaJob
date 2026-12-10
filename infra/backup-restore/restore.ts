import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../../packages/db/src/index.js";
import type { LogicalSnapshotPayload, UploadsBundlePayload } from "./backup.js";
import {
  type BackupManifest,
  BACKUP_MANIFEST_VERSION,
  LOGICAL_SNAPSHOT_FORMAT,
  UPLOADS_BUNDLE_FORMAT,
  decryptPayload,
  isPlainObject,
  parseManifestJson,
  sha256Hex,
} from "./crypto-envelope.js";
import { DELETE_ORDER, INSERT_ORDER, rehydrateRowDates } from "./schema-order.js";

export interface RestoreBackupOptions {
  archivePath: string;
  manifestPath?: string;
  encryptionKey: string;
  dbMode?: "pglite" | "postgres";
  connectionString?: string;
  pgliteDataDir?: string;
  runMigrations?: boolean;
  uploadsArchivePath?: string;
  uploadsManifestPath?: string;
  uploadsRestoreDir?: string;
}

export interface RestoreBackupResult {
  engine: BackupManifest["engine"];
  dbMode: "pglite" | "postgres";
  restoredCounts: Record<string, number>;
  totalRestoredRows: number;
  restoredUploadFiles: number;
}

function runPsqlWithStdin(connectionString: string, sqlBytes: Buffer): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      "psql",
      ["--set=ON_ERROR_STOP=1", "--single-transaction", connectionString],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const stderrChunks: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("error", (err) => rejectPromise(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise();
      } else {
        rejectPromise(
          new Error(
            `psql exited with code ${code}: ${Buffer.concat(stderrChunks).toString("utf8")}`,
          ),
        );
      }
    });
    child.stdin.end(sqlBytes);
  });
}

function assertContainedPath(rootDir: string, relPath: string): string {
  if (
    typeof relPath !== "string" ||
    relPath.trim() === "" ||
    relPath === "." ||
    relPath.includes("\0") ||
    isAbsolute(relPath)
  ) {
    throw new Error(`Unsafe upload path traversal detected in backup bundle: ${String(relPath)}`);
  }
  const normalizedRoot = resolve(rootDir);
  const rootPrefix = normalizedRoot.endsWith(sep) ? normalizedRoot : `${normalizedRoot}${sep}`;
  const candidate = resolve(normalizedRoot, relPath);
  if (candidate === normalizedRoot || !candidate.startsWith(rootPrefix)) {
    throw new Error(`Unsafe upload path traversal detected in backup bundle: ${relPath}`);
  }
  return candidate;
}

function validateAndHydrateSnapshot(
  plaintext: Buffer,
  manifest: BackupManifest,
): Map<string, Record<string, unknown>[]> {
  const parsed: unknown = JSON.parse(plaintext.toString("utf8"));
  if (!isPlainObject(parsed)) {
    throw new Error("Invalid logical snapshot payload structure: expected JSON object");
  }
  if (parsed["format"] !== LOGICAL_SNAPSHOT_FORMAT) {
    throw new Error(
      `Invalid logical snapshot format: expected '${LOGICAL_SNAPSHOT_FORMAT}', got '${String(parsed["format"])}'`,
    );
  }
  if (parsed["version"] !== BACKUP_MANIFEST_VERSION) {
    throw new Error(
      `Invalid logical snapshot version: expected ${BACKUP_MANIFEST_VERSION}, got '${String(parsed["version"])}'`,
    );
  }
  if (parsed["dbMode"] !== manifest.dbMode) {
    throw new Error(
      `Logical snapshot dbMode '${String(parsed["dbMode"])}' does not match manifest dbMode '${manifest.dbMode}'`,
    );
  }

  const tablesObj = parsed["tables"];
  if (!isPlainObject(tablesObj)) {
    throw new Error("Invalid logical snapshot payload structure: missing tables object");
  }

  const expectedNames = new Set<string>(INSERT_ORDER.map((spec) => spec.name));
  for (const manifestTable of Object.keys(manifest.tableCounts)) {
    if (!expectedNames.has(manifestTable)) {
      throw new Error(`Unknown table '${manifestTable}' in backup manifest tableCounts`);
    }
  }
  for (const snapshotTable of Object.keys(tablesObj)) {
    if (!expectedNames.has(snapshotTable)) {
      throw new Error(`Unknown table '${snapshotTable}' in logical snapshot payload`);
    }
  }

  const hydratedByTable = new Map<string, Record<string, unknown>[]>();
  let computedTotalRows = 0;

  for (const spec of INSERT_ORDER) {
    if (!Object.prototype.hasOwnProperty.call(manifest.tableCounts, spec.name)) {
      throw new Error(`Missing table '${spec.name}' in backup manifest tableCounts`);
    }
    if (!Object.prototype.hasOwnProperty.call(tablesObj, spec.name)) {
      throw new Error(`Missing table '${spec.name}' in logical snapshot payload`);
    }

    const rawRows = tablesObj[spec.name];
    if (!Array.isArray(rawRows)) {
      throw new Error(`Invalid logical snapshot rows for '${spec.name}': expected array`);
    }

    const expectedCount = manifest.tableCounts[spec.name]!;
    if (expectedCount !== rawRows.length) {
      throw new Error(
        `Manifest tableCounts mismatch for '${spec.name}': expected ${expectedCount}, got ${rawRows.length}`,
      );
    }

    const hydratedRows: Record<string, unknown>[] = [];
    for (const row of rawRows) {
      if (!isPlainObject(row)) {
        throw new Error(`Invalid row object in logical snapshot table '${spec.name}'`);
      }
      hydratedRows.push(rehydrateRowDates(spec, row));
    }
    hydratedByTable.set(spec.name, hydratedRows);
    computedTotalRows += hydratedRows.length;
  }

  if (computedTotalRows !== manifest.totalRows) {
    throw new Error(
      `Manifest totalRows (${manifest.totalRows}) does not match snapshot row sum (${computedTotalRows})`,
    );
  }

  // Keep type linkage with LogicalSnapshotPayload
  const _typed: LogicalSnapshotPayload = parsed as unknown as LogicalSnapshotPayload;
  void _typed;
  return hydratedByTable;
}

interface PreparedUploadEntry {
  dest: string;
  bytes: Buffer;
}

function validateAndPrepareUploads(
  uploadsArchivePath: string,
  uploadsManifestPath: string,
  uploadsRestoreDir: string,
  encryptionKey: string,
): { restoreRoot: string; entries: PreparedUploadEntry[] } {
  const uploadsArchiveBytes = readFileSync(uploadsArchivePath);
  const uploadsManifest = parseManifestJson(uploadsManifestPath);
  if (uploadsManifest.dbMode !== "uploads") {
    throw new Error(
      `Invalid uploads manifest dbMode: expected 'uploads', got '${uploadsManifest.dbMode}'`,
    );
  }
  if (uploadsManifest.engine !== "logical-snapshot") {
    throw new Error(
      `Invalid uploads manifest engine: expected 'logical-snapshot', got '${uploadsManifest.engine}'`,
    );
  }
  const manifestCountKeys = Object.keys(uploadsManifest.tableCounts);
  if (
    manifestCountKeys.length !== 1 ||
    manifestCountKeys[0] !== "upload_files" ||
    !Object.prototype.hasOwnProperty.call(uploadsManifest.tableCounts, "upload_files")
  ) {
    throw new Error(
      "Invalid uploads manifest tableCounts: expected exact single key 'upload_files'",
    );
  }

  const uploadsPlain = decryptPayload(uploadsArchiveBytes, encryptionKey, uploadsManifest);
  const parsedBundle: unknown = JSON.parse(uploadsPlain.toString("utf8"));
  if (!isPlainObject(parsedBundle)) {
    throw new Error("Invalid uploads bundle payload structure: expected JSON object");
  }
  if (parsedBundle["format"] !== UPLOADS_BUNDLE_FORMAT) {
    throw new Error(
      `Invalid uploads bundle format: expected '${UPLOADS_BUNDLE_FORMAT}', got '${String(parsedBundle["format"])}'`,
    );
  }
  if (parsedBundle["version"] !== BACKUP_MANIFEST_VERSION) {
    throw new Error(
      `Invalid uploads bundle version: expected ${BACKUP_MANIFEST_VERSION}, got '${String(parsedBundle["version"])}'`,
    );
  }

  const files = parsedBundle["files"];
  if (!Array.isArray(files)) {
    throw new Error("Invalid uploads bundle payload structure: missing files array");
  }
  if (uploadsManifest.tableCounts["upload_files"] !== files.length) {
    throw new Error(
      `Uploads manifest tableCounts.upload_files (${uploadsManifest.tableCounts["upload_files"]}) does not match bundle length (${files.length})`,
    );
  }
  if (uploadsManifest.totalRows !== files.length) {
    throw new Error(
      `Uploads manifest totalRows (${uploadsManifest.totalRows}) does not match bundle length (${files.length})`,
    );
  }

  const restoreRoot = resolve(uploadsRestoreDir);
  const entries: PreparedUploadEntry[] = [];

  for (const rawEntry of files) {
    if (!isPlainObject(rawEntry)) {
      throw new Error("Invalid upload bundle entry: expected object");
    }
    const relativePath = rawEntry["relativePath"];
    const sizeBytes = rawEntry["sizeBytes"];
    const expectedSha256 = rawEntry["sha256"];
    const contentBase64 = rawEntry["contentBase64"];

    if (typeof relativePath !== "string") {
      throw new Error("Unsafe upload path traversal detected in backup bundle: missing relativePath");
    }
    const dest = assertContainedPath(restoreRoot, relativePath);

    if (typeof sizeBytes !== "number" || !Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
      throw new Error(`Invalid upload file sizeBytes for ${relativePath}`);
    }
    if (typeof contentBase64 !== "string") {
      throw new Error(`Invalid upload file contentBase64 for ${relativePath}`);
    }
    const bytes = Buffer.from(contentBase64, "base64");
    if (bytes.length !== sizeBytes) {
      throw new Error(
        `Upload file byte size mismatch for ${relativePath}: expected ${sizeBytes}, got ${bytes.length}`,
      );
    }
    if (typeof expectedSha256 !== "string" || sha256Hex(bytes) !== expectedSha256) {
      throw new Error(`Upload file SHA-256 mismatch for ${relativePath}`);
    }

    entries.push({ dest, bytes });
  }

  const _typedBundle: UploadsBundlePayload = parsedBundle as unknown as UploadsBundlePayload;
  void _typedBundle;
  return { restoreRoot, entries };
}

export async function restoreEncryptedBackup(
  options: RestoreBackupOptions,
): Promise<RestoreBackupResult> {
  const archivePath = resolve(options.archivePath);
  const manifestPath = resolve(options.manifestPath ?? `${archivePath}.manifest.json`);

  const archiveBytes = readFileSync(archivePath);
  const manifest = parseManifestJson(manifestPath);

  if (manifest.dbMode === "uploads") {
    throw new Error(
      "Archive manifest dbMode is 'uploads'; pass it via uploadsArchivePath instead of archivePath",
    );
  }

  // Verify manifest & decrypt BEFORE opening or mutating any target database
  const plaintext = decryptPayload(archiveBytes, options.encryptionKey, manifest);

  let hydratedByTable: Map<string, Record<string, unknown>[]> | undefined;
  if (manifest.engine === "pg_dump") {
    if (Object.keys(manifest.tableCounts).length !== 0 || manifest.totalRows !== 0) {
      throw new Error("Invalid pg_dump manifest: expected empty tableCounts and totalRows === 0");
    }
    if (!options.connectionString) {
      throw new Error("connectionString is required when restoring a pg_dump archive");
    }
  } else {
    hydratedByTable = validateAndHydrateSnapshot(plaintext, manifest);
  }

  // Pre-validate uploads bundle (if requested) BEFORE mutating DB or uploadsDir
  const preparedUploads =
    options.uploadsArchivePath && options.uploadsRestoreDir
      ? validateAndPrepareUploads(
          resolve(options.uploadsArchivePath),
          resolve(options.uploadsManifestPath ?? `${resolve(options.uploadsArchivePath)}.manifest.json`),
          options.uploadsRestoreDir,
          options.encryptionKey,
        )
      : undefined;

  let restoredCounts: Record<string, number> = {};
  let totalRestoredRows = 0;
  let dbMode: "pglite" | "postgres";

  if (manifest.engine === "pg_dump") {
    dbMode = "postgres";
    await runPsqlWithStdin(options.connectionString!, plaintext);
  } else {
    dbMode = options.dbMode ?? (options.connectionString ? "postgres" : "pglite");
    const handle = await createDb({
      mode: dbMode,
      connectionString: options.connectionString,
      dataDir: options.pgliteDataDir,
    });

    try {
      if (options.runMigrations !== false) {
        await handle.migrate();
      }

      await handle.db.transaction(async (tx) => {
        for (const spec of DELETE_ORDER) {
          await tx.delete(spec.table);
        }

        for (const spec of INSERT_ORDER) {
          const hydrated = hydratedByTable!.get(spec.name) ?? [];
          if (hydrated.length === 0) {
            restoredCounts[spec.name] = 0;
            continue;
          }

          const chunkSize = 100;
          for (let i = 0; i < hydrated.length; i += chunkSize) {
            const batch = hydrated.slice(i, i + chunkSize);
            await tx.insert(spec.table).values(batch as never);
          }

          restoredCounts[spec.name] = hydrated.length;
          totalRestoredRows += hydrated.length;
        }
      });
    } finally {
      await handle.close();
    }
  }

  let restoredUploadFiles = 0;
  if (preparedUploads) {
    mkdirSync(preparedUploads.restoreRoot, { recursive: true });
    for (const entry of preparedUploads.entries) {
      mkdirSync(dirname(entry.dest), { recursive: true });
      writeFileSync(entry.dest, entry.bytes);
      restoredUploadFiles += 1;
    }
  }

  return {
    engine: manifest.engine,
    dbMode,
    restoredCounts,
    totalRestoredRows,
    restoredUploadFiles,
  };
}

function parseCliArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith("--")) continue;
    const raw = token.slice(2);
    const eqIndex = raw.indexOf("=");
    if (eqIndex !== -1) {
      const key = raw.slice(0, eqIndex);
      const value = raw.slice(eqIndex + 1);
      if (key) {
        args[key] = value;
      }
      continue;
    }
    const key = raw;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = "true";
    }
  }
  return args;
}

function isTruthyConfirmValue(value: string | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "true" || normalized === "1";
}

function isFalsyConfirmValue(value: string | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "false" || normalized === "0";
}

function isCliEntry(metaUrl: string): boolean {
  const invoked = process.argv[1];
  return Boolean(invoked && resolve(invoked) === fileURLToPath(metaUrl));
}

if (isCliEntry(import.meta.url)) {
  const args = parseCliArgs(process.argv.slice(2));
  const archivePath = args["archive"];
  const manifestPath = args["manifest"];
  const encryptionKey = args["key"] ?? process.env["BACKUP_ENCRYPTION_KEY"] ?? "";
  const dbMode = (args["db-mode"] ?? process.env["DB_MODE"] ?? "postgres") as
    | "pglite"
    | "postgres";
  const connectionString = args["database-url"] ?? process.env["DATABASE_URL"];
  const pgliteDataDir = args["pglite-dir"] ?? process.env["PGLITE_DATA_DIR"];
  const uploadsArchivePath = args["uploads-archive"];
  const uploadsRestoreDir = args["uploads-dir"];
  const confirmEnv = process.env["CONFIRM_RESTORE"];
  const explicitlyRejected =
    isFalsyConfirmValue(args["yes"]) ||
    isFalsyConfirmValue(args["confirm"]) ||
    isFalsyConfirmValue(confirmEnv);
  const hasExplicitConfirm =
    !explicitlyRejected &&
    (isTruthyConfirmValue(args["yes"]) ||
      isTruthyConfirmValue(args["confirm"]) ||
      isTruthyConfirmValue(confirmEnv));

  if (!archivePath) {
    console.error(
      "Usage: tsx infra/backup-restore/restore.ts --archive <file.xjbak> --yes [--manifest <file.manifest.json>] [--db-mode postgres|pglite] [--database-url <url>] [--pglite-dir <dir>] [--uploads-archive <uploads.xjbak> --uploads-dir <dir>] [--key <secret>] [--confirm]",
    );
    process.exit(1);
  }

  if (!hasExplicitConfirm) {
    console.error(
      "Safety guard: restore overwrites target database tables and upload files. Re-run with --yes, --confirm, or CONFIRM_RESTORE=true to proceed.",
    );
    process.exit(1);
  }

  restoreEncryptedBackup({
    archivePath,
    manifestPath,
    encryptionKey,
    dbMode,
    connectionString,
    pgliteDataDir,
    uploadsArchivePath,
    uploadsRestoreDir,
  })
    .then((res) => {
      console.log(JSON.stringify({ status: "restore_complete", ...res }, null, 2));
    })
    .catch((err) => {
      console.error("Restore failed:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
