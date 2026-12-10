import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env, resolveWorkspacePath } from '../../src/config/env';
import {
  ApiClient,
  createApiClient,
  uniqueEmail,
  uniqueId,
  uniquePhone,
} from '../../src/helpers/api-client';
import {
  buildFlutterwaveWebhook,
  buildPaystackWebhook,
  buildSandboxWebhook,
  signPaystackTimestamped,
} from '../../src/helpers/webhooks';
import {
  generateTotp,
  parseOtpAuthUri,
  type TotpAlgorithm,
} from '../../src/helpers/totp';
import { scanTextForBrandViolations } from '../../src/helpers/color-brand';
import { createValidPdfBuffer } from '../../src/helpers/files';
import {
  findPackageDir,
  readTextSafe,
  walkWorkspaceFiles,
} from '../../src/helpers/workspace-discovery';
import { buildCandidateRegistration } from '../../src/fixtures/nigerian-data';

type JsonRecord = Record<string, unknown>;
type PaymentProvider = 'sandbox' | 'paystack' | 'flutterwave';
type PrivilegedRole =
  | 'SUPER_ADMIN'
  | 'FINANCE_ADMIN'
  | 'DEVELOPER_OPS'
  | 'MODERATOR'
  | 'SUPPORT';

interface CachedTotpEntry {
  secret: string;
  digits: number;
  stepSeconds: number;
  algorithm: TotpAlgorithm;
  updatedAt: string;
}

const ROLE_CONFIG: Record<
  PrivilegedRole,
  { defaultEmail: string; shortKey: string }
> = {
  SUPER_ADMIN: {
    defaultEmail: 'superadmin@bvodac.internal',
    shortKey: 'SUPERADMIN',
  },
  FINANCE_ADMIN: {
    defaultEmail: 'finance@bvodac.internal',
    shortKey: 'FINANCE',
  },
  DEVELOPER_OPS: {
    defaultEmail: 'devops@bvodac.internal',
    shortKey: 'DEVOPS',
  },
  MODERATOR: {
    defaultEmail: 'moderator@bvodac.internal',
    shortKey: 'MODERATOR',
  },
  SUPPORT: {
    defaultEmail: 'support@bvodac.internal',
    shortKey: 'SUPPORT',
  },
};

const TOTP_CACHE_PATH = path.join(
  os.tmpdir(),
  `xjobs-e2e-totp-cache-${crypto
    .createHash('sha256')
    .update(env.apiUrl)
    .digest('hex')
    .slice(0, 16)}.json`,
);

const ephemeralRoleCredentials = new Map<
  PrivilegedRole,
  { email: string; password: string }
>();

function totpCacheKey(email: string): string {
  return `${env.apiUrl}::${email.toLowerCase()}`;
}

