import type { ApiError } from "@xjobs/contracts";
import { PaymentError } from "@xjobs/payments";
import type { FastifyError, FastifyReply } from "fastify";
import { ZodError, type z } from "zod";

export class ApiHttpError extends Error {
  readonly statusCode: number;
  readonly error: string;
  readonly details?: unknown;

  constructor(statusCode: number, error: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiHttpError";
    this.statusCode = statusCode;
    this.error = error;
    this.details = details;
  }
}

export function parseWithSchema<T>(schema: z.ZodType<T>, data: unknown, label = "Request"): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ApiHttpError(
      400,
      "VALIDATION_ERROR",
      `${label} validation failed`,
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code,
      })),
    );
  }
  return result.data;
}

export function buildErrorBody(
  statusCode: number,
  error: string,
  message: string,
  details?: unknown,
): ApiError {
  return details !== undefined
    ? { error, message, statusCode, details }
    : { error, message, statusCode };
}

export function sendErrorReply(
  reply: FastifyReply,
  statusCode: number,
  error: string,
  message: string,
  details?: unknown,
): FastifyReply {
  return reply.code(statusCode).send(buildErrorBody(statusCode, error, message, details));
}

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.code === "string") return record.code;
  if (typeof record.cause === "object" && record.cause !== null) {
    const causeCode = (record.cause as Record<string, unknown>).code;
    if (typeof causeCode === "string") return causeCode;
  }
  return undefined;
}

export function mapErrorToApiResponse(err: unknown): ApiError {
  if (err instanceof ApiHttpError) {
    return buildErrorBody(err.statusCode, err.error, err.message, err.details);
  }

  if (err instanceof ZodError) {
    return buildErrorBody(
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code,
      })),
    );
  }

  if (err instanceof PaymentError) {
    return buildErrorBody(err.statusCode, err.code, err.message);
  }

  const pgCode = getPgErrorCode(err);
  if (pgCode === "23505") {
    return buildErrorBody(409, "CONFLICT", "Resource already exists");
  }
  if (pgCode === "22P02") {
    return buildErrorBody(400, "INVALID_IDENTIFIER", "Malformed identifier format");
  }
  const errMsg = err instanceof Error ? err.message : "";
  if (pgCode === "22003" || /out of range for type (smallint|integer|bigint)/i.test(errMsg)) {
    return buildErrorBody(400, "VALIDATION_ERROR", "Numeric value out of allowed range");
  }
  if (pgCode === "22021" || /invalid byte sequence for encoding|null byte|\x00|0x00/i.test(errMsg)) {
    return buildErrorBody(400, "INVALID_ENCODING", "Input contains disallowed null byte or invalid character encoding");
  }

  const fastifyErr = err as Partial<FastifyError> | null;
  if (fastifyErr && typeof fastifyErr === "object") {
    if (fastifyErr.code === "FST_REQ_FILE_TOO_LARGE") {
      return buildErrorBody(413, "FILE_TOO_LARGE", "Uploaded file exceeds maximum allowed size");
    }
    if (
      fastifyErr.code === "FST_INVALID_MULTIPART_CONTENT_TYPE" ||
      fastifyErr.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE"
    ) {
      return buildErrorBody(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported content type");
    }
    if (
      fastifyErr.code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
      fastifyErr.code === "FST_ERR_CTP_EMPTY_JSON_BODY"
    ) {
      return buildErrorBody(400, "BAD_REQUEST", fastifyErr.message || "Invalid JSON request body");
    }
    if (typeof fastifyErr.statusCode === "number" && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      const code = fastifyErr.statusCode === 429 ? "RATE_LIMIT_EXCEEDED" : (fastifyErr.code ?? "BAD_REQUEST");
      return buildErrorBody(
        fastifyErr.statusCode,
        code,
        fastifyErr.message || "Request rejected",
      );
    }
  }

  return buildErrorBody(500, "INTERNAL_SERVER_ERROR", "An unexpected internal error occurred");
}
