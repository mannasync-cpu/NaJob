import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { CV_ALLOWED_MIME_TYPES, CV_UPLOAD_MAX_BYTES, type AppEnv } from "@xjobs/config";
import { sha256Hex } from "./crypto.js";
import { ApiHttpError } from "./errors.js";
import { S3CompatibleObjectStore } from "./s3-storage.js";

const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const DOCX_CONTENT_TYPES = Buffer.from("[Content_Types].xml", "utf8");
const DOCX_WORD_PREFIX = Buffer.from("word/", "utf8");

export interface ValidatedCvUpload {
  safeOriginalFilename: string;
  ext: ".pdf" | ".docx";
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

export function validateCvUpload(input: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  maxBytes?: number;
}): ValidatedCvUpload {
  const maxBytes = input.maxBytes ?? CV_UPLOAD_MAX_BYTES;
  const { buffer } = input;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ApiHttpError(400, "INVALID_FILE", "Uploaded CV file is empty");
  }
  if (buffer.length > maxBytes) {
    throw new ApiHttpError(
      413,
      "FILE_TOO_LARGE",
      `CV file size exceeds maximum limit of ${maxBytes} bytes`,
    );
  }

  const rawFilename = input.filename.replace(/\0/g, "").trim();
  const baseName = path.basename(rawFilename);
  if (!baseName || baseName === "." || baseName === ".." || rawFilename.includes("..")) {
    throw new ApiHttpError(400, "INVALID_FILENAME", "Invalid CV filename");
  }

  const ext = path.extname(baseName).toLowerCase();
  if (ext !== ".pdf" && ext !== ".docx") {
    throw new ApiHttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Only PDF (.pdf) and DOCX (.docx) CV files are allowed",
    );
  }

  const normalizedMime = input.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(CV_ALLOWED_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
    throw new ApiHttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Unsupported CV MIME type; expected application/pdf or DOCX",
    );
  }

  if (ext === ".pdf") {
    if (normalizedMime !== "application/pdf") {
      throw new ApiHttpError(415, "MIME_EXTENSION_MISMATCH", "PDF file extension must use application/pdf MIME type");
    }
    if (buffer.length < PDF_MAGIC.length || !buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      throw new ApiHttpError(415, "INVALID_FILE_SIGNATURE", "File content does not match PDF magic bytes");
    }
  } else {
    if (
      normalizedMime !==
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      throw new ApiHttpError(415, "MIME_EXTENSION_MISMATCH", "DOCX file extension must use DOCX MIME type");
    }
    const isZip =
      buffer.length >= ZIP_MAGIC.length && buffer.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC);
    const hasDocxMarkers =
      buffer.includes(DOCX_CONTENT_TYPES) && buffer.includes(DOCX_WORD_PREFIX);
    if (!isZip || !hasDocxMarkers) {
      throw new ApiHttpError(415, "INVALID_FILE_SIGNATURE", "File content does not match DOCX archive signature");
    }
  }

  return {
    safeOriginalFilename: baseName.slice(0, 255),
    ext,
    mimeType: normalizedMime,
    sizeBytes: buffer.length,
    sha256: sha256Hex(buffer),
  };
}

export function resolveSafeStoragePath(uploadDir: string, storageKey: string): string {
  const root = path.resolve(uploadDir);
  const resolved = path.resolve(root, storageKey);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!resolved.startsWith(rootWithSep)) {
    throw new ApiHttpError(400, "INVALID_STORAGE_KEY", "Invalid file storage path");
  }
  return resolved;
}

export async function saveCvFile(
  uploadDir: string,
  ext: ".pdf" | ".docx",
  buffer: Buffer,
): Promise<string> {
  const storageKey = `cvs/${randomUUID()}${ext}`;
  const fullPath = resolveSafeStoragePath(uploadDir, storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
  return storageKey;
}

export async function readCvFile(uploadDir: string, storageKey: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(uploadDir, storageKey);
  try {
    return await readFile(fullPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT") {
      throw new ApiHttpError(404, "CV_FILE_NOT_FOUND", "Stored CV file was not found");
    }
    throw err;
  }
}

export async function deleteCvFileQuietly(uploadDir: string, storageKey: string): Promise<void> {
  try {
    const fullPath = resolveSafeStoragePath(uploadDir, storageKey);
    await unlink(fullPath);
  } catch {
    // Ignore missing files during NDPA cleanup
  }
}

export interface CvStorageAdapter {
  readonly mode: "local" | "s3";
  save(ext: ".pdf" | ".docx", buffer: Buffer, mimeType: string): Promise<string>;
  read(storageKey: string): Promise<Buffer>;
  deleteQuietly(storageKey: string): Promise<void>;
}

export function createCvStorageAdapter(
  env: Pick<
    AppEnv,
    | "STORAGE_MODE"
    | "S3_ENDPOINT"
    | "S3_REGION"
    | "S3_BUCKET"
    | "S3_ACCESS_KEY_ID"
    | "S3_SECRET_ACCESS_KEY"
  >,
  uploadDir: string,
  fetchImpl?: typeof fetch,
): CvStorageAdapter {
  if (
    env.STORAGE_MODE === "s3" &&
    env.S3_BUCKET &&
    env.S3_ACCESS_KEY_ID &&
    env.S3_SECRET_ACCESS_KEY
  ) {
    const store = new S3CompatibleObjectStore({
      endpoint: env.S3_ENDPOINT ?? "https://storage.googleapis.com",
      region: env.S3_REGION || "auto",
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      fetchImpl,
    });
    return {
      mode: "s3",
      async save(ext, buffer, mimeType) {
        const storageKey = `cvs/${randomUUID()}${ext}`;
        await store.putObject(storageKey, buffer, mimeType);
        return storageKey;
      },
      async read(storageKey) {
        return store.getObject(storageKey);
      },
      async deleteQuietly(storageKey) {
        await store.deleteObjectQuietly(storageKey);
      },
    };
  }

  return {
    mode: "local",
    async save(ext, buffer) {
      return saveCvFile(uploadDir, ext, buffer);
    },
    async read(storageKey) {
      return readCvFile(uploadDir, storageKey);
    },
    async deleteQuietly(storageKey) {
      await deleteCvFileQuietly(uploadDir, storageKey);
    },
  };
}
