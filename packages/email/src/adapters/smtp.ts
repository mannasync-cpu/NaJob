import { randomUUID } from "node:crypto";
import type { XjobsDatabase } from "@xjobs/db";
import nodemailer from "nodemailer";
import type {
  EmailMessage,
  EmailSendResult,
  EmailTransportAdapter,
  SmtpEmailAdapterConfig,
  SmtpSendInfo,
  SmtpTransporterLike,
} from "../types.js";
import {
  assertValidRecipient,
  persistEmailToOutbox,
  sanitizeHeaderText,
} from "./outbox.js";

export class SmtpEmailAdapter implements EmailTransportAdapter {
  readonly provider = "smtp" as const;
  private readonly from: string;
  private readonly transporter: SmtpTransporterLike;

  constructor(
    config: SmtpEmailAdapterConfig,
    private readonly db?: XjobsDatabase,
  ) {
    const rawFrom = config.from?.trim();
    if (!rawFrom) {
      throw new Error("SmtpEmailAdapter requires a non-empty 'from' email address");
    }
    this.from = assertValidRecipient(rawFrom);

    if (config.transporter) {
      this.transporter = config.transporter;
      return;
    }

    const host = config.host?.trim();
    if (!host) {
      throw new Error("SmtpEmailAdapter requires a non-empty SMTP host");
    }

    const port = config.port ?? 587;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("SmtpEmailAdapter requires a valid SMTP port between 1 and 65535");
    }

    const user = config.user?.trim() || undefined;
    const pass = config.pass?.trim() || undefined;

    if ((user && !pass) || (!user && pass)) {
      throw new Error(
        "SmtpEmailAdapter requires both SMTP user and pass when authentication credentials are provided",
      );
    }

    if (config.requireAuth && (!user || !pass)) {
      throw new Error(
        "SmtpEmailAdapter requires SMTP user and password when authentication is required",
      );
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: config.secure ?? false,
      ...(user && pass ? { auth: { user, pass } } : {}),
    });
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const cleanTo = assertValidRecipient(message.to);
    const cleanSubject = sanitizeHeaderText(message.subject);
    const normalizedMessage: EmailMessage = {
      ...message,
      to: cleanTo,
      subject: cleanSubject,
    };

    let info: SmtpSendInfo;
    try {
      info = await this.transporter.sendMail({
        from: this.from,
        to: cleanTo,
        subject: cleanSubject,
        text: normalizedMessage.text,
        html: normalizedMessage.html,
      });
    } catch (error) {
      if (this.db) {
        const errorMessage =
          error instanceof Error ? error.message : "Unknown SMTP transport error";
        try {
          await persistEmailToOutbox(this.db, {
            message: normalizedMessage,
            provider: this.provider,
            status: "FAILED",
            errorMessage,
          });
        } catch {
          // Do not mask the original transport error if outbox logging also fails
        }
      }
      throw error;
    }

    const messageId =
      typeof info?.messageId === "string" && info.messageId.trim().length > 0
        ? info.messageId.trim()
        : `smtp-${randomUUID()}`;
    const sentAt = new Date();

    if (this.db) {
      await persistEmailToOutbox(this.db, {
        message: normalizedMessage,
        provider: this.provider,
        status: "SENT",
        providerMessageId: messageId,
        sentAt,
      });
    }

    return {
      messageId,
      provider: this.provider,
      status: "sent",
    };
  }
}
