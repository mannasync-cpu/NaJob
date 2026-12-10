// @vitest-environment node
import { createHmac } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp } from "@xjobs/api";
import { BRAND_CONFIG } from "@xjobs/config";
import type {
  AcademyProgramDto,
  AccountDeleteResponse,
  ApplicationDto,
  CareerOrderDto,
  CareerServiceDto,
  CvFileDto,
  EmployerBillingResponse,
  EmployerJobDto,
  EnquiryBookingDto,
  HrPackageDto,
  InvoiceDto,
  LoginResponse,
  PaginatedJobsResponse,
  PartnershipTierDto,
  PaymentCheckoutResponse,
  PaymentVerifyResponse,
  PrivacyNoticeDto,
  PublicContentDto,
  RegisterResponse,
} from "@xjobs/contracts";
import { createDb, seedDatabase, type DbHandle } from "@xjobs/db";
import { SandboxEmailAdapter } from "@xjobs/email";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiClientError, apiRequest, downloadProtectedFile } from "@/lib/api-client";

describe("Live apps/api + PGlite HTTP Integration for @xjobs/web Client", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let dbHandle: DbHandle;
  let baseUrl: string;
  let tempDir: string;

  beforeAll(async () => {
    const tempRoot = path.join(os.tmpdir(), "xjobs-web-integration");
    mkdirSync(tempRoot, { recursive: true });
    tempDir = path.join(tempRoot, `run-${Date.now()}`);
    const uploadDir = path.join(tempDir, "uploads");
    const publicContentPath = path.join(tempDir, "content", "public-content.json");
    const emailSinkDir = path.join(tempDir, "email-sink");
    mkdirSync(uploadDir, { recursive: true });
    mkdirSync(path.dirname(publicContentPath), { recursive: true });
    mkdirSync(emailSinkDir, { recursive: true });

    dbHandle = await createDb({ mode: "pglite" });
    await dbHandle.migrate();
    await seedDatabase(dbHandle.db);

    const emailAdapter = new SandboxEmailAdapter(dbHandle.db);
    app = await buildApp({
      db: dbHandle.db,
      emailAdapter,
      uploadDir,
      publicContentPath,
      emailSinkDir,
      seedOnStart: false,
      rateLimit: { max: 1000, authMax: 100 },
      env: {
        NODE_ENV: "test",
        APP_ENV: "local",
        PAYMENT_PROVIDER: "sandbox",
        EMAIL_PROVIDER: "sandbox",
        SANDBOX_WEBHOOK_SECRET: "test_sandbox_webhook_secret",
      },
    });

    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    baseUrl = address;
  }, 30000);

  afterAll(async () => {
    await app?.close();
    await dbHandle?.close();
    try {
      rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // ignore transient Windows cleanup lock
    }
  });

  it("serves public content, NDPA notice, and seeded jobs search via apiRequest", async () => {
    const content = await apiRequest<PublicContentDto>("/api/v1/content/public", { baseUrl });
    expect(content.pricing.length).toBeGreaterThanOrEqual(3);
    expect(content.aboutBvodac.headline).toContain(BRAND_CONFIG.productName);

    const notice = await apiRequest<PrivacyNoticeDto>("/api/v1/ndpa/privacy-notice", { baseUrl });
    expect(notice.controller).toBe(BRAND_CONFIG.legalEntity);

    const jobs = await apiRequest<PaginatedJobsResponse>("/api/v1/jobs?location=Lagos", {
      baseUrl,
    });
    expect(jobs.items.length).toBeGreaterThanOrEqual(1);
    expect(jobs.items.every((j) => j.location === "Lagos")).toBe(true);
  });

  it("completes candidate registration, PDF CV upload/download, job apply, career checkout/verify, and NDPA deletion", async () => {
    const email = `web.cand.${Date.now()}@example.ng`;
    const password = "WebSecure!2026";

    const reg = await apiRequest<RegisterResponse>("/api/v1/auth/register", {
      baseUrl,
      method: "POST",
      body: {
        email,
        password,
        fullName: "Amaka Okafor",
        phone: "+2348095551234",
        role: "CANDIDATE",
        consents: { privacyNotice: true, talentNetwork: true, jobAlerts: true },
      },
    });
    expect(reg.accessToken).toBeTruthy();

    // Real PDF magic-byte CV upload via FormData
    const pdfContent = new Uint8Array(
      Buffer.from(`%PDF-1.4\n% ${BRAND_CONFIG.productName} Web Test CV\n%%EOF\n`, "utf8"),
    );
    const formData = new FormData();
    formData.append("file", new File([pdfContent], "amaka-cv.pdf", { type: "application/pdf" }));

    const uploaded = await apiRequest<{ cv: CvFileDto }>("/api/v1/candidate/cv", {
      baseUrl,
      method: "POST",
      token: reg.accessToken,
      body: formData,
    });
    expect(uploaded.cv.originalFilename).toBe("amaka-cv.pdf");

    // Authenticated binary download using client helper
    process.env.NEXT_PUBLIC_API_URL = baseUrl;
    const downloaded = await downloadProtectedFile(
      `/api/v1/candidate/cv/${uploaded.cv.id}`,
      reg.accessToken,
    );
    expect(downloaded.filename).toBe("amaka-cv.pdf");
    expect(downloaded.blob.size).toBe(pdfContent.byteLength);

    // Apply for seeded job
    const jobs = await apiRequest<PaginatedJobsResponse>("/api/v1/jobs?limit=1", { baseUrl });
    const targetJob = jobs.items[0]!;
    const applied = await apiRequest<{ application: ApplicationDto }>(
      `/api/v1/jobs/${targetJob.id}/apply`,
      {
        baseUrl,
        method: "POST",
        token: reg.accessToken,
        body: { cvFileId: uploaded.cv.id, coverNote: "Ready to contribute immediately." },
      },
    );
    expect(applied.application.status).toBe("SUBMITTED");

    // Career service order + sandbox checkout + verify + invoice
    const catalogue = await apiRequest<{ items: CareerServiceDto[] }>("/api/v1/career-services", {
      baseUrl,
    });
    expect(catalogue.items.length).toBe(8);

    const orderRes = await apiRequest<{ order: CareerOrderDto }>("/api/v1/career-services/orders", {
      baseUrl,
      method: "POST",
      token: reg.accessToken,
      body: { serviceId: catalogue.items[0]!.id, cvFileId: uploaded.cv.id },
    });

    const checkout = await apiRequest<PaymentCheckoutResponse>("/api/v1/payments/checkout", {
      baseUrl,
      method: "POST",
      token: reg.accessToken,
      body: {
        entityType: "CAREER_ORDER",
        entityId: orderRes.order.id,
        provider: "sandbox",
      },
    });
    expect(checkout.reference).toBeTruthy();

    const initialVerify = await apiRequest<PaymentVerifyResponse>(
      `/api/v1/payments/verify/${encodeURIComponent(checkout.reference)}`,
      { baseUrl, token: reg.accessToken },
    );
    expect(initialVerify.status).toBe("INITIALIZED");
    expect(initialVerify.invoice).toBeNull();

    // Simulate gateway settlement webhook so verify issues sequential INV-YYYY-XXXX invoice
    const webhookRaw = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-web-${Date.now()}`,
        data: {
          reference: checkout.reference,
          amount: checkout.amountMinor,
          currency: checkout.currency,
          status: "success",
        },
      }),
      "utf8",
    );
    const sig = createHmac("sha512", "test_sandbox_webhook_secret")
      .update(webhookRaw)
      .digest("hex");
    const whRes = await fetch(`${baseUrl}/api/v1/payments/webhooks/sandbox`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sandbox-signature": sig,
      },
      body: webhookRaw,
    });
    expect(whRes.status).toBe(200);

    const verified = await apiRequest<PaymentVerifyResponse>(
      `/api/v1/payments/verify/${encodeURIComponent(checkout.reference)}`,
      { baseUrl, token: reg.accessToken },
    );
    expect(verified.status).toBe("PAID");
    expect(verified.invoice?.invoiceNumber).toMatch(/^INV-\d{4}-\d{4}$/);

    const fetchedInvoice = await apiRequest<{ invoice: InvoiceDto }>(
      `/api/v1/invoices/${verified.invoice!.id}`,
      { baseUrl, token: reg.accessToken },
    );
    expect(fetchedInvoice.invoice.id).toBe(verified.invoice!.id);

    // NDPA consent withdrawal & self-service account deletion
    await apiRequest("/api/v1/ndpa/consents", {
      baseUrl,
      method: "PUT",
      token: reg.accessToken,
      body: { talentNetwork: false },
    });

    const deleted = await apiRequest<AccountDeleteResponse>("/api/v1/account/delete", {
      baseUrl,
      method: "POST",
      token: reg.accessToken,
      body: { password, confirmErasure: true, reason: "Testing erasure flow" },
    });
    expect(deleted.deleted).toBe(true);
    expect(deleted.anonymizedInvoicesCount).toBeGreaterThanOrEqual(1);

    await expect(
      apiRequest("/api/v1/auth/me", { baseUrl, token: reg.accessToken }),
    ).rejects.toThrow(ApiClientError);
  });

  it("supports seeded verified employer job posting, bulk recruitment, future pages, and admin MFA guard", async () => {
    const login = await apiRequest<LoginResponse>("/api/v1/auth/login", {
      baseUrl,
      method: "POST",
      body: { email: "talent@vifintech.example.ng", password: "BvodacSeed!2026" },
    });
    expect(login.mfaRequired).toBe(false);
    if (login.mfaRequired) throw new Error("Expected employer login without MFA");

    const posted = await apiRequest<{ job: EmployerJobDto }>("/api/v1/employer/jobs", {
      baseUrl,
      method: "POST",
      token: login.accessToken,
      body: {
        title: "Principal QA Reliability Engineer",
        description: "Lead end-to-end automated testing for Nigerian payment pipelines.",
        requirements: "5+ years TypeScript, Vitest, and PostgreSQL experience.",
        industry: "Banking, Finance & FinTech",
        location: "Lagos",
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(posted.job.status).toBe("PENDING_APPROVAL");

    const bulk = await apiRequest<{ request: EnquiryBookingDto }>(
      "/api/v1/employer/bulk-recruitment",
      {
        baseUrl,
        method: "POST",
        token: login.accessToken,
        body: {
          mode: "BULK",
          rolesCount: 15,
          targetIndustries: ["Banking, Finance & FinTech"],
          locations: ["Lagos"],
          timeline: "6 weeks",
          brief: "Multi-cohort engineering hiring across Lagos and Abuja.",
        },
      },
    );
    expect(bulk.request.domain).toBe("BULK_RECRUITMENT");

    const billing = await apiRequest<EmployerBillingResponse>("/api/v1/employer/billing", {
      baseUrl,
      token: login.accessToken,
    });
    expect(billing.subscriptionTier).toBe("ENTERPRISE_PRO");

    // Future-activation endpoints
    const [academy, hr, partners] = await Promise.all([
      apiRequest<{ items: AcademyProgramDto[] }>("/api/v1/academy/programs", { baseUrl }),
      apiRequest<{ items: HrPackageDto[] }>("/api/v1/hr-solutions/packages", { baseUrl }),
      apiRequest<{ items: PartnershipTierDto[] }>("/api/v1/partnerships/tiers", { baseUrl }),
    ]);
    expect(academy.items.length).toBeGreaterThanOrEqual(1);
    expect(hr.items.length).toBeGreaterThanOrEqual(1);
    expect(partners.items.length).toBeGreaterThanOrEqual(1);

    const booking = await apiRequest<{ booking: EnquiryBookingDto }>("/api/v1/academy/bookings", {
      baseUrl,
      method: "POST",
      body: {
        programId: academy.items[0]!.id,
        fullName: "Chinedu Obi",
        email: "chinedu.obi@example.ng",
        participantCount: 25,
        deliveryMode: "HYBRID",
      },
    });
    expect(booking.booking.domain).toBe("ACADEMY");

    // Admin login returns mfaRequired: true
    const adminLogin = await apiRequest<LoginResponse>("/api/v1/auth/login", {
      baseUrl,
      method: "POST",
      body: { email: "superadmin@bvodac.internal", password: "BvodacSeed!2026" },
    });
    expect(adminLogin.mfaRequired).toBe(true);
  });
});