function readTotpCacheFile(): Record<string, CachedTotpEntry> {
  if (!fs.existsSync(TOTP_CACHE_PATH)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(TOTP_CACHE_PATH, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? (parsed as Record<string, CachedTotpEntry>) : {};
  } catch {
    return {};
  }
}

function readCachedTotpEntry(email: string): CachedTotpEntry | undefined {
  const cache = readTotpCacheFile();
  const entry = cache[totpCacheKey(email)];
  if (!entry || typeof entry.secret !== 'string' || entry.secret.length === 0) {
    return undefined;
  }
  return {
    secret: entry.secret,
    digits: typeof entry.digits === 'number' ? entry.digits : 6,
    stepSeconds: typeof entry.stepSeconds === 'number' ? entry.stepSeconds : 30,
    algorithm:
      entry.algorithm === 'sha256' || entry.algorithm === 'sha512'
        ? entry.algorithm
        : 'sha1',
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
  };
}

function writeCachedTotpEntry(email: string, entry: CachedTotpEntry): void {
  const cache = readTotpCacheFile();
  cache[totpCacheKey(email)] = entry;
  const tmpPath = `${TOTP_CACHE_PATH}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmpPath, TOTP_CACHE_PATH);
}

function resolveRoleCredentials(role: PrivilegedRole): {
  email: string;
  password: string;
  totpSecret: string | undefined;
  hasExplicitEnv: boolean;
} {
  const cfg = ROLE_CONFIG[role];
  const explicitEmail =
    process.env[`XJOBS_${role}_EMAIL`] ||
    process.env[`XJOBS_${cfg.shortKey}_EMAIL`];
  const explicitSecret =
    process.env[`XJOBS_${role}_TOTP_SECRET`] ||
    process.env[`XJOBS_${cfg.shortKey}_TOTP_SECRET`];

  const email = explicitEmail || cfg.defaultEmail;
  const password =
    process.env[`XJOBS_${role}_PASSWORD`] ||
    process.env[`XJOBS_${cfg.shortKey}_PASSWORD`] ||
    process.env.XJOBS_ADMIN_PASSWORD ||
    'BvodacSeed!2026';
  const cached = readCachedTotpEntry(email);
  const totpSecret = explicitSecret || cached?.secret;

  return {
    email,
    password,
    totpSecret,
    hasExplicitEnv: Boolean(explicitEmail || explicitSecret),
  };
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractList(data: unknown, keys: string[]): JsonRecord[] {
  if (Array.isArray(data)) {
    return data.filter(isRecord);
  }
  if (isRecord(data)) {
    for (const key of keys) {
      const candidate = data[key];
      if (Array.isArray(candidate)) {
        return candidate.filter(isRecord);
      }
    }
  }
  return [];
}

function unwrapObject(data: unknown, keys: string[]): JsonRecord {
  if (!isRecord(data)) {
    throw new Error(`Expected object response, got ${typeof data}`);
  }
  for (const key of keys) {
    const nested = data[key];
    if (isRecord(nested)) {
      return nested;
    }
  }
  return data;
}

async function registerAndAuthCandidate(
  overrides: Record<string, unknown> = {},
): Promise<{
  client: ApiClient;
  userId: string;
  email: string;
  password: string;
  fullName: string;
}> {
  const client = createApiClient();
  const payload = buildCandidateRegistration(overrides);
  const res = await client.post<{
    accessToken: string;
    user: { id: string; email: string; fullName: string };
  }>('/api/v1/auth/register', payload);
  expect([200, 201]).toContain(res.status);
  expect(typeof res.data.accessToken).toBe('string');
  client.setToken(res.data.accessToken);
  return {
    client,
    userId: res.data.user.id,
    email: payload.email,
    password: payload.password,
    fullName: payload.fullName,
  };
}

async function resolveOrProvisionRoleCredentials(role: PrivilegedRole): Promise<{
  email: string;
  password: string;
  explicitSecret: string | undefined;
}> {
  const cfg = ROLE_CONFIG[role];
  const explicitSecret =
    process.env[`XJOBS_${role}_TOTP_SECRET`] ||
    process.env[`XJOBS_${cfg.shortKey}_TOTP_SECRET`];

  if (role === 'MODERATOR' || role === 'SUPPORT') {
    const existingEphemeral = ephemeralRoleCredentials.get(role);
    if (existingEphemeral) {
      return {
        email: existingEphemeral.email,
        password: existingEphemeral.password,
        explicitSecret: undefined,
      };
    }

    const seeded = resolveRoleCredentials(role);
    const cachedSeeded = readCachedTotpEntry(seeded.email);
    if (!seeded.hasExplicitEnv && !cachedSeeded) {
      const superAdmin = await loginPrivilegedRole('SUPER_ADMIN');
      const regPayload = buildCandidateRegistration({
        email: uniqueEmail(`e2e-${role.toLowerCase()}`),
      });
      const regClient = createApiClient();
      const regRes = await regClient.post<{
        user?: { id: string };
      }>('/api/v1/auth/register', regPayload);
      expect([200, 201]).toContain(regRes.status);
      const userId = regRes.data.user?.id;
      expect(typeof userId).toBe('string');

      const promoteRes = await superAdmin.patch(
        `/api/v1/admin/users/${userId}`,
        { role },
      );
      if (promoteRes.status === 200) {
        const creds = {
          email: regPayload.email,
          password: regPayload.password,
        };
        ephemeralRoleCredentials.set(role, creds);
        return {
          email: creds.email,
          password: creds.password,
          explicitSecret: undefined,
        };
      }
    }

    return {
      email: seeded.email,
      password: seeded.password,
      explicitSecret,
    };
  }

  const resolved = resolveRoleCredentials(role);
  return {
    email: resolved.email,
    password: resolved.password,
    explicitSecret,
  };
}

async function loginPrivilegedRole(role: PrivilegedRole): Promise<ApiClient> {
  const client = createApiClient();
  const { email, password, explicitSecret } =
    await resolveOrProvisionRoleCredentials(role);

  const loginRes = await client.post<{
    mfaRequired?: boolean;
    mfaChallengeToken?: string;
    mfaSetupRequired?: boolean;
    user?: { id: string; role: string; mfaEnabled?: boolean };
  }>('/api/v1/auth/login', { email, password });

  expect(loginRes.status, `Login failed for ${role} (${email})`).toBe(200);
  expect(loginRes.data.mfaRequired).toBe(true);
  expect(typeof loginRes.data.mfaChallengeToken).toBe('string');
  const challengeToken = loginRes.data.mfaChallengeToken!;

  const needsSetup =
    loginRes.data.mfaSetupRequired === true ||
    loginRes.data.user?.mfaEnabled === false;

  let totpEntry: CachedTotpEntry | undefined = explicitSecret
    ? {
        secret: explicitSecret,
        digits: 6,
        stepSeconds: 30,
        algorithm: 'sha1',
        updatedAt: '',
      }
    : !needsSetup
      ? readCachedTotpEntry(email)
      : undefined;

  if (!totpEntry || needsSetup) {
    client.setToken(challengeToken);
    const setupRes = await client.post<{
      secret?: string;
      otpauthUrl?: string;
    }>('/api/v1/auth/mfa/setup', {});
    if (setupRes.status === 200) {
      const parsed = setupRes.data.otpauthUrl
        ? parseOtpAuthUri(setupRes.data.otpauthUrl)
        : null;
      const resolvedSecret = parsed?.secret || setupRes.data.secret || '';
      expect(resolvedSecret.length).toBeGreaterThanOrEqual(16);
      totpEntry = {
        secret: resolvedSecret,
        digits: parsed?.digits ?? 6,
        stepSeconds: parsed?.period ?? 30,
        algorithm: parsed?.algorithm ?? 'sha1',
        updatedAt: new Date().toISOString(),
      };
      writeCachedTotpEntry(email, totpEntry);
    } else if (!totpEntry) {
      throw new Error(
        `MFA already enrolled for ${role} (${email}) and setup returned ${setupRes.status}. Provide XJOBS_${role}_TOTP_SECRET.`,
      );
    }
  }

  const code = generateTotp(totpEntry.secret, {
    digits: totpEntry.digits,
    stepSeconds: totpEntry.stepSeconds,
    algorithm: totpEntry.algorithm,
  });
  client.setToken(challengeToken);
  const verifyRes = await client.post<{
    verified?: boolean;
    accessToken?: string;
  }>('/api/v1/auth/mfa/verify', {
    code,
    mfaChallengeToken: challengeToken,
  });
  expect(verifyRes.status, `MFA verify failed for ${role}`).toBe(200);
  expect(verifyRes.data.verified).toBe(true);
  expect(typeof verifyRes.data.accessToken).toBe('string');

  client.setToken(verifyRes.data.accessToken!);
  const meRes = await client.get<{
    user: { role: string };
    mfaVerified: boolean;
  }>('/api/v1/auth/me');
  expect(meRes.status).toBe(200);
  expect(meRes.data.user.role).toBe(role);
  expect(meRes.data.mfaVerified).toBe(true);
  return client;
}

async function createCareerOrderAndCheckout(
  client: ApiClient,
  provider: PaymentProvider,
): Promise<{
  service: { id: string; slug: string; title: string; priceMinor: number; currency: string };
  order: { id: string; orderNumber: string };
  checkout: {
    reference: string;
    authorizationUrl: string;
    provider: PaymentProvider;
    amountMinor: number;
    currency: string;
  };
}> {
  const servicesRes = await client.get('/api/v1/career-services');
  expect(servicesRes.status).toBe(200);
  const services = extractList(servicesRes.data, ['services', 'items', 'data']);
  expect(services.length).toBeGreaterThan(0);

  const chosen =
    services.find(
      (s) =>
        s['isActive'] !== false &&
        typeof s['priceMinor'] === 'number' &&
        (s['priceMinor'] as number) > 0,
    ) ?? services[0]!;

  const serviceId = String(chosen['id']);
  const priceMinor = Number(chosen['priceMinor']);
  const currency = String(chosen['currency'] ?? 'NGN');
  expect(priceMinor).toBeGreaterThan(0);

  const orderRes = await client.post('/api/v1/career-services/orders', {
    serviceId,
    targetRole: 'Senior TypeScript Engineer',
    notes: `E2E order via ${provider} (${uniqueId('ord')})`,
  });
  expect([200, 201]).toContain(orderRes.status);
  const orderObj = unwrapObject(orderRes.data, ['order', 'data']);
  const orderId = String(orderObj['id']);
  expect(orderId.length).toBeGreaterThan(0);

  const checkoutRes = await client.post<{
    reference: string;
    authorizationUrl: string;
    provider: PaymentProvider;
    amountMinor: number;
    currency: string;
  }>('/api/v1/payments/checkout', {
    entityType: 'CAREER_ORDER',
    entityId: orderId,
    provider,
  });
  expect([200, 201]).toContain(checkoutRes.status);
  expect(checkoutRes.data.provider).toBe(provider);
  expect(checkoutRes.data.amountMinor).toBe(priceMinor);
  expect(typeof checkoutRes.data.reference).toBe('string');
  expect(typeof checkoutRes.data.authorizationUrl).toBe('string');

  return {
    service: {
      id: serviceId,
      slug: String(chosen['slug'] ?? ''),
      title: String(chosen['title'] ?? ''),
      priceMinor,
      currency,
    },
    order: {
      id: orderId,
      orderNumber: String(orderObj['orderNumber'] ?? orderId),
    },
    checkout: checkoutRes.data,
  };
}

interface ParsedSinkEmail {
  filePath: string;
  to: string;
  from: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  headers: Record<string, string>;
  rawText: string;
}

function parseSinkEmailFile(filePath: string): ParsedSinkEmail | null {
  const raw = readTextSafe(filePath);
  if (raw === null || raw.trim().length === 0) return null;

  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(raw) as JsonRecord;
      const rawHeaders = isRecord(parsed['headers']) ? parsed['headers'] : {};
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawHeaders)) {
        headers[k.toLowerCase()] = String(v ?? '');
      }
      const toVal = parsed['to'] ?? parsed['recipientEmail'] ?? parsed['recipient'] ?? '';
      const to = Array.isArray(toVal) ? toVal.map(String).join(', ') : String(toVal);
      return {
        filePath,
        to,
        from: String(parsed['from'] ?? ''),
        subject: String(parsed['subject'] ?? ''),
        bodyText: String(parsed['text'] ?? parsed['bodyText'] ?? ''),
        bodyHtml: String(parsed['html'] ?? parsed['bodyHtml'] ?? ''),
        headers,
        rawText: raw,
      };
    } catch {
      return null;
    }
  }

  const splitIdx = raw.search(/\r?\n\r?\n/);
  const headerBlock = splitIdx === -1 ? raw : raw.slice(0, splitIdx);
  const bodyBlock = splitIdx === -1 ? '' : raw.slice(splitIdx).replace(/^\r?\n\r?\n/, '');
  const headers: Record<string, string> = {};
  for (const line of headerBlock.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const key = line.slice(0, colon).trim().toLowerCase();
      const val = line.slice(colon + 1).trim();
      headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
    }
  }
  const isHtml = /<html|<body|<div|<p\b/i.test(bodyBlock);
  return {
    filePath,
    to: headers['to'] ?? '',
    from: headers['from'] ?? '',
    subject: headers['subject'] ?? '',
    bodyText: isHtml ? '' : bodyBlock,
    bodyHtml: isHtml ? bodyBlock : '',
    headers,
    rawText: raw,
  };
}

async function waitForSinkEmails(
  needle: string,
  opts: { sinceMs: number; minCount?: number; timeoutMs?: number },
): Promise<ParsedSinkEmail[]> {
  const minCount = opts.minCount ?? 1;
  const timeoutMs = opts.timeoutMs ?? 3_000;
  const deadline = Date.now() + timeoutMs;
  const lowerNeedle = needle.toLowerCase();

  while (Date.now() <= deadline) {
    if (fs.existsSync(env.emailSinkDir)) {
      const files = walkWorkspaceFiles(env.emailSinkDir, {
        extensions: ['.json', '.eml', '.txt'],
      });
      const matched: ParsedSinkEmail[] = [];
      for (const file of files) {
        const stat = fs.statSync(file);
        if (stat.mtimeMs < opts.sinceMs - 1_500) continue;
        const parsed = parseSinkEmailFile(file);
        if (!parsed) continue;
        const haystack = `${parsed.to}\n${parsed.subject}\n${parsed.rawText}`.toLowerCase();
        if (haystack.includes(lowerNeedle)) {
          matched.push(parsed);
        }
      }
      if (matched.length >= minCount) {
        return matched;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Expected at least ${minCount} sandbox email(s) matching '${needle}' in '${env.emailSinkDir}' within ${timeoutMs}ms (dir exists: ${fs.existsSync(env.emailSinkDir)}).`,
  );
}

