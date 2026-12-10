import { BRAND_CONFIG } from "@xjobs/config";
import type {
  CareerServiceDto,
  CommunityPostDto,
  JobSummaryDto,
  TalentProfilePublicDto,
} from "@xjobs/contracts";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/jobs",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { AuthProvider } from "@/components/auth-provider";
import { CandidatePortal } from "@/components/candidate-portal";
import { CareersHub } from "@/components/careers-hub";
import { EmployerPortal } from "@/components/employer-portal";
import { FutureActivationForms } from "@/components/future-activation-forms";
import { JobsBrowser } from "@/components/jobs-browser";
import { TalentCommunityHub } from "@/components/talent-community-hub";
import { formatEnumLabel, toSafeHttpUrl } from "@/lib/format";

const SAMPLE_JOB: JobSummaryDto = {
  id: "11111111-1111-4111-8111-111111111111",
  employerId: "22222222-2222-4222-8222-222222222222",
  employerName: "Victoria Island FinTech Ltd",
  employerVerified: true,
  title: "Senior TypeScript Engineer",
  slug: "senior-typescript-engineer",
  industry: "Banking, Finance & FinTech",
  location: "Lagos",
  salaryMin: 600000,
  salaryMax: 900000,
  salaryCurrency: "NGN",
  salaryPeriod: "MONTHLY",
  experienceLevel: "SENIOR",
  employmentType: "FULL_TIME",
  workMode: "HYBRID",
  status: "APPROVED",
  applicationDeadline: null,
  publishedAt: new Date().toISOString(),
};

const SAMPLE_SERVICE: CareerServiceDto = {
  id: "33333333-3333-4333-8333-333333333333",
  slug: "ats-cv",
  title: "ATS-Friendly CV Rewrite",
  category: "ATS_CV",
  description: "Tailored ATS-ready CV for Nigerian and global hiring teams.",
  deliverables: ["Word & PDF CV", "Keyword Alignment"],
  priceMinor: 2000000,
  currency: "NGN",
  turnaroundDays: 3,
  isActive: true,
};

