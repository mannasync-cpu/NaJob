import { z } from "zod";

const emptyToUndefined = (val: unknown): unknown =>
  typeof val === "string" && val.trim() === "" ? undefined : val;

const optionalString = () => z.preprocess(emptyToUndefined, z.string().min(1).optional());

const booleanFlag = (defaultValue: boolean) =>
  z.preprocess((val) => {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const normalized = val.trim().toLowerCase();
      if (normalized === "" ) return undefined;
      if (normalized === "true" || normalized === "1") return true;
      if (normalized === "false" || normalized === "0") return false;
    }
    return val;
  }, z.boolean().default(defaultValue));

const isPlaceholderSecret = (value: string): boolean => {
  const lower = value.toLowerCase();
  return (
    lower.includes("dev-only") ||
    lower.includes("replace") ||
    lower.includes("change_me") ||
    lower.includes("change-me") ||
    lower.includes("example")
  );
};

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),

    DB_MODE: z.enum(["pglite", "postgres"]).default("pglite"),
    PGLITE_DATA_DIR: optionalString(),
    DATABASE_URL: optionalString(),

    WEB_URL: z.string().url().default("http://localhost:3000"),
    API_URL: z.string().url().default("http://localhost:4000"),
    ADMIN_URL: z.string().url().default("http://localhost:3001"),
    MOBILE_WEB_URL: z.string().url().default("http://localhost:5173"),
    CORS_ORIGINS: z
      .string()
      .default(
        "http://localhost:3000,http://localhost:3010,http://localhost:3001,http://localhost:5173,capacitor://localhost,http://localhost",
      ),
    NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
    VITE_API_URL: z.string().url().default("http://localhost:4000"),

    JWT_SECRET: optionalString(),
    JWT_REFRESH_SECRET: optionalString(),
    JWT_EXPIRES_IN: z.string().min(1).default("1d"),
    MFA_ENCRYPTION_KEY: optionalString(),

    PAYMENT_PROVIDER: z.enum(["sandbox", "paystack", "flutterwave"]).default("sandbox"),
    PAYSTACK_SECRET_KEY: optionalString(),
    PAYSTACK_PUBLIC_KEY: optionalString(),
    PAYSTACK_WEBHOOK_SECRET: optionalString(),
    FLUTTERWAVE_SECRET_KEY: optionalString(),
    FLUTTERWAVE_PUBLIC_KEY: optionalString(),
    FLUTTERWAVE_WEBHOOK_HASH: optionalString(),
    SANDBOX_WEBHOOK_SECRET: optionalString(),

    EMAIL_PROVIDER: z.enum(["sandbox", "smtp"]).default("sandbox"),
    SMTP_HOST: optionalString(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: booleanFlag(false),
    SMTP_USER: optionalString(),
    SMTP_PASS: optionalString(),
    SMTP_FROM: z.string().email().default("no-reply@najobhr.com"),

    STORAGE_MODE: z.enum(["local", "s3"]).default("local"),
    UPLOAD_DIR: z.string().min(1).default("./storage/uploads"),
    MAX_CV_SIZE_BYTES: z.coerce.number().int().positive().default(5_242_880),
    S3_ENDPOINT: optionalString(),
    S3_REGION: z.string().min(1).default("auto"),
    S3_BUCKET: optionalString(),
    S3_ACCESS_KEY_ID: optionalString(),
    S3_SECRET_ACCESS_KEY: optionalString(),

    FRAPPE_HR_URL: optionalString(),
    FRAPPE_HR_API_KEY: optionalString(),
    FRAPPE_HR_API_SECRET: optionalString(),
    FRAPPE_LMS_URL: optionalString(),
    GEMINI_API_KEY: optionalString(),

    NDPA_PRIVACY_VERSION: z.string().min(1).default("1.0.0"),
    TRUST_PROXY: booleanFlag(false),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  })
  .superRefine((env, ctx) => {
    const isDeployed = env.NODE_ENV === "staging" || env.NODE_ENV === "production";

    if (isDeployed) {
      if (env.DB_MODE !== "postgres" || !env.DATABASE_URL?.startsWith("postgres")) {
        ctx.addIssue({
          code: "custom",
          path: ["DATABASE_URL"],
          message:
            "Staging and production require DB_MODE=postgres and a valid PostgreSQL DATABASE_URL",
        });
      }
      if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || isPlaceholderSecret(env.JWT_SECRET)) {
        ctx.addIssue({
          code: "custom",
          path: ["JWT_SECRET"],
          message: "Staging and production require a strong JWT_SECRET (>= 32 chars)",
        });
      }
      if (
        !env.JWT_REFRESH_SECRET ||
        env.JWT_REFRESH_SECRET.length < 32 ||
        isPlaceholderSecret(env.JWT_REFRESH_SECRET)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["JWT_REFRESH_SECRET"],
          message: "Staging and production require a strong JWT_REFRESH_SECRET (>= 32 chars)",
        });
      }
      if (
        !env.MFA_ENCRYPTION_KEY ||
        env.MFA_ENCRYPTION_KEY.length < 32 ||
        isPlaceholderSecret(env.MFA_ENCRYPTION_KEY)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["MFA_ENCRYPTION_KEY"],
          message: "Staging and production require a strong MFA_ENCRYPTION_KEY (>= 32 chars)",
        });
      }
      if (env.APP_ENV === "local") {
        ctx.addIssue({
          code: "custom",
          path: ["APP_ENV"],
          message: "APP_ENV cannot remain 'local' when NODE_ENV is staging or production",
        });
      }
      if (env.STORAGE_MODE === "s3") {
        if (!env.S3_BUCKET) {
          ctx.addIssue({
            code: "custom",
            path: ["S3_BUCKET"],
            message: "S3_BUCKET is required when STORAGE_MODE=s3 in staging or production",
          });
        }
        if (!env.S3_ACCESS_KEY_ID) {
          ctx.addIssue({
            code: "custom",
            path: ["S3_ACCESS_KEY_ID"],
            message: "S3_ACCESS_KEY_ID is required when STORAGE_MODE=s3 in staging or production",
          });
        }
        if (!env.S3_SECRET_ACCESS_KEY) {
          ctx.addIssue({
            code: "custom",
            path: ["S3_SECRET_ACCESS_KEY"],
            message:
              "S3_SECRET_ACCESS_KEY is required when STORAGE_MODE=s3 in staging or production",
          });
        }
      }
    } else if (env.APP_ENV !== "local") {
      ctx.addIssue({
        code: "custom",
        path: ["APP_ENV"],
        message: "APP_ENV must be 'local' when NODE_ENV is development or test",
      });
    }

    if (env.NODE_ENV === "production") {
      if (env.PAYMENT_PROVIDER === "sandbox") {
        ctx.addIssue({
          code: "custom",
          path: ["PAYMENT_PROVIDER"],
          message: "Production cannot use PAYMENT_PROVIDER=sandbox",
        });
      }
      if (
        env.PAYMENT_PROVIDER === "paystack" &&
        (!env.PAYSTACK_SECRET_KEY || !env.PAYSTACK_WEBHOOK_SECRET)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["PAYSTACK_SECRET_KEY"],
          message: "Paystack secret and webhook secret are required in production",
        });
      }
      if (
        env.PAYMENT_PROVIDER === "flutterwave" &&
        (!env.FLUTTERWAVE_SECRET_KEY || !env.FLUTTERWAVE_WEBHOOK_HASH)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["FLUTTERWAVE_SECRET_KEY"],
          message: "Flutterwave secret key and webhook hash are required in production",
        });
      }
      if (env.EMAIL_PROVIDER === "smtp" && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS)) {
        ctx.addIssue({
          code: "custom",
          path: ["SMTP_HOST"],
          message: "SMTP host, user, and password are required when EMAIL_PROVIDER=smtp in production",
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(rawEnv);
}
