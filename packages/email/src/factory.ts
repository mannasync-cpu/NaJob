import type { XjobsDatabase } from "@xjobs/db";
import { SandboxEmailAdapter } from "./adapters/sandbox.js";
import { SmtpEmailAdapter } from "./adapters/smtp.js";
import type {
  EmailAdapterConfigInput,
  EmailProvider,
  EmailTransportAdapter,
} from "./types.js";

export function createEmailAdapter(
  config: EmailAdapterConfigInput = {},
  db?: XjobsDatabase,
): EmailTransportAdapter {
  const provider: EmailProvider = config.EMAIL_PROVIDER ?? config.provider ?? "sandbox";

  if (provider === "sandbox") {
    return new SandboxEmailAdapter(db);
  }

  if (provider === "smtp") {
    const isLiveMode = config.NODE_ENV === "production" || config.NODE_ENV === "staging";
    return new SmtpEmailAdapter(
      {
        host: config.SMTP_HOST ?? config.host ?? config.smtp?.host,
        port: config.SMTP_PORT ?? config.port ?? config.smtp?.port,
        secure: config.SMTP_SECURE ?? config.secure ?? config.smtp?.secure,
        user: config.SMTP_USER ?? config.user ?? config.smtp?.user,
        pass: config.SMTP_PASS ?? config.pass ?? config.smtp?.pass,
        from: config.SMTP_FROM ?? config.from ?? config.smtp?.from,
        requireAuth: config.requireAuth ?? config.smtp?.requireAuth ?? isLiveMode,
        transporter: config.transporter ?? config.smtp?.transporter,
      },
      db,
    );
  }

  throw new Error(`Unsupported email provider: ${String(provider)}`);
}
