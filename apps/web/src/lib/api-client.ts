import type { ApiError } from "@xjobs/contracts";
import { getClientApiUrl, getServerApiUrl } from "./env";

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly error: string;
  readonly details?: unknown;

  constructor(statusCode: number, error: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.error = error;
    this.details = details;
  }
}

const EXEMPT_GLOBAL_401_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/mfa/verify",
  "/api/v1/account/delete",
]);

let globalUnauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  globalUnauthorizedHandler = handler;
}

function shouldTriggerGlobalUnauthorized(
  normalizedPath: string,
  skipUnauthorizedHandler?: boolean,
): boolean {
  if (skipUnauthorizedHandler) return false;
  const pathWithoutQuery = normalizedPath.split("?")[0] ?? normalizedPath;
  return !EXEMPT_GLOBAL_401_PATHS.has(pathWithoutQuery);
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string | null;
  baseUrl?: string;
  headers?: Record<string, string>;
  cache?: RequestCache;
  timeoutMs?: number;
  onUnauthorized?: () => void;
  skipUnauthorizedHandler?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const baseUrl = (options.baseUrl ?? getClientApiUrl()).replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const headers = new Headers(options.headers);
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  let fetchBody: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      fetchBody = options.body;
    } else {
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      fetchBody = JSON.stringify(options.body);
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  if (typeof options.timeoutMs === "number" && options.timeoutMs > 0) {
    controller = new AbortController();
    timeoutId = setTimeout(() => controller?.abort(), options.timeoutMs);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: fetchBody,
      cache: options.cache,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }

  if (response.status === 401) {
    options.onUnauthorized?.();
    if (shouldTriggerGlobalUnauthorized(normalizedPath, options.skipUnauthorizedHandler)) {
      globalUnauthorizedHandler?.();
    }
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errPayload = (parsed && typeof parsed === "object" ? parsed : {}) as Partial<ApiError>;
    throw new ApiClientError(
      errPayload.statusCode ?? response.status,
      errPayload.error ?? "REQUEST_FAILED",
      errPayload.message ?? `Request failed with status ${response.status}`,
      errPayload.details,
    );
  }

  return parsed as T;
}

export async function serverFetchJson<T>(path: string, timeoutMs = 4500): Promise<T | null> {
  try {
    return await apiRequest<T>(path, {
      baseUrl: getServerApiUrl(),
      cache: "no-store",
      timeoutMs,
    });
  } catch {
    return null;
  }
}

export async function downloadProtectedFile(
  path: string,
  token: string,
  fallbackFilename = "candidate-cv.pdf",
): Promise<{ blob: Blob; filename: string }> {
  const baseUrl = getClientApiUrl().replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${baseUrl}${normalizedPath}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 401 && shouldTriggerGlobalUnauthorized(normalizedPath)) {
    globalUnauthorizedHandler?.();
  }

  if (!response.ok) {
    const text = await response.text();
    let parsed: Partial<ApiError> = {};
    try {
      parsed = JSON.parse(text) as Partial<ApiError>;
    } catch {
      // ignore non-json
    }
    throw new ApiClientError(
      parsed.statusCode ?? response.status,
      parsed.error ?? "DOWNLOAD_FAILED",
      parsed.message ?? `Could not download file (${response.status})`,
    );
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackFilename;
  const blob = await response.blob();
  return { blob, filename };
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
