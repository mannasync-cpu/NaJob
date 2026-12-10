import { type XjobsDatabase, emailOutbox } from "@xjobs/db";
import { z } from "zod";
import type { EmailMessage, EmailProvider } from "../types.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SINGLE_EMAIL_SCHEMA = z.string().email().max(254);

export function sanitizeHeaderText(value: string): string {
  return value
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripNulBytes(value: string): string {
  return value.replace(/\u0000/g, "");
}

export function assertValidRecipient(recipient: string): string {
  if (typeof recipient !== "string") {
    throw new Error("Recipient email address must be a non-empty valid email");
  }
  if (/[\r\n]/.test(recipient)) {
    throw new Error("Recipient email address must not contain CR or LF characters");
  }
  if (/[\u0000-\u001F\u007F]/.test(recipient)) {
    throw new Error("Recipient email address must not contain control characters");
  }
  const trimmed = recipient.trim();
  if (!trimmed || /[,;\s<>]/.test(trimmed)) {
    throw new Error("Recipient email address must be a single non-empty valid email");
  }
  const parsed = SINGLE_EMAIL_SCHEMA.safeParse(trimmed);
  if (!parsed.success) {
    throw new Error("Recipient email address must be a non-empty valid email");
  }
  return parsed.data;
}

export function extractValidUuid(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function isForeignKeyViolation(error: unknown, depth = 0): boolean {
  if (depth > 3 || typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === "23503") {
    return true;
  }
  return record.cause !== undefined ? isForeignKeyViolation(record.cause, depth + 1) : false;
}

export interface PersistOutboxParams {
  message: EmailMessage;
  provider: EmailProvider;
  status: "SENT" | "QUEUED" | "FAILED";
  providerMessageId?: string | null;
  errorMessage?: string | null;
  sentAt?: Date | null;
}

export async function persistEmailToOutbox(
  db: XjobsDatabase,
  params: PersistOutboxParams,
): Promise<void> {
  const cleanRecipient = stripNulBytes(sanitizeHeaderText(params.message.to)).slice(0, 255);
  const templateKey = (stripNulBytes(sanitizeHeaderText(params.message.templateName ?? "")) || "custom").slice(0, 80);
  const cleanSubject = (sanitizeHeaderText(params.message.subject) || "(no subject)").slice(0, 255);
  const userId = extractValidUuid(params.message.metadata?.userId);
  const providerMessageId = params.providerMessageId
    ? stripNulBytes(sanitizeHeaderText(params.providerMessageId)).slice(0, 180) || null
    : null;
  const bodyText = stripNulBytes(params.message.text);
  const bodyHtml = stripNulBytes(params.message.html);
  const errorMessage = params.errorMessage ? stripNulBytes(params.errorMessage) : null;

  const baseValues = {
    recipientEmail: cleanRecipient,
    templateKey,
    subject: cleanSubject,
    bodyText,
    bodyHtml,
    provider: params.provider,
    status: params.status,
    providerMessageId,
    errorMessage,
    sentAt: params.sentAt ?? null,
  };

  try {
    await db.insert(emailOutbox).values({
      ...baseValues,
      userId,
    });
  } catch (error) {
    if (userId !== null && isForeignKeyViolation(error)) {
      await db.insert(emailOutbox).values({
        ...baseValues,
        userId: null,
      });
      return;
    }
    throw error;
  }
}
