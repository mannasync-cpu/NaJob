import { BRAND_CONFIG } from "@xjobs/config";
import { ROLE_PERMISSIONS } from "@xjobs/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAppRoutes } from "../App";
import { AuthProvider } from "../lib/auth-context";
import { formatDateOnly } from "../lib/format";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SUPER_ADMIN_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "superadmin@bvodac.internal",
  fullName: "BVODAC Super Admin",
  phone: null,
  role: "SUPER_ADMIN" as const,
  status: "ACTIVE" as const,
  mfaEnabled: true,
  createdAt: "2026-11-01T10:00:00.000Z",
};

function renderAsSuperAdmin(path: string) {
  window.sessionStorage.setItem("xjobs_admin_access_token", "super-admin-jwt");
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AdminAppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("Admin Workflows End-to-End Integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("verifies Employer KYB queue and Job Moderation queue", async () => {
    const employerId = "22222222-2222-4222-8222-222222222222";
    const jobId = "33333333-3333-4333-8333-333333333333";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.endsWith("/api/v1/admin/employers/pending")) {
          return jsonResponse({
            items: [
              {
                id: employerId,
                ownerUserId: null,
                companyName: "Lagos FinTech Ltd",
                slug: "lagos-fintech",
                industry: "Banking, Finance & FinTech",
                companySize: "SME_11_50",
                website: "https://lagosfintech.ng",
                location: "Lagos",
                description: "Payments infrastructure",
                cacNumber: "RC-998877",
                tinNumber: "TIN-112233",
                contactPersonName: "Adaeze Okafor",
                contactPhone: "+2348000000001",
                verificationStatus: "PENDING",
                verificationNotes: null,
                verifiedAt: null,
                subscriptionTier: "FREE",
                subscriptionStatus: "ACTIVE",
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/employers/${employerId}/verify`) && method === "PATCH") {
          const parsed = JSON.parse(String(init?.body)) as { decision: string; notes?: string };
          return jsonResponse({
            employer: {
              id: employerId,
              companyName: "Lagos FinTech Ltd",
              verificationStatus: parsed.decision,
            },
          });
        }
        if (url.endsWith("/api/v1/admin/jobs/pending")) {
          return jsonResponse({
            items: [
              {
                id: jobId,
                employerId,
                employerName: "Lagos FinTech Ltd",
                title: "Senior TypeScript Engineer",
                slug: "senior-ts-engineer",
                description: "Build resilient backend systems.",
                requirements: "5+ years TypeScript",
                industry: "Technology & Software",
                location: "Lagos",
                salaryMin: 80000000,
                salaryMax: 120000000,
                salaryCurrency: "NGN",
                salaryPeriod: "MONTHLY",
                experienceLevel: "SENIOR",
                employmentType: "FULL_TIME",
                workMode: "HYBRID",
                status: "PENDING_APPROVAL",
                moderationReason: null,
                applicationDeadline: null,
                publishedAt: null,
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/jobs/${jobId}/moderate`) && method === "PATCH") {
          return jsonResponse({
            job: { id: jobId, title: "Senior TypeScript Engineer", status: "APPROVED" },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const { unmount } = renderAsSuperAdmin("/employers");
    await waitFor(() => {
      expect(screen.getByText("Lagos FinTech Ltd")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Verify$/i }));
    fireEvent.change(screen.getByLabelText(/Verification Notes/i), {
      target: { value: "CAC verified" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Verification/i }));

    await waitFor(() => {
      expect(screen.getByText(/Lagos FinTech Ltd marked as VERIFIED/i)).toBeTruthy();
    });

    unmount();

    renderAsSuperAdmin("/jobs");
    await waitFor(() => {
      expect(screen.getByText("Senior TypeScript Engineer")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Approve$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm APPROVED/i }));

    await waitFor(() => {
      expect(screen.getByText(/updated to APPROVED/i)).toBeTruthy();
    });
  });

  it("handles Community Moderation, Career Orders + CV download, and Public Content updates", async () => {
    const postId = "44444444-4444-4444-8444-444444444444";
    const orderId = "55555555-5555-4555-8555-555555555555";
    const cvId = "66666666-6666-4666-8666-666666666666";

    const createObjectUrlSpy = vi.fn(() => "blob:mock-cv");
    const revokeObjectUrlSpy = vi.fn();
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;
    try {

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.includes("/api/v1/community/posts")) {
          return jsonResponse({
            items: [
              {
                id: postId,
                authorId: null,
                authorName: "Chidi Nwosu",
                title: "Lagos Tech Hiring Trends",
                body: "Strong demand for cloud engineers.",
                category: "HIRING_TREND",
                status: "PUBLISHED",
                moderationReason: null,
                createdAt: "2026-11-24T10:00:00.000Z",
                updatedAt: "2026-11-24T10:00:00.000Z",
              },
            ],
            total: 1,
            page: 1,
            limit: 15,
            totalPages: 1,
          });
        }
        if (url.endsWith(`/api/v1/admin/community/posts/${postId}`) && method === "PATCH") {
          const body = JSON.parse(String(init?.body)) as { status: string };
          return jsonResponse({
            post: {
              id: postId,
              authorId: null,
              authorName: "Chidi Nwosu",
              title: "Lagos Tech Hiring Trends",
              body: "Strong demand for cloud engineers.",
              category: "HIRING_TREND",
              status: body.status,
              moderationReason: "Policy review",
              createdAt: "2026-11-24T10:00:00.000Z",
              updatedAt: "2026-11-27T10:00:00.000Z",
            },
          });
        }
        if (url.endsWith("/api/v1/admin/career-orders")) {
          return jsonResponse({
            orders: [
              {
                id: orderId,
                orderNumber: "ORD-2026-777",
                userId: null,
                serviceId: "77777777-7777-4777-8777-777777777777",
                serviceTitle: "Executive CV Writing",
                cvFileId: cvId,
                amountMinor: 3500000,
                currency: "NGN",
                paymentStatus: "PAID",
                deliveryStatus: "IN_PROGRESS",
                targetRole: "Operations Director",
                notes: "Please highlight energy sector experience.",
                deliveryNotes: null,
                deliverableUrl: null,
                createdAt: "2026-11-24T10:00:00.000Z",
                updatedAt: "2026-11-24T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/candidate/cv/${cvId}`)) {
          return new Response(new Blob(["%PDF-1.4"], { type: "application/pdf" }), {
            status: 200,
            headers: { "Content-Disposition": 'attachment; filename="candidate-cv.pdf"' },
          });
        }
        if (url.endsWith(`/api/v1/admin/career-orders/${orderId}`) && method === "PATCH") {
          const body = JSON.parse(String(init?.body)) as { deliveryStatus: string };
          return jsonResponse({
            order: {
              id: orderId,
              orderNumber: "ORD-2026-777",
              serviceTitle: "Executive CV Writing",
              deliveryStatus: body.deliveryStatus,
              deliveryNotes: "Completed and delivered",
              deliverableUrl: "https://files.example.com/cv-final.pdf",
            },
          });
        }
        if (url.endsWith("/api/v1/content/public") && method === "GET") {
          return jsonResponse({
            pricing: [
              {
                tier: "Starter",
                segment: "SME",
                priceLabel: "₦25,000 / mo",
                features: ["5 Job Posts"],
              },
            ],
            faq: [{ question: "How does KYB work?", answer: "Submit CAC RC number." }],
            aboutBvodac: {
              headline: `${BRAND_CONFIG.productName} by ${BRAND_CONFIG.legalEntity}`,
              summary: "Trusted workforce platform.",
              mission: "Empower Nigerian talent.",
              ownershipStatement: BRAND_CONFIG.attribution,
            },
            terms: { version: "1.0", updatedAt: "2026-11-01", summary: "Standard terms." },
          });
        }
        if (url.endsWith("/api/v1/admin/content/public") && method === "PUT") {
          return jsonResponse(JSON.parse(String(init?.body)));
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    // 1. Community moderation
    const view1 = renderAsSuperAdmin("/community");
    await waitFor(() => {
      expect(screen.getByText("Lagos Tech Hiring Trends")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Hide$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm HIDDEN/i }));
    await waitFor(() => {
      expect(screen.getByTestId("session-moderated-history")).toBeTruthy();
    });
    view1.unmount();

    // 2. Career orders + CV download
    const view2 = renderAsSuperAdmin("/career-orders");
    await waitFor(() => {
      expect(screen.getByText("ORD-2026-777")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Download CV/i }));
    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByRole("button", { name: /Update Delivery/i }));
    fireEvent.change(screen.getByLabelText(/Delivery Status/i), {
      target: { value: "DELIVERED" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Delivery Update/i }));
    await waitFor(() => {
      expect(screen.getByText(/updated to DELIVERED/i)).toBeTruthy();
    });
    view2.unmount();

    // 3. Public content editor
    renderAsSuperAdmin("/content");
    await waitFor(() => {
      expect(screen.getByDisplayValue("Starter")).toBeTruthy();
    });
    fireEvent.change(screen.getByLabelText(/Terms Version/i), {
      target: { value: "2.0" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save & Publish Public Content/i }));
    await waitFor(() => {
      expect(screen.getByText(/Public site pricing, FAQs/i)).toBeTruthy();
    });
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });

  it("supports Enquiries BULK_RECRUITMENT quoting, Users controls, Finance refunds/invoices, and Owner Analytics", async () => {
    const enquiryId = "88888888-8888-4888-8888-888888888888";
    const targetUserId = "99999999-9999-4999-8999-999999999999";
    const txId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const invoiceId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    let capturedQuotePayload: Record<string, unknown> | null = null;
    let capturedRefundPayload: Record<string, unknown> | null = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.includes("/api/v1/admin/enquiries") && method === "GET") {
          return jsonResponse({
            items: [
              {
                id: enquiryId,
                userId: null,
                domain: "BULK_RECRUITMENT",
                submissionType: "BOOKING",
                referenceEntityId: null,
                fullName: "Kemi Adeyemi",
                email: "kemi@enterprise.ng",
                phone: "+2348011112222",
                organisation: "Victoria Island Energy",
                subject: "25 Field Engineers",
                message: "Need rapid hiring across Rivers and Lagos.",
                preferredDate: "2026-12-10",
                participantCount: 25,
                deliveryMode: "BULK",
                metadata: { rolesCount: 25 },
                status: "NEW",
                adminNotes: null,
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/enquiries/${enquiryId}`) && method === "PATCH") {
          capturedQuotePayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse({
            enquiry: {
              id: enquiryId,
              userId: null,
              domain: "BULK_RECRUITMENT",
              submissionType: "BOOKING",
              referenceEntityId: null,
              fullName: "Kemi Adeyemi",
              email: "kemi@enterprise.ng",
              phone: "+2348011112222",
              organisation: "Victoria Island Energy",
              subject: "25 Field Engineers",
              message: "Need rapid hiring across Rivers and Lagos.",
              preferredDate: "2026-12-10",
              participantCount: 25,
              deliveryMode: "BULK",
              metadata: {
                rolesCount: 25,
                quotedAmountMinor: capturedQuotePayload.quotedAmountMinor,
                currency: capturedQuotePayload.currency,
              },
              status: String(capturedQuotePayload.status),
              adminNotes: String(capturedQuotePayload.adminNotes ?? ""),
              createdAt: "2026-11-25T10:00:00.000Z",
              updatedAt: "2026-11-27T10:00:00.000Z",
            },
          });
        }
        if (url.includes("/api/v1/admin/users") && method === "GET") {
          return jsonResponse({
            items: [
              {
                id: targetUserId,
                email: "candidate.one@example.com",
                fullName: "Candidate One",
                phone: null,
                role: "CANDIDATE",
                status: "ACTIVE",
                mfaEnabled: false,
                createdAt: "2026-11-20T10:00:00.000Z",
              },
            ],
            total: 1,
            page: 1,
            limit: 15,
            totalPages: 1,
          });
        }
        if (url.endsWith(`/api/v1/admin/users/${targetUserId}`) && method === "PATCH") {
          const body = JSON.parse(String(init?.body)) as { status?: string; role?: string };
          return jsonResponse({
            user: {
              id: targetUserId,
              email: "candidate.one@example.com",
              fullName: "Candidate One",
              phone: null,
              role: body.role ?? "CANDIDATE",
              status: body.status ?? "SUSPENDED",
              mfaEnabled: false,
              createdAt: "2026-11-20T10:00:00.000Z",
            },
          });
        }
        if (url.includes("/api/v1/admin/payments") && method === "GET") {
          return jsonResponse({
            transactions: [
              {
                id: txId,
                userId: targetUserId,
                reference: "XJ-PAY-2026-0099",
                provider: "paystack",
                providerReference: "PSK_99",
                entityType: "CAREER_ORDER",
                entityId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                amountMinor: 2500000,
                currency: "NGN",
                status: "PAID",
                authorizationUrl: null,
                verifiedAt: "2026-11-25T12:00:00.000Z",
                createdAt: "2026-11-25T11:55:00.000Z",
                updatedAt: "2026-11-25T12:00:00.000Z",
              },
            ],
            refunds: [],
          });
        }
        if (url.endsWith("/api/v1/admin/refunds") && method === "POST") {
          capturedRefundPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse({
            refund: {
              id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
              transactionId: txId,
              processedByUserId: SUPER_ADMIN_USER.id,
              processedByRole: "SUPER_ADMIN",
              amountMinor: capturedRefundPayload.amountMinor,
              currency: "NGN",
              reason: capturedRefundPayload.reason,
              status: "RECORDED",
              providerRefundRef: "REF-001",
              createdAt: "2026-11-27T12:00:00.000Z",
            },
            transaction: {
              id: txId,
              userId: targetUserId,
              reference: "XJ-PAY-2026-0099",
              provider: "paystack",
              providerReference: "PSK_99",
              entityType: "CAREER_ORDER",
              entityId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
              amountMinor: 2500000,
              currency: "NGN",
              status: "PARTIALLY_REFUNDED",
              authorizationUrl: null,
              verifiedAt: "2026-11-25T12:00:00.000Z",
              createdAt: "2026-11-25T11:55:00.000Z",
              updatedAt: "2026-11-27T12:00:00.000Z",
            },
          });
        }
        if (url.endsWith(`/api/v1/invoices/${invoiceId}`)) {
          return jsonResponse({
            invoice: {
              id: invoiceId,
              transactionId: txId,
              userId: targetUserId,
              invoiceNumber: "INV-2026-0042",
              fiscalYear: 2026,
              sequenceNumber: 42,
              customerName: "Candidate One",
              customerEmail: "candidate.one@example.com",
              lineItems: [
                {
                  description: "ATS CV Optimisation",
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
              issuedAt: "2026-11-25T12:00:00.000Z",
            },
          });
        }
        if (url.endsWith("/api/v1/admin/analytics")) {
          return jsonResponse({
            usersByRole: { CANDIDATE: 120, EMPLOYER: 18, SUPER_ADMIN: 1 },
            jobsByStatus: { APPROVED: 42, PENDING_APPROVAL: 5 },
            totalApplications: 310,
            employersByVerification: { VERIFIED: 15, PENDING: 3 },
            revenueByCurrencyMinor: { NGN: 45000000, USD: 120000 },
            paidOrdersCount: 28,
            conversionEvents: {
              totalRegisteredUsers: 139,
              publishedJobs: 42,
              submittedApplications: 310,
              paidTransactions: 34,
              enquiriesAndBookings: 19,
            },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    // 1. Enquiries + Bulk Recruitment quote
    const v1 = renderAsSuperAdmin("/enquiries");
    await waitFor(() => {
      expect(screen.getByText("25 Field Engineers")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Review \/ Quote/i }));
    fireEvent.change(screen.getByLabelText(/Enquiry Status/i), {
      target: { value: "SCHEDULED" },
    });
    fireEvent.change(screen.getByLabelText(/Quoted Amount/i), {
      target: { value: "250000" },
    });
    fireEvent.change(screen.getByLabelText(/Admin Notes/i), {
      target: { value: "Proposal sent" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => {
      expect(capturedQuotePayload?.quotedAmountMinor).toBe(25000000);
    });
    v1.unmount();

    // 2. Users status + role controls
    const v2 = renderAsSuperAdmin("/users");
    await waitFor(() => {
      expect(screen.getByText("Candidate One")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Suspend/i }));
    await waitFor(() => {
      expect(screen.getByText(/candidate.one@example.com is now SUSPENDED/i)).toBeTruthy();
    });
    fireEvent.change(screen.getByLabelText(/Change role for candidate.one@example.com/i), {
      target: { value: "EMPLOYER" },
    });
    await waitFor(() => {
      expect(screen.getByText(/role updated to EMPLOYER/i)).toBeTruthy();
    });
    v2.unmount();

    // 3. Finance refund + invoice lookup
    const v3 = renderAsSuperAdmin("/finance");
    await waitFor(() => {
      expect(screen.getByText("XJ-PAY-2026-0099")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Refund$/i }));
    fireEvent.change(screen.getByLabelText(/Refund Amount/i), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText(/Refund Reason/i), {
      target: { value: "Partial adjustment agreed" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Refund/i }));
    await waitFor(() => {
      expect(capturedRefundPayload?.amountMinor).toBe(500000);
    });

    fireEvent.change(screen.getByLabelText(/Invoice UUID/i), {
      target: { value: invoiceId },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lookup/i }));
    await waitFor(() => {
      expect(screen.getByTestId("invoice-detail-card").textContent).toContain("INV-2026-0042");
    });
    v3.unmount();

    // 4. Owner Analytics
    renderAsSuperAdmin("/analytics");
    await waitFor(() => {
      expect(screen.getByRole("img", { name: /Platform Conversion Funnel Chart/i })).toBeTruthy();
    });
    expect(screen.getByText("₦450,000.00")).toBeTruthy();
    expect(screen.getByText("$1,200.00")).toBeTruthy();
  });

  it("preserves spaces and newlines when typing multi-line pricing features and normalizes on save", async () => {
    const captured: { content: { pricing?: Array<{ features: string[] }> } | null } = {
      content: null,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.endsWith("/api/v1/content/public") && method === "GET") {
          return jsonResponse({
            pricing: [
              {
                tier: "Starter",
                segment: "SME",
                priceLabel: "₦25,000 / mo",
                features: ["1 Job Post"],
              },
            ],
            faq: [{ question: "How does KYB work?", answer: "Submit CAC RC number." }],
            aboutBvodac: {
              headline: `${BRAND_CONFIG.productName} by ${BRAND_CONFIG.legalEntity}`,
              summary: "Trusted workforce platform.",
              mission: "Empower Nigerian talent.",
              ownershipStatement: BRAND_CONFIG.attribution,
            },
            terms: { version: "1.0", updatedAt: "2026-11-01", summary: "Standard terms." },
          });
        }
        if (url.endsWith("/api/v1/admin/content/public") && method === "PUT") {
          captured.content = JSON.parse(String(init?.body)) as {
            pricing?: Array<{ features: string[] }>;
          };
          return jsonResponse(captured.content);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderAsSuperAdmin("/content");

    const featuresTextarea = (await screen.findByLabelText(
      /Features \(one per line\)/i,
    )) as HTMLTextAreaElement;

    fireEvent.change(featuresTextarea, { target: { value: "5 Job " } });
    expect(featuresTextarea.value).toBe("5 Job ");

    fireEvent.change(featuresTextarea, { target: { value: "5 Job Posts\n" } });
    expect(featuresTextarea.value).toBe("5 Job Posts\n");

    fireEvent.change(featuresTextarea, {
      target: { value: "  5 Job Posts \n\n Priority Support  \n" },
    });
    expect(featuresTextarea.value).toBe("  5 Job Posts \n\n Priority Support  \n");

    fireEvent.click(screen.getByRole("button", { name: /Save & Publish Public Content/i }));
    await waitFor(() => {
      expect(screen.getByText(/Public site pricing, FAQs/i)).toBeTruthy();
    });

    expect(captured.content?.pricing?.[0]?.features).toEqual([
      "5 Job Posts",
      "Priority Support",
    ]);
    expect(featuresTextarea.value).toBe("5 Job Posts\nPriority Support");
  });

  it("recovers from empty page 2 in FinancePage pagination and renders modal validation errors inside dialog", async () => {
    const page1Transactions = Array.from({ length: 20 }, (_, index) => ({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index + 1).padStart(12, "0")}`,
      userId: "99999999-9999-4999-8999-999999999999",
      reference: `XJ-PAY-2026-${String(index + 1).padStart(4, "0")}`,
      provider: "paystack",
      providerReference: `PSK_${index + 1}`,
      entityType: "CAREER_ORDER",
      entityId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      amountMinor: 2500000,
      currency: "NGN",
      status: "PAID",
      authorizationUrl: null,
      verifiedAt: "2026-11-25T12:00:00.000Z",
      createdAt: "2026-11-25T11:55:00.000Z",
      updatedAt: "2026-11-25T12:00:00.000Z",
    }));

    let refundPostAttempts = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.includes("/api/v1/admin/payments") && method === "GET") {
          const parsedUrl = new URL(url);
          const page = Number(parsedUrl.searchParams.get("page") ?? "1");
          return jsonResponse({
            transactions: page === 1 ? page1Transactions : [],
            refunds: [],
          });
        }
        if (url.endsWith("/api/v1/admin/refunds") && method === "POST") {
          refundPostAttempts += 1;
          return jsonResponse(
            { error: "REVERSAL_LIMIT_EXCEEDED", message: "Refund exceeds original payment." },
            400,
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderAsSuperAdmin("/finance");

    await waitFor(() => {
      expect(screen.getByText("XJ-PAY-2026-0001")).toBeTruthy();
    });

    // Verify modal validation error and API error appear inside role="dialog"
    const refundButtons = screen.getAllByRole("button", { name: /^Refund$/i });
    fireEvent.click(refundButtons[0]!);

    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Refund Amount/i), {
      target: { value: "0" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Submit Refund/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toContain(
        "Refund amount must be a positive value.",
      );
    });
    expect(refundPostAttempts).toBe(0);

    // Fix amount/reason to trigger API 400 and verify API error appears inside modal
    fireEvent.change(within(dialog).getByLabelText(/Refund Amount/i), {
      target: { value: "50000" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Refund Reason/i), {
      target: { value: "Duplicate charge verified" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Submit Refund/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toContain(
        "Refund exceeds original payment.",
      );
    });
    expect(refundPostAttempts).toBe(1);

    // Closing and reopening clears modal error
    fireEvent.click(within(dialog).getByRole("button", { name: /Cancel/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Refund$/i })[0]!);
    expect(within(screen.getByRole("dialog")).queryByRole("alert")).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Cancel/i }));

    // Pagination to empty page 2 and recovery via Previous Page button
    fireEvent.click(screen.getByRole("button", { name: /^Next$/i }));

    await waitFor(() => {
      expect(screen.getByText("No Transactions Found")).toBeTruthy();
    });
    const prevPageButton = screen.getByRole("button", { name: /Previous Page/i });
    expect(prevPageButton).toBeTruthy();

    fireEvent.click(prevPageButton);
    await waitFor(() => {
      expect(screen.getByText("XJ-PAY-2026-0001")).toBeTruthy();
    });
  });

  it("formats preferredDate, clears adminNotes & deliveryNotes, and surfaces modal errors in Enquiries and CareerOrders", async () => {
    const enquiryId = "88888888-8888-4888-8888-888888888888";
    const orderId = "55555555-5555-4555-8555-555555555555";
    const preferredDateIso = "2026-12-10T00:00:00.000Z";
    const expectedFormattedDate = formatDateOnly(preferredDateIso);

    let capturedEnquiryPayload: Record<string, unknown> | null = null;
    let capturedOrderPayload: Record<string, unknown> | null = null;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.includes("/api/v1/admin/enquiries") && method === "GET") {
          return jsonResponse({
            items: [
              {
                id: enquiryId,
                userId: null,
                domain: "BULK_RECRUITMENT",
                submissionType: "BOOKING",
                referenceEntityId: null,
                fullName: "Kemi Adeyemi",
                email: "kemi@enterprise.ng",
                phone: "+2348011112222",
                organisation: "Victoria Island Energy",
                subject: "25 Field Engineers",
                message: "Need rapid hiring across Rivers and Lagos.",
                preferredDate: preferredDateIso,
                participantCount: 25,
                deliveryMode: "BULK",
                metadata: { rolesCount: 25 },
                status: "IN_REVIEW",
                adminNotes: "Existing follow-up note",
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/enquiries/${enquiryId}`) && method === "PATCH") {
          capturedEnquiryPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse({
            enquiry: {
              id: enquiryId,
              userId: null,
              domain: "BULK_RECRUITMENT",
              submissionType: "BOOKING",
              referenceEntityId: null,
              fullName: "Kemi Adeyemi",
              email: "kemi@enterprise.ng",
              phone: "+2348011112222",
              organisation: "Victoria Island Energy",
              subject: "25 Field Engineers",
              message: "Need rapid hiring across Rivers and Lagos.",
              preferredDate: preferredDateIso,
              participantCount: 25,
              deliveryMode: "BULK",
              metadata: { rolesCount: 25 },
              status: String(capturedEnquiryPayload.status),
              adminNotes: String(capturedEnquiryPayload.adminNotes ?? ""),
              createdAt: "2026-11-25T10:00:00.000Z",
              updatedAt: "2026-11-27T10:00:00.000Z",
            },
          });
        }
        if (url.endsWith("/api/v1/admin/career-orders") && method === "GET") {
          return jsonResponse({
            orders: [
              {
                id: orderId,
                orderNumber: "ORD-2026-888",
                userId: null,
                serviceId: "77777777-7777-4777-8777-777777777777",
                serviceTitle: "ATS CV Review",
                cvFileId: null,
                amountMinor: 1500000,
                currency: "NGN",
                paymentStatus: "PAID",
                deliveryStatus: "IN_PROGRESS",
                targetRole: "Product Manager",
                notes: "Focus on fintech metrics.",
                deliveryNotes: "Initial draft shared",
                deliverableUrl: null,
                createdAt: "2026-11-24T10:00:00.000Z",
                updatedAt: "2026-11-24T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/career-orders/${orderId}`) && method === "PATCH") {
          capturedOrderPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse({
            order: {
              id: orderId,
              orderNumber: "ORD-2026-888",
              serviceTitle: "ATS CV Review",
              deliveryStatus: String(capturedOrderPayload.deliveryStatus),
              deliveryNotes: String(capturedOrderPayload.deliveryNotes ?? ""),
              deliverableUrl: null,
            },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    // Enquiries: formatted preferredDate, invalid quote modal alert, clearing adminNotes
    const v1 = renderAsSuperAdmin("/enquiries");
    await waitFor(() => {
      expect(screen.getByText("25 Field Engineers")).toBeTruthy();
    });
    expect(screen.getByText(expectedFormattedDate)).toBeTruthy();
    expect(screen.queryByText(preferredDateIso)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Review \/ Quote/i }));
    const enquiryDialog = screen.getByRole("dialog");

    fireEvent.change(within(enquiryDialog).getByLabelText(/Quoted Amount/i), {
      target: { value: "-50" },
    });
    fireEvent.click(within(enquiryDialog).getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(within(enquiryDialog).getByRole("alert").textContent).toContain(
        "Quoted amount must be a positive number.",
      );
    });

    // Clear invalid quote and clear adminNotes
    fireEvent.change(within(enquiryDialog).getByLabelText(/Quoted Amount/i), {
      target: { value: "" },
    });
    fireEvent.change(within(enquiryDialog).getByLabelText(/Admin Notes/i), {
      target: { value: "   " },
    });
    fireEvent.click(within(enquiryDialog).getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(capturedEnquiryPayload).not.toBeNull();
    });
    expect(capturedEnquiryPayload).toEqual({
      status: "IN_REVIEW",
      adminNotes: "",
    });
    await waitFor(() => {
      expect(screen.queryByText(/Existing follow-up note/i)).toBeNull();
    });
    v1.unmount();

    // Career Orders: clearing deliveryNotes sends ""
    renderAsSuperAdmin("/career-orders");
    await waitFor(() => {
      expect(screen.getByText("ORD-2026-888")).toBeTruthy();
    });
    expect(screen.getByText("Initial draft shared")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Update Delivery/i }));
    const orderDialog = screen.getByRole("dialog");
    fireEvent.change(within(orderDialog).getByLabelText(/Delivery Notes/i), {
      target: { value: "" },
    });
    fireEvent.click(within(orderDialog).getByRole("button", { name: /Save Delivery Update/i }));

    await waitFor(() => {
      expect(capturedOrderPayload).not.toBeNull();
    });
    expect(capturedOrderPayload).toEqual({
      deliveryStatus: "IN_PROGRESS",
      deliveryNotes: "",
      deliverableUrl: "",
    });
    await waitFor(() => {
      expect(screen.queryByText("Initial draft shared")).toBeNull();
    });
  });

  it("blocks job rejection with empty or whitespace reason inside JobsQueuePage modal without calling API", async () => {
    const jobId = "12121212-1212-4121-8121-121212121212";
    let moderatePostCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.endsWith("/api/v1/admin/jobs/pending")) {
          return jsonResponse({
            items: [
              {
                id: jobId,
                employerId: "22222222-2222-4222-8222-222222222222",
                employerName: "Lagos FinTech Ltd",
                title: "Pending Moderation Job",
                slug: "pending-moderation-job",
                description: "Build resilient backend systems.",
                requirements: "5+ years TypeScript",
                industry: "Technology & Software",
                location: "Lagos",
                salaryMin: null,
                salaryMax: null,
                salaryCurrency: "NGN",
                salaryPeriod: "MONTHLY",
                experienceLevel: "SENIOR",
                employmentType: "FULL_TIME",
                workMode: "HYBRID",
                status: "PENDING_APPROVAL",
                moderationReason: null,
                applicationDeadline: null,
                publishedAt: null,
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/admin/jobs/${jobId}/moderate`) && method === "PATCH") {
          moderatePostCount += 1;
          return jsonResponse({ job: { id: jobId, title: "Pending Moderation Job", status: "REJECTED" } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderAsSuperAdmin("/jobs");
    await waitFor(() => {
      expect(screen.getByText("Pending Moderation Job")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Reject$/i }));
    const dialog = screen.getByRole("dialog");
    const reasonInput = within(dialog).getByLabelText(/Moderation Reason \(required for rejection\)/i);
    fireEvent.change(reasonInput, { target: { value: "   " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Confirm REJECTED/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toMatch(/reason.*required/i);
    });
    expect(moderatePostCount).toBe(0);
  });

  it("[F-11] omits unsafe javascript: URLs from <a href> sinks in CareerOrdersPage and EmployersQueuePage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user: SUPER_ADMIN_USER,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          });
        }
        if (url.endsWith("/api/v1/admin/career-orders")) {
          return jsonResponse({
            orders: [
              {
                id: "90909090-9090-4090-8090-909090909090",
                orderNumber: "ORD-XSS-1",
                userId: "11111111-1111-4111-8111-111111111111",
                serviceId: "22222222-2222-4222-8222-222222222222",
                serviceTitle: "CV Review",
                cvFileId: null,
                amountMinor: 1500000,
                currency: "NGN",
                paymentStatus: "PAID",
                deliveryStatus: "DELIVERED",
                targetRole: "Backend Engineer",
                notes: null,
                deliveryNotes: "Uploaded",
                deliverableUrl: "javascript:alert(1)",
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        if (url.endsWith("/api/v1/admin/employers/pending")) {
          return jsonResponse({
            items: [
              {
                id: "80808080-8080-4080-8080-808080808080",
                ownerUserId: null,
                companyName: "XSS Probe Corp",
                slug: "xss-probe-corp",
                industry: "Technology & Software",
                companySize: "SME_11_50",
                website: "javascript:alert(2)",
                location: "Lagos",
                description: "Testing unsafe URL rejection.",
                cacNumber: "RC-909090",
                tinNumber: null,
                contactPersonName: "Test Lead",
                contactPhone: "+2348011112222",
                verificationStatus: "PENDING",
                verificationNotes: null,
                verifiedAt: null,
                subscriptionTier: "SME_FREE",
                subscriptionStatus: "ACTIVE",
                createdAt: "2026-11-25T10:00:00.000Z",
                updatedAt: "2026-11-25T10:00:00.000Z",
              },
            ],
          });
        }
        return jsonResponse({ items: [], orders: [], transactions: [], refunds: [] });
      }),
    );

    renderAsSuperAdmin("/career-orders");
    await waitFor(() => {
      expect(screen.getByText("ORD-XSS-1")).toBeTruthy();
    });
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();

    cleanup();
    renderAsSuperAdmin("/employers");
    await waitFor(() => {
      expect(screen.getByText("XSS Probe Corp")).toBeTruthy();
    });
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });
});
