import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRAND_CONFIG,
  BVODAC_PALETTE,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  FEATURE_FLAGS,
  INDUSTRIES,
  LOCATION_NAMES,
  NIGERIAN_LOCATIONS,
  SEMANTIC_COLORS,
  TYPOGRAPHY,
  WORK_MODES,
  envSchema,
  normalizeLocation,
  parseEnv,
} from "../index.js";

describe("@xjobs/config brand & tokens", () => {
  it("defines centralized NaJob HR, NJ stacks, and corporate identity", () => {
    expect(BRAND_CONFIG.productName).toBe("NaJob HR");
    expect(BRAND_CONFIG.logoName).toBe("NaJob");
    expect(BRAND_CONFIG.shortCode).toBe("NJ");
    expect(BRAND_CONFIG.logoTagline).toBe("Work, sorted.");
    expect(BRAND_CONFIG.tagline).toBe("The operating system for Nigerian work.");
    expect(BRAND_CONFIG.legalEntity).toBe("NaJob HR");
    expect(BRAND_CONFIG.attribution).toBe("Nigeria's Workforce & HR Platform");
    expect(BRAND_CONFIG.supportEmail).toBe("support@najobhr.com");
    expect(BRAND_CONFIG.privacyEmail).toBe("privacy@najobhr.com");
    expect(BRAND_CONFIG.communityHashtag).toBe("#NaJobTalent");
    expect(BRAND_CONFIG.certificatePrefix).toBe("NAJOB-CERT");
    expect(BRAND_CONFIG.mobile.appId).toBe("com.bvodac.xjobs");
    expect(BRAND_CONFIG.defaultCurrency).toBe("NGN");
    expect(BRAND_CONFIG.stacks.core.code).toBe("NJ Core");
    expect(BRAND_CONFIG.stacks.core.byTitle).toBe("NJ Core by NaJob");
    expect(BRAND_CONFIG.stacks.pay.code).toBe("NJ Pay");
    expect(BRAND_CONFIG.stacks.pay.byTitle).toBe("NJ Pay by NaJob");
    expect(BRAND_CONFIG.stacks.pay.pipeTitle).toBe("NaJob | NJ Pay");
    expect(BRAND_CONFIG.stacks.hire.code).toBe("NJ Hire");
    expect(BRAND_CONFIG.stacks.pulse.code).toBe("NJ Pulse");
    expect(BRAND_CONFIG.stacks.flex.code).toBe("NJ Flex");
    expect(BRAND_CONFIG.stacks.time.code).toBe("NJ Time");
  });

  it("enforces exact BVODAC palette and non-green semantic success mapping", () => {
    expect(BVODAC_PALETTE).toEqual({
      navy: "#14274E",
      crimson: "#D52D3A",
      white: "#FFFFFF",
      surfaceMuted: "#F3F5F8",
      slate: "#64748B",
      ink: "#252B36",
    });
    expect(SEMANTIC_COLORS.successText).toBe("#14274E");
    expect(SEMANTIC_COLORS.successBg).toBe("#E8EDF5");
    expect(TYPOGRAPHY.headingFont).toBe("Poppins");
    expect(TYPOGRAPHY.bodyFont).toBe("Inter");
  });

  it("gates future-activation modules as false by default", () => {
    expect(FEATURE_FLAGS).toEqual({
      academyLmsFullMode: false,
      hrSolutionsSelfServeBilling: false,
      partnershipsPortalV2: false,
    });
  });
});

describe("@xjobs/config Nigerian domain vocabularies", () => {
  it("contains all 36 Nigerian states, Abuja (FCT), and International / Remote (38 total)", () => {
    expect(NIGERIAN_LOCATIONS).toHaveLength(38);
    expect(LOCATION_NAMES).toContain("Lagos");
    expect(LOCATION_NAMES).toContain("Rivers");
    expect(LOCATION_NAMES).toContain("Kano");
    expect(LOCATION_NAMES).toContain("Ogun");
    expect(LOCATION_NAMES).toContain("Abuja (FCT)");
    expect(LOCATION_NAMES).toContain("International / Remote");
    expect(new Set(LOCATION_NAMES).size).toBe(38);
  });

  it("normalizes Nigerian location aliases and codes cleanly", () => {
    expect(normalizeLocation("Abuja")).toBe("Abuja (FCT)");
    expect(normalizeLocation("FCT")).toBe("Abuja (FCT)");
    expect(normalizeLocation("NG-LA")).toBe("Lagos");
    expect(normalizeLocation("Port Harcourt")).toBe("Rivers");
    expect(normalizeLocation("remote")).toBe("International / Remote");
    expect(normalizeLocation("Diaspora")).toBe("International / Remote");
    expect(normalizeLocation("   ")).toBeNull();
    expect(normalizeLocation("Atlantis")).toBeNull();
  });

  it("defines industries, NYSC employment type, work modes, and currencies", () => {
    expect(INDUSTRIES).toHaveLength(17);
    expect(EMPLOYMENT_TYPES).toContain("NYSC");
    expect(EXPERIENCE_LEVELS).toEqual(["ENTRY", "MID", "SENIOR", "EXECUTIVE"]);
    expect(WORK_MODES).toEqual(["ONSITE", "HYBRID", "REMOTE", "INTERNATIONAL"]);
    expect(CURRENCIES).toEqual(["NGN", "USD", "GBP"]);
  });
});

