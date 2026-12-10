import type { AppEnv } from "@xjobs/config";
import type { XjobsDatabase } from "@xjobs/db";
import type { EmailTransportAdapter } from "@xjobs/email";
import type { PaymentService } from "@xjobs/payments";
import type { RuntimeSecrets } from "./lib/crypto.js";
import type { RevokedJtiStore } from "./lib/jwt.js";
import type { PublicContentStore } from "./lib/public-content.js";
import type { CvStorageAdapter } from "./lib/uploads.js";

export interface RateLimitConfigOptions {
  max?: number;
  authMax?: number;
  authIpMax?: number;
  windowMs?: number;
}

export interface ApiContext {
  db: XjobsDatabase;
  env: AppEnv;
  secrets: RuntimeSecrets;
  jwtTtlSeconds: number;
  revokedJtis: RevokedJtiStore;
  paymentService: PaymentService;
  emailAdapter: EmailTransportAdapter;
  uploadDir: string;
  cvStorage: CvStorageAdapter;
  maxCvSizeBytes: number;
  publicContentStore: PublicContentStore;
  rateLimit: {
    max: number;
    authMax: number;
    authIpMax: number;
    windowMs: number;
  };
}
