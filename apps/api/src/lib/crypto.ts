import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import type { AppEnv } from "@xjobs/config";

const SCRYPT_KEYLEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const DUMMY_SALT = "00112233445566778899aabbccddeeff";

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export async function hashPasswordScrypt(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

export async function verifyPasswordScrypt(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = await scryptAsync(password, salt);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export async function runDummyPasswordVerify(password: string): Promise<void> {
  await scryptAsync(password, DUMMY_SALT);
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

function deriveAesKey(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encryptAes256Gcm(plaintext: string, secret: string): string {
  const key = deriveAesKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptAes256Gcm(payload: string, secret: string): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid AES-256-GCM payload format");
  }
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Malformed AES-256-GCM payload");
  }
  const key = deriveAesKey(secret);
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const encrypted = Buffer.from(dataHex, "hex");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export interface RuntimeSecrets {
  jwtSecret: string;
  mfaEncryptionKey: string;
}

export function resolveRuntimeSecrets(
  env: AppEnv,
  overrides?: { jwtSecret?: string; mfaEncryptionKey?: string },
): RuntimeSecrets {
  const isDeployed = env.NODE_ENV === "staging" || env.NODE_ENV === "production";
  const jwtSecret = overrides?.jwtSecret?.trim() || env.JWT_SECRET?.trim();
  const mfaEncryptionKey = overrides?.mfaEncryptionKey?.trim() || env.MFA_ENCRYPTION_KEY?.trim();

  if (isDeployed) {
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error("JWT_SECRET (>= 32 chars) is required in staging and production");
    }
    if (!mfaEncryptionKey || mfaEncryptionKey.length < 32) {
      throw new Error("MFA_ENCRYPTION_KEY (>= 32 chars) is required in staging and production");
    }
    return { jwtSecret, mfaEncryptionKey };
  }

  return {
    jwtSecret: jwtSecret && jwtSecret.length >= 16 ? jwtSecret : randomBytes(32).toString("hex"),
    mfaEncryptionKey:
      mfaEncryptionKey && mfaEncryptionKey.length >= 16
        ? mfaEncryptionKey
        : randomBytes(32).toString("hex"),
  };
}
