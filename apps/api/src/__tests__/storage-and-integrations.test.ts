import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dispatchToFrappeHr } from "../lib/frappe-bridge.js";
import { S3CompatibleObjectStore } from "../lib/s3-storage.js";
import { createCvStorageAdapter } from "../lib/uploads.js";
import {
  createTestHarness,
  loginAndVerifyPrivileged,
  registerCandidate,
  registerEmployer,
  type TestHarness,
} from "./helpers.js";

describe("GCS S3-Interop Storage, ATS Scorer, Academy Certificates & Frappe HR Bridge", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("signs AWS SigV4 requests and executes PUT/GET/DELETE against GCS S3 endpoint", async () => {
    const calls: Array<{ url: string; method: string; auth: string }> = [];
    const stored = new Map<string, Buffer>();

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: urlStr, method, auth: headers.Authorization ?? "" });

      if (method === "PUT") {
        const bodyBytes = init?.body as Uint8Array;
        stored.set(urlStr, Buffer.from(bodyBytes));
        return new Response(null, { status: 200 });
      }
      if (method === "GET") {
        const found = stored.get(urlStr);
        if (!found) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(found), { status: 200 });
      }
      if (method === "DELETE") {
        stored.delete(urlStr);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 405 });
    });

    const adapter = createCvStorageAdapter(
      {
        STORAGE_MODE: "s3",
        S3_ENDPOINT: "https://storage.googleapis.com",
        S3_REGION: "auto",
        S3_BUCKET: "bvodac-ng-cvs",
        S3_ACCESS_KEY_ID: "GOOG1E_TEST_HMAC_KEY",
        S3_SECRET_ACCESS_KEY: "super-secret-hmac-value",
      },
      harness.uploadDir,
      mockFetch as unknown as typeof fetch,
    );

    expect(adapter.mode).toBe("s3");
    const samplePdf = Buffer.from("%PDF-1.4\n%GCS-TEST", "utf8");
    const key = await adapter.save(".pdf", samplePdf, "application/pdf");
    expect(key.startsWith("cvs/")).toBe(true);
    expect(calls[0]?.url).toContain("https://storage.googleapis.com/bvodac-ng-cvs/cvs/");
    expect(calls[0]?.auth).toContain("AWS4-HMAC-SHA256 Credential=GOOG1E_TEST_HMAC_KEY/");

    const loaded = await adapter.read(key);
    expect(loaded.equals(samplePdf)).toBe(true);

    await adapter.deleteQuietly(key);
    await expect(adapter.read(key)).rejects.toThrow(/Stored CV file was not found/);

    const rawStore = new S3CompatibleObjectStore({
      endpoint: "https://storage.googleapis.com",
      region: "auto",
      bucket: "bvodac-ng-cvs",
      accessKeyId: "GOOG1E_TEST_HMAC_KEY",
      secretAccessKey: "super-secret-hmac-value",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(rawStore).toBeDefined();
  });

  it("scores CVs with deterministic ATS engine and exposes POST /api/v1/career-services/ats-score", async () => {
    const res = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/ats-score",
      payload: {
        targetRole: "Senior TypeScript FinTech Engineer",
        jobDescription:
          "Looking for TypeScript, Node.js, Fastify, PostgreSQL, Paystack webhooks, and CBN compliance experience in Lagos.",
        resumeText: `
          Adaeze Nwachukwu | adaeze@example.ng | Lagos, Nigeria
          Summary: Senior TypeScript engineer with 5 years building FinTech payment APIs.
          Skills: TypeScript, Node.js, Fastify, PostgreSQL, Paystack, Docker.
          Experience: Led migration reducing API latency by 42% and reconciled ₦250,000,000 monthly settlements with 99.98% uptime.
          Education: B.Sc Computer Science, University of Lagos (NYSC completed).
        `,
        experienceLevel: "SENIOR",
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      assessment: {
        overallScore: number;
        engine: string;
        matchedKeywords: string[];
        recommendations: string[];
        interviewPrepQuestions: string[];
        coverLetterAngles: string[];
      };
    }>();
    expect(body.assessment.engine).toBe("deterministic");
    expect(body.assessment.overallScore).toBeGreaterThanOrEqual(60);
    expect(body.assessment.matchedKeywords).toContain("typescript");
    expect(body.assessment.interviewPrepQuestions.length).toBeGreaterThanOrEqual(3);
    expect(body.assessment.coverLetterAngles.length).toBeGreaterThanOrEqual(2);
  });

  it("issues and verifies Academy completion certificates via API", async () => {
    const programsRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/academy/programs",
    });
    expect(programsRes.statusCode).toBe(200);
    const programs = programsRes.json<{ items: Array<{ id: string; title: string }> }>().items;
    expect(programs.length).toBe(10);

    const issueRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/academy/certificates/issue",
      payload: {
        programId: programs[0]!.id,
        participantName: "Chukwuma Okafor",
        email: "chukwuma@example.ng",
      },
    });
    expect(issueRes.statusCode).toBe(201);
    const issued = issueRes.json<{
      certificate: {
        certificateCode: string;
        participantName: string;
        programTitle: string;
        verificationHash: string;
      };
    }>().certificate;
    expect(issued.certificateCode).toMatch(/^NAJOB-CERT-\d{4}-[0-9A-F]{8}$/);
    expect(issued.participantName).toBe("Chukwuma Okafor");
    expect(issued.verificationHash).toHaveLength(64);

    const verifyRes = await harness.app.inject({
      method: "GET",
      url: `/api/v1/academy/certificates/${issued.certificateCode}`,
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json<{ certificate: { certificateCode: string } }>().certificate.certificateCode).toBe(
      issued.certificateCode,
    );
  });

  it("pushes hired candidates to Frappe HR bridge (sandbox mode + mocked live Frappe endpoint)", async () => {
    const emp = await registerEmployer(harness.app);
    const cand = await registerCandidate(harness.app);
    const superAdmin = await loginAndVerifyPrivileged(harness.app, "superadmin@bvodac.internal");

    const kybRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-776655",
        contactPersonName: "Bisi Balogun",
        contactPhone: "+2348039991122",
      },
    });
    expect(kybRes.statusCode).toBe(200);
    const employerId = kybRes.json<{ employer: { id: string } }>().employer.id;
    const verifyEmpRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: { decision: "VERIFIED", notes: "CAC confirmed" },
    });
    expect(verifyEmpRes.statusCode).toBe(200);

    const jobRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Payroll & People Operations Lead",
        description: "Manage Nigerian payroll, PenCom, NHF, and employee relations.",
        requirements: "4+ years Nigerian HRIS and NTA 2025 PAYE compliance experience.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(jobRes.statusCode).toBe(201);
    const jobId = jobRes.json<{ job: { id: string } }>().job.id;
    const modRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: { decision: "APPROVED", reason: "Verified listing" },
    });
    expect(modRes.statusCode).toBe(200);

    const applyRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { coverNote: "Experienced with Nigerian statutory payroll." },
    });
    const appId = applyRes.json<{ application: { id: string } }>().application.id;

    const onboardRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/employer/applications/${appId}/onboard-hris`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        department: "People Operations",
        grossMonthlySalaryMinor: 75000000,
        currency: "NGN",
        workLocation: "Lagos",
      },
    });
    expect(onboardRes.statusCode).toBe(200);
    const onboarding = onboardRes.json<{
      onboarding: { status: string; frappeReference: string; designation: string };
    }>().onboarding;
    expect(onboarding.status).toBe("QUEUED_SANDBOX");
    expect(onboarding.frappeReference).toMatch(/^FRAPPE-SANDBOX-/);

    const mockFrappeFetch = vi.fn(async () =>
      new Response(JSON.stringify({ message: { onboarding_id: "EMP-ONB-2026-00012" } }), {
        status: 200,
      }),
    );
    const liveResult = await dispatchToFrappeHr(
      {
        FRAPPE_HR_URL: "https://hr.bvodac.ng",
        FRAPPE_HR_API_KEY: "key123",
        FRAPPE_HR_API_SECRET: "secret456",
      },
      {
        applicationId: appId,
        candidateName: "Adaeze Test",
        candidateEmail: "ada@example.ng",
        companyName: "BVODAC Client Ltd",
        jobTitle: "Payroll Lead",
        onboarding: { currency: "NGN" },
      },
      mockFrappeFetch as unknown as typeof fetch,
    );
    expect(liveResult.status).toBe("SYNCED");
    expect(liveResult.frappeReference).toBe("EMP-ONB-2026-00012");
  });
});
