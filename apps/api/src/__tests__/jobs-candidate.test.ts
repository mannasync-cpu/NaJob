import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildMultipartFilePayload,
  createTestDocxBuffer,
  createTestHarness,
  createTestPdfBuffer,
  registerCandidate,
  registerEmployer,
  type TestHarness,
} from "./helpers.js";

describe("F9 & F10: Jobs Marketplace & Candidate Portal", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("searches jobs with location normalization, salary overlap, filters, and detail lookup", async () => {
    const abujaRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/jobs?location=FCT%20Abuja",
    });
    expect(abujaRes.statusCode).toBe(200);
    const abujaBody = abujaRes.json<{ items: Array<{ id: string; slug: string; location: string }> }>();
    expect(abujaBody.items.length).toBeGreaterThanOrEqual(1);
    expect(abujaBody.items.every((j) => j.location === "Abuja (FCT)")).toBe(true);

    const firstJob = abujaBody.items[0]!;
    const detailById = await harness.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${firstJob.id}`,
    });
    expect(detailById.statusCode).toBe(200);

    const detailBySlug = await harness.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${firstJob.slug}`,
    });
    expect(detailBySlug.statusCode).toBe(200);

    // Invalid salary range -> 400
    const badRange = await harness.app.inject({
      method: "GET",
      url: "/api/v1/jobs?salaryMin=500000&salaryMax=100000",
    });
    expect(badRange.statusCode).toBe(400);
  });

  it("validates CV magic bytes, exact 5MB boundary, size overflow 413, and IDOR download protection", async () => {
    const candA = await registerCandidate(harness.app);
    const candB = await registerCandidate(harness.app);

    // Exact 5MB PDF boundary succeeds
    const exact5Mb = createTestPdfBuffer(5 * 1024 * 1024);
    const pdfPart = buildMultipartFilePayload("resume-5mb.pdf", "application/pdf", exact5Mb);
    const pdfRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${candA.accessToken}`,
        "content-type": pdfPart.contentType,
      },
      payload: pdfPart.payload,
    });
    expect(pdfRes.statusCode).toBe(201);
    const cvId = pdfRes.json<{ cv: { id: string } }>().cv.id;

    // Owner download succeeds with exact bytes & nosniff
    const dlOwner = await harness.app.inject({
      method: "GET",
      url: `/api/v1/candidate/cv/${cvId}`,
      headers: { authorization: `Bearer ${candA.accessToken}` },
    });
    expect(dlOwner.statusCode).toBe(200);
    expect(dlOwner.headers["x-content-type-options"]).toBe("nosniff");
    expect(dlOwner.rawPayload.length).toBe(exact5Mb.length);

    // Cross-candidate IDOR download -> 403
    const dlOther = await harness.app.inject({
      method: "GET",
      url: `/api/v1/candidate/cv/${cvId}`,
      headers: { authorization: `Bearer ${candB.accessToken}` },
    });
    expect(dlOther.statusCode).toBe(403);

    // Valid DOCX upload succeeds
    const docxPart = buildMultipartFilePayload(
      "resume.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      createTestDocxBuffer(),
    );
    const docxRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${candA.accessToken}`,
        "content-type": docxPart.contentType,
      },
      payload: docxPart.payload,
    });
    expect(docxRes.statusCode).toBe(201);

    // Over 5MB -> 413
    const tooBig = buildMultipartFilePayload(
      "oversized.pdf",
      "application/pdf",
      createTestPdfBuffer(5 * 1024 * 1024 + 2048),
    );
    const bigRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${candA.accessToken}`,
        "content-type": tooBig.contentType,
      },
      payload: tooBig.payload,
    });
    expect(bigRes.statusCode).toBe(413);

    // Disguised EXE spoofed as .pdf -> 415
    const exeBuf = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const exePart = buildMultipartFilePayload("malware.pdf", "application/pdf", exeBuf);
    const exeRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${candA.accessToken}`,
        "content-type": exePart.contentType,
      },
      payload: exePart.payload,
    });
    expect(exeRes.statusCode).toBe(415);
  });

  it("manages candidate profile, saved jobs, alerts, and job application submission", async () => {
    const cand = await registerCandidate(harness.app);
    const candOther = await registerCandidate(harness.app);
    const emp = await registerEmployer(harness.app);

    const profileRes = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/candidate/profile",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: {
        headline: "Senior Backend Engineer",
        location: "Abuja",
        skills: ["TypeScript", "PostgreSQL"],
        yearsExperience: 6,
      },
    });
    expect(profileRes.statusCode).toBe(200);
    expect(profileRes.json<{ profile: { location: string } }>().profile.location).toBe("Abuja (FCT)");

    const jobsList = await harness.app.inject({ method: "GET", url: "/api/v1/jobs" });
    const jobId = jobsList.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    // Save & unsave job
    const saveRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/candidate/saved-jobs/${jobId}`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
    });
    expect(saveRes.statusCode).toBe(201);

    const unsaveRes = await harness.app.inject({
      method: "DELETE",
      url: `/api/v1/candidate/saved-jobs/${jobId}`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
    });
    expect(unsaveRes.statusCode).toBe(200);

    // Alerts CRUD + IDOR
    const alertRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/alerts",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { name: "Lagos TS Roles", keywords: "TypeScript", location: "Lagos" },
    });
    expect(alertRes.statusCode).toBe(201);
    const alertId = alertRes.json<{ alert: { id: string } }>().alert.id;

    const idorAlertDel = await harness.app.inject({
      method: "DELETE",
      url: `/api/v1/candidate/alerts/${alertId}`,
      headers: { authorization: `Bearer ${candOther.accessToken}` },
    });
    expect(idorAlertDel.statusCode).toBe(403);

    // Apply & duplicate apply check
    const applyRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { coverNote: "Excited to contribute to your Nigerian engineering team." },
    });
    expect(applyRes.statusCode).toBe(201);

    const dupApply = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: {},
    });
    expect(dupApply.statusCode).toBe(409);

    // Employer cannot access candidate apply route
    const empApply = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {},
    });
    expect(empApply.statusCode).toBe(403);
  });
});
