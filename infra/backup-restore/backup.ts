import { execFile } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BRAND_CONFIG } from "../../packages/config/src/index.js";
import { createDb } from "../../packages/db/src/index.js";
import {
  type BackupEngine,
  type BackupManifest,
  BACKUP_MANIFEST_VERSION,
  LOGICAL_SNAPSHOT_FORMAT,
  UPLOADS_BUNDLE_FORMAT,
  buildManifest,
  encryptPayload,
  sha256Hex,
} from "./crypto-envelope.js";
import { TABLE_SPECS } from "./schema-order.js";

const execFileAsync = promisify(execFile);

export interface LogicalSnapshotPayload {
  format: string;
  version: number;
  formatVersion: "1.0.0";
  productName: string;
  legalEntity: string;
  createdAt: string;
  dbMode: "pglite" | "postgres";
  tables: Record<string, Record<string, unknown>[]>;
}

export interface UploadsBundlePayload {
  format: string;
  version: number;
  formatVersion: "1.0.0";
  productName: string;
  createdAt: string;
  files: Array<{
    relativePath: string;
    sizeBytes: number;
    sha256: string;
    contentBase64: string;
  }>;
}

export interface CreateBackupOptions {
  engine: BackupEngine;
  dbMode?: "pglite" | "postgres";
  connectionString?: string;
  pgliteDataDir?: string;
  outputPath: string;
  manifestPath?: string;
  encryptionKey: string;
  uploadsDir?: string;
  uploadsOutputPath?: string;
}

export interface CreateBackupResult {
  archivePath: string;
  manifestPath: string;
  manifest: BackupManifest;
  uploadsArchivePath?: string;
  uploadsManifestPath?: string;
  uploadsManifest?: BackupManifest;
}

function collectFilesRecursive(rootDir: string, currentDir: string, out: string[]): void {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const abs = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(rootDir, abs, out);
    } else if (entry.isFile()) {
      out.push(relative(rootDir, abs).replaceAll("\\", "/"));
    }
  }
}

function writeSecureFile(filePath: string, data: Buffer | string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, data, { mode: 0o600 });
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Windows filesystems may ignore POSIX mode bits
  }
}

