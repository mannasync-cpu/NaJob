import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { CheckoutModal } from "../components/CheckoutModal";
import { setAuthSession } from "../lib/storage";
import {
  installFetchMock,
  jsonResponse,
  SAMPLE_CANDIDATE_USER,
  SAMPLE_EMPLOYER_USER,
} from "./test-helpers";

describe("Career Services, Employer Portal & Payments workflows", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders career services, creates order, runs checkout, verifies payment, and displays INV-* invoice", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });
    const serviceId = "55555555-5555-4555-8555-555555555555";
    const orderId = "66666666-6666-4666-8666-666666666666";

    let orderPaid = false;
    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own", "career_orders:manage_own"],
        });
      }
      if (url.endsWith("/api/v1/career-services")) {
        return jsonResponse({
          items: [
            {
              id: serviceId,
              slug: "ats-cv-rewrite",
              title: "ATS-Friendly CV Optimisation",
              category: "ATS_CV",
              description: "Tailored Nigerian & international ATS resume rewrite.",
              deliverables: ["ATS-scored DOCX & PDF", "Keyword matrix"],
              priceMinor: 2500000,
              currency: "NGN",
              turnaroundDays: 3,
              isActive: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/career-services/orders") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          items: orderPaid
            ? [
                {
                  id: orderId,
                  orderNumber: "ORD-2026-0001",
                  userId: SAMPLE_CANDIDATE_USER.id,
                  serviceId,
                  serviceTitle: "ATS-Friendly CV Optimisation",
                  cvFileId: null,
                  amountMinor: 2500000,
                  currency: "NGN",
                  paymentStatus: "PAID",
                  deliveryStatus: "IN_PROGRESS",
                  targetRole: "Backend Engineer",
                  notes: null,
                  deliveryNotes: "Draft in review",
                  deliverableUrl: null,
                  createdAt: "2026-02-01T00:00:00.000Z",
                  updatedAt: "2026-02-01T00:00:00.000Z",
                },
              ]
            : [],
        });
      }
      if (url.endsWith("/api/v1/career-services/orders") && init.method === "POST") {
        return jsonResponse(
          {
            order: {
              id: orderId,
              orderNumber: "ORD-2026-0001",
              userId: SAMPLE_CANDIDATE_USER.id,
              serviceId,
              serviceTitle: "ATS-Friendly CV Optimisation",
              cvFileId: null,
              amountMinor: 2500000,
              currency: "NGN",
              paymentStatus: "UNPAID",
              deliveryStatus: "PENDING",
              targetRole: "Backend Engineer",
              notes: null,
              deliveryNotes: null,
              deliverableUrl: null,
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/payments/checkout")) {
        return jsonResponse(
          {
            reference: "PAY-REF-2026-01",
            authorizationUrl: "http://localhost:4000/sandbox/pay/PAY-REF-2026-01",
            provider: "sandbox",
            amountMinor: 2500000,
            currency: "NGN",
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/payments/verify/PAY-REF-2026-01")) {
        orderPaid = true;
        return jsonResponse({
          status: "PAID",
          reference: "PAY-REF-2026-01",
          transaction: {
            id: "tx-1",
            userId: SAMPLE_CANDIDATE_USER.id,
            reference: "PAY-REF-2026-01",
            provider: "sandbox",
            providerReference: "SBX-1",
            entityType: "CAREER_ORDER",
            entityId: orderId,
            amountMinor: 2500000,
            currency: "NGN",
            status: "PAID",
            authorizationUrl: null,
            verifiedAt: "2026-02-01T00:05:00.000Z",
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:05:00.000Z",
          },
          invoice: {
            id: "inv-1",
            transactionId: "tx-1",
            userId: SAMPLE_CANDIDATE_USER.id,
            invoiceNumber: "INV-2026-0001",
            fiscalYear: 2026,
            sequenceNumber: 1,
            customerName: SAMPLE_CANDIDATE_USER.fullName,
            customerEmail: SAMPLE_CANDIDATE_USER.email,
            lineItems: [
              {
                description: "ATS-Friendly CV Optimisation",
                quantity: 1,
                unitPriceMinor: 2500000,
                totalMinor: 2500000,
              },
            ],
            subtotalMinor: 2500000,
            taxMinor: 0,
            totalMinor: 2500000,
            currency: "NGN",
            status: "ISSUED",
            isAnonymized: false,
            anonymizedAt: null,
            issuedAt: "2026-02-01T00:05:00.000Z",
          },
        });
      }
      return jsonResponse({});
    });

    render(<App initialRoute="careers" />);

    expect(await screen.findByText("ATS-Friendly CV Optimisation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Order Service/i }));

    fireEvent.change(screen.getByLabelText(/Target Role/i), {
      target: { value: "Backend Engineer" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Order & Checkout/i }));

    expect(await screen.findByText(/Checkout: ORD-2026-0001/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Initialize Checkout/i }));

    expect(await screen.findByText(/Reference: PAY-REF-2026-01/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Verify Payment & Issue Invoice/i }));

    expect(await screen.findByText("INV-2026-0001")).toBeTruthy();
    const checkoutCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).endsWith("/api/v1/payments/checkout"),
    );
    expect(JSON.parse(String(checkoutCall![1]?.body))).toMatchObject({
      entityType: "CAREER_ORDER",
      entityId: orderId,
    });
  });

  it("handles Employer KYB gating, job posting when VERIFIED, applicant shortlisting, bulk recruitment, and subscription upgrade", async () => {
    setAuthSession({ accessToken: "emp-jwt", user: SAMPLE_EMPLOYER_USER });
    const employerId = "77777777-7777-4777-8777-777777777777";
    const jobId = "88888888-8888-4888-8888-888888888888";
    const appId = "99999999-9999-4999-8999-999999999999";

    let verificationStatus: "UNSUBMITTED" | "PENDING" | "VERIFIED" = "UNSUBMITTED";
    const employerJobs: unknown[] = [];

    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_EMPLOYER_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["employer:manage_own", "employer:post_jobs"],
        });
      }
      if (url.endsWith("/api/v1/employer/profile")) {
        return jsonResponse({
          profile: {
            id: employerId,
            ownerUserId: SAMPLE_EMPLOYER_USER.id,
            companyName: "Victoria Island FinTech Ltd",
            slug: "vi-fintech",
            industry: "Banking, Finance & FinTech",
            companySize: "MID_51_250",
            website: "https://vifintech.example.ng",
            location: "Lagos",
            description: "Payment infrastructure",
            cacNumber: "RC-123456",
            tinNumber: "TIN-123456",
            contactPersonName: "Funke Adewale",
            contactPhone: "+2348032223344",
            verificationStatus,
            verificationNotes: null,
            verifiedAt: verificationStatus === "VERIFIED" ? "2026-02-01T00:00:00.000Z" : null,
            subscriptionTier: "SME_FREE",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/employer/verification") && init.method === "POST") {
        verificationStatus = "PENDING";
        return jsonResponse({
          employer: {
            id: employerId,
            ownerUserId: SAMPLE_EMPLOYER_USER.id,
            companyName: "Victoria Island FinTech Ltd",
            slug: "vi-fintech",
            industry: "Banking, Finance & FinTech",
            companySize: "MID_51_250",
            website: "https://vifintech.example.ng",
            location: "Lagos",
            description: "Payment infrastructure",
            cacNumber: "RC-123456",
            tinNumber: "TIN-123456",
            contactPersonName: "Funke Adewale",
            contactPhone: "+2348032223344",
            verificationStatus: "PENDING",
            verificationNotes: null,
            verifiedAt: null,
            subscriptionTier: "SME_FREE",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/employer/jobs") && (!init.method || init.method === "GET")) {
        return jsonResponse({ items: employerJobs });
      }
      if (url.endsWith("/api/v1/employer/jobs") && init.method === "POST") {
        const created = {
          id: jobId,
          employerId,
          title: "Cloud Platform Engineer",
          slug: "cloud-platform-engineer",
          description: "Manage Kubernetes and PostgreSQL clusters in Lagos.",
          requirements: "5+ years Linux, Docker, PostgreSQL experience.",
          industry: "Technology & Software",
          location: "Lagos",
          salaryMin: 900000,
          salaryMax: 1300000,
          salaryCurrency: "NGN",
          salaryPeriod: "MONTHLY",
          experienceLevel: "SENIOR",
          employmentType: "FULL_TIME",
          workMode: "HYBRID",
          status: "PENDING_APPROVAL",
          moderationReason: null,
          applicationDeadline: null,
          publishedAt: null,
          createdAt: "2026-02-01T00:00:00.000Z",
          updatedAt: "2026-02-01T00:00:00.000Z",
        };
        employerJobs.push(created);
        return jsonResponse({ job: created }, 201);
      }
      if (url.endsWith(`/api/v1/employer/jobs/${jobId}/applications`)) {
        return jsonResponse({
          items: [
            {
              id: appId,
              jobId,
              candidateId: SAMPLE_CANDIDATE_USER.id,
              candidateName: "Adaeze Nwachukwu",
              candidateEmail: "adaeze@example.ng",
              cvFileId: null,
              coverNote: "Experienced in FinTech APIs.",
              expectedSalaryMinor: 110000000,
              currency: "NGN",
              status: "SUBMITTED",
              employerNotes: null,
              appliedAt: "2026-02-02T00:00:00.000Z",
              updatedAt: "2026-02-02T00:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith(`/api/v1/employer/applications/${appId}`) && init.method === "PATCH") {
        return jsonResponse({
          application: {
            id: appId,
            jobId,
            candidateId: SAMPLE_CANDIDATE_USER.id,
            candidateName: "Adaeze Nwachukwu",
            candidateEmail: "adaeze@example.ng",
            cvFileId: null,
            coverNote: "Experienced in FinTech APIs.",
            expectedSalaryMinor: 110000000,
            currency: "NGN",
            status: "SHORTLISTED",
            employerNotes: "Strong systems background",
            appliedAt: "2026-02-02T00:00:00.000Z",
            updatedAt: "2026-02-03T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/employer/bulk-recruitment") && init.method === "POST") {
        return jsonResponse(
          {
            request: {
              id: "bulk-1",
              userId: SAMPLE_EMPLOYER_USER.id,
              domain: "BULK_RECRUITMENT",
              submissionType: "BOOKING",
              referenceEntityId: employerId,
              fullName: SAMPLE_EMPLOYER_USER.fullName,
              email: SAMPLE_EMPLOYER_USER.email,
              phone: SAMPLE_EMPLOYER_USER.phone,
              organisation: "Victoria Island FinTech Ltd",
              subject: "BULK recruitment (10 roles)",
              message: "Need 10 field compliance officers.",
              preferredDate: null,
              participantCount: 10,
              deliveryMode: null,
              metadata: null,
              status: "NEW",
              adminNotes: null,
              createdAt: "2026-02-02T00:00:00.000Z",
              updatedAt: "2026-02-02T00:00:00.000Z",
            },
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/employer/billing")) {
        return jsonResponse({
          subscriptionTier: "SME_FREE",
          subscriptionStatus: "ACTIVE",
          transactions: [],
          invoices: [],
        });
      }
      if (url.endsWith("/api/v1/payments/checkout")) {
        return jsonResponse(
          {
            reference: "SUB-REF-01",
            authorizationUrl: "http://localhost:4000/sandbox/pay/SUB-REF-01",
            provider: "sandbox",
            amountMinor: 2500000,
            currency: "NGN",
          },
          201,
        );
      }
      return jsonResponse({});
    });

    // 1. KYB submission on overview
    const { unmount } = render(<App initialRoute="employer-overview" />);
    expect(await screen.findByText(/KYB Status: UNSUBMITTED/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Submit KYB Verification/i }));
    expect(await screen.findByText(/KYB verification submitted/i)).toBeTruthy();

    // 2. Jobs screen gated while PENDING
    fireEvent.click(screen.getByRole("button", { name: /Manage Jobs/i }));
    const postBtn = (await screen.findByRole("button", { name: /Post New Job/i })) as HTMLButtonElement;
    expect(postBtn.disabled).toBe(true);
    unmount();

    // 3. Once VERIFIED, employer can post job and shortlist applicant
    verificationStatus = "VERIFIED";
    const view2 = render(<App initialRoute="employer-jobs" />);
    await waitFor(() => {
      const btn = screen.getAllByRole("button", { name: /Post New Job/i })[0] as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Post New Job/i })[0]!);
    const titleInput = screen.getByLabelText(/Job Title/i);
    fireEvent.change(titleInput, {
      target: { value: "Cloud Platform Engineer" },
    });
    const jobFormTextareas = titleInput.closest("form")!.querySelectorAll("textarea");
    fireEvent.change(jobFormTextareas[0]!, {
      target: { value: "Manage Kubernetes and PostgreSQL clusters in Lagos." },
    });
    fireEvent.change(jobFormTextareas[1]!, {
      target: { value: "5+ years Linux, Docker, PostgreSQL experience." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Job/i }));

    expect(await screen.findByText("Cloud Platform Engineer")).toBeTruthy();

    // Shortlist applicant
    fireEvent.click(screen.getAllByRole("button", { name: /Applicants/i })[0]!);
    expect(await screen.findByText("Adaeze Nwachukwu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review \/ Shortlist/i }));
    fireEvent.change(screen.getByLabelText(/Application Stage/i), {
      target: { value: "SHORTLISTED" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Decision/i }));
    expect(await screen.findByText("SHORTLISTED")).toBeTruthy();

    // Billing & Bulk Recruitment
    fireEvent.click(screen.getByRole("button", { name: /Billing/i }));
    expect(await screen.findByText(/Bulk & Project Recruitment/i)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Describe roles/i), {
      target: { value: "Need 10 field compliance officers across Lagos and Abuja." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Request Bulk \/ Project Recruitment/i }));
    expect(await screen.findByText(/Pending Quote/i)).toBeTruthy();

    // Subscription checkout for SME_GROWTH
    fireEvent.click(screen.getByRole("button", { name: /Upgrade: SME Growth/i }));
    fireEvent.click(screen.getByRole("button", { name: /Initialize Checkout/i }));
    expect(await screen.findByText(/Reference: SUB-REF-01/i)).toBeTruthy();

    const subCheckout = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith("/api/v1/payments/checkout") &&
        String(init?.body).includes("SME_GROWTH"),
    );
    expect(subCheckout).toBeTruthy();
    view2.unmount();
  });

  it("handles CheckoutModal INITIALIZED (pending) with re-verify and FAILED status with retry", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });
    const orderId = "66666666-6666-4666-8666-666666666666";
    const onVerified = vi.fn();
    let verifyCount = 0;

    installFetchMock((url) => {
      if (url.endsWith("/api/v1/payments/checkout")) {
        return jsonResponse(
          {
            reference: "PAY-REF-PENDING-01",
            authorizationUrl: "http://localhost:4000/sandbox/pay/PAY-REF-PENDING-01",
            provider: "sandbox",
            amountMinor: 2500000,
            currency: "NGN",
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/payments/verify/PAY-REF-PENDING-01")) {
        verifyCount += 1;
        if (verifyCount === 1) {
          return jsonResponse({
            status: "INITIALIZED",
            reference: "PAY-REF-PENDING-01",
            transaction: {
              id: "tx-pending",
              userId: SAMPLE_CANDIDATE_USER.id,
              reference: "PAY-REF-PENDING-01",
              provider: "sandbox",
              providerReference: null,
              entityType: "CAREER_ORDER",
              entityId: orderId,
              amountMinor: 2500000,
              currency: "NGN",
              status: "INITIALIZED",
              authorizationUrl: "http://localhost:4000/sandbox/pay/PAY-REF-PENDING-01",
              verifiedAt: null,
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
            invoice: null,
          });
        }
        return jsonResponse({
          status: "PAID",
          reference: "PAY-REF-PENDING-01",
          transaction: {
            id: "tx-pending",
            userId: SAMPLE_CANDIDATE_USER.id,
            reference: "PAY-REF-PENDING-01",
            provider: "sandbox",
            providerReference: "SBX-99",
            entityType: "CAREER_ORDER",
            entityId: orderId,
            amountMinor: 2500000,
            currency: "NGN",
            status: "PAID",
            authorizationUrl: null,
            verifiedAt: "2026-02-01T00:05:00.000Z",
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:05:00.000Z",
          },
          invoice: {
            id: "inv-99",
            transactionId: "tx-pending",
            userId: SAMPLE_CANDIDATE_USER.id,
            invoiceNumber: "INV-2026-0099",
            fiscalYear: 2026,
            sequenceNumber: 99,
            customerName: SAMPLE_CANDIDATE_USER.fullName,
            customerEmail: SAMPLE_CANDIDATE_USER.email,
            lineItems: [
              {
                description: "ATS CV",
                quantity: 1,
                unitPriceMinor: 2500000,
                totalMinor: 2500000,
              },
            ],
            subtotalMinor: 2500000,
            taxMinor: 0,
            totalMinor: 2500000,
            currency: "NGN",
            status: "ISSUED",
            isAnonymized: false,
            anonymizedAt: null,
            issuedAt: "2026-02-01T00:05:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/payments/verify/PAY-REF-FAIL-01")) {
        return jsonResponse({
          status: "FAILED",
          reference: "PAY-REF-FAIL-01",
          transaction: {
            id: "tx-fail",
            userId: SAMPLE_CANDIDATE_USER.id,
            reference: "PAY-REF-FAIL-01",
            provider: "sandbox",
            providerReference: null,
            entityType: "CAREER_ORDER",
            entityId: orderId,
            amountMinor: 2500000,
            currency: "NGN",
            status: "FAILED",
            authorizationUrl: null,
            verifiedAt: null,
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
          invoice: null,
        });
      }
      return jsonResponse({});
    });

    const { unmount } = render(
      <CheckoutModal
        open
        onClose={() => {}}
        title="Checkout Pending Test"
        entityType="CAREER_ORDER"
        entityId={orderId}
        onVerified={onVerified}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Initialize Checkout/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Verify Payment & Issue Invoice/i }));

    // INITIALIZED -> Payment Pending warning + Check Verification Again button, NOT Payment Verified
    expect(await screen.findByText("Payment Pending")).toBeTruthy();
    expect(screen.queryByText("Payment Verified")).toBeNull();
    expect(onVerified).not.toHaveBeenCalled();

    const recheckBtn = screen.getByRole("button", { name: /Check Verification Again/i });
    expect((recheckBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(recheckBtn);

    expect(await screen.findByText("Payment Verified")).toBeTruthy();
    expect(screen.getByText("INV-2026-0099")).toBeTruthy();
    expect(onVerified).toHaveBeenCalledTimes(1);
    unmount();

    // FAILED status path
    installFetchMock((url) => {
      if (url.endsWith("/api/v1/payments/checkout")) {
        return jsonResponse(
          {
            reference: "PAY-REF-FAIL-01",
            authorizationUrl: "http://localhost:4000/sandbox/pay/PAY-REF-FAIL-01",
            provider: "sandbox",
            amountMinor: 2500000,
            currency: "NGN",
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/payments/verify/PAY-REF-FAIL-01")) {
        return jsonResponse({
          status: "FAILED",
          reference: "PAY-REF-FAIL-01",
          transaction: {
            id: "tx-fail",
            userId: SAMPLE_CANDIDATE_USER.id,
            reference: "PAY-REF-FAIL-01",
            provider: "sandbox",
            providerReference: null,
            entityType: "CAREER_ORDER",
            entityId: orderId,
            amountMinor: 2500000,
            currency: "NGN",
            status: "FAILED",
            authorizationUrl: null,
            verifiedAt: null,
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
          invoice: null,
        });
      }
      return jsonResponse({});
    });

    render(
      <CheckoutModal
        open
        onClose={() => {}}
        title="Checkout Failed Test"
        entityType="CAREER_ORDER"
        entityId={orderId}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Initialize Checkout/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Verify Payment & Issue Invoice/i }));

    expect(await screen.findByText("Payment Failed")).toBeTruthy();
    expect(screen.queryByText("Payment Verified")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Retry Checkout/i }));
    expect(await screen.findByRole("button", { name: /Initialize Checkout/i })).toBeTruthy();
  });

  it("sends website: '' when Employer clears website and omits unpersisted contactEmail input", async () => {
    setAuthSession({ accessToken: "emp-jwt", user: SAMPLE_EMPLOYER_USER });
    const employerId = "77777777-7777-4777-8777-777777777777";
    let savedWebsite: string | null = "https://vifintech.example.ng";

    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_EMPLOYER_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["employer:manage_own", "employer:post_jobs"],
        });
      }
      if (url.endsWith("/api/v1/employer/profile") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          profile: {
            id: employerId,
            ownerUserId: SAMPLE_EMPLOYER_USER.id,
            companyName: "Victoria Island FinTech Ltd",
            slug: "vi-fintech",
            industry: "Banking, Finance & FinTech",
            companySize: "MID_51_250",
            website: savedWebsite,
            location: "Lagos",
            description: "Payment infrastructure",
            cacNumber: "RC-123456",
            tinNumber: "TIN-123456",
            contactPersonName: "Funke Adewale",
            contactPhone: "+2348032223344",
            verificationStatus: "VERIFIED",
            verificationNotes: null,
            verifiedAt: "2026-02-01T00:00:00.000Z",
            subscriptionTier: "SME_FREE",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/employer/profile") && init.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { website?: string };
        savedWebsite = body.website === "" ? null : (body.website ?? savedWebsite);
        return jsonResponse({
          profile: {
            id: employerId,
            ownerUserId: SAMPLE_EMPLOYER_USER.id,
            companyName: "Victoria Island FinTech Ltd",
            slug: "vi-fintech",
            industry: "Banking, Finance & FinTech",
            companySize: "MID_51_250",
            website: savedWebsite,
            location: "Lagos",
            description: "Payment infrastructure",
            cacNumber: "RC-123456",
            tinNumber: "TIN-123456",
            contactPersonName: "Funke Adewale",
            contactPhone: "+2348032223344",
            verificationStatus: "VERIFIED",
            verificationNotes: null,
            verifiedAt: "2026-02-01T00:00:00.000Z",
            subscriptionTier: "SME_FREE",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      return jsonResponse({});
    });

    render(<App initialRoute="employer-overview" />);
    const websiteInput = (await screen.findByLabelText(/Website \(Optional\)/i)) as HTMLInputElement;
    await waitFor(() => {
      expect(websiteInput.value).toBe("https://vifintech.example.ng");
    });
    expect(screen.queryByLabelText(/Contact Email/i)).toBeNull();

    fireEvent.change(websiteInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Company Profile/i }));

    expect(await screen.findByText(/Company profile updated/i)).toBeTruthy();
    const putCall = fetchSpy.mock.calls.find(
      ([url, init]) => String(url).endsWith("/api/v1/employer/profile") && init?.method === "PUT",
    );
    expect(putCall).toBeTruthy();
    expect(JSON.parse(String(putCall![1]?.body))).toMatchObject({ website: "" });
  });
});
