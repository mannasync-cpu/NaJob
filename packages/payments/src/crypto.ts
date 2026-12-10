import { createHmac, timingSafeEqual } from "node:crypto";

export type WebhookHeaders = Record<string, string | string[] | undefined>;

export function getHeaderCaseInsensitive(
  headers: WebhookHeaders,
  name: string,
): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) {
      continue;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
    if (Array.isArray(value) && value.length > 0) {
      const first = value[0]?.trim();
      return first && first.length > 0 ? first : undefined;
    }
  }
  return undefined;
}

export function computeHmacSha512Hex(rawBody: Buffer | string, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

export function timingSafeEqualHex(actualHex: string, expectedHex: string): boolean {
  const normalizedActual = actualHex.trim().toLowerCase();
  const normalizedExpected = expectedHex.trim().toLowerCase();

  if (
    normalizedActual.length === 0 ||
    normalizedActual.length !== normalizedExpected.length ||
    !/^[0-9a-f]+$/.test(normalizedActual) ||
    !/^[0-9a-f]+$/.test(normalizedExpected)
  ) {
    return false;
  }

  const actualBuf = Buffer.from(normalizedActual, "hex");
  const expectedBuf = Buffer.from(normalizedExpected, "hex");
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(actualBuf, expectedBuf);
}

export function timingSafeEqualUtf8(actual: string, expected: string): boolean {
  if (actual.length === 0 || expected.length === 0) {
    return false;
  }

  const actualBuf = Buffer.from(actual, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(actualBuf, expectedBuf);
}
