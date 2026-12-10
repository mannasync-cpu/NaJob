import crypto from 'node:crypto';

export type TotpAlgorithm = 'sha1' | 'sha256' | 'sha512';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(secret: string): Buffer {
  const cleaned = secret.replace(/[\s\-=]+/g, '').toUpperCase();
  if (cleaned.length === 0) {
    throw new Error('Base32 secret must not be empty');
  }

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character '${ch}' at index ${i}`);
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

export function encodeBase32(buffer: Buffer): string {
  if (buffer.length === 0) return '';
  let bits = 0;
  let value = 0;
  let out = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f];
      bits -= 5;
    }
  }

  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
  }

  return out;
}

function resolveSecretKey(secret: string | Buffer): Buffer {
  return Buffer.isBuffer(secret) ? secret : decodeBase32(secret);
}

export function generateHotp(
  secret: string | Buffer,
  counter: number | bigint,
  digits = 6,
  algorithm: TotpAlgorithm = 'sha1',
): string {
  if (!Number.isInteger(digits) || digits < 4 || digits > 10) {
    throw new Error(`Invalid OTP digits: ${digits}`);
  }

  const key = resolveSecretKey(secret);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac(algorithm, key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;

  const binaryCode =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  const modulus = 10 ** digits;
  return (binaryCode % modulus).toString().padStart(digits, '0');
}

export interface TotpOptions {
  timestampMs?: number;
  stepSeconds?: number;
  digits?: number;
  algorithm?: TotpAlgorithm;
}

export function generateTotp(
  secret: string | Buffer,
  opts: TotpOptions = {},
): string {
  const timestampMs = opts.timestampMs ?? Date.now();
  const stepSeconds = opts.stepSeconds ?? 30;
  const digits = opts.digits ?? 6;
  const algorithm = opts.algorithm ?? 'sha1';

  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  return generateHotp(secret, counter, digits, algorithm);
}

export interface VerifyTotpOptions extends TotpOptions {
  window?: number;
}

export function verifyTotp(
  token: string,
  secret: string | Buffer,
  opts: VerifyTotpOptions = {},
): boolean {
  const digits = opts.digits ?? 6;
  const stepSeconds = opts.stepSeconds ?? 30;
  const algorithm = opts.algorithm ?? 'sha1';
  const window = opts.window ?? 1;
  const timestampMs = opts.timestampMs ?? Date.now();

  const normalized = token.trim();
  if (!/^\d+$/.test(normalized) || normalized.length !== digits) {
    return false;
  }

  const tokenBuf = Buffer.from(normalized, 'utf8');
  const currentCounter = Math.floor(timestampMs / 1000 / stepSeconds);

  let matched = false;
  for (let delta = -window; delta <= window; delta += 1) {
    const candidateCounter = currentCounter + delta;
    if (candidateCounter < 0) continue;
    const expected = generateHotp(secret, candidateCounter, digits, algorithm);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === tokenBuf.length &&
      crypto.timingSafeEqual(expectedBuf, tokenBuf)
    ) {
      matched = true;
    }
  }

  return matched;
}

export interface ParsedOtpAuthUri {
  type: string;
  label: string;
  secret: string;
  issuer: string | null;
  algorithm: TotpAlgorithm;
  digits: number;
  period: number;
}

export function parseOtpAuthUri(uri: string): ParsedOtpAuthUri {
  const parsed = new URL(uri);
  if (parsed.protocol !== 'otpauth:') {
    throw new Error(`Expected otpauth: URI, got ${parsed.protocol}`);
  }

  const type = parsed.hostname.toLowerCase();
  const label = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  const secret = parsed.searchParams.get('secret') || '';
  if (!secret) {
    throw new Error('Missing secret parameter in otpauth URI');
  }

  const rawAlgo = (parsed.searchParams.get('algorithm') || 'SHA1').toLowerCase();
  const algorithm: TotpAlgorithm =
    rawAlgo === 'sha256' || rawAlgo === 'sha512' ? rawAlgo : 'sha1';

  const digitsParam = parsed.searchParams.get('digits');
  let digits = 6;
  if (digitsParam !== null && digitsParam !== '') {
    const rawDigits = Number(digitsParam);
    if (!Number.isInteger(rawDigits) || rawDigits < 4 || rawDigits > 10) {
      throw new Error(`Invalid OTP digits in otpauth URI: ${digitsParam}`);
    }
    digits = rawDigits;
  }

  const periodParam = parsed.searchParams.get('period');
  let period = 30;
  if (periodParam !== null && periodParam !== '') {
    const rawPeriod = Number(periodParam);
    if (!Number.isInteger(rawPeriod) || rawPeriod <= 0) {
      throw new Error(`Invalid OTP period in otpauth URI: ${periodParam}`);
    }
    period = rawPeriod;
  }

  return {
    type,
    label,
    secret,
    issuer: parsed.searchParams.get('issuer'),
    algorithm,
    digits,
    period,
  };
}