export async function createEncryptedBackup(
  options: CreateBackupOptions,
): Promise<CreateBackupResult> {
  const archivePath = resolve(options.outputPath);
  const manifestPath = resolve(options.manifestPath ?? `${archivePath}.manifest.json`);

  let plaintext: Buffer;
  let dbMode: "pglite" | "postgres";
  const tableCounts: Record<string, number> = {};

  if (options.engine === "pg_dump") {
    if (!options.connectionString) {
      throw new Error("connectionString is required when engine is 'pg_dump'");
    }
    dbMode = "postgres";
    const { stdout } = await execFileAsync(
      "pg_dump",
      [
        "--format=plain",
        "--no-owner",
        "--no-privileges",
        "--encoding=UTF8",
        options.connectionString,
      ],
      {
        encoding: "buffer",
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    plaintext = stdout;
  } else {
    dbMode = options.dbMode ?? (options.connectionString ? "postgres" : "pglite");
    const handle = await createDb({
      mode: dbMode,
      connectionString: options.connectionString,
      dataDir: options.pgliteDataDir,
    });
    try {
      const tables: Record<string, Record<string, unknown>[]> = {};
      for (const spec of TABLE_SPECS) {
        const rows = (await handle.db.select().from(spec.table)) as Record<string, unknown>[];
        tables[spec.name] = rows;
        tableCounts[spec.name] = rows.length;
      }
      const payload: LogicalSnapshotPayload = {
        format: LOGICAL_SNAPSHOT_FORMAT,
        version: BACKUP_MANIFEST_VERSION,
        formatVersion: "1.0.0",
        productName: BRAND_CONFIG.productName,
        legalEntity: BRAND_CONFIG.legalEntity,
        createdAt: new Date().toISOString(),
        dbMode,
        tables,
      };
      plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    } finally {
      await handle.close();
    }
  }

  const encrypted = encryptPayload(plaintext, options.encryptionKey);
  const manifest = buildManifest({
    engine: options.engine,
    dbMode,
    plaintextBytes: encrypted.plaintextBytes,
    plaintextSha256: encrypted.plaintextSha256,
    ciphertextBytes: encrypted.archive.length,
    ciphertextSha256: encrypted.ciphertextSha256,
    tableCounts,
  });

  writeSecureFile(archivePath, encrypted.archive);
  writeSecureFile(manifestPath, JSON.stringify(manifest, null, 2));

  const result: CreateBackupResult = {
    archivePath,
    manifestPath,
    manifest,
  };

  if (options.uploadsDir) {
    const absUploads = resolve(options.uploadsDir);
    const uploadsArchivePath = resolve(
      options.uploadsOutputPath ?? archivePath.replace(/\.xjbak$/i, "") + ".uploads.xjbak",
    );
    const uploadsManifestPath = `${uploadsArchivePath}.manifest.json`;
    const filesList: string[] = [];
    if (existsSync(absUploads) && statSync(absUploads).isDirectory()) {
      collectFilesRecursive(absUploads, absUploads, filesList);
    }
    const uploadBundle: UploadsBundlePayload = {
      format: UPLOADS_BUNDLE_FORMAT,
      version: BACKUP_MANIFEST_VERSION,
      formatVersion: "1.0.0",
      productName: BRAND_CONFIG.productName,
      createdAt: new Date().toISOString(),
      files: filesList.sort().map((relPath) => {
        const bytes = readFileSync(join(absUploads, relPath));
        return {
          relativePath: relPath,
          sizeBytes: bytes.length,
          sha256: sha256Hex(bytes),
          contentBase64: bytes.toString("base64"),
        };
      }),
    };
    const uploadsPlain = Buffer.from(JSON.stringify(uploadBundle), "utf8");
    const encryptedUploads = encryptPayload(uploadsPlain, options.encryptionKey);
    const uploadsManifest = buildManifest({
      engine: "logical-snapshot",
      dbMode: "uploads",
      plaintextBytes: encryptedUploads.plaintextBytes,
      plaintextSha256: encryptedUploads.plaintextSha256,
      ciphertextBytes: encryptedUploads.archive.length,
      ciphertextSha256: encryptedUploads.ciphertextSha256,
      tableCounts: { upload_files: uploadBundle.files.length },
    });

    writeSecureFile(uploadsArchivePath, encryptedUploads.archive);
    writeSecureFile(uploadsManifestPath, JSON.stringify(uploadsManifest, null, 2));
    result.uploadsArchivePath = uploadsArchivePath;
    result.uploadsManifestPath = uploadsManifestPath;
    result.uploadsManifest = uploadsManifest;
  }

  return result;
}

function parseCliArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith("--")) continue;
    const key = token.slice(2);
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

function isCliEntry(metaUrl: string): boolean {
  const invoked = process.argv[1];
  return Boolean(invoked && resolve(invoked) === fileURLToPath(metaUrl));
}

if (isCliEntry(import.meta.url)) {
  const args = parseCliArgs(process.argv.slice(2));
  const engine = (args["engine"] ?? "logical-snapshot") as BackupEngine;
  const dbMode = (args["db-mode"] ?? process.env["DB_MODE"] ?? "postgres") as
    | "pglite"
    | "postgres";
  const connectionString = args["database-url"] ?? process.env["DATABASE_URL"];
  const pgliteDataDir = args["pglite-dir"] ?? process.env["PGLITE_DATA_DIR"];
  const outputPath = args["output"];
  const encryptionKey = args["key"] ?? process.env["BACKUP_ENCRYPTION_KEY"] ?? "";
  const uploadsDir = args["uploads-dir"];

  if (!outputPath) {
    console.error(
      "Usage: tsx infra/backup-restore/backup.ts --output <file.xjbak> [--engine logical-snapshot|pg_dump] [--db-mode postgres|pglite] [--database-url <url>] [--pglite-dir <dir>] [--uploads-dir <dir>] [--key <secret>]",
    );
    process.exit(1);
  }

  createEncryptedBackup({
    engine,
    dbMode,
    connectionString,
    pgliteDataDir,
    outputPath,
    encryptionKey,
    uploadsDir,
  })
    .then((res) => {
      console.log(
        JSON.stringify(
          {
            status: "backup_created",
            archivePath: res.archivePath,
            manifestPath: res.manifestPath,
            totalRows: res.manifest.totalRows,
            ciphertextSha256: res.manifest.ciphertextSha256,
            uploadsArchivePath: res.uploadsArchivePath,
          },
          null,
          2,
        ),
      );
    })
    .catch((err) => {
      console.error("Backup failed:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
