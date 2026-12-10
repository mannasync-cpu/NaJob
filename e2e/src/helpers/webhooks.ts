import crypto from 'node:crypto';
import { env } from '../config/env';

function toRawBuffer(rawBody: Buffer | string): Buffer {
  return Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
}

function serializePayload(payload: unknown): Buffer {
  if (Buffer.isBuffer(payload)) return payload;
  if (typeof payload === 'string') return Buffer.from(payload, 'utf8');
  return Buffer.from(JSON.stringify(payload), 'utf8');
}

export function signPaystackLegacy(
  rawBody: Buffer | string,
  secret: string = env.paystackWebhookSecret,
): string {
  const buf = toRawBuffer(rawBody);
  return crypto.createHmac('sha512', secret).update(buf).digest('hex');
}

export function signPaystackTimestamped(
  rawBody: Buffer | string,
  secret: string = env.paystackWebhookSecret,
  timestampSec: number = Math.floor(Date.now() / 1000),
): string {
  const buf = toRawBuffer(rawBody);
  const signedPayload = Buffer.concat([
    Buffer.from(`${timestampSec}.`, 'utf8'),
    buf,
  ]);
  const sig = crypto.createHmac('sha512', secret).update(signedPayload).digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export interface SignedWebhookPayload {
  rawBody: Buffer;
  headers: Record<string, string>;
}

export function buildPaystackWebhook(
  payload: unknown,
  opts: {
    secret?: string;
    mode?: 'legacy' | 'timestamped' | 'both';
    timestampSec?: number;
  } = {},
): SignedWebhookPayload {
  const rawBody = serializePayload(payload);
  const secret = opts.secret ?? env.paystackWebhookSecret;
  const mode = opts.mode ?? 'both';
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };

  if (mode === 'legacy' || mode === 'both') {
    headers['x-paystack-signature'] = signPaystackLegacy(rawBody, secret);
  }
  if (mode === 'timestamped' || mode === 'both') {
    headers['paystack-signature'] = signPaystackTimestamped(
      rawBody,
      secret,
      opts.timestampSec,
    );
  }

  return { rawBody, headers };
}

export function buildFlutterwaveWebhook(
  payload: unknown,
  verifHash: string = env.flwVerifHash,
): SignedWebhookPayload {
  const rawBody = serializePayload(payload);
  return {
    rawBody,
    headers: {
      'content-type': 'application/json',
      'verif-hash': verifHash,
    },
  };
}

export function signSandboxWebhook(
  rawBody: Buffer | string,
  secret: string = env.sandboxWebhookSecret,
): string {
  const buf = toRawBuffer(rawBody);
  return crypto.createHmac('sha512', secret).update(buf).digest('hex');
}

export function buildSandboxWebhook(
  payload: unknown,
  secret: string = env.sandboxWebhookSecret,
): SignedWebhookPayload {
  const rawBody = serializePayload(payload);
  return {
    rawBody,
    headers: {
      'content-type': 'application/json',
      'x-sandbox-signature': signSandboxWebhook(rawBody, secret),
    },
  };
}