describe("Interactive Web Portals & Workflows (F19–F21)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    replaceMock.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("filters jobs in JobsBrowser and updates query state", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [SAMPLE_JOB],
          total: 1,
          page: 1,
          limit: 12,
          totalPages: 1,
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <JobsBrowser
          initialData={{ items: [SAMPLE_JOB], total: 1, page: 1, limit: 12, totalPages: 1 }}
          initialFilters={{
            q: "",
            industry: "",
            location: "",
            salaryMin: "",
            salaryMax: "",
            currency: "",
            experienceLevel: "",
            employmentType: "",
            workMode: "",
            page: 1,
          }}
        />
      </AuthProvider>,
    );

    expect(screen.getByText("Senior TypeScript Engineer")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search Keyword"), {
      target: { value: "TypeScript" },
    });
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/jobs?q=TypeScript"),
        expect.anything(),
      );
    });
  });

  it("renders CandidatePortal tabs and performs NDPA consent update + account erasure", async () => {
    window.localStorage.setItem("xjobs_access_token", "cand-jwt");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              email: "adaeze@example.ng",
              fullName: "Adaeze Nwachukwu",
              phone: "+2348091112222",
              role: "CANDIDATE",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["candidate:manage_own"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/candidate/profile")) {
        return new Response(
          JSON.stringify({
            profile: {
              id: "55555555-5555-4555-8555-555555555555",
              userId: "44444444-4444-4444-8444-444444444444",
              fullName: "Adaeze Nwachukwu",
              email: "adaeze@example.ng",
              phone: "+2348091112222",
              headline: "Product Analyst",
              summary: "Experienced FinTech analyst",
              location: "Lagos",
              skills: ["SQL", "Excel"],
              yearsExperience: 4,
              currentRole: "Analyst",
              preferredIndustries: ["Banking, Finance & FinTech"],
              expectedSalaryMin: 400000,
              expectedSalaryCurrency: "NGN",
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/ndpa/consents")) {
        return new Response(
          JSON.stringify({
            consents: [
              {
                id: "66666666-6666-4666-8666-666666666666",
                consentType: "TALENT_NETWORK",
                version: "1.0.0",
                granted: true,
                grantedAt: new Date().toISOString(),
                withdrawnAt: null,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/account/delete")) {
        return new Response(
          JSON.stringify({
            deleted: true,
            deletionReceiptId: "77777777-7777-4777-8777-777777777777",
            erasedAt: new Date().toISOString(),
            anonymizedInvoicesCount: 1,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <CandidatePortal initialTab="privacy" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/NDPA 2023 Consent Controls/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /delete account & erase personal data/i }));
    fireEvent.change(screen.getByLabelText(/^Current Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Erasure" }));

    await waitFor(() => {
      expect(screen.getByText(/Account Deleted & Personal Data Erased/i)).toBeTruthy();
    });
    expect(window.localStorage.getItem("xjobs_access_token")).toBeNull();
  });

  it("supports Career Services order creation and checkout verification", async () => {
    window.localStorage.setItem("xjobs_access_token", "cand-jwt");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              email: "adaeze@example.ng",
              fullName: "Adaeze Nwachukwu",
              phone: null,
              role: "CANDIDATE",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["career_orders:manage_own"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/career-services/orders") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            order: {
              id: "88888888-8888-4888-8888-888888888888",
              orderNumber: "CS-2026-0001",
              userId: "44444444-4444-4444-8444-444444444444",
              serviceId: SAMPLE_SERVICE.id,
              serviceTitle: SAMPLE_SERVICE.title,
              cvFileId: null,
              amountMinor: SAMPLE_SERVICE.priceMinor,
              currency: "NGN",
              paymentStatus: "UNPAID",
              deliveryStatus: "PENDING",
              targetRole: "FinTech PM",
              notes: null,
              deliveryNotes: null,
              deliverableUrl: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith("/api/v1/payments/checkout")) {
        return new Response(
          JSON.stringify({
            reference: "SBX_REF_123",
            authorizationUrl: "https://api.xjobs.ng/sandbox/checkout?reference=SBX_REF_123",
            provider: "sandbox",
            amountMinor: SAMPLE_SERVICE.priceMinor,
            currency: "NGN",
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <CareersHub initialServices={[SAMPLE_SERVICE]} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Order Service" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Order Service" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Order" }));

    await waitFor(() => {
      expect(screen.getAllByText(/CS-2026-0001/).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /Pay ₦20,000/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/SBX_REF_123/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it("renders EmployerPortal KYB & Bulk Recruitment workflows", async () => {
    window.localStorage.setItem("xjobs_access_token", "emp-jwt");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "99999999-9999-4999-8999-999999999999",
              email: "talent@vifintech.example.ng",
              fullName: "VI HR",
              phone: null,
              role: "EMPLOYER",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["employer:manage_own", "employer:post_jobs"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/profile")) {
        return new Response(
          JSON.stringify({
            profile: {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              ownerUserId: "99999999-9999-4999-8999-999999999999",
              companyName: "Victoria Island FinTech Ltd",
              slug: "vi-fintech",
              industry: "Banking, Finance & FinTech",
              companySize: "ENTERPRISE_250_PLUS",
              website: "https://vifintech.example.ng",
              location: "Lagos",
              description: "FinTech employer",
              cacNumber: "RC-123456",
              tinNumber: null,
              contactPersonName: "VI HR",
              contactPhone: "+2348090001111",
              verificationStatus: "VERIFIED",
              verificationNotes: null,
              verifiedAt: new Date().toISOString(),
              subscriptionTier: "ENTERPRISE_PRO",
              subscriptionStatus: "ACTIVE",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/billing")) {
        return new Response(
          JSON.stringify({
            subscriptionTier: "ENTERPRISE_PRO",
            subscriptionStatus: "ACTIVE",
            transactions: [],
            invoices: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/bulk-recruitment") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            request: {
              id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
              userId: "99999999-9999-4999-8999-999999999999",
              domain: "BULK_RECRUITMENT",
              submissionType: "BOOKING",
              referenceEntityId: null,
              fullName: "VI HR",
              email: "talent@vifintech.example.ng",
              phone: null,
              organisation: "Victoria Island FinTech Ltd",
              subject: "BULK recruitment (10 roles)",
              message: "Hiring 10 analysts in Lagos",
              preferredDate: null,
              participantCount: 10,
              deliveryMode: null,
              metadata: null,
              status: "NEW",
              adminNotes: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <EmployerPortal initialTab="bulk" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Bulk & Project Recruitment Request/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Project Brief/i), {
      target: { value: "Hiring 10 FinTech operations analysts across Lagos." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Bulk Recruitment Request" }));

    await waitFor(() => {
      expect(screen.getByText(/Bulk recruitment request logged/i)).toBeTruthy();
    });
  });

  it("renders TalentCommunityHub & FutureActivationForms booking submission", async () => {
    const initialTalent: TalentProfilePublicDto[] = [
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        userId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        displayName: "Musa Abdullahi",
        headline: "Supply Chain Lead",
        bio: "FMCG logistics specialist",
        industry: "Logistics, Supply Chain & Maritime",
        location: "Kano",
        experienceLevel: "SENIOR",
        skills: ["Supply Chain", "ERP"],
        availability: "OPEN",
        portfolioUrl: null,
        isVisible: true,
        updatedAt: new Date().toISOString(),
      },
    ];
    const initialPosts: CommunityPostDto[] = [
      {
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        authorId: null,
        authorName: BRAND_CONFIG.legalEntity,
        title: "2026 Nigerian Hiring Outlook",
        body: "Demand for HSE and FinTech talent continues across Lagos, Abuja, and Rivers.",
        category: "BVODAC_UPDATE",
        status: "PUBLISHED",
        moderationReason: null,
        commentsCount: 0,
        comments: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          booking: {
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            userId: null,
            domain: "ACADEMY",
            submissionType: "BOOKING",
            referenceEntityId: null,
            fullName: "Chidi Okafor",
            email: "chidi@example.ng",
            phone: null,
            organisation: "Lagos Mfg",
            subject: "Academy Booking",
            message: null,
            preferredDate: "2026-12-10",
            participantCount: 15,
            deliveryMode: "HYBRID",
            metadata: null,
            status: "NEW",
            adminNotes: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <TalentCommunityHub initialTalent={initialTalent} initialPosts={initialPosts} />
        <FutureActivationForms
          domain="academy"
          entityField="programId"
          entityLabel="Select Program"
          options={[{ id: "11111111-1111-4111-8111-111111111111", title: "HSE Level 3" }]}
        />
      </AuthProvider>,
    );

    expect(screen.getByText("Musa Abdullahi")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Booking" }));
    fireEvent.change(screen.getByLabelText(/^Full Name/i), { target: { value: "Chidi Okafor" } });
    fireEvent.change(screen.getByLabelText(/^Email Address/i), {
      target: { value: "chidi@example.ng" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Request Booking" }));

    await waitFor(() => {
      expect(screen.getByText(/Submission Recorded/i)).toBeTruthy();
    });
  });

  it("opens EmployerPortal Edit modal, submits PATCH /api/v1/employer/jobs/:id, and updates the rendered job", async () => {
    window.localStorage.setItem("xjobs_access_token", "emp-jwt");
    const jobId = "11111111-1111-4111-8111-111111111111";
    const initialJob = {
      id: jobId,
      employerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      employerName: "Victoria Island FinTech Ltd",
      title: "Backend Engineer",
      slug: "backend-engineer",
      description: "Build resilient Nigerian payment APIs and ledger services.",
      requirements: "4+ years TypeScript and PostgreSQL experience.",
      industry: "Banking, Finance & FinTech",
      location: "Lagos",
      salaryMin: 500000,
      salaryMax: 750000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "FULL_TIME",
      workMode: "HYBRID",
      status: "PENDING_APPROVAL",
      moderationReason: null,
      applicationDeadline: "2026-12-31T00:00:00.000Z",
      publishedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    let patchBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "99999999-9999-4999-8999-999999999999",
              email: "talent@vifintech.example.ng",
              fullName: "VI HR",
              phone: null,
              role: "EMPLOYER",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["employer:manage_own", "employer:post_jobs"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/profile")) {
        return new Response(
          JSON.stringify({
            profile: {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              ownerUserId: "99999999-9999-4999-8999-999999999999",
              companyName: "Victoria Island FinTech Ltd",
              slug: "vi-fintech",
              industry: "Banking, Finance & FinTech",
              companySize: "ENTERPRISE_250_PLUS",
              website: "https://vifintech.example.ng",
              location: "Lagos",
              description: "FinTech employer",
              cacNumber: "RC-123456",
              tinNumber: null,
              contactPersonName: "VI HR",
              contactPhone: "+2348090001111",
              verificationStatus: "VERIFIED",
              verificationNotes: null,
              verifiedAt: new Date().toISOString(),
              subscriptionTier: "ENTERPRISE_PRO",
              subscriptionStatus: "ACTIVE",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/jobs") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ items: [initialJob] }), { status: 200 });
      }
      if (url.endsWith(`/api/v1/employer/jobs/${jobId}`) && init?.method === "PATCH") {
        patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            job: {
              ...initialJob,
              ...patchBody,
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/billing")) {
        return new Response(
          JSON.stringify({
            subscriptionTier: "ENTERPRISE_PRO",
            subscriptionStatus: "ACTIVE",
            transactions: [],
            invoices: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <EmployerPortal initialTab="jobs" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Backend Engineer")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/^Edit Job Title/i)).toBeTruthy();
    });

    const titleInput = screen.getByLabelText(/^Edit Job Title/i) as HTMLInputElement;
    expect(titleInput.value).toBe("Backend Engineer");
    expect((screen.getByLabelText(/^Edit Application Deadline/i) as HTMLInputElement).value).toBe(
      "2026-12-31",
    );

    fireEvent.change(titleInput, { target: { value: "Principal Platform Engineer" } });
    fireEvent.change(screen.getByLabelText(/^Edit Location/i), {
      target: { value: "Abuja (FCT)" },
    });
    fireEvent.change(screen.getByLabelText(/^Listing Status/i), {
      target: { value: "DRAFT" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(screen.getByText("Principal Platform Engineer")).toBeTruthy();
    });
    expect(patchBody).toMatchObject({
      title: "Principal Platform Engineer",
      location: "Abuja (FCT)",
      status: "DRAFT",
      applicationDeadline: "2026-12-31",
    });
  });

  it("does not re-fetch /api/v1/employer/profile when changing selectedJobId in Applicant Inbox", async () => {
    window.localStorage.setItem("xjobs_access_token", "emp-jwt");
    let profileFetchCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "99999999-9999-4999-8999-999999999999",
              email: "talent@vifintech.example.ng",
              fullName: "VI HR",
              phone: null,
              role: "EMPLOYER",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["employer:manage_own", "employer:post_jobs"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/profile")) {
        profileFetchCount += 1;
        return new Response(
          JSON.stringify({
            profile: {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              ownerUserId: "99999999-9999-4999-8999-999999999999",
              companyName: "Victoria Island FinTech Ltd",
              slug: "vi-fintech",
              industry: "Banking, Finance & FinTech",
              companySize: "ENTERPRISE_250_PLUS",
              website: "https://vifintech.example.ng",
              location: "Lagos",
              description: "FinTech employer",
              cacNumber: "RC-123456",
              tinNumber: null,
              contactPersonName: "VI HR",
              contactPhone: "+2348090001111",
              verificationStatus: "VERIFIED",
              verificationNotes: null,
              verifiedAt: new Date().toISOString(),
              subscriptionTier: "ENTERPRISE_PRO",
              subscriptionStatus: "ACTIVE",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/jobs")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                employerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                title: "Job One",
                slug: "job-one",
                description: "Description for job one role.",
                requirements: "Requirements for job one.",
                industry: "Banking, Finance & FinTech",
                location: "Lagos",
                salaryMin: null,
                salaryMax: null,
                salaryCurrency: "NGN",
                salaryPeriod: "MONTHLY",
                experienceLevel: "MID",
                employmentType: "FULL_TIME",
                workMode: "HYBRID",
                status: "APPROVED",
                moderationReason: null,
                applicationDeadline: null,
                publishedAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              {
                id: "22222222-2222-4222-8222-222222222222",
                employerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                title: "Job Two",
                slug: "job-two",
                description: "Description for job two role.",
                requirements: "Requirements for job two.",
                industry: "Banking, Finance & FinTech",
                location: "Abuja (FCT)",
                salaryMin: null,
                salaryMax: null,
                salaryCurrency: "NGN",
                salaryPeriod: "MONTHLY",
                experienceLevel: "SENIOR",
                employmentType: "FULL_TIME",
                workMode: "REMOTE",
                status: "APPROVED",
                moderationReason: null,
                applicationDeadline: null,
                publishedAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/employer/billing")) {
        return new Response(
          JSON.stringify({
            subscriptionTier: "ENTERPRISE_PRO",
            subscriptionStatus: "ACTIVE",
            transactions: [],
            invoices: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <EmployerPortal initialTab="applicants" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Select Job Posting")).toBeTruthy();
      expect(profileFetchCount).toBe(1);
    });

    fireEvent.change(screen.getByLabelText("Select Job Posting"), {
      target: { value: "22222222-2222-4222-8222-222222222222" },
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/employer/jobs/22222222-2222-4222-8222-222222222222/applications"),
        expect.anything(),
      );
    });
    expect(profileFetchCount).toBe(1);
  });

  it("clears AuthProvider session on mid-session 401 while preserving session on wrong-password 401 for account delete", async () => {
    window.localStorage.setItem("xjobs_access_token", "cand-jwt");
    let failProfileWith401 = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              email: "adaeze@example.ng",
              fullName: "Adaeze Nwachukwu",
              phone: "+2348091112222",
              role: "CANDIDATE",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["candidate:manage_own"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/candidate/profile") && init?.method === "PUT" && failProfileWith401) {
        return new Response(
          JSON.stringify({
            statusCode: 401,
            error: "UNAUTHORIZED",
            message: "Session expired",
          }),
          { status: 401 },
        );
      }
      if (url.endsWith("/api/v1/candidate/profile")) {
        return new Response(
          JSON.stringify({
            profile: {
              id: "55555555-5555-4555-8555-555555555555",
              userId: "44444444-4444-4444-8444-444444444444",
              fullName: "Adaeze Nwachukwu",
              email: "adaeze@example.ng",
              phone: "+2348091112222",
              headline: "Product Analyst",
              summary: "Experienced FinTech analyst",
              location: "Lagos",
              skills: ["SQL", "Excel"],
              yearsExperience: 4,
              currentRole: "Analyst",
              preferredIndustries: ["Banking, Finance & FinTech"],
              expectedSalaryMin: 400000,
              expectedSalaryCurrency: "NGN",
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/account/delete")) {
        return new Response(
          JSON.stringify({
            statusCode: 401,
            error: "INVALID_PASSWORD",
            message: "Incorrect current password",
          }),
          { status: 401 },
        );
      }
      if (url.endsWith("/api/v1/ndpa/consents")) {
        return new Response(JSON.stringify({ consents: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <CandidatePortal initialTab="privacy" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/NDPA 2023 Consent Controls/i)).toBeTruthy();
    });

    // Wrong-password 401 on POST /api/v1/account/delete must keep session active and show error
    fireEvent.click(screen.getByRole("button", { name: /delete account & erase personal data/i }));
    fireEvent.change(screen.getByLabelText(/^Current Password/i), {
      target: { value: "WrongPass!123" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Erasure" }));

    await waitFor(() => {
      expect(screen.getByText("Incorrect current password")).toBeTruthy();
    });
    expect(window.localStorage.getItem("xjobs_access_token")).toBe("cand-jwt");

    // Close modal, switch to Profile tab, trigger mid-session 401 on PUT /api/v1/candidate/profile
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save Profile" })).toBeTruthy();
    });

    failProfileWith401 = true;
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));

    await waitFor(() => {
      expect(window.localStorage.getItem("xjobs_access_token")).toBeNull();
      expect(screen.getByText(/Candidate Portal Sign-In Required/i)).toBeTruthy();
    });
  });

  it("formats ATS_CV cleanly, filters unsafe URLs, and shows signed-out order tracker prompt", () => {
    expect(formatEnumLabel("ATS_CV")).toBe("ATS CV");
    expect(toSafeHttpUrl("https://example.ng/cv.pdf")).toBe("https://example.ng/cv.pdf");
    expect(toSafeHttpUrl("/downloads/cv.pdf")).toBe("/downloads/cv.pdf");
    expect(toSafeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(toSafeHttpUrl("//evil.example.com")).toBeNull();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 })));

    render(
      <AuthProvider>
        <CareersHub
          initialServices={[SAMPLE_SERVICE]}
          highlightedOrderId="88888888-8888-4888-8888-888888888888"
        />
      </AuthProvider>,
    );

    expect(screen.getByText("ATS CV")).toBeTruthy();
    expect(screen.getByText(/Sign in to view tracked order/i)).toBeTruthy();
  });

  it("does not re-fetch candidate profile or overwrite unsaved talent edits when filtering TalentCommunityHub", async () => {
    window.localStorage.setItem("xjobs_access_token", "cand-jwt");
    let candidateProfileFetches = 0;
    let consentsFetches = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              email: "adaeze@example.ng",
              fullName: "Adaeze Nwachukwu",
              phone: null,
              role: "CANDIDATE",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["talent_network:manage_own"],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/candidate/profile")) {
        candidateProfileFetches += 1;
        return new Response(
          JSON.stringify({
            profile: {
              id: "55555555-5555-4555-8555-555555555555",
              userId: "44444444-4444-4444-8444-444444444444",
              fullName: "Adaeze Nwachukwu",
              email: "adaeze@example.ng",
              phone: null,
              headline: "Initial Headline",
              summary: null,
              location: "Lagos",
              skills: ["TypeScript"],
              yearsExperience: 3,
              currentRole: null,
              preferredIndustries: ["Banking, Finance & FinTech"],
              expectedSalaryMin: null,
              expectedSalaryCurrency: "NGN",
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/ndpa/consents")) {
        consentsFetches += 1;
        return new Response(JSON.stringify({ consents: [] }), { status: 200 });
      }
      if (url.includes("/api/v1/talent-network")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const initialTalent: TalentProfilePublicDto[] = [
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        userId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        displayName: "Musa Abdullahi",
        headline: "Supply Chain Lead",
        bio: null,
        industry: "Logistics, Supply Chain & Maritime",
        location: "Kano",
        experienceLevel: "SENIOR",
        skills: ["Supply Chain"],
        availability: "OPEN",
        portfolioUrl: "javascript:alert(1)",
        isVisible: true,
        updatedAt: new Date().toISOString(),
      },
    ];

    render(
      <AuthProvider>
        <TalentCommunityHub initialTalent={initialTalent} initialPosts={[]} />
      </AuthProvider>,
    );

    // Unsafe javascript: URL must not render as an anchor
    expect(screen.queryByRole("link", { name: /Portfolio/i })).toBeNull();

    await waitFor(() => {
      expect(candidateProfileFetches).toBe(1);
      expect(consentsFetches).toBe(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "My Talent Profile" }));
    const headlineInput = screen.getByLabelText(/^Headline/i) as HTMLInputElement;
    await waitFor(() => {
      expect(headlineInput.value).toBe("Initial Headline");
    });

    fireEvent.change(headlineInput, { target: { value: "Unsaved Custom Headline" } });
    fireEvent.click(screen.getByRole("button", { name: /Opt-In Talent Directory/i }));
    fireEvent.click(screen.getByRole("button", { name: /Filter Talent/i }));

    await waitFor(() => {
      expect(screen.getByText(/No opted-in talent profiles match/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "My Talent Profile" }));
    expect((screen.getByLabelText(/^Headline/i) as HTMLInputElement).value).toBe(
      "Unsaved Custom Headline",
    );
    expect(candidateProfileFetches).toBe(1);
    expect(consentsFetches).toBe(1);
  });

  it("shows accessible role='alert' feedback on whitespace-only community post or comment without calling API", async () => {
    window.localStorage.setItem("xjobs_access_token", "cand-jwt");
    let postMutationCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) {
        return new Response(
          JSON.stringify({
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              email: "adaeze@example.ng",
              fullName: "Adaeze Nwachukwu",
              phone: "+2348091112222",
              role: "CANDIDATE",
              status: "ACTIVE",
              mfaEnabled: false,
              createdAt: new Date().toISOString(),
            },
            mfaEnabled: false,
            mfaVerified: false,
            permissions: ["candidate:manage_own"],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/v1/community/posts") && init?.method === "POST") {
        postMutationCount += 1;
        return new Response(JSON.stringify({}), { status: 201 });
      }
      return new Response(JSON.stringify({ items: [], consents: [], profile: { skills: [], preferredIndustries: [] } }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const samplePosts: CommunityPostDto[] = [
      {
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        authorId: "44444444-4444-4444-8444-444444444444",
        authorName: "Adaeze Nwachukwu",
        title: "Existing Discussion",
        body: "Sample community post body for comment validation.",
        category: "CAREER_ADVICE",
        status: "PUBLISHED",
        moderationReason: null,
        commentsCount: 0,
        comments: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    render(
      <AuthProvider>
        <TalentCommunityHub initialTalent={[]} initialPosts={samplePosts} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Community \(1\)/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Community \(1\)/i }));
    fireEvent.change(screen.getByLabelText(/Post Title/i), { target: { value: "     " } });
    fireEvent.change(screen.getByLabelText(/Discussion Content/i), { target: { value: "          " } });
    fireEvent.click(screen.getByRole("button", { name: /Publish Post/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/cannot be blank/i);
    });

    fireEvent.change(screen.getByLabelText(/Comment on Existing Discussion/i), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/Comment cannot be blank/i);
    });
    expect(postMutationCount).toBe(0);
  });

  it("[F-10] syncs JobsBrowser filter and data state when initialFilters/initialData props change while mounted", () => {
    const baseFilters = {
      q: "",
      industry: "",
      location: "",
      salaryMin: "",
      salaryMax: "",
      currency: "",
      experienceLevel: "",
      employmentType: "",
      workMode: "",
      page: 1,
    };
    const initialData = { items: [SAMPLE_JOB], total: 1, page: 1, limit: 12, totalPages: 1 };

    const { rerender } = render(
      <AuthProvider>
        <JobsBrowser initialData={initialData} initialFilters={baseFilters} />
      </AuthProvider>,
    );

    expect((screen.getByLabelText("Search Keyword") as HTMLInputElement).value).toBe("");

    rerender(
      <AuthProvider>
        <JobsBrowser
          initialData={{ items: [], total: 0, page: 1, limit: 12, totalPages: 0 }}
          initialFilters={{ ...baseFilters, q: "DevOps" }}
        />
      </AuthProvider>,
    );

    expect((screen.getByLabelText("Search Keyword") as HTMLInputElement).value).toBe("DevOps");
    expect(screen.getByText(/No matching jobs found/i)).toBeTruthy();
  });

  it("[F-14] sends null for salaryMin and salaryMax when clearing existing salary bounds in EmployerPortal edit modal", async () => {
    window.localStorage.setItem("xjobs_access_token", "emp-jwt");
    const jobId = "11111111-1111-4111-8111-111111111111";
    const initialJob = {
      id: jobId,
      employerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      employerName: "Victoria Island FinTech Ltd",
      title: "Backend Engineer",
      slug: "backend-engineer",
      description: "Build resilient Nigerian payment APIs and ledger services.",
      requirements: "4+ years TypeScript and PostgreSQL experience.",
      industry: "Banking, Finance & FinTech",
      location: "Lagos",
      salaryMin: 500000,
      salaryMax: 750000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "FULL_TIME",
      workMode: "HYBRID",
      status: "PENDING_APPROVAL",
      moderationReason: null,
      applicationDeadline: null,
      publishedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    let patchBody: Record<string, unknown> | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/me")) {
          return new Response(
            JSON.stringify({
              user: {
                id: "99999999-9999-4999-8999-999999999999",
                email: "talent@vifintech.example.ng",
                fullName: "VI HR",
                phone: null,
                role: "EMPLOYER",
                status: "ACTIVE",
                mfaEnabled: false,
                createdAt: new Date().toISOString(),
              },
              mfaEnabled: false,
              mfaVerified: false,
              permissions: ["employer:manage_own", "employer:post_jobs"],
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/api/v1/employer/profile")) {
          return new Response(
            JSON.stringify({
              profile: {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                ownerUserId: "99999999-9999-4999-8999-999999999999",
                companyName: "Victoria Island FinTech Ltd",
                slug: "vi-fintech",
                industry: "Banking, Finance & FinTech",
                companySize: "ENTERPRISE_250_PLUS",
                website: "https://vifintech.example.ng",
                location: "Lagos",
                description: "FinTech employer",
                cacNumber: "RC-123456",
                tinNumber: null,
                contactPersonName: "VI HR",
                contactPhone: "+2348090001111",
                verificationStatus: "VERIFIED",
                verificationNotes: null,
                verifiedAt: new Date().toISOString(),
                subscriptionTier: "ENTERPRISE_PRO",
                subscriptionStatus: "ACTIVE",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/api/v1/employer/jobs") && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ items: [initialJob] }), { status: 200 });
        }
        if (url.endsWith(`/api/v1/employer/jobs/${jobId}`) && init?.method === "PATCH") {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(
            JSON.stringify({
              job: {
                ...initialJob,
                ...patchBody,
                updatedAt: new Date().toISOString(),
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            items: [],
            subscriptionTier: "ENTERPRISE_PRO",
            subscriptionStatus: "ACTIVE",
            transactions: [],
            invoices: [],
          }),
          { status: 200 },
        );
      }),
    );

    render(
      <AuthProvider>
        <EmployerPortal initialTab="jobs" />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Backend Engineer")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    const minInput = await screen.findByLabelText(/^Edit Min Salary/i);
    const maxInput = screen.getByLabelText(/^Edit Max Salary/i);
    fireEvent.change(minInput, { target: { value: "" } });
    fireEvent.change(maxInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(patchBody).not.toBeNull();
    });
    expect(patchBody!.salaryMin).toBeNull();
    expect(patchBody!.salaryMax).toBeNull();
  });
});
