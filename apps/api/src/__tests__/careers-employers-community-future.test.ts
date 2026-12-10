import { BRAND_CONFIG } from "@xjobs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildMultipartFilePayload,
  createTestHarness,
  createTestPdfBuffer,
  loginAndVerifyPrivileged,
  registerCandidate,
  registerEmployer,
  type TestHarness,
} from "./helpers.js";

describe("F11, F12, F13 & F14: Career Services, Employers, Talent/Community & Future Activation", () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it("enforces server-authoritative pricing and ownership on career service orders", async () => {
    const candA = await registerCandidate(harness.app);
    const candB = await registerCandidate(harness.app);

    const catRes = await harness.app.inject({ method: "GET", url: "/api/v1/career-services" });
    expect(catRes.statusCode).toBe(200);
    const services = catRes.json<{ items: Array<{ id: string; priceMinor: number }> }>().items;
    expect(services.length).toBeGreaterThanOrEqual(6);
    const chosen = services[0]!;

    const orderRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/career-services/orders",
      headers: { authorization: `Bearer ${candA.accessToken}` },
      payload: {
        serviceId: chosen.id,
        targetRole: "Staff Backend Engineer",
        amountMinor: 1,
        paymentStatus: "PAID",
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const order = orderRes.json<{
      order: { id: string; amountMinor: number; paymentStatus: string };
    }>().order;
    expect(order.amountMinor).toBe(chosen.priceMinor);
    expect(order.paymentStatus).toBe("UNPAID");

    const idorRes = await harness.app.inject({
      method: "GET",
      url: `/api/v1/career-services/orders/${order.id}`,
      headers: { authorization: `Bearer ${candB.accessToken}` },
    });
    expect(idorRes.statusCode).toBe(403);
  });

  it("enforces employer KYB verification gate, job moderation lifecycle, applicant CV access & shortlisting, bulk recruitment, and billing", async () => {
    const emp = await registerEmployer(harness.app);
    const otherEmp = await registerEmployer(harness.app);
    const cand = await registerCandidate(harness.app);
    const superAdmin = await loginAndVerifyPrivileged(
      harness.app,
      "superadmin@bvodac.internal",
    );

    // Unverified employer blocked from posting jobs
    const blockedJob = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Senior Cloud Architect",
        description: "Lead cloud architecture across Lagos and Abuja operations.",
        requirements: "5+ years AWS, Kubernetes, and distributed systems.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(blockedJob.statusCode).toBe(403);

    // Submit KYB verification
    const kybRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/verification",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        cacNumber: "RC-9988776",
        tinNumber: "TIN-1002003",
        contactPersonName: "Tolu Ogunleye",
        contactPhone: "+2348092345678",
      },
    });
    expect(kybRes.statusCode).toBe(200);
    const employerId = kybRes.json<{ employer: { id: string } }>().employer.id;

    // Admin verifies employer
    const verifyEmp = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/employers/${employerId}/verify`,
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: { decision: "VERIFIED", notes: "CAC confirmed" },
    });
    expect(verifyEmp.statusCode).toBe(200);

    // Verified employer posts job -> starts PENDING_APPROVAL
    const createJob = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/jobs",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        title: "Principal Platform Engineer",
        description: "Design resilient Nigerian payment and recruitment APIs at scale.",
        requirements: "6+ years Node.js, TypeScript, and PostgreSQL experience.",
        industry: "Technology & Software",
        location: "Lagos",
        salaryMin: 1_200_000,
        salaryMax: 1_800_000,
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      },
    });
    expect(createJob.statusCode).toBe(201);
    const jobId = createJob.json<{ job: { id: string; status: string } }>().job.id;
    expect(createJob.json<{ job: { status: string } }>().job.status).toBe("PENDING_APPROVAL");

    // Employer cannot self-approve job
    const selfApprove = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/employer/jobs/${jobId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { status: "APPROVED" },
    });
    expect(selfApprove.statusCode).toBe(400);

    // Admin approves job
    const modRes = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/admin/jobs/${jobId}/moderate`,
      headers: { authorization: `Bearer ${superAdmin.accessToken}` },
      payload: { decision: "APPROVED", reason: "Verified listing" },
    });
    expect(modRes.statusCode).toBe(200);

    // Candidate uploads CV & applies
    const pdfPart = buildMultipartFilePayload(
      "cand-cv.pdf",
      "application/pdf",
      createTestPdfBuffer(),
    );
    const cvRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/candidate/cv",
      headers: {
        authorization: `Bearer ${cand.accessToken}`,
        "content-type": pdfPart.contentType,
      },
      payload: pdfPart.payload,
    });
    const cvId = cvRes.json<{ cv: { id: string } }>().cv.id;

    const applyRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/apply`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { cvFileId: cvId, coverNote: "Applying with CV" },
    });
    expect(applyRes.statusCode).toBe(201);
    const appId = applyRes.json<{ application: { id: string } }>().application.id;

    // Owning employer can view applicants & download CV; other employer gets 403
    const appsList = await harness.app.inject({
      method: "GET",
      url: `/api/v1/employer/jobs/${jobId}/applications`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    expect(appsList.statusCode).toBe(200);
    expect(appsList.json<{ items: Array<{ id: string }> }>().items).toHaveLength(1);

    const empCvDownload = await harness.app.inject({
      method: "GET",
      url: `/api/v1/candidate/cv/${cvId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    expect(empCvDownload.statusCode).toBe(200);

    const otherEmpCvDownload = await harness.app.inject({
      method: "GET",
      url: `/api/v1/candidate/cv/${cvId}`,
      headers: { authorization: `Bearer ${otherEmp.accessToken}` },
    });
    expect(otherEmpCvDownload.statusCode).toBe(403);

    // Shortlist applicant -> triggers status email
    const shortlist = await harness.app.inject({
      method: "PATCH",
      url: `/api/v1/employer/applications/${appId}`,
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: { status: "SHORTLISTED", employerNotes: "Strong PostgreSQL background" },
    });
    expect(shortlist.statusCode).toBe(200);
    expect(
      harness.emailAdapter
        .getSentEmails()
        .some((m) => m.message.to === cand.email && m.message.subject.includes("SHORTLISTED")),
    ).toBe(true);

    // Bulk recruitment & billing
    const bulkRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/employer/bulk-recruitment",
      headers: { authorization: `Bearer ${emp.accessToken}` },
      payload: {
        mode: "BULK",
        rolesCount: 15,
        targetIndustries: ["Technology & Software"],
        locations: ["Lagos", "Abuja (FCT)"],
        timeline: "Q1 2026",
        brief: "Hiring 15 full-stack engineers for regional expansion.",
      },
    });
    expect(bulkRes.statusCode).toBe(201);

    const billingRes = await harness.app.inject({
      method: "GET",
      url: "/api/v1/employer/billing",
      headers: { authorization: `Bearer ${emp.accessToken}` },
    });
    expect(billingRes.statusCode).toBe(200);
    expect(billingRes.json<{ subscriptionTier: string }>().subscriptionTier).toBe("SME_FREE");
  });

  it("supports talent network consent gating, community posts/comments, contact enquiries, and future-activation workflows", async () => {
    const cand = await registerCandidate(harness.app, {
      consents: { privacyNotice: true, talentNetwork: false, jobAlerts: false },
    });

    // Talent network blocked without consent
    const blockedTalent = await harness.app.inject({
      method: "PUT",
      url: "/api/v1/talent-network/profile",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: {
        headline: "DevOps Lead",
        skills: ["Docker", "Terraform"],
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "SENIOR",
        isVisible: true,
      },
    });
    expect(blockedTalent.statusCode).toBe(403);

    // Public directory returns seeded visible talent
    const talentDir = await harness.app.inject({
      method: "GET",
      url: "/api/v1/talent-network?location=Lagos",
    });
    expect(talentDir.statusCode).toBe(200);
    expect(talentDir.json<{ items: unknown[] }>().items.length).toBeGreaterThanOrEqual(1);

    // Community posts & comments
    const postRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/community/posts",
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: {
        title: "Remote Engineering Compensation Benchmarks in Nigeria",
        body: "Sharing practical salary benchmarks for Lagos and Abuja engineers.",
        category: "INDUSTRY_INSIGHT",
      },
    });
    expect(postRes.statusCode).toBe(201);
    const postId = postRes.json<{ post: { id: string } }>().post.id;

    const commentRes = await harness.app.inject({
      method: "POST",
      url: `/api/v1/community/posts/${postId}/comments`,
      headers: { authorization: `Bearer ${cand.accessToken}` },
      payload: { body: "Very helpful breakdown for mid-level engineers." },
    });
    expect(commentRes.statusCode).toBe(201);

    const feedRes = await harness.app.inject({ method: "GET", url: "/api/v1/community/posts" });
    expect(feedRes.statusCode).toBe(200);
    expect(feedRes.json<{ items: Array<{ id: string }> }>().items.some((p) => p.id === postId)).toBe(
      true,
    );

    // Contact enquiry
    const contactRes = await harness.app.inject({
      method: "POST",
      url: "/api/v1/enquiries/contact",
      payload: {
        fullName: "Ibrahim Musa",
        email: "ibrahim.contact@example.ng",
        subject: "Enterprise Support Question",
        message: `Interested in ${BRAND_CONFIG.productName} enterprise recruitment onboarding.`,
      },
    });
    expect(contactRes.statusCode).toBe(201);

    // Future-activation endpoints
    const academyList = await harness.app.inject({ method: "GET", url: "/api/v1/academy/programs" });
    expect(academyList.statusCode).toBe(200);
    const programId = academyList.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const academyBook = await harness.app.inject({
      method: "POST",
      url: "/api/v1/academy/bookings",
      payload: {
        programId,
        fullName: "Aisha Lawal",
        email: "aisha.academy@example.ng",
        participantCount: 10,
        deliveryMode: "HYBRID",
      },
    });
    expect(academyBook.statusCode).toBe(201);

    const hrList = await harness.app.inject({ method: "GET", url: "/api/v1/hr-solutions/packages" });
    expect(hrList.statusCode).toBe(200);
    const packageId = hrList.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const hrEnq = await harness.app.inject({
      method: "POST",
      url: "/api/v1/hr-solutions/enquiries",
      payload: {
        packageId,
        fullName: "Aisha Lawal",
        email: "aisha.hr@example.ng",
        message: "Need employee handbook and onboarding framework for 35 staff.",
      },
    });
    expect(hrEnq.statusCode).toBe(201);

    const partList = await harness.app.inject({ method: "GET", url: "/api/v1/partnerships/tiers" });
    expect(partList.statusCode).toBe(200);
    const tierId = partList.json<{ items: Array<{ id: string }> }>().items[0]!.id;

    const partBook = await harness.app.inject({
      method: "POST",
      url: "/api/v1/partnerships/bookings",
      payload: {
        tierId,
        fullName: "Kemi Adeyemi",
        email: "kemi.partner@example.ng",
        organisation: "Lagos Tech Hub",
      },
    });
    expect(partBook.statusCode).toBe(201);

    // Unknown programId -> 404
    const badProgram = await harness.app.inject({
      method: "POST",
      url: "/api/v1/academy/enquiries",
      payload: {
        programId: "00000000-0000-4000-8000-000000000999",
        fullName: "Test User",
        email: "bad.prog@example.ng",
        message: "Testing unknown academy program reference.",
      },
    });
    expect(badProgram.statusCode).toBe(404);
  });

  it("requires a non-empty moderation reason when rejecting a job posting via PATCH /api/v1/admin/jobs/:id/moderate", async () => {
    const localHarness = await createTestHarness();
    try {
      const emp = await registerEmployer(localHarness.app);
      const superAdmin = await loginAndVerifyPrivileged(localHarness.app, "superadmin@bvodac.internal");

      const empProfileRes = await localHarness.app.inject({
        method: "GET",
        url: "/api/v1/employer/profile",
        headers: { authorization: `Bearer ${emp.accessToken}` },
      });
      const employerId = empProfileRes.json<{ profile: { id: string } }>().profile.id;

      const verifyRes = await localHarness.app.inject({
        method: "PATCH",
        url: `/api/v1/admin/employers/${employerId}/verify`,
        headers: { authorization: `Bearer ${superAdmin.accessToken}` },
        payload: { decision: "VERIFIED" },
      });
      expect(verifyRes.statusCode).toBe(200);

      const postRes = await localHarness.app.inject({
        method: "POST",
        url: "/api/v1/employer/jobs",
        headers: { authorization: `Bearer ${emp.accessToken}` },
        payload: {
          title: "Moderation Reason Guard Engineer",
          description: "Build reliable backend infrastructure for Nigerian payments.",
          requirements: "3+ years TypeScript and PostgreSQL experience.",
          industry: "Technology & Software",
          location: "Lagos",
          experienceLevel: "MID",
          employmentType: "FULL_TIME",
          workMode: "HYBRID",
        },
      });
      expect(postRes.statusCode).toBe(201);
      const jobId = postRes.json<{ job: { id: string } }>().job.id;

      // Missing or whitespace reason on REJECTED -> 400
      for (const badPayload of [{ decision: "REJECTED" }, { decision: "REJECTED", reason: "   " }]) {
        const rejectNoReason = await localHarness.app.inject({
          method: "PATCH",
          url: `/api/v1/admin/jobs/${jobId}/moderate`,
          headers: { authorization: `Bearer ${superAdmin.accessToken}` },
          payload: badPayload,
        });
        expect(rejectNoReason.statusCode).toBe(400);
      }

      // Valid rejection reason -> 200
      const rejectWithReason = await localHarness.app.inject({
        method: "PATCH",
        url: `/api/v1/admin/jobs/${jobId}/moderate`,
        headers: { authorization: `Bearer ${superAdmin.accessToken}` },
        payload: { decision: "REJECTED", reason: "Salary range is missing." },
      });
      expect(rejectWithReason.statusCode).toBe(200);
      expect(rejectWithReason.json<{ job: { status: string } }>().job.status).toBe("REJECTED");
    } finally {
      await localHarness.close();
    }
  });
});
