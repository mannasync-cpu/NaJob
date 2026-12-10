import crypto from 'node:crypto';
import { env } from '../config/env';

let monotonicCounter = 0;

export function uniqueId(prefix = 'id'): string {
  monotonicCounter += 1;
  const seq = monotonicCounter.toString(36).padStart(4, '0');
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'id';
  return `${safePrefix}-${seq}-${rand}`;
}

export function uniqueEmail(prefix = 'user'): string {
  return `${uniqueId(prefix)}@xjobs-e2e.test`;
}

export function uniquePhone(): string {
  monotonicCounter += 1;
  const timeTail = (Date.now() % 100_000).toString().padStart(5, '0');
  const seqTail = (monotonicCounter % 1_000).toString().padStart(3, '0');
  return `+23480${timeTail}${seqTail}`;
}

export interface ApiResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
  rawText: string;
  cookies: Record<string, string>;
}

export interface MultipartFileInput {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export class ApiClient {
  private readonly baseUrl: string;
  private bearerToken: string | null = null;
  private readonly cookieJar = new Map<string, string>();

  constructor(baseUrl: string = env.apiUrl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setToken(token: string | null): void {
    this.bearerToken = token;
  }

  getToken(): string | null {
    return this.bearerToken;
  }

  getCookies(): Record<string, string> {
    return Object.fromEntries(this.cookieJar.entries());
  }

  clearAuth(): void {
    this.bearerToken = null;
    this.cookieJar.clear();
  }

  private buildUrl(
    pathname: string,
    query?: Record<string, string | number | boolean | undefined | null>,
  ): string {
    const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private buildHeaders(extra?: Record<string, string>): Headers {
    const headers = new Headers();
    if (this.bearerToken) {
      headers.set('authorization', `Bearer ${this.bearerToken}`);
    }
    if (this.cookieJar.size > 0) {
      const cookieHeader = Array.from(this.cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      headers.set('cookie', cookieHeader);
    }
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        headers.set(k, v);
      }
    }
    return headers;
  }

  private ingestCookies(headers: Headers): void {
    const rawSetCookies =
      typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    for (const line of rawSetCookies) {
      const firstSegment = line.split(';')[0]?.trim();
      if (!firstSegment) continue;
      const eqIdx = firstSegment.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstSegment.slice(0, eqIdx).trim();
      const val = firstSegment.slice(eqIdx + 1).trim();
      if (val === '' || /;\s*Max-Age=0\b/i.test(line)) {
        this.cookieJar.delete(name);
      } else {
        this.cookieJar.set(name, val);
      }
    }
  }

  private async execute<T = unknown>(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<ApiResponse<T>> {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });

    this.ingestCookies(response.headers);
    const rawText = await response.text();

    let parsed: unknown = null;
    if (rawText.length > 0) {
      const contentType = response.headers.get('content-type') || '';
      const trimmed = rawText.trimStart();
      if (
        contentType.includes('application/json') ||
        contentType.includes('+json') ||
        trimmed.startsWith('{') ||
        trimmed.startsWith('[')
      ) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = rawText;
        }
      } else {
        parsed = rawText;
      }
    }

    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      data: parsed as T,
      rawText,
      cookies: this.getCookies(),
    };
  }

  async request<T = unknown>(
    method: string,
    pathname: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const url = this.buildUrl(pathname, options.query);
    const headers = this.buildHeaders(options.headers);
    const timeoutMs = options.timeoutMs ?? env.requestTimeoutMs;

    let bodyPayload: string | undefined;
    if (options.body !== undefined) {
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      bodyPayload =
        typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
    }

    return this.execute<T>(
      url,
      {
        method,
        headers,
        body: bodyPayload,
      },
      timeoutMs,
    );
  }

  get<T = unknown>(pathname: string, options: Omit<RequestOptions, 'body'> = {}): Promise<ApiResponse<T>> {
    return this.request<T>('GET', pathname, options);
  }

  post<T = unknown>(
    pathname: string,
    body?: unknown,
    options: Omit<RequestOptions, 'body'> = {},
  ): Promise<ApiResponse<T>> {
    return this.request<T>('POST', pathname, { ...options, body });
  }

  put<T = unknown>(
    pathname: string,
    body?: unknown,
    options: Omit<RequestOptions, 'body'> = {},
  ): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', pathname, { ...options, body });
  }

  patch<T = unknown>(
    pathname: string,
    body?: unknown,
    options: Omit<RequestOptions, 'body'> = {},
  ): Promise<ApiResponse<T>> {
    return this.request<T>('PATCH', pathname, { ...options, body });
  }

  delete<T = unknown>(
    pathname: string,
    options: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', pathname, options);
  }

  async postMultipart<T = unknown>(
    pathname: string,
    fieldName: string,
    file: MultipartFileInput,
    extraFields?: Record<string, string>,
    extraHeaders?: Record<string, string>,
    timeoutMs: number = env.requestTimeoutMs,
  ): Promise<ApiResponse<T>> {
    const url = this.buildUrl(pathname);
    const headers = this.buildHeaders(extraHeaders);
    // Let fetch/Undici compute multipart boundary automatically
    headers.delete('content-type');

    const form = new FormData();
    const blobBytes = Uint8Array.from(file.buffer);
    const blob = new Blob([blobBytes], { type: file.contentType });
    form.append(fieldName, blob, file.filename);

    if (extraFields) {
      for (const [key, value] of Object.entries(extraFields)) {
        form.append(key, value);
      }
    }

    return this.execute<T>(
      url,
      {
        method: 'POST',
        headers,
        body: form,
      },
      timeoutMs,
    );
  }

  async postRawBuffer<T = unknown>(
    pathname: string,
    rawBody: Buffer | string,
    extraHeaders?: Record<string, string>,
    timeoutMs: number = env.requestTimeoutMs,
  ): Promise<ApiResponse<T>> {
    const url = this.buildUrl(pathname);
    const headers = this.buildHeaders(extraHeaders);
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    const body =
      typeof rawBody === 'string' ? rawBody : Uint8Array.from(rawBody);

    return this.execute<T>(
      url,
      {
        method: 'POST',
        headers,
        body,
      },
      timeoutMs,
    );
  }

  async waitForHealthy(
    timeoutMs: number = env.requestTimeoutMs,
    healthPath = '/health',
  ): Promise<ApiResponse<unknown>> {
    const deadline = Date.now() + timeoutMs;
    let lastError = 'No attempt made';

    while (Date.now() < deadline) {
      try {
        const remaining = Math.max(500, deadline - Date.now());
        const res = await this.get(healthPath, {
          timeoutMs: Math.min(2_500, remaining),
        });
        if (res.ok) {
          return res;
        }
        lastError = `HTTP ${res.status}: ${res.rawText.slice(0, 200)}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    throw new Error(
      `Service at ${this.baseUrl}${healthPath} did not become healthy within ${timeoutMs}ms (${lastError})`,
    );
  }
}

export function createApiClient(baseUrl: string = env.apiUrl): ApiClient {
  return new ApiClient(baseUrl);
}