describe("@xjobs/config env validation & .env.example parity", () => {
  it("allows zero-secret local development and test defaults with pglite", () => {
    const dev = parseEnv({ NODE_ENV: "development" });
    expect(dev.DB_MODE).toBe("pglite");
    expect(dev.PAYMENT_PROVIDER).toBe("sandbox");
    expect(dev.EMAIL_PROVIDER).toBe("sandbox");
    expect(dev.SMTP_SECURE).toBe(false);

    const testEnv = parseEnv({ NODE_ENV: "test" });
    expect(testEnv.DB_MODE).toBe("pglite");
  });

  it("rejects missing postgres or weak secrets in staging and production", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "staging",
        APP_ENV: "staging",
        DB_MODE: "pglite",
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        APP_ENV: "production",
        DB_MODE: "postgres",
        DATABASE_URL: "postgresql://xjobs:secret@db.internal:5432/xjobs",
        JWT_SECRET: "short",
        JWT_REFRESH_SECRET: "a".repeat(40),
        MFA_ENCRYPTION_KEY: "b".repeat(40),
        PAYMENT_PROVIDER: "paystack",
      }),
    ).toThrow();
  });

  it("enforces S3 credentials in deployed S3 mode and rejects mismatched APP_ENV/NODE_ENV", () => {
    const validProdBase = {
      NODE_ENV: "production",
      APP_ENV: "production",
      DB_MODE: "postgres",
      DATABASE_URL: "postgresql://xjobs_prod:strongpass@prod-db.internal:5432/xjobs_prod",
      JWT_SECRET: "9f8e7d6c5b4a39281726354453627180abcdef12",
      JWT_REFRESH_SECRET: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
      MFA_ENCRYPTION_KEY: "0f1e2d3c4b5a69788796a5b4c3d2e1f098765432",
      PAYMENT_PROVIDER: "paystack",
      PAYSTACK_SECRET_KEY: "sk_live_mock_key_value",
      PAYSTACK_WEBHOOK_SECRET: "whsec_mock_value",
    } as const;

    expect(() =>
      parseEnv({
        ...validProdBase,
        STORAGE_MODE: "s3",
      }),
    ).toThrow();

    expect(() =>
      parseEnv({
        NODE_ENV: "staging",
        APP_ENV: "staging",
        DB_MODE: "postgres",
        DATABASE_URL: "postgresql://xjobs_stg:strongpass@stg-db.internal:5432/xjobs_stg",
        JWT_SECRET: "9f8e7d6c5b4a39281726354453627180abcdef12",
        JWT_REFRESH_SECRET: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
        MFA_ENCRYPTION_KEY: "0f1e2d3c4b5a69788796a5b4c3d2e1f098765432",
        STORAGE_MODE: "s3",
        S3_BUCKET: "xjobs-staging-cvs",
      }),
    ).toThrow();

    const validS3Prod = parseEnv({
      ...validProdBase,
      STORAGE_MODE: "s3",
      S3_BUCKET: "xjobs-prod-cvs",
      S3_ACCESS_KEY_ID: "AKIA_MOCK_ACCESS_KEY",
      S3_SECRET_ACCESS_KEY: "mock-s3-secret-key-value",
    });
    expect(validS3Prod.STORAGE_MODE).toBe("s3");
    expect(validS3Prod.S3_BUCKET).toBe("xjobs-prod-cvs");

    // Reject mismatched APP_ENV / NODE_ENV
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        APP_ENV: "staging",
      }),
    ).toThrow();
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        APP_ENV: "production",
      }),
    ).toThrow();
    expect(() =>
      parseEnv({
        ...validProdBase,
        APP_ENV: "local",
      }),
    ).toThrow();
  });

  it("accepts valid production configuration with Paystack and SMTP", () => {
    const prod = parseEnv({
      NODE_ENV: "production",
      APP_ENV: "production",
      DB_MODE: "postgres",
      DATABASE_URL: "postgresql://xjobs_prod:strongpass@prod-db.internal:5432/xjobs_prod",
      JWT_SECRET: "9f8e7d6c5b4a39281726354453627180abcdef12",
      JWT_REFRESH_SECRET: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
      MFA_ENCRYPTION_KEY: "0f1e2d3c4b5a69788796a5b4c3d2e1f098765432",
      PAYMENT_PROVIDER: "paystack",
      PAYSTACK_SECRET_KEY: "sk_live_mock_key_value",
      PAYSTACK_WEBHOOK_SECRET: "whsec_mock_value",
      EMAIL_PROVIDER: "smtp",
      SMTP_HOST: "smtp.bvodac.com",
      SMTP_SECURE: "true",
      SMTP_USER: "mailer",
      SMTP_PASS: "app-password-value",
    });
    expect(prod.SMTP_SECURE).toBe(true);
    expect(prod.DB_MODE).toBe("postgres");
  });

  it("matches .env.example keys 1:1 with envSchema keys", () => {
    const envExamplePath = resolve(import.meta.dirname, "../../../../.env.example");
    const raw = readFileSync(envExamplePath, "utf8");
    const activeKeys = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"))
      .map((line) => line.split("=")[0]?.trim())
      .filter((key): key is string => Boolean(key));

    const schemaKeys = Object.keys(envSchema.shape).sort();
    expect(activeKeys.sort()).toEqual(schemaKeys);
  });
});
