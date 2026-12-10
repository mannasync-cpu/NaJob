import type { AppEnv } from "@xjobs/config";

export type EmailProvider = "sandbox" | "smtp";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  templateName?: string;
  metadata?: Record<string, unknown>;
}

export interface EmailSendResult {
  messageId: string;
  provider: EmailProvider;
  status: "sent" | "queued";
}

export interface EmailTransportAdapter {
  readonly provider: EmailProvider;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface SmtpMailPayload {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SmtpSendInfo {
  messageId?: string;
  accepted?: unknown[];
  rejected?: unknown[];
}

export interface SmtpTransporterLike {
  sendMail(mailOptions: SmtpMailPayload): Promise<SmtpSendInfo>;
}

export interface SmtpEmailAdapterConfig {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  requireAuth?: boolean;
  transporter?: SmtpTransporterLike;
}

export interface CamelCaseEmailAdapterConfig {
  provider?: EmailProvider;
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  requireAuth?: boolean;
  transporter?: SmtpTransporterLike;
  smtp?: SmtpEmailAdapterConfig;
}

export type EnvShapedEmailConfig = Partial<
  Pick<
    AppEnv,
    | "NODE_ENV"
    | "EMAIL_PROVIDER"
    | "SMTP_HOST"
    | "SMTP_PORT"
    | "SMTP_SECURE"
    | "SMTP_USER"
    | "SMTP_PASS"
    | "SMTP_FROM"
  >
>;

export type EmailAdapterConfigInput = EnvShapedEmailConfig & CamelCaseEmailAdapterConfig;
