import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";
import { ApiHttpError, buildErrorBody } from "../lib/errors.js";

function containsNullByte(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || value === undefined) return false;
  if (typeof value === "string") {
    return value.includes("\u0000");
  }
  if (Buffer.isBuffer(value)) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsNullByte(item, depth + 1));
  }
  if (typeof value === "object") {
    for (const val of Object.values(value as Record<string, unknown>)) {
      if (containsNullByte(val, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export async function registerSecurityPlugins(
  app: FastifyInstance,
  ctx: ApiContext,
): Promise<void> {
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    frameguard: { action: "deny" },
    noSniff: true,
    hidePoweredBy: true,
    hsts:
      ctx.env.NODE_ENV === "production" || ctx.env.NODE_ENV === "staging"
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
  });

  const allowedOrigins = ctx.env.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      if (allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  await app.register(rateLimit, {
    global: true,
    hook: "preHandler",
    max: ctx.rateLimit.max,
    timeWindow: ctx.rateLimit.windowMs,
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: (_req, context) =>
      buildErrorBody(
        429,
        "RATE_LIMIT_EXCEEDED",
        `Rate limit exceeded. Try again in ${context.after}.`,
      ),
  });

  await app.register(multipart, {
    limits: {
      fileSize: ctx.maxCvSizeBytes + 16_384,
      files: 1,
      fields: 10,
    },
  });

  app.addHook("preValidation", async (req) => {
    if (
      containsNullByte(req.query) ||
      containsNullByte(req.params) ||
      containsNullByte(req.body)
    ) {
      throw new ApiHttpError(
        400,
        "INVALID_INPUT",
        "Request contains disallowed null byte character",
      );
    }
  });
}
