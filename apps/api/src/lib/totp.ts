import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { BRAND_CONFIG } from "@xjobs/config";
import { hashPasswordScrypt, verifyPasswordScrypt } from "./crypto.js";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BACKUP_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]!;
  }

  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.trim().toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error("Invalid Base32 character in TOTP secret");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpSecret(numBytes = 20): string {
  return base32Encode(randomBytes(numBytes));
}

function generateTotpForCounter(secretKey: Buffer, counter: number, digits = 6): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = createHmac("sha1", secretKey).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, "0");
}

export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSeconds = 30,
  digits = 6,
): string {
  const secretKey = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  return generateTotpForCounter(secretKey, counter, digits);
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  window = 1,
  timestampMs = Date.now(),
  stepSeconds = 30,
  digits = 6,
): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }
  const secretKey = base32Decode(secretBase32);
  const currentCounter = Math.floor(timestampMs / 1000 / stepSeconds);
  const actualBuf = Buffer.from(normalized, "utf8");

  for (let delta = -window; delta <= window; delta += 1) {
    const candidate = generateTotpForCounter(secretKey, currentCounter + delta, digits);
    const expectedBuf = Buffer.from(candidate, "utf8");
    if (actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secretBase32: string): string {
  const issuer = encodeURIComponent(BRAND_CONFIG.productName);
  const label = `${issuer}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = randomBytes(8);
    let chars = "";
    for (let j = 0; j < 8; j += 1) {
      chars += BACKUP_CHARSET[(bytes[j] ?? 0) % BACKUP_CHARSET.length]!;
    }
    codes.push(`${chars.slice(0, 4)}-${chars.slice(4, 8)}`);
  }
  return codes;
}

export async function hashBackupCodes(codes: readonly string[]): Promise<string[]> {
  return Promise.all(codes.map((code) => hashPasswordScrypt(code.trim().toUpperCase())));
}

export async function verifyAndConsumeBackupCode(
  candidateCode: string,
  storedHashes: readonly string[],
): Promise<{ matched: boolean; remainingHashes: string[] }> {
  const normalized = candidateCode.trim().toUpperCase();
  if (normalized.length < 6) {
    return { matched: false, remainingHashes: [...storedHashes] };
  }

  for (let i = 0; i < storedHashes.length; i += 1) {
    const hash = storedHashes[i];
    if (!hash) continue;
    if (await verifyPasswordScrypt(normalized, hash)) {
      const remainingHashes = storedHashes.filter((_, idx) => idx !== i);
      return { matched: true, remainingHashes };
    }
  }

  return { matched: false, remainingHashes: [...storedHashes] };
}