describe('F16, F17, F18: Payments, Transactional Email & NDPA 2023 Compliance', () => {
  // =========================================================================
  // F16 — Nigerian Payment Adapters, Webhooks, Invoices & Refunds (6 + 6)
  // =========================================================================

  it('[Tier 1][F16] Initializes career service checkout and completes server-side sandbox verification with sequential INV-YYYY-XXXX invoice', async () => {
    const candidate = await registerAndAuthCandidate();
    const { service, order, checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'sandbox',
    );

    const webhook = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-sbx'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    });
    const whRes = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
      eventId: string;
    }>('/api/v1/payments/webhooks/sandbox', webhook.rawBody, webhook.headers);
    expect(whRes.status).toBe(200);
    expect(whRes.data.received).toBe(true);
    expect(whRes.data.duplicate).toBe(false);

    const verifyRes = await candidate.client.get<{
      status: string;
      reference: string;
      transaction: { id: string; amountMinor: number; status: string };
      invoice: {
        id: string;
        invoiceNumber: string;
        fiscalYear: number;
        sequenceNumber: number;
        totalMinor: number;
        status: string;
        isAnonymized: boolean;
      } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.reference).toBe(checkout.reference);
    expect(verifyRes.data.transaction.amountMinor).toBe(service.priceMinor);
    expect(verifyRes.data.invoice).not.toBeNull();

    const invoice = verifyRes.data.invoice!;
    expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);
    expect(invoice.fiscalYear).toBe(new Date().getUTCFullYear());
    expect(invoice.sequenceNumber).toBeGreaterThanOrEqual(1);
    expect(invoice.totalMinor).toBe(service.priceMinor);
    expect(invoice.status).toBe('ISSUED');
    expect(invoice.isAnonymized).toBe(false);

    const listInvRes = await candidate.client.get('/api/v1/invoices');
    expect(listInvRes.status).toBe(200);
    const invoices = extractList(listInvRes.data, ['invoices', 'items', 'data']);
    expect(invoices.some((i) => i['id'] === invoice.id)).toBe(true);

    const detailInvRes = await candidate.client.get(`/api/v1/invoices/${invoice.id}`);
    expect(detailInvRes.status).toBe(200);
    const detailInv = unwrapObject(detailInvRes.data, ['invoice', 'data']);
    expect(detailInv['invoiceNumber']).toBe(invoice.invoiceNumber);

    const orderDetailRes = await candidate.client.get(
      `/api/v1/career-services/orders/${order.id}`,
    );
    expect(orderDetailRes.status).toBe(200);
    const orderDetail = unwrapObject(orderDetailRes.data, ['order', 'data']);
    expect(orderDetail['paymentStatus']).toBe('PAID');
  });

  it('[Tier 1][F16] Authenticates raw-body Paystack legacy HMAC-SHA512 webhook (x-paystack-signature) and issues invoice', async () => {
    const candidate = await registerAndAuthCandidate();
    const { service, checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const payload = {
      event: 'charge.success',
      id: uniqueId('evt-psk-leg'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    };
    const webhook = buildPaystackWebhook(payload, { mode: 'legacy' });
    expect(typeof webhook.headers['x-paystack-signature']).toBe('string');
    expect(webhook.headers['paystack-signature']).toBeUndefined();

    const whRes = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>('/api/v1/payments/webhooks/paystack', webhook.rawBody, webhook.headers);
    expect(whRes.status).toBe(200);
    expect(whRes.data.received).toBe(true);
    expect(whRes.data.duplicate).toBe(false);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: { invoiceNumber: string; totalMinor: number } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice).not.toBeNull();
    expect(verifyRes.data.invoice!.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);
    expect(verifyRes.data.invoice!.totalMinor).toBe(service.priceMinor);
  });

  it('[Tier 1][F16] Authenticates raw-body Paystack timestamped webhook (paystack-signature t=...,v1=...) and settles payment', async () => {
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const payload = {
      event: 'charge.success',
      id: uniqueId('evt-psk-ts'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    };
    const webhook = buildPaystackWebhook(payload, { mode: 'timestamped' });
    expect(webhook.headers['paystack-signature']).toMatch(/^t=\d+,v1=[0-9a-f]{128}$/);
    expect(webhook.headers['x-paystack-signature']).toBeUndefined();

    const whRes = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>('/api/v1/payments/webhooks/paystack', webhook.rawBody, webhook.headers);
    expect(whRes.status).toBe(200);
    expect(whRes.data.received).toBe(true);
    expect(whRes.data.duplicate).toBe(false);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: { invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice).not.toBeNull();
    expect(verifyRes.data.invoice!.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);
  });

  it('[Tier 1][F16] Authenticates Flutterwave verif-hash webhook and generates monotonically increasing sequential invoice numbers', async () => {
    const candidate1 = await registerAndAuthCandidate();
    const order1 = await createCareerOrderAndCheckout(
      candidate1.client,
      'flutterwave',
    );

    const flwWebhook = buildFlutterwaveWebhook(
      {
        event: 'charge.completed',
        id: uniqueId('evt-flw'),
        data: {
          tx_ref: order1.checkout.reference,
          amount: order1.checkout.amountMinor / 100,
          currency: order1.checkout.currency,
          status: 'successful',
        },
      },
      env.flwVerifHash,
    );

    const flwRes = await createApiClient().postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>(
      '/api/v1/payments/webhooks/flutterwave',
      flwWebhook.rawBody,
      flwWebhook.headers,
    );
    expect(flwRes.status).toBe(200);
    expect(flwRes.data.received).toBe(true);
    expect(flwRes.data.duplicate).toBe(false);

    const verify1 = await candidate1.client.get<{
      status: string;
      invoice: { invoiceNumber: string; sequenceNumber: number } | null;
    }>(`/api/v1/payments/verify/${order1.checkout.reference}`);
    expect(verify1.status).toBe(200);
    expect(verify1.data.status).toBe('PAID');
    expect(verify1.data.invoice).not.toBeNull();
    expect(verify1.data.invoice!.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);

    const candidate2 = await registerAndAuthCandidate();
    const order2 = await createCareerOrderAndCheckout(candidate2.client, 'sandbox');
    const sbxWebhook = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-sbx-seq'),
      data: {
        reference: order2.checkout.reference,
        amount: order2.checkout.amountMinor,
        currency: order2.checkout.currency,
        status: 'success',
      },
    });
    const sbxRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/sandbox',
      sbxWebhook.rawBody,
      sbxWebhook.headers,
    );
    expect(sbxRes.status).toBe(200);

    const verify2 = await candidate2.client.get<{
      status: string;
      invoice: { invoiceNumber: string; sequenceNumber: number } | null;
    }>(`/api/v1/payments/verify/${order2.checkout.reference}`);
    expect(verify2.status).toBe(200);
    expect(verify2.data.invoice).not.toBeNull();
    expect(verify2.data.invoice!.invoiceNumber).toMatch(/^INV-\d{4}-\d{4,}$/);
    expect(verify2.data.invoice!.sequenceNumber).toBeGreaterThan(
      verify1.data.invoice!.sequenceNumber,
    );
  });

  it('[Tier 1][F16] Enforces webhook duplicate-event idempotency across repeated Paystack and Flutterwave deliveries', async () => {
    const candidatePsk = await registerAndAuthCandidate();
    const pskCheckout = await createCareerOrderAndCheckout(
      candidatePsk.client,
      'paystack',
    );
    const pskWebhook = buildPaystackWebhook(
      {
        event: 'charge.success',
        id: uniqueId('evt-idem-psk'),
        data: {
          reference: pskCheckout.checkout.reference,
          amount: pskCheckout.checkout.amountMinor,
          currency: pskCheckout.checkout.currency,
          status: 'success',
        },
      },
      { mode: 'legacy' },
    );

    const anon = createApiClient();
    const pskFirst = await anon.postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>(
      '/api/v1/payments/webhooks/paystack',
      pskWebhook.rawBody,
      pskWebhook.headers,
    );
    expect(pskFirst.status).toBe(200);
    expect(pskFirst.data.received).toBe(true);
    expect(pskFirst.data.duplicate).toBe(false);

    const pskReplay = await anon.postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>(
      '/api/v1/payments/webhooks/paystack',
      pskWebhook.rawBody,
      pskWebhook.headers,
    );
    expect(pskReplay.status).toBe(200);
    expect(pskReplay.data.received).toBe(true);
    expect(pskReplay.data.duplicate).toBe(true);

    const pskInvoicesRes = await candidatePsk.client.get('/api/v1/invoices');
    expect(pskInvoicesRes.status).toBe(200);
    const pskInvoices = extractList(pskInvoicesRes.data, ['invoices', 'items', 'data']);
    expect(pskInvoices).toHaveLength(1);

    const candidateFlw = await registerAndAuthCandidate();
    const flwCheckout = await createCareerOrderAndCheckout(
      candidateFlw.client,
      'flutterwave',
    );
    const flwWebhook = buildFlutterwaveWebhook(
      {
        event: 'charge.completed',
        id: uniqueId('evt-idem-flw'),
        data: {
          tx_ref: flwCheckout.checkout.reference,
          amount: flwCheckout.checkout.amountMinor / 100,
          currency: flwCheckout.checkout.currency,
          status: 'successful',
        },
      },
      env.flwVerifHash,
    );

    const flwFirst = await anon.postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>(
      '/api/v1/payments/webhooks/flutterwave',
      flwWebhook.rawBody,
      flwWebhook.headers,
    );
    expect(flwFirst.status).toBe(200);
    expect(flwFirst.data.duplicate).toBe(false);

    const flwReplay = await anon.postRawBuffer<{
      received: boolean;
      duplicate: boolean;
    }>(
      '/api/v1/payments/webhooks/flutterwave',
      flwWebhook.rawBody,
      flwWebhook.headers,
    );
    expect(flwReplay.status).toBe(200);
    expect(flwReplay.data.duplicate).toBe(true);

    const flwInvoicesRes = await candidateFlw.client.get('/api/v1/invoices');
    expect(flwInvoicesRes.status).toBe(200);
    const flwInvoices = extractList(flwInvoicesRes.data, ['invoices', 'items', 'data']);
    expect(flwInvoices).toHaveLength(1);
  });

  it('[Tier 1][F16] Allows FINANCE_ADMIN (MFA-verified) to inspect payments and record a refund log while updating transaction status', async () => {
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const webhook = buildPaystackWebhook(
      {
        event: 'charge.success',
        id: uniqueId('evt-psk-ref'),
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: 'success',
        },
      },
      { mode: 'legacy' },
    );
    const whRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      webhook.rawBody,
      webhook.headers,
    );
    expect(whRes.status).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      transaction: { id: string; amountMinor: number };
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const paymentsRes = await finance.get<{
      transactions: Array<{ id: string; reference: string }>;
      refunds: Array<{ id: string; transactionId: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(200);
    expect(
      paymentsRes.data.transactions.some((t) => t.reference === checkout.reference),
    ).toBe(true);

    const refundRes = await finance.post<{
      refund: {
        id: string;
        transactionId: string;
        processedByRole: string;
        amountMinor: number;
        status: string;
      };
      transaction: { id: string; status: string };
    }>('/api/v1/admin/refunds', {
      transactionId: verifyRes.data.transaction.id,
      amountMinor: verifyRes.data.transaction.amountMinor,
      reason: 'Customer requested cancellation before drafting started',
    });
    expect([200, 201]).toContain(refundRes.status);
    expect(refundRes.data.refund.processedByRole).toBe('FINANCE_ADMIN');
    expect(refundRes.data.refund.amountMinor).toBe(
      verifyRes.data.transaction.amountMinor,
    );
    expect(['RECORDED', 'PROCESSED']).toContain(refundRes.data.refund.status);
    expect(refundRes.data.transaction.status).toBe('REFUNDED');

    const paymentsAfter = await finance.get<{
      refunds: Array<{ id: string; transactionId: string }>;
    }>('/api/v1/admin/payments');
    expect(paymentsAfter.status).toBe(200);
    expect(
      paymentsAfter.data.refunds.some((r) => r.id === refundRes.data.refund.id),
    ).toBe(true);
  });

  // =========================================================================
  // F16 Tier 2 — Webhook Tampering, IDOR, RBAC Separation & Refund Boundaries
  // =========================================================================

  it('[Tier 2][F16] Rejects Paystack webhook on missing signature, wrong secret, and 1-byte raw-body tampering without settling payment', async () => {
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const payload = {
      event: 'charge.success',
      id: uniqueId('evt-psk-tamper'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    };
    const anon = createApiClient();

    const missingSigRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      JSON.stringify(payload),
      { 'content-type': 'application/json' },
    );
    expect([400, 401, 403]).toContain(missingSigRes.status);

    const wrongSecretWh = buildPaystackWebhook(payload, {
      secret: 'wrong_paystack_secret_key',
      mode: 'legacy',
    });
    const wrongSecretRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      wrongSecretWh.rawBody,
      wrongSecretWh.headers,
    );
    expect([400, 401, 403]).toContain(wrongSecretRes.status);

    const validLegacy = buildPaystackWebhook(payload, { mode: 'legacy' });
    const tamperedLegacyText = validLegacy.rawBody
      .toString('utf8')
      .replace(String(checkout.amountMinor), String(checkout.amountMinor + 1));
    const tamperedLegacyRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      Buffer.from(tamperedLegacyText, 'utf8'),
      validLegacy.headers,
    );
    expect([400, 401, 403]).toContain(tamperedLegacyRes.status);

    const rawBuf = Buffer.from(JSON.stringify(payload), 'utf8');
    const tsHeader = signPaystackTimestamped(rawBuf, env.paystackWebhookSecret);
    const tamperedTsText = rawBuf
      .toString('utf8')
      .replace(String(checkout.amountMinor), String(checkout.amountMinor + 2));
    const tamperedTsRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      Buffer.from(tamperedTsText, 'utf8'),
      {
        'content-type': 'application/json',
        'paystack-signature': tsHeader,
      },
    );
    expect([400, 401, 403]).toContain(tamperedTsRes.status);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: unknown;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).not.toBe('PAID');
    expect(verifyRes.data.invoice).toBeNull();
  });

  it('[Tier 2][F16] Rejects Flutterwave webhook with missing or mismatched verif-hash header', async () => {
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'flutterwave',
    );

    const payload = {
      event: 'charge.completed',
      id: uniqueId('evt-flw-bad'),
      data: {
        tx_ref: checkout.reference,
        amount: checkout.amountMinor / 100,
        currency: checkout.currency,
        status: 'successful',
      },
    };
    const anon = createApiClient();

    const missingHashRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/flutterwave',
      JSON.stringify(payload),
      { 'content-type': 'application/json' },
    );
    expect([400, 401, 403]).toContain(missingHashRes.status);

    const badHashWh = buildFlutterwaveWebhook(payload, 'invalid_flw_verif_hash');
    const badHashRes = await anon.postRawBuffer(
      '/api/v1/payments/webhooks/flutterwave',
      badHashWh.rawBody,
      badHashWh.headers,
    );
    expect([400, 401, 403]).toContain(badHashRes.status);

    const verifyRes = await candidate.client.get<{
      status: string;
      invoice: unknown;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).not.toBe('PAID');
    expect(verifyRes.data.invoice).toBeNull();
  });

  it('[Tier 2][F16] Rejects client-side amount tampering and cross-user IDOR verification or invoice access', async () => {
    const candidateA = await registerAndAuthCandidate();
    const servicesRes = await candidateA.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    const service = services[0]!;
    const expectedAmount = Number(service['priceMinor']);

    const orderRes = await candidateA.client.post('/api/v1/career-services/orders', {
      serviceId: String(service['id']),
      targetRole: 'Data Engineer',
    });
    expect([200, 201]).toContain(orderRes.status);
    const order = unwrapObject(orderRes.data, ['order', 'data']);

    const tamperedCheckout = await candidateA.client.post<{
      reference: string;
      amountMinor: number;
      currency: string;
    }>('/api/v1/payments/checkout', {
      entityType: 'CAREER_ORDER',
      entityId: String(order['id']),
      provider: 'sandbox',
      amountMinor: 1,
      status: 'PAID',
    });
    expect([200, 201]).toContain(tamperedCheckout.status);
    expect(tamperedCheckout.data.amountMinor).toBe(expectedAmount);
    expect(tamperedCheckout.data.amountMinor).not.toBe(1);

    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-idor'),
      data: {
        reference: tamperedCheckout.data.reference,
        amount: tamperedCheckout.data.amountMinor,
        currency: tamperedCheckout.data.currency,
        status: 'success',
      },
    });
    const whRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/sandbox',
      sbx.rawBody,
      sbx.headers,
    );
    expect(whRes.status).toBe(200);

    const verifyA = await candidateA.client.get<{
      invoice: { id: string } | null;
    }>(`/api/v1/payments/verify/${tamperedCheckout.data.reference}`);
    expect(verifyA.status).toBe(200);
    expect(verifyA.data.invoice).not.toBeNull();
    const invoiceId = verifyA.data.invoice!.id;

    const candidateB = await registerAndAuthCandidate();
    const idorVerify = await candidateB.client.get(
      `/api/v1/payments/verify/${tamperedCheckout.data.reference}`,
    );
    expect([403, 404]).toContain(idorVerify.status);

    const idorInvoice = await candidateB.client.get(`/api/v1/invoices/${invoiceId}`);
    expect([403, 404]).toContain(idorInvoice.status);
  });

  it('[Tier 2][F16] Rejects payment verification for unknown reference and unknown webhook provider', async () => {
    const candidate = await registerAndAuthCandidate();
    const missingRefRes = await candidate.client.get(
      '/api/v1/payments/verify/NONEXISTENT-REF-999999',
    );
    expect(missingRefRes.status).toBe(404);

    const badProviderRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/unknown-gateway',
      JSON.stringify({ event: 'charge.success' }),
      { 'content-type': 'application/json' },
    );
    expect([400, 404]).toContain(badProviderRes.status);
  });

  it('[Tier 2][F16] Enforces finance vs developer RBAC separation: DEVELOPER_OPS (even MFA-verified) gets 403 on admin payments and refunds', async () => {
    const devOps = await loginPrivilegedRole('DEVELOPER_OPS');
    expect((await devOps.get('/api/v1/admin/payments')).status).toBe(403);
    expect(
      (
        await devOps.post('/api/v1/admin/refunds', {
          transactionId: '00000000-0000-4000-8000-000000000999',
          amountMinor: 1000,
          reason: 'Developer Ops should be denied finance refunds',
        })
      ).status,
    ).toBe(403);

    const candidate = await registerAndAuthCandidate();
    expect(
      (
        await candidate.client.post('/api/v1/admin/refunds', {
          transactionId: '00000000-0000-4000-8000-000000000999',
          amountMinor: 1000,
          reason: 'Candidate should be denied finance refunds',
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await createApiClient().post('/api/v1/admin/refunds', {
          transactionId: '00000000-0000-4000-8000-000000000999',
          amountMinor: 1000,
          reason: 'Unauthenticated refund denial test',
        })
      ).status,
    ).toBe(401);
  });

  it('[Tier 2][F16] Rejects invalid refund boundaries (unpaid transaction, zero or negative amount, over-refund, and double full refund)', async () => {
    const candidate = await registerAndAuthCandidate();
    const unpaidCheckout = await createCareerOrderAndCheckout(
      candidate.client,
      'sandbox',
    );
    const unpaidVerify = await candidate.client.get<{
      transaction: { id: string; amountMinor: number };
    }>(`/api/v1/payments/verify/${unpaidCheckout.checkout.reference}`);
    expect(unpaidVerify.status).toBe(200);

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const unpaidRefund = await finance.post('/api/v1/admin/refunds', {
      transactionId: unpaidVerify.data.transaction.id,
      amountMinor: unpaidVerify.data.transaction.amountMinor,
      reason: 'Cannot refund an unpaid initialized transaction',
    });
    expect([400, 409, 422]).toContain(unpaidRefund.status);

    const paidCheckout = await createCareerOrderAndCheckout(
      candidate.client,
      'sandbox',
    );
    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-ref-bnd'),
      data: {
        reference: paidCheckout.checkout.reference,
        amount: paidCheckout.checkout.amountMinor,
        currency: paidCheckout.checkout.currency,
        status: 'success',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/sandbox',
          sbx.rawBody,
          sbx.headers,
        )
      ).status,
    ).toBe(200);

    const paidVerify = await candidate.client.get<{
      status: string;
      transaction: { id: string; amountMinor: number };
    }>(`/api/v1/payments/verify/${paidCheckout.checkout.reference}`);
    expect(paidVerify.status).toBe(200);
    expect(paidVerify.data.status).toBe('PAID');
    const paidTxId = paidVerify.data.transaction.id;
    const paidAmount = paidVerify.data.transaction.amountMinor;

    expect(
      (
        await finance.post('/api/v1/admin/refunds', {
          transactionId: paidTxId,
          amountMinor: 0,
          reason: 'Zero amount boundary test',
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);

    expect(
      (
        await finance.post('/api/v1/admin/refunds', {
          transactionId: paidTxId,
          amountMinor: -500,
          reason: 'Negative amount boundary test',
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);

    const overRefund = await finance.post('/api/v1/admin/refunds', {
      transactionId: paidTxId,
      amountMinor: paidAmount + 1,
      reason: 'Over-refund boundary test',
    });
    expect([400, 409, 422]).toContain(overRefund.status);

    const fullRefund = await finance.post('/api/v1/admin/refunds', {
      transactionId: paidTxId,
      amountMinor: paidAmount,
      reason: 'Legitimate full refund before double-refund test',
    });
    expect([200, 201]).toContain(fullRefund.status);

    const doubleRefund = await finance.post('/api/v1/admin/refunds', {
      transactionId: paidTxId,
      amountMinor: paidAmount,
      reason: 'Second refund attempt on already refunded transaction',
    });
    expect([400, 409, 422]).toContain(doubleRefund.status);
  });

  // =========================================================================
  // F17 — Transactional Email Adapter & Templates (5 + 5)
  // =========================================================================

  it('[Tier 1][F17] Sandbox email sink captures branded welcome email on user registration (Xjobs + BVODAC Ltd)', async () => {
    const startMs = Date.now();
    const candidate = await registerAndAuthCandidate();

    const emails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 1,
    });
    expect(emails.length).toBeGreaterThanOrEqual(1);
    const welcome = emails[0]!;
    const combined = `${welcome.subject}\n${welcome.bodyText}\n${welcome.bodyHtml}`;

    expect(welcome.to.toLowerCase()).toContain(candidate.email.toLowerCase());
    expect(welcome.from.length).toBeGreaterThan(0);
    expect(combined).toContain('Xjobs');
    expect(combined).toMatch(/BVODAC\s+Ltd/i);
    expect(combined).not.toMatch(/\bTODO\b|undefined|\[object Object\]/);
  });

  it('[Tier 1][F17] Career service order creation and admin delivery update dispatch branded notification emails to sink', async () => {
    const startMs = Date.now();
    const candidate = await registerAndAuthCandidate();

    const servicesRes = await candidate.client.get('/api/v1/career-services');
    expect(servicesRes.status).toBe(200);
    const services = extractList(servicesRes.data, ['services', 'items', 'data']);
    const service = services[0]!;

    const orderRes = await candidate.client.post('/api/v1/career-services/orders', {
      serviceId: String(service['id']),
      targetRole: 'Lead Cloud Architect',
      notes: 'Email notification verification order',
    });
    expect([200, 201]).toContain(orderRes.status);
    const order = unwrapObject(orderRes.data, ['order', 'data']);
    const orderId = String(order['id']);
    const orderNumber = String(order['orderNumber'] ?? orderId);

    const preDeliveryEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 2,
    });
    const preDeliveryPaths = new Set(preDeliveryEmails.map((e) => e.filePath));
    const preDeliveryCombined = preDeliveryEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n---\n');
    expect(preDeliveryCombined).toContain('Xjobs');
    expect(
      preDeliveryCombined.includes(orderNumber) ||
        /\bcareer\b|\border\b/i.test(preDeliveryCombined),
    ).toBe(true);

    const support = await loginPrivilegedRole('SUPPORT');
    const deliverRes = await support.patch(
      `/api/v1/admin/career-orders/${orderId}`,
      {
        deliveryStatus: 'DELIVERED',
        deliveryNotes: 'Completed ATS CV review ready for download.',
      },
    );
    expect(deliverRes.status).toBe(200);

    const allEmails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: preDeliveryEmails.length + 1,
    });
    const deliveryEmails = allEmails.filter(
      (e) => !preDeliveryPaths.has(e.filePath),
    );
    expect(deliveryEmails.length).toBeGreaterThanOrEqual(1);
    const deliveryCombined = deliveryEmails
      .map((e) => `${e.subject}\n${e.bodyText}\n${e.bodyHtml}`)
      .join('\n---\n');
    expect(deliveryCombined).toContain('Xjobs');
    expect(deliveryCombined).toMatch(/deliver(ed|y)/i);
  });

  it('[Tier 1][F17] Payment settlement via webhook dispatches invoice and payment receipt email referencing INV-YYYY-XXXX', async () => {
    const startMs = Date.now();
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'paystack',
    );

    const webhook = buildPaystackWebhook(
      {
        event: 'charge.success',
        id: uniqueId('evt-mail-inv'),
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: 'success',
        },
      },
      { mode: 'legacy' },
    );
    const whRes = await createApiClient().postRawBuffer(
      '/api/v1/payments/webhooks/paystack',
      webhook.rawBody,
      webhook.headers,
    );
    expect(whRes.status).toBe(200);

    const verifyRes = await candidate.client.get<{
      invoice: { invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.invoice).not.toBeNull();
    const invoiceNumber = verifyRes.data.invoice!.invoiceNumber;

    const emails = await waitForSinkEmails(invoiceNumber, {
      sinceMs: startMs,
      minCount: 1,
    });
    const receipt = emails[0]!;
    const combined = `${receipt.subject}\n${receipt.bodyText}\n${receipt.bodyHtml}`;
    expect(receipt.to.toLowerCase()).toContain(candidate.email.toLowerCase());
    expect(combined).toContain(invoiceNumber);
    expect(combined).toContain('Xjobs');
  });

  it('[Tier 1][F17] Public contact enquiry submission dispatches branded notification email in sandbox sink', async () => {
    const startMs = Date.now();
    const enquirerEmail = uniqueEmail('contact-sink');
    const uniqueSubject = `Enterprise Bulk Hiring Inquiry ${uniqueId('subj')}`;

    const res = await createApiClient().post('/api/v1/enquiries/contact', {
      fullName: 'Tunde Bakare',
      email: enquirerEmail,
      phone: uniquePhone(),
      company: 'Ikeja Manufacturing Group',
      subject: uniqueSubject,
      message: 'Requesting Xjobs enterprise onboarding details for 50 engineering roles.',
    });
    expect([200, 201]).toContain(res.status);

    const emails = await waitForSinkEmails(enquirerEmail, {
      sinceMs: startMs,
      minCount: 1,
    });
    const captured = emails[0]!;
    const combined = `${captured.subject}\n${captured.bodyText}\n${captured.bodyHtml}`;
    expect(combined).toContain('Xjobs');
  });

  it('[Tier 1][F17] Transactional email package and template configuration uses centralized BRAND_CONFIG and sandbox mode without hardcoded live secrets', () => {
    const emailPkgDir = findPackageDir(env.workspaceRoot, '@xjobs/email', 'packages/email');
    expect(emailPkgDir).not.toBeNull();

    const pkgJson = readTextSafe(path.join(emailPkgDir!, 'package.json')) ?? '';
    expect(pkgJson).toContain('@xjobs/config');

    const files = walkWorkspaceFiles(emailPkgDir!, {
      extensions: ['.ts', '.tsx', '.js', '.mjs'],
    });
    expect(files.length).toBeGreaterThan(0);

    const combined = files.map((f) => readTextSafe(f) ?? '').join('\n');
    expect(combined).toMatch(/@xjobs\/config/);
    expect(combined).toMatch(/BRAND_CONFIG|productName/);
    expect(combined).not.toMatch(/sk_live_[0-9a-zA-Z]{8,}/);
    expect(combined).not.toMatch(/FLWSECK-[0-9a-zA-Z]{8,}/);

    const envExample = readTextSafe(resolveWorkspacePath('.env.example')) ?? '';
    expect(envExample).toMatch(/EMAIL_PROVIDER=sandbox/);
  });

  // =========================================================================
  // F17 Tier 2 — Header Injection, Malformed Addresses, XSS, Brand & Secrets
  // =========================================================================

  it('[Tier 2][F17] Neutralizes CRLF email header injection attempts in registration and contact enquiry fields', async () => {
    const startMs = Date.now();
    const attackerEmail = 'attacker@evil.test';
    const enquiryEmail = uniqueEmail('crlf-test');

    const enqRes = await createApiClient().post('/api/v1/enquiries/contact', {
      fullName: `Adaeze\r\nBcc: ${attackerEmail}`,
      email: enquiryEmail,
      phone: uniquePhone(),
      subject: `Normal Subject\r\nCc: ${attackerEmail}\r\nSubject: Hijacked`,
      message: 'Testing CRLF header injection neutralization on Xjobs.',
    });
    expect([200, 201, 400, 422]).toContain(enqRes.status);

    if (enqRes.status === 200 || enqRes.status === 201) {
      const emails = await waitForSinkEmails(enquiryEmail, {
        sinceMs: startMs,
        minCount: 1,
      });
      for (const email of emails) {
        expect(email.subject).not.toMatch(/[\r\n]/);
        expect(email.to).not.toMatch(/[\r\n]/);
        expect(email.from).not.toMatch(/[\r\n]/);
        expect(email.to.toLowerCase()).not.toContain(attackerEmail);
        expect((email.headers['bcc'] ?? '').toLowerCase()).not.toContain(
          attackerEmail,
        );
        expect((email.headers['cc'] ?? '').toLowerCase()).not.toContain(
          attackerEmail,
        );
      }
    }
  });

  it('[Tier 2][F17] Rejects malformed recipient email addresses without writing email sink artifacts', async () => {
    const startMs = Date.now();
    const invalidEmails = [
      'plainaddress',
      'user@@xjobs.ng',
      'user@',
      'bad email@xjobs.ng',
    ];
    const anon = createApiClient();

    for (const badEmail of invalidEmails) {
      const regRes = await anon.post('/api/v1/auth/register', {
        ...buildCandidateRegistration(),
        email: badEmail,
      });
      expect([400, 422]).toContain(regRes.status);

      const enqRes = await anon.post('/api/v1/enquiries/contact', {
        fullName: 'Malformed Email Probe',
        email: badEmail,
        subject: 'Invalid Email Rejection Probe',
        message: 'Testing invalid email format rejection before email dispatch.',
      });
      expect([400, 422]).toContain(enqRes.status);
    }

    if (fs.existsSync(env.emailSinkDir)) {
      const files = walkWorkspaceFiles(env.emailSinkDir, {
        extensions: ['.json', '.eml', '.txt'],
      });
      for (const file of files) {
        if (fs.statSync(file).mtimeMs < startMs - 500) continue;
        const content = readTextSafe(file) ?? '';
        for (const badEmail of invalidEmails) {
          expect(content).not.toContain(badEmail);
        }
      }
    }
  });

  it('[Tier 2][F17] Escapes HTML and XSS payloads in rendered transactional HTML email templates', async () => {
    const startMs = Date.now();
    const xssPayload = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
    const email = uniqueEmail('xss-mail');

    const regRes = await createApiClient().post(
      '/api/v1/auth/register',
      buildCandidateRegistration({
        email,
        fullName: `Adaeze ${xssPayload}`,
      }),
    );
    expect([200, 201, 400, 422]).toContain(regRes.status);

    if (regRes.status === 200 || regRes.status === 201) {
      const emails = await waitForSinkEmails(email, {
        sinceMs: startMs,
        minCount: 1,
      });
      const welcome = emails[0]!;
      expect(welcome.bodyHtml.length).toBeGreaterThan(0);
      expect(welcome.bodyHtml).not.toMatch(/<script\b/i);
      expect(welcome.bodyHtml).not.toMatch(/<[^>]*\bon[a-z]+\s*=/i);
      expect(welcome.bodyHtml).not.toMatch(
        /<img\b[^>]*\bsrc\s*=\s*(?:['"]x['"]|x(?=\s|>))/i,
      );
    }
  });

  it('[Tier 2][F17] Rendered HTML transactional emails obey BVODAC brand palette with zero green or teal tokens', async () => {
    const startMs = Date.now();
    const candidate = await registerAndAuthCandidate();
    const { checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'sandbox',
    );
    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-brand-mail'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/sandbox',
          sbx.rawBody,
          sbx.headers,
        )
      ).status,
    ).toBe(200);

    const emails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 2,
    });
    for (const email of emails) {
      expect(email.bodyHtml.length).toBeGreaterThan(0);
      const violations = scanTextForBrandViolations(
        email.bodyHtml,
        path.basename(email.filePath),
      );
      expect(violations).toEqual([]);
    }
  });

  it('[Tier 2][F17] Dispatched transactional emails never leak internal secrets (scrypt hashes, webhook secrets, or user passwords)', async () => {
    const startMs = Date.now();
    const candidate = await registerAndAuthCandidate();
    const emails = await waitForSinkEmails(candidate.email, {
      sinceMs: startMs,
      minCount: 1,
    });

    for (const email of emails) {
      expect(email.rawText).not.toContain('scrypt$');
      expect(email.rawText).not.toContain(candidate.password);
      expect(email.rawText).not.toContain(env.paystackWebhookSecret);
      expect(email.rawText).not.toContain(env.flwVerifHash);
      expect(email.rawText).not.toContain(env.sandboxWebhookSecret);
      expect(email.rawText).not.toMatch(/sk_live_|FLWSECK-/);
    }
  });

  // =========================================================================
  // F18 — NDPA 2023 Compliance Workflows (5 + 5)
  // =========================================================================

  it('[Tier 1][F18] Public NDPA privacy notice returns versioned controller metadata, lawful bases, retention schedule, and subject rights', async () => {
    const res = await createApiClient().get<{
      version: string;
      effectiveDate: string;
      controller: string;
      privacyEmail: string;
      summary: string;
      lawfulBases: string[];
      retentionSchedule: Array<{ category: string; period: string; basis: string }>;
      subjectRights: string[];
    }>('/api/v1/ndpa/privacy-notice');

    expect(res.status).toBe(200);
    expect(typeof res.data.version).toBe('string');
    expect(res.data.version.length).toBeGreaterThan(0);
    expect(typeof res.data.effectiveDate).toBe('string');
    expect(res.data.controller).toMatch(/BVODAC\s+Ltd/i);
    expect(res.data.privacyEmail).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    expect(res.data.lawfulBases.length).toBeGreaterThanOrEqual(1);
    expect(res.data.retentionSchedule.length).toBeGreaterThanOrEqual(1);
    for (const entry of res.data.retentionSchedule) {
      expect(entry.category.length).toBeGreaterThan(0);
      expect(entry.period.length).toBeGreaterThan(0);
      expect(entry.basis.length).toBeGreaterThan(0);
    }
    expect(res.data.subjectRights.length).toBeGreaterThanOrEqual(3);
    expect(res.data.subjectRights.join(' ')).toMatch(/erasure|delet/i);
  });

  it('[Tier 1][F18] Registration captures unbundled explicit NDPA consents and GET /api/v1/ndpa/consents returns audit timestamps', async () => {
    const candidate = await registerAndAuthCandidate({
      consents: {
        privacyNotice: true,
        talentNetwork: false,
        jobAlerts: true,
      },
    });

    const noticeRes = await createApiClient().get<{ version: string }>(
      '/api/v1/ndpa/privacy-notice',
    );
    expect(noticeRes.status).toBe(200);

    const consentsRes = await candidate.client.get<{
      consents: Array<{
        id: string;
        consentType: string;
        version: string;
        granted: boolean;
        grantedAt: string;
        withdrawnAt: string | null;
      }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsRes.status).toBe(200);
    expect(Array.isArray(consentsRes.data.consents)).toBe(true);

    const byType = new Map(
      consentsRes.data.consents.map((c) => [c.consentType, c]),
    );
    const privacy = byType.get('PRIVACY_NOTICE');
    expect(privacy).toBeDefined();
    expect(privacy!.granted).toBe(true);
    expect(privacy!.version).toBe(noticeRes.data.version);
    expect(Number.isNaN(Date.parse(privacy!.grantedAt))).toBe(false);
    expect(privacy!.withdrawnAt).toBeNull();

    const talent = byType.get('TALENT_NETWORK');
    expect(talent).toBeDefined();
    expect(talent!.granted).toBe(false);

    const alerts = byType.get('JOB_ALERTS');
    expect(alerts).toBeDefined();
    expect(alerts!.granted).toBe(true);
  });

  it('[Tier 1][F18] Withdrawing TALENT_NETWORK consent records withdrawnAt timestamp and hides profile from public Talent Network directory', async () => {
    const uniqueHeadline = `NDPA Talent Engineer ${uniqueId('tal')}`;
    const candidate = await registerAndAuthCandidate({
      consents: {
        privacyNotice: true,
        talentNetwork: true,
        jobAlerts: false,
      },
    });

    const upsertRes = await candidate.client.put('/api/v1/talent-network/profile', {
      headline: uniqueHeadline,
      bio: 'Building NDPA-compliant systems for Nigerian enterprises.',
      skills: ['TypeScript', 'PostgreSQL'],
      industry: 'Technology & Software',
      location: 'Lagos',
      experienceLevel: 'MID',
      availability: 'OPEN',
      isVisible: true,
    });
    expect([200, 201]).toContain(upsertRes.status);

    const directoryBefore = await createApiClient().get('/api/v1/talent-network', {
      query: { q: uniqueHeadline },
    });
    expect(directoryBefore.status).toBe(200);
    const beforeList = extractList(directoryBefore.data, [
      'profiles',
      'items',
      'data',
    ]);
    expect(beforeList.some((p) => p['userId'] === candidate.userId)).toBe(true);

    const withdrawRes = await candidate.client.put('/api/v1/ndpa/consents', {
      talentNetwork: false,
    });
    expect(withdrawRes.status).toBe(200);

    const consentsAfter = await candidate.client.get<{
      consents: Array<{
        consentType: string;
        granted: boolean;
        withdrawnAt: string | null;
      }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsAfter.status).toBe(200);
    const talentConsent = consentsAfter.data.consents.find(
      (c) => c.consentType === 'TALENT_NETWORK',
    );
    expect(talentConsent).toBeDefined();
    expect(talentConsent!.granted).toBe(false);
    expect(talentConsent!.withdrawnAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(talentConsent!.withdrawnAt!))).toBe(false);

    const directoryAfter = await createApiClient().get('/api/v1/talent-network', {
      query: { q: uniqueHeadline },
    });
    expect(directoryAfter.status).toBe(200);
    const afterList = extractList(directoryAfter.data, [
      'profiles',
      'items',
      'data',
    ]);
    expect(afterList.some((p) => p['userId'] === candidate.userId)).toBe(false);
  });

  it('[Tier 1][F18] Self-service account deletion erases candidate PII, CVs, and alerts while revoking active session tokens', async () => {
    const candidate = await registerAndAuthCandidate();

    const profileRes = await candidate.client.put('/api/v1/candidate/profile', {
      headline: 'NDPA Erasure Verification Candidate',
      summary: 'Candidate profile created prior to self-service NDPA deletion.',
      location: 'Lagos',
      skills: ['TypeScript', 'Node.js'],
      yearsExperience: 4,
      currentRole: 'Backend Engineer',
      preferredIndustries: ['Technology & Software'],
      expectedSalaryMin: 600_000,
      expectedSalaryCurrency: 'NGN',
    });
    expect(profileRes.status).toBe(200);

    const cvRes = await candidate.client.postMultipart(
      '/api/v1/candidate/cv',
      'file',
      {
        buffer: createValidPdfBuffer('NDPA Erasure Candidate CV'),
        filename: 'ndpa-erasure-cv.pdf',
        contentType: 'application/pdf',
      },
    );
    expect([200, 201]).toContain(cvRes.status);
    const cvObj = unwrapObject(cvRes.data, ['cv', 'file', 'data']);
    const cvId = String(cvObj['id']);
    expect(cvId.length).toBeGreaterThan(0);

    const alertRes = await candidate.client.post('/api/v1/candidate/alerts', {
      name: 'Lagos Backend Roles',
      keywords: 'TypeScript',
      location: 'Lagos',
      frequency: 'DAILY',
    });
    expect([200, 201]).toContain(alertRes.status);

    const delRes = await candidate.client.post<{
      deleted: boolean;
      deletionReceiptId: string;
      erasedAt: string;
      anonymizedInvoicesCount: number;
    }>('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
      reason: 'NDPA Section 34 right to erasure',
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data.deleted).toBe(true);
    expect(typeof delRes.data.deletionReceiptId).toBe('string');
    expect(delRes.data.deletionReceiptId.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(delRes.data.erasedAt))).toBe(false);
    expect(delRes.data.anonymizedInvoicesCount).toBe(0);

    const meAfter = await candidate.client.get('/api/v1/auth/me');
    expect(meAfter.status).toBe(401);

    const loginAfter = await createApiClient().post('/api/v1/auth/login', {
      email: candidate.email,
      password: candidate.password,
    });
    expect(loginAfter.status).toBe(401);

    const cvAfter = await candidate.client.get(`/api/v1/candidate/cv/${cvId}`);
    expect([401, 404]).toContain(cvAfter.status);
  });

  it('[Tier 1][F18] Account deletion retains statutory tax and payment invoices with PII anonymized', async () => {
    const candidate = await registerAndAuthCandidate();
    const { service, checkout } = await createCareerOrderAndCheckout(
      candidate.client,
      'sandbox',
    );
    const sbx = buildSandboxWebhook({
      event: 'charge.success',
      id: uniqueId('evt-ndpa-inv'),
      data: {
        reference: checkout.reference,
        amount: checkout.amountMinor,
        currency: checkout.currency,
        status: 'success',
      },
    });
    expect(
      (
        await createApiClient().postRawBuffer(
          '/api/v1/payments/webhooks/sandbox',
          sbx.rawBody,
          sbx.headers,
        )
      ).status,
    ).toBe(200);

    const verifyRes = await candidate.client.get<{
      status: string;
      transaction: { id: string };
      invoice: { id: string; invoiceNumber: string } | null;
    }>(`/api/v1/payments/verify/${checkout.reference}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.status).toBe('PAID');
    expect(verifyRes.data.invoice).not.toBeNull();
    const invoiceId = verifyRes.data.invoice!.id;
    const invoiceNumber = verifyRes.data.invoice!.invoiceNumber;

    const delRes = await candidate.client.post<{
      deleted: boolean;
      anonymizedInvoicesCount: number;
    }>('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
      reason: 'NDPA deletion with statutory invoice retention check',
    });
    expect(delRes.status).toBe(200);
    expect(delRes.data.deleted).toBe(true);
    expect(delRes.data.anonymizedInvoicesCount).toBeGreaterThanOrEqual(1);

    const finance = await loginPrivilegedRole('FINANCE_ADMIN');
    const paymentsRes = await finance.get<{
      transactions: Array<{
        id: string;
        reference: string;
        amountMinor: number;
        status: string;
      }>;
    }>('/api/v1/admin/payments');
    expect(paymentsRes.status).toBe(200);
    const retainedTx = paymentsRes.data.transactions.find(
      (t) => t.id === verifyRes.data.transaction.id,
    );
    expect(retainedTx).toBeDefined();
    expect(retainedTx!.amountMinor).toBe(service.priceMinor);

    const invDetailRes = await finance.get<{
      invoice?: {
        invoiceNumber: string;
        isAnonymized: boolean;
        anonymizedAt: string | null;
        customerEmail: string;
        customerName: string;
      };
      invoiceNumber?: string;
      isAnonymized?: boolean;
      anonymizedAt?: string | null;
      customerEmail?: string;
      customerName?: string;
    }>(`/api/v1/invoices/${invoiceId}`);
    expect(invDetailRes.status).toBe(200);
    const inv = invDetailRes.data.invoice ?? invDetailRes.data;
    expect(inv.invoiceNumber).toBe(invoiceNumber);
    expect(inv.isAnonymized).toBe(true);
    expect(inv.anonymizedAt).not.toBeNull();
    expect(typeof inv.anonymizedAt).toBe('string');
    expect(Number.isNaN(Date.parse(inv.anonymizedAt!))).toBe(false);
    expect(typeof inv.customerEmail).toBe('string');
    expect(inv.customerEmail).not.toBe(candidate.email);
    expect(typeof inv.customerName).toBe('string');
    expect(inv.customerName).not.toContain(candidate.fullName);
  });

  // =========================================================================
  // F18 Tier 2 — Consent Gates, Unbundled Opt-In & Erasure Safeguards (5)
  // =========================================================================

  it('[Tier 2][F18] Rejects registration when privacyNotice consent is false or omitted, and never pre-opts into optional consents', async () => {
    const anon = createApiClient();

    const falseNoticeRes = await anon.post(
      '/api/v1/auth/register',
      buildCandidateRegistration({
        consents: { privacyNotice: false, talentNetwork: false, jobAlerts: false },
      }),
    );
    expect([400, 422]).toContain(falseNoticeRes.status);

    const baseReg = buildCandidateRegistration();
    const { consents: _omitted, ...withoutConsents } = baseReg;
    const omittedNoticeRes = await anon.post('/api/v1/auth/register', withoutConsents);
    expect([400, 422]).toContain(omittedNoticeRes.status);

    const minimalCand = await registerAndAuthCandidate({
      consents: { privacyNotice: true },
    });
    const consentsRes = await minimalCand.client.get<{
      consents: Array<{ consentType: string; granted: boolean }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsRes.status).toBe(200);
    expect(
      consentsRes.data.consents.some(
        (c) => c.consentType === 'PRIVACY_NOTICE' && c.granted,
      ),
    ).toBe(true);

    for (const optionalType of ['TALENT_NETWORK', 'JOB_ALERTS', 'MARKETING']) {
      const record = consentsRes.data.consents.find(
        (c) => c.consentType === optionalType,
      );
      if (record) {
        expect(record.granted).toBe(false);
      }
    }
  });

  it('[Tier 2][F18] Rejects or prevents public Talent Network visibility when TALENT_NETWORK consent is not granted', async () => {
    const headline = `Hidden Consent Guard ${uniqueId('no-tal')}`;
    const candidate = await registerAndAuthCandidate({
      consents: {
        privacyNotice: true,
        talentNetwork: false,
        jobAlerts: false,
      },
    });

    const upsertRes = await candidate.client.put('/api/v1/talent-network/profile', {
      headline,
      bio: 'Should not appear in public directory without consent.',
      skills: ['TypeScript'],
      industry: 'Technology & Software',
      location: 'Lagos',
      experienceLevel: 'MID',
      availability: 'OPEN',
      isVisible: true,
    });
    expect([200, 201, 400, 403, 422]).toContain(upsertRes.status);

    const publicDir = await createApiClient().get('/api/v1/talent-network', {
      query: { q: headline },
    });
    expect(publicDir.status).toBe(200);
    const profiles = extractList(publicDir.data, ['profiles', 'items', 'data']);
    expect(profiles.some((p) => p['userId'] === candidate.userId)).toBe(false);
  });

  it('[Tier 2][F18] Rejects account deletion on wrong password or missing confirmErasure=true without erasing account', async () => {
    const candidate = await registerAndAuthCandidate();

    const wrongPwdRes = await candidate.client.post('/api/v1/account/delete', {
      password: 'WrongPassword!999',
      confirmErasure: true,
    });
    expect([401, 403]).toContain(wrongPwdRes.status);

    const unconfirmedRes = await candidate.client.post('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: false,
    });
    expect([400, 422]).toContain(unconfirmedRes.status);

    const unauthRes = await createApiClient().post('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
    });
    expect(unauthRes.status).toBe(401);

    const stillActive = await candidate.client.get('/api/v1/auth/me');
    expect(stillActive.status).toBe(200);
  });

  it('[Tier 2][F18] Prevents withdrawing mandatory PRIVACY_NOTICE via PUT /api/v1/ndpa/consents and rejects unauthenticated consent access', async () => {
    const anon = createApiClient();
    expect((await anon.get('/api/v1/ndpa/consents')).status).toBe(401);
    expect(
      (await anon.put('/api/v1/ndpa/consents', { jobAlerts: false })).status,
    ).toBe(401);

    const candidate = await registerAndAuthCandidate();
    const attemptWithdraw = await candidate.client.put('/api/v1/ndpa/consents', {
      privacyNotice: false,
      jobAlerts: false,
    });
    expect([200, 400, 422]).toContain(attemptWithdraw.status);

    const consentsAfter = await candidate.client.get<{
      consents: Array<{ consentType: string; granted: boolean }>;
    }>('/api/v1/ndpa/consents');
    expect(consentsAfter.status).toBe(200);
    const privacy = consentsAfter.data.consents.find(
      (c) => c.consentType === 'PRIVACY_NOTICE',
    );
    expect(privacy).toBeDefined();
    expect(privacy!.granted).toBe(true);
  });

  it('[Tier 2][F18] Allows re-registration of previously deleted email only as a clean new user with zero inherited old CVs, alerts, or invoices', async () => {
    const candidate = await registerAndAuthCandidate({
      consents: {
        privacyNotice: true,
        talentNetwork: false,
        jobAlerts: true,
      },
    });

    const alertRes = await candidate.client.post('/api/v1/candidate/alerts', {
      name: 'Pre-Erasure Alert',
      keywords: 'FinTech',
      location: 'Lagos',
      frequency: 'DAILY',
    });
    expect([200, 201]).toContain(alertRes.status);

    const delRes = await candidate.client.post('/api/v1/account/delete', {
      password: candidate.password,
      confirmErasure: true,
    });
    expect(delRes.status).toBe(200);

    const reRegClient = createApiClient();
    const reRegPayload = buildCandidateRegistration({
      email: candidate.email,
    });
    const reRegRes = await reRegClient.post<{
      accessToken?: string;
      user?: { id: string };
    }>('/api/v1/auth/register', reRegPayload);
    expect([200, 201, 409]).toContain(reRegRes.status);

    if (reRegRes.status === 200 || reRegRes.status === 201) {
      expect(reRegRes.data.user?.id).toBeTruthy();
      expect(reRegRes.data.user!.id).not.toBe(candidate.userId);
      reRegClient.setToken(reRegRes.data.accessToken!);

      const alertsAfter = await reRegClient.get('/api/v1/candidate/alerts');
      expect(alertsAfter.status).toBe(200);
      expect(
        extractList(alertsAfter.data, ['alerts', 'items', 'data']),
      ).toHaveLength(0);

      const invoicesAfter = await reRegClient.get('/api/v1/invoices');
      expect(invoicesAfter.status).toBe(200);
      expect(
        extractList(invoicesAfter.data, ['invoices', 'items', 'data']),
      ).toHaveLength(0);
    } else {
      const oldLogin = await createApiClient().post('/api/v1/auth/login', {
        email: candidate.email,
        password: candidate.password,
      });
      expect(oldLogin.status).toBe(401);
    }
  });
});
