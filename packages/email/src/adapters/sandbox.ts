import { randomUUID } from "node:crypto";
import type { XjobsDatabase } from "@xjobs/db";
import type { EmailMessage, EmailSendResult, EmailTransportAdapter } from "../types.js";
import {
  assertValidRecipient,
  persistEmailToOutbox,
  sanitizeHeaderText,
} from "./outbox.js";

export interface SandboxEmailRecord {
  message: EmailMessage;
  result: EmailSendResult;
  sentAt: Date;
}

function cloneFallback(val: unknown, seen: WeakMap<object, unknown>): unknown {
  if (val === null || typeof val !== "object") {
    if (typeof val === "function" || typeof val === "symbol") {
      return undefined;
    }
    return val;
  }

  if (seen.has(val)) {
    return seen.get(val);
  }

  if (val instanceof Date) {
    const cloned = new Date(val.getTime());
    seen.set(val, cloned);
    return cloned;
  }

  if (val instanceof RegExp) {
    const cloned = new RegExp(val.source, val.flags);
    seen.set(val, cloned);
    return cloned;
  }

  if (Array.isArray(val)) {
    const cloned: unknown[] = [];
    seen.set(val, cloned);
    for (let i = 0; i < val.length; i += 1) {
      cloned.push(cloneFallback(val[i], seen));
    }
    return cloned;
  }

  if (val instanceof Map) {
    const cloned = new Map<unknown, unknown>();
    seen.set(val, cloned);
    for (const [k, v] of val.entries()) {
      if (
        typeof k === "function" ||
        typeof k === "symbol" ||
        typeof v === "function" ||
        typeof v === "symbol"
      ) {
        continue;
      }
      cloned.set(cloneFallback(k, seen), cloneFallback(v, seen));
    }
    return cloned;
  }

  if (val instanceof Set) {
    const cloned = new Set<unknown>();
    seen.set(val, cloned);
    for (const item of val.values()) {
      if (typeof item === "function" || typeof item === "symbol") {
        continue;
      }
      cloned.add(cloneFallback(item, seen));
    }
    return cloned;
  }

  const cloned: Record<string, unknown> = {};
  seen.set(val, cloned);
  for (const [key, entry] of Object.entries(val as Record<string, unknown>)) {
    if (typeof entry === "function" || typeof entry === "symbol") {
      continue;
    }
    cloned[key] = cloneFallback(entry, seen);
  }
  return cloned;
}

function safeClone<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return cloneFallback(value, new WeakMap<object, unknown>()) as T;
  }
}

function cloneRecord(record: SandboxEmailRecord): SandboxEmailRecord {
  return {
    message: {
      ...record.message,
      ...(record.message.metadata !== undefined
        ? { metadata: safeClone(record.message.metadata) }
        : {}),
    },
    result: { ...record.result },
    sentAt: new Date(record.sentAt.getTime()),
  };
}

export class SandboxEmailAdapter implements EmailTransportAdapter {
  readonly provider = "sandbox" as const;
  private readonly sentEmails: SandboxEmailRecord[] = [];

  constructor(private readonly db?: XjobsDatabase) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const cleanTo = assertValidRecipient(message.to);
    const cleanSubject = sanitizeHeaderText(message.subject);
    const normalizedMessage: EmailMessage = {
      ...message,
      to: cleanTo,
      subject: cleanSubject,
      ...(message.metadata !== undefined ? { metadata: safeClone(message.metadata) } : {}),
    };

    const messageId = `sandbox-${randomUUID()}`;
    const sentAt = new Date();
    const result: EmailSendResult = {
      messageId,
      provider: this.provider,
      status: "sent",
    };

    if (this.db) {
      await persistEmailToOutbox(this.db, {
        message: normalizedMessage,
        provider: this.provider,
        status: "SENT",
        providerMessageId: messageId,
        sentAt,
      });
    }

    this.sentEmails.push({
      message: normalizedMessage,
      result: { ...result },
      sentAt: new Date(sentAt.getTime()),
    });

    return result;
  }

  getSentEmails(): SandboxEmailRecord[] {
    return this.sentEmails.map(cloneRecord);
  }

  clear(): void {
    this.sentEmails.length = 0;
  }
}
