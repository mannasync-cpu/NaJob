import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { BRAND_CONFIG } from "../../packages/config/src/index.js";

export const ARCHIVE_MAGIC = Buffer.from("XJBAK1\0\0", "ascii"); // 8 bytes
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const AUTH_TAG_BYTES = 16;
export const HEADER_BYTES = ARCHIVE_MAGIC.length + SALT_BYTES + IV_BYTES + AUTH_TAG_BYTES;
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

const BRAND_SLUG = BRAND_CONFIG.productName.toLowerCase();
export const BACKUP_MANIFEST_FORMAT = `${BRAND_SLUG}-encrypted-backup` as const;
export const BACKUP_MANIFEST_VERSION = 1 as const;
export const LOGICAL_SNAPSHOT_FORMAT = `${BRAND_SLUG}-logical-snapshot` as const;
export const UPLOADS_BUNDLE_FORMAT = `${BRAND_SLUG}-uploads-bundle` as const;
const SHA256_LOWER_HEX_RE = /^[0-9a-f]{64}$/;

export type BackupEngine = "logical-snapshot" | "pg_dump";

export interface BackupManifest {
  format: string;
  version: number;
  formatVersion: "1.0.0";
  productName: string;
  legalEntity: string;
  createdAt: string;
  engine: BackupEngine;
  dbMode: "pglite" | "postgres" | "uploads";
  cipher: "aes-256-gcm";
  kdf: "scrypt(N=16384,r=8,p=1)";
  compression: "gzip";
  plaintextSha256: string;
  ciphertextSha256: string;
  plaintextBytes: number;
  ciphertextBytes: number;
  tableCounts: Record<string, number>;
  totalRows: number;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function assertValidManifest(raw: unknown): BackupManifest {
  if (!isPlainObject(raw)) {
    throw new Error("Invalid backup manifest: expected JSON object");
  }
  if (raw["format"] !== BACKUP_MANIFEST_FORMAT) {
    throw new Error(
      `Invalid backup manifest format: expected '${BACKUP_MANIFEST_FORMAT}', got '${String(raw["format"])}'`,
    );
  }
  if (raw["version"] !== BACKUP_MANIFEST_VERSION) {
    throw new Error(
      `Invalid backup manifest version: expected ${BACKUP_MANIFEST_VERSION}, got '${String(raw["version"])}'`,
    );
  }
  const engine = raw["engine"];
  if (engine !== "logical-snapshot" && engine !== "pg_dump") {
    throw new Error(`Invalid backup manifest engine: '${String(engine)}'`);
  }
  const dbMode = raw["dbMode"];
  if (dbMode !== "pglite" && dbMode !== "postgres" && dbMode !== "uploads") {
    throw new Error(`Invalid backup manifest dbMode: '${String(dbMode)}'`);
  }
  if (engine === "pg_dump" && dbMode !== "postgres") {
    throw new Error(`Invalid backup manifest: pg_dump engine requires dbMode 'postgres', got '${dbMode}'`);
  }
  if (raw["cipher"] !== undefined && raw["cipher"] !== "aes-256-gcm") {
    throw new Error(`Unsupported backup cipher in manifest: '${String(raw["cipher"])}'`);
  }
  if (raw["kdf"] !== undefined && raw["kdf"] !== "scrypt(N=16384,r=8,p=1)") {
    throw new Error(`Unsupported backup KDF in manifest: '${String(raw["kdf"])}'`);
  }
  if (raw["compression"] !== undefined && raw["compression"] !== "gzip") {
    throw new Error(`Unsupported backup compression in manifest: '${String(raw["compression"])}'`);
  }

  const ciphertextSha256 = raw["ciphertextSha256"];
  if (typeof ciphertextSha256 !== "string" || !SHA256_LOWER_HEX_RE.test(ciphertextSha256)) {
    throw new Error("Invalid or missing ciphertextSha256 in backup manifest");
  }
  const plaintextSha256 = raw["plaintextSha256"];
  if (typeof plaintextSha256 !== "string" || !SHA256_LOWER_HEX_RE.test(plaintextSha256)) {
    throw new Error("Invalid or missing plaintextSha256 in backup manifest");
  }

  const ciphertextBytes = raw["ciphertextBytes"];
  if (
    typeof ciphertextBytes !== "number" ||
    !Number.isSafeInteger(ciphertextBytes) ||
    ciphertextBytes <= HEADER_BYTES
  ) {
    throw new Error("Invalid ciphertextBytes in backup manifest");
  }
  const plaintextBytes = raw["plaintextBytes"];
  if (
    typeof plaintextBytes !== "number" ||
    !Number.isSafeInteger(plaintextBytes) ||
    plaintextBytes < 0
  ) {
    throw new Error("Invalid plaintextBytes in backup manifest");
  }

  const totalRows = raw["totalRows"];
  if (typeof totalRows !== "number" || !Number.isSafeInteger(totalRows) || totalRows < 0) {
    throw new Error("Invalid totalRows in backup manifest");
  }

  const tableCounts = raw["tableCounts"];
  if (!isPlainObject(tableCounts)) {
    throw new Error("Invalid tableCounts in backup manifest: expected plain object");
  }

  let computedSum = 0;
  for (const [tableName, count] of Object.entries(tableCounts)) {
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid row count for '${tableName}' in backup manifest`);
    }
    computedSum += count;
  }
  if (computedSum !== totalRows) {
    throw new Error(
      `Backup manifest totalRows (${totalRows}) does not match sum of tableCounts (${computedSum})`,
    );
  }

  return raw as unknown as BackupManifest;
}

export function parseManifestJson(manifestPath: string): BackupManifest {
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  return assertValidManifest(parsed);
}

export function assertValidPassphrase(passphrase: string): void {
  if (!passphrase || passphrase.length < 16) {
    throw new Error(
      "Backup encryption passphrase/key must be at least 16 characters (32+ recommended in staging/production)",
    );
  }
}

export function sha256Hex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
}

export function deriveAes256Key(passphrase: string, salt: Buffer): Buffer {
  assertValidPassphrase(passphrase);
  return scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);
}

export interface EncryptEnvelopeResult {
  archive: Buffer;
  plaintextBytes: number;
  plaintextSha256: string;
  ciphertextSha256: string;
}

export function encryptPayload(
  plaintext: Buffer | string,
  passphrase: string,
): EncryptEnvelopeResult {
  assertValidPassphrase(passphrase);
  const rawBuffer = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
  const plaintextSha256 = sha256Hex(rawBuffer);
  const compressed = gzipSync(rawBuffer, { level: 9 });

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = deriveAes256Key(passphrase, salt);

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const archive = Buffer.concat([ARCHIVE_MAGIC, salt, iv, authTag, ciphertext]);
  const ciphertextSha256 = sha256Hex(archive);

  return {
    archive,
    plaintextBytes: rawBuffer.length,
    plaintextSha256,
    ciphertextSha256,
  };
}

export function decryptPayload(
  archive: Buffer,
  passphrase: string,
  expectedManifest?: BackupManifest | Record<string, unknown>,
): Buffer {
  assertValidPassphrase(passphrase);

  let validatedManifest: BackupManifest | undefined;
  if (expectedManifest !== undefined) {
    validatedManifest = assertValidManifest(expectedManifest);
    if (archive.length !== validatedManifest.ciphertextBytes) {
      throw new Error(
        `Backup archive byte size mismatch: expected ${validatedManifest.ciphertextBytes}, got ${archive.length}`,
      );
    }
  }

  if (archive.length <= HEADER_BYTES) {
    throw new Error("Encrypted backup archive is truncated or corrupt");
  }

  const magic = archive.subarray(0, ARCHIVE_MAGIC.length);
  if (!timingSafeEqual(magic, ARCHIVE_MAGIC)) {
    throw new Error("Invalid backup archive header magic");
  }

  if (validatedManifest !== undefined) {
    const actualArchiveHash = sha256Hex(archive);
    if (!timingSafeHexEqual(actualArchiveHash, validatedManifest.ciphertextSha256)) {
      throw new Error("Backup archive SHA-256 integrity check failed (archive modified or corrupt)");
    }
  }

  let offset = ARCHIVE_MAGIC.length;
  const salt = archive.subarray(offset, offset + SALT_BYTES);
  offset += SALT_BYTES;
  const iv = archive.subarray(offset, offset + IV_BYTES);
  offset += IV_BYTES;
  const authTag = archive.subarray(offset, offset + AUTH_TAG_BYTES);
  offset += AUTH_TAG_BYTES;
  const ciphertext = archive.subarray(offset);

  const key = deriveAes256Key(passphrase, salt);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  let compressed: Buffer;
  try {
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error(
      "AES-256-GCM authentication failed: wrong encryption key or tampered backup archive",
    );
  }

  const plaintext = gunzipSync(compressed);

  if (validatedManifest !== undefined) {
    if (plaintext.length !== validatedManifest.plaintextBytes) {
      throw new Error(
        `Decrypted plaintext byte size mismatch: expected ${validatedManifest.plaintextBytes}, got ${plaintext.length}`,
      );
    }
    const actualPlainHash = sha256Hex(plaintext);
    if (!timingSafeHexEqual(actualPlainHash, validatedManifest.plaintextSha256)) {
      throw new Error("Decrypted plaintext SHA-256 mismatch");
    }
  }

  return plaintext;
}

export function buildManifest(params: {
  engine: BackupEngine;
  dbMode: "pglite" | "postgres" | "uploads";
  plaintextBytes: number;
  plaintextSha256: string;
  ciphertextBytes: number;
  ciphertextSha256: string;
  tableCounts: Record<string, number>;
}): BackupManifest {
  const totalRows = Object.values(params.tableCounts).reduce((sum, count) => sum + count, 0);
  return {
    format: BACKUP_MANIFEST_FORMAT,
    version: BACKUP_MANIFEST_VERSION,
    formatVersion: "1.0.0",
    productName: BRAND_CONFIG.productName,
    legalEntity: BRAND_CONFIG.legalEntity,
    createdAt: new Date().toISOString(),
    engine: params.engine,
    dbMode: params.dbMode,
    cipher: "aes-256-gcm",
    kdf: "scrypt(N=16384,r=8,p=1)",
    compression: "gzip",
    plaintextSha256: params.plaintextSha256,
    ciphertextSha256: params.ciphertextSha256,
    plaintextBytes: params.plaintextBytes,
    ciphertextBytes: params.ciphertextBytes,
    tableCounts: params.tableCounts,
    totalRows,
  };
}

export function verifyBackupFiles(
  archivePath: string,
  manifestPath: string,
  passphrase: string,
): { valid: true; manifest: BackupManifest; plaintextBytes: number } {
  const archive = readFileSync(archivePath);
  const manifest = parseManifestJson(manifestPath);
  const plaintext = decryptPayload(archive, passphrase, manifest);
  return {
    valid: true,
    manifest,
    plaintextBytes: plaintext.length,
  };
}
