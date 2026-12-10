import { promisify } from "node:util";
import { brotliCompress, constants as zlibConstants, gzip } from "node:zlib";
import type { FastifyInstance, FastifyRequest } from "fastify";

const brotliCompressAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const MIN_COMPRESS_BYTES = 1024;
const requestStartTimes = new WeakMap<FastifyRequest, number>();

const PUBLIC_STATIC_DOCS_PATHS = new Set(["/docs", "/api/v1/openapi.json"]);

const PUBLIC_READ_PREFIXES = [
  "/api/v1/jobs",
  "/api/v1/career-services",
  "/api/v1/content/public",
  "/api/v1/academy/programs",
  "/api/v1/hr-solutions/packages",
  "/api/v1/partnerships/tiers",
];

function isPublicReadPath(pathname: string): boolean {
  if (pathname === "/api/v1/career-services" || pathname.startsWith("/api/v1/career-services?")) {
    return true;
  }
  if (pathname.startsWith("/api/v1/career-services/orders")) {
    return false;
  }
  return PUBLIC_READ_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isCompressibleContentType(contentType: string | number | string[] | undefined): boolean {
  if (!contentType) return false;
  const raw = Array.isArray(contentType) ? contentType.join(";") : String(contentType);
  const normalized = raw.toLowerCase();
  return (
    normalized.includes("application/json") ||
    normalized.includes("text/") ||
    normalized.includes("application/javascript") ||
    normalized.includes("image/svg+xml") ||
    normalized.includes("application/xml")
  );
}

function appendVary(existing: string | number | string[] | undefined, value: string): string {
  if (!existing) return value;
  const list = (Array.isArray(existing) ? existing.join(",") : String(existing))
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (!list.some((v) => v.toLowerCase() === value.toLowerCase())) {
    list.push(value);
  }
  return list.join(", ");
}

export function registerPerformancePlugins(app: FastifyInstance): void {
  app.addHook("onRequest", async (req) => {
    requestStartTimes.set(req, performance.now());
  });

  app.addHook("onSend", async (req, reply, payload) => {
    const start = requestStartTimes.get(req);
    if (start !== undefined && !reply.hasHeader("server-timing")) {
      const durationMs = Math.max(0, performance.now() - start);
      reply.header("Server-Timing", `app;dur=${durationMs.toFixed(1)}`);
    }

    const pathname = (req.url.split("?")[0] ?? req.url) || "/";

    if (!reply.hasHeader("cache-control")) {
      if (
        req.method === "GET" &&
        !req.headers.authorization &&
        reply.statusCode >= 200 &&
        reply.statusCode < 400
      ) {
        if (PUBLIC_STATIC_DOCS_PATHS.has(pathname)) {
          reply.header("Cache-Control", "public, max-age=300");
        } else if (isPublicReadPath(pathname)) {
          reply.header("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
        } else {
          reply.header("Cache-Control", "no-store");
        }
      } else {
        reply.header("Cache-Control", "no-store");
      }
    }

    if (
      req.method === "HEAD" ||
      reply.hasHeader("content-encoding") ||
      reply.statusCode < 200 ||
      reply.statusCode >= 300 ||
      reply.statusCode === 204
    ) {
      return payload;
    }

    const acceptEncodingHeader = req.headers["accept-encoding"];
    const acceptEncoding = Array.isArray(acceptEncodingHeader)
      ? acceptEncodingHeader.join(",").toLowerCase()
      : String(acceptEncodingHeader ?? "").toLowerCase();

    if (!acceptEncoding) {
      return payload;
    }

    if (!isCompressibleContentType(reply.getHeader("content-type"))) {
      return payload;
    }

    let rawBuffer: Buffer | null = null;
    if (typeof payload === "string") {
      rawBuffer = Buffer.from(payload, "utf8");
    } else if (Buffer.isBuffer(payload)) {
      rawBuffer = payload;
    }

    if (!rawBuffer || rawBuffer.byteLength < MIN_COMPRESS_BYTES) {
      return payload;
    }

    reply.header("Vary", appendVary(reply.getHeader("vary"), "Accept-Encoding"));

    if (acceptEncoding.includes("br")) {
      const compressed = await brotliCompressAsync(rawBuffer, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
        },
      });
      reply.header("Content-Encoding", "br");
      reply.header("Content-Length", String(compressed.byteLength));
      return compressed;
    }

    if (acceptEncoding.includes("gzip")) {
      const compressed = await gzipAsync(rawBuffer, { level: 6 });
      reply.header("Content-Encoding", "gzip");
      reply.header("Content-Length", String(compressed.byteLength));
      return compressed;
    }

    return payload;
  });
}
