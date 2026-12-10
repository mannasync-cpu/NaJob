import { gunzipSync } from "node:zlib";
import { BRAND_CONFIG, BVODAC_PALETTE } from "@xjobs/config";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestHarness,
  loginAndVerifyPrivileged,
  registerCandidate,
  signSandboxWebhook,
  type TestHarness,
} from "./helpers.js";

describe("F15, OpenAPI & Security Headers: Admin RBAC Separation & Docs", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("exposes /health, OpenAPI 3.1.0 JSON, branded /docs HTML (no green/teal), and security headers", async () => {
    const health = await harness.app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json<{ productName: string; dbOk: boolean }>().productName).toBe(
      BRAND_CONFIG.productName,
    );
    expect(health.headers["x-content-type-options"]).toBe("nosniff");
    expect(health.headers["x-frame-options"]).toBe("DENY");
    expect(health.headers["x-powered-by"]).toBeUndefined();

    const openapi = await harness.app.inject({ method: "GET", url: "/api/v1/openapi.json" });
    expect(openapi.statusCode).toBe(200);
    const spec = openapi.json<{
      openapi: string;
      info: { title: string };
      paths: Record<string, unknown>;
    }>();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toContain(BRAND_CONFIG.productName);
    expect(spec.paths["/api/v1/admin/analytics"]).toBeDefined();
    expect(spec.paths["/api/v1/payments/webhooks/{provider}"]).toBeDefined();

    const docs = await harness.app.inject({ method: "GET", url: "/docs" });
    expect(docs.statusCode).toBe(200);
    expect(docs.headers["content-type"]).toContain("text/html");
    expect(docs.body).toContain(BRAND_CONFIG.productName);
    expect(docs.body).toContain(BVODAC_PALETTE.navy);
    expect(docs.body).toContain(BVODAC_PALETTE.crimson);
    expect(docs.body.toLowerCase()).not.toContain("teal");
  });

  it("enforces strict RBAC separation: DEVELOPER_OPS denied finance/analytics, MODERATOR denied role elevation, FINANCE_ADMIN handles refunds, SUPER_ADMIN handles analytics", async () => {
    const cand = await registerCandidate(harness.app);
    const devOps = await loginAndVerifyPrivileged(harness.app, "devops@bvodac.internal");
    const moderator = await loginAndVerifyPrivileged(harness.app, "moderator@bvodac.internal");
    const support = await loginAndVerifyPrivileged(harness.app, "support@bvodac.internal");
    const finance = await loginAndVerifyPrivileged(harness.app, "finance@bvodac.internal");
    const superAdmin = await loginAndVerifyPrivileged(harness.app, "superadmin@bvodac.internal");

    // Candidate denied on admin endpoints
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/users",
          headers: { authorization: `Bearer ${cand.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    // DEVELOPER_OPS: allowed users read, DENIED finance payments/refunds & owner analytics
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/users",
          headers: { authorization: `Bearer ${devOps.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);

    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/payments",
          headers: { authorization: `Bearer ${devOps.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await harness.app.inject({
          method: "POST",
          url: "/api/v1/admin/refunds",
          headers: { authorization: `Bearer ${devOps.accessToken}` },
          payload: {
            transactionId: "00000000-0000-4000-8000-000000000999",
            amountMinor: 1000,
            reason: "DevOps must be blocked",
          },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/analytics",
          headers: { authorization: `Bearer ${devOps.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    // MODERATOR: cannot elevate roles or access analytics/payments
    expect(
      (
        await harness.app.inject({
          method: "PATCH",
          url: `/api/v1/admin/users/${cand.userId}`,
          headers: { authorization: `Bearer ${moderator.accessToken}` },
          payload: { role: "SUPER_ADMIN" },
        })
      ).statusCode,
    ).toBe(403);

    // MODERATOR can suspend user -> increments sessionVersion and immediately invalidates candidate JWT
    const suspendRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${cand.userId}`,
      headers: { authorization: `Bearer ${moderator.accessToken}` },
      payload: { status: "SUSPENDED" },
    });
    expect(suspendRes.statusCode).toBe(200);

    const postSuspendMe = await harness.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${cand.accessToken}` },
    });
    expect(postSuspendMe.statusCode).toBe(401);

    // SUPPORT: denied employer verify & analytics & refunds
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/employers/pending",
          headers: { authorization: `Bearer ${support.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    // Create & settle a payment so FINANCE_ADMIN can refund it
    const payer = await registerCandidate(harness.app);
    const servicesRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    const serviceId = servicesRes.json<{ items: Array<{ id: string }> }>().items[0]!.id;
    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${payer.accessToken}` },
      payload: { serviceId, targetRole: "DevSecOps Engineer" },
    });
    const orderId = orderRes.json<{ order: { id: string } }>().order.id;

    const checkoutRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout",
      headers: { authorization: `Bearer ${payer.accessToken}` },
      payload: { entityType: "CAREER_ORDER", entityId: orderId, provider: "sandbox" },
    });
    const checkout = checkoutRes.json<{ reference: string; amountMinor: number; currency: string }>();

    const whBody = Buffer.from(
      JSON.stringify({
        event: "charge.success",
        id: `evt-fin-${Date.now()}`,
        data: { reference: checkout.reference, amount: checkout.amountMinor, currency: checkout.currency, status: "success" },
      }),
      "utf8",
    );
    await harness.app.inject({
      method: "POST",
      url: "/api/v1/payments/webhooks/sandbox",
      headers: { "content-type": "application/json", "x-sandbox-signature": signSandboxWebhook(whBody) },
      payload: whBody,
    });

    const verifyRes = await harness.app.inject({
      method: "GET",
      url: `/api/v1/payments/verify/${checkout.reference}`,
      headers: { authorization: `Bearer ${payer.accessToken}` },
    });
    const txId = verifyRes.json<{ transaction: { id: string } }>().transaction.id;

    // FINANCE_ADMIN reads payments & issues refund (denied analytics)
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/api/v1/admin/analytics",
          headers: { authorization: `Bearer ${finance.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    const paymentsList = await harness.app.inject({
      method: "GET",
      url: "/api/v1/admin/payments",
      headers: { authorization: `Bearer ${finance.accessToken}` },
    });
    expect(paymentsList.statusCode).toBe(200);

    const refundRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/admin/refunds",
      headers: { authorization: `Bearer ${finance.accessToken}` },
      payload: {
        transactionId: txId,
        amountMinor: checkout.amountMinor,
        reason: "Customer requested cancellation",
      },
    });
    expect(refundRes.statusCode).toBe(200);
    expect(refundRes.json<{ transaction: { status: string } }>().transaction.status).toBe("REFUNDED");

    // SUPER_ADMIN updates public content & reads owner analytics without adding a 27th DB table
    const publicBaseline = (
      await harness.app.inject({ method: "GET", url: "/api/v1/content/public" })
    ).json<{
      pricing: Array<{ tier: string; segment: string; priceLabel: string; features: string[] }>;
      faq: Array<{ question: string; answer: string }>;
      aboutBvodac: { headline: string; summary: string; mission: string; ownershipStatement: string };
      terms: { version: string; updatedAt: string; summary: string };
    }>();

    const updatedContent = {
      ...publicBaseline,
      terms: { ...publicBaseline.terms, version: "1.1.0" },
    };
    const putContent = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/admin/content/public",
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: updatedContent,
    });
    expect(putContent.statusCode).toBe(200);
    expect(
      (await harness.app.inject({ method: "GET", url: "/api/v1/content/public" })).json<{
        terms: { version: string };
      }>().terms.version,
    ).toBe("1.1.0");

    const analyticsRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/admin/analytics",
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
    });
    expect(analyticsRes.statusCode).toBe(200);
    expect(
      analyticsRes.json<{ conversionEvents: { totalRegisteredUsers: number } }>().conversionEvents
        .totalRegisteredUsers,
    ).toBeGreaterThan(0);

    // Verify DB remains strictly at 26 public tables
    const tablesResult = await harness.db.execute(
      sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '__drizzle%'`,
    );
    expect(tablesResult.rows.length).toBe(26);
  });

  it("emits Server-Timing, Cache-Control policies, gzip compression, and modernized /docs landmarks", async () => {
    const docsRes = await harness.app.inject({
      method: "GET",
      url: "/docs",
      headers: { "accept-encoding": "gzip" },
    });
    expect(docsRes.statusCode).toBe(200);
    expect(docsRes.headers["server-timing"]).toMatch(/^app;dur=\d+\.\d$/);
    expect(docsRes.headers["cache-control"]).toBe("public, max-age=300");
    expect(docsRes.headers["content-encoding"]).toBe("gzip");
    expect(String(docsRes.headers["vary"] ?? "").toLowerCase()).toContain("accept-encoding");

    const decompressedHtml = gunzipSync(docsRes.rawPayload).toString("utf8");
    expect(decompressedHtml).toContain("Developer API Portal");
    expect(decompressedHtml).toContain('aria-label="API Domains"');
    expect(decompressedHtml).toContain('id="api-endpoints"');

    const openapiRes = await harness.app.inject({ method: "GET", url: "/api/v1/openapi.json" });
    expect(openapiRes.statusCode).toBe(200);
    expect(openapiRes.headers["cache-control"]).toBe("public, max-age=300");
    expect(openapiRes.headers["server-timing"]).toMatch(/^app;dur=/);

    const publicJobsRes = await harness.app.inject({ method: "GET", url: "/api/v1/jobs" });
    expect(publicJobsRes.statusCode).toBe(200);
    expect(publicJobsRes.headers["cache-control"]).toBe(
      "public, max-age=30, stale-while-revalidate=60",
    );

    const rootJsonRes = await harness.app.inject({
      method: "GET",
      url: "/",
      headers: { accept: "application/json" },
    });
    expect(rootJsonRes.statusCode).toBe(200);
    expect(rootJsonRes.json<{ docs: string; openapi: string }>().docs).toBe("/docs");
  });
});
