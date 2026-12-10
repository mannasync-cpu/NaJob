import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { CheckoutModal } from "../components/CheckoutModal";
import { AuthProvider } from "../context/AuthContext";
import { NetworkProvider } from "../context/NetworkContext";
import { resolveInitialRouteFromPathname, routeToPathname } from "../lib/routes";
import { setAuthSession } from "../lib/storage";
import { AuthScreen } from "../screens/AuthScreen";
import { CareerServicesScreen } from "../screens/CareerServicesScreen";
import { EmployerJobsScreen } from "../screens/EmployerJobsScreen";
import { JobDetailScreen } from "../screens/JobDetailScreen";
import {
  installFetchMock,
  jsonResponse,
  SAMPLE_CANDIDATE_USER,
  SAMPLE_EMPLOYER_USER,
  SAMPLE_JOB,
} from "./test-helpers";

describe("Mobile Tier 5 Hardening Regressions (F-09, F-10, F-11, F-14)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("[F-09] resets mfaNotice when switching tabs or changing initialMode in AuthScreen", async () => {
    installFetchMock((url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse({
          mfaRequired: true,
          mfaChallengeToken: "challenge-123",
          user: { ...SAMPLE_CANDIDATE_USER, role: "SUPER_ADMIN" },
        });
      }
      return jsonResponse({});
    });

    const onNavigate = vi.fn();
    const { rerender } = render(
      <AuthProvider>
        <AuthScreen initialMode="login" onNavigate={onNavigate} />
      </AuthProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "superadmin@bvodac.internal" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Sign In$/i }).at(-1)!);

    expect(await screen.findByText(/Admin Console MFA Required/i)).toBeTruthy();

    // Switching tab to Create Account must clear mfaNotice
    fireEvent.click(screen.getByRole("button", { name: /^Create Account$/i }));
    expect(screen.queryByText(/Admin Console MFA Required/i)).toBeNull();

    // Switch back to Sign In, trigger MFA notice again, then change initialMode prop to register
    fireEvent.click(screen.getByRole("button", { name: /^Sign In$/i }));
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "superadmin@bvodac.internal" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Sign In$/i }).at(-1)!);
    expect(await screen.findByText(/Admin Console MFA Required/i)).toBeTruthy();

    rerender(
      <AuthProvider>
        <AuthScreen initialMode="register" onNavigate={onNavigate} />
      </AuthProvider>,
    );
    expect(screen.queryByText(/Admin Console MFA Required/i)).toBeNull();
  });

  it("[F-10] parses and serializes /jobs?q=... query prefill across mobile router and App mount", async () => {
    expect(resolveInitialRouteFromPathname("/jobs?q=Engineer")).toEqual({
      route: "jobs",
      q: "Engineer",
    });
    expect(routeToPathname("jobs", { q: "Engineer" })).toBe("/jobs?q=Engineer");

    const fetchSpy = installFetchMock((url) => {
      if (url.includes("/api/v1/jobs")) {
        return jsonResponse({ items: [SAMPLE_JOB], total: 1, page: 1, limit: 10, totalPages: 1 });
      }
      return jsonResponse({ items: [] });
    });

    window.history.replaceState({}, "", "/jobs?q=Engineer");
    render(<App />);

    const searchInput = (await screen.findByLabelText(/Search Jobs/i)) as HTMLInputElement;
    expect(searchInput.value).toBe("Engineer");

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([url]) => String(url).includes("/api/v1/jobs?q=Engineer")),
      ).toBe(true);
    });
  });

  it("[F-11] strips unsafe javascript: URLs from <a href> sinks in Mobile UI", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });

    installFetchMock((url) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own", "career_orders:manage_own"],
        });
      }
      if (url.endsWith("/api/v1/career-services")) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith("/api/v1/career-services/orders")) {
        return jsonResponse({
          items: [
            {
              id: "10101010-1010-4010-8010-101010101010",
              orderNumber: "ORD-MOB-XSS",
              userId: SAMPLE_CANDIDATE_USER.id,
              serviceId: "20202020-2020-4020-8020-202020202020",
              serviceTitle: "CV Optimisation",
              cvFileId: null,
              amountMinor: 2500000,
              currency: "NGN",
              paymentStatus: "PAID",
              deliveryStatus: "DELIVERED",
              targetRole: "Backend Engineer",
              notes: null,
              deliveryNotes: "Completed",
              deliverableUrl: "javascript:alert(1)",
              createdAt: "2026-11-25T10:00:00.000Z",
              updatedAt: "2026-11-25T10:00:00.000Z",
            },
          ],
        });
      }
      if (url.includes(`/api/v1/jobs/${SAMPLE_JOB.id}`)) {
        return jsonResponse({
          job: {
            ...SAMPLE_JOB,
            description: "Role description for XSS verification.",
            requirements: "TypeScript and security.",
            employerIndustry: "Technology & Software",
            employerLocation: "Lagos",
            employerWebsite: "javascript:alert(2)",
            createdAt: "2026-11-25T10:00:00.000Z",
            updatedAt: "2026-11-25T10:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/payments/checkout")) {
        return jsonResponse(
          {
            reference: "XJB-XSS-REF",
            authorizationUrl: "javascript:alert(3)",
            provider: "sandbox",
            amountMinor: 2500000,
            currency: "NGN",
          },
          201,
        );
      }
      return jsonResponse({ items: [] });
    });

    render(
      <NetworkProvider>
        <AuthProvider>
          <CareerServicesScreen onNavigate={vi.fn()} />
        </AuthProvider>
      </NetworkProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /My Orders/i }));
    await waitFor(() => {
      expect(screen.getByText(/ORD-MOB-XSS/i)).toBeTruthy();
    });
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
    cleanup();

    render(
      <NetworkProvider>
        <AuthProvider>
          <JobDetailScreen jobId={SAMPLE_JOB.id} onNavigate={vi.fn()} />
        </AuthProvider>
      </NetworkProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(SAMPLE_JOB.title)).toBeTruthy();
    });
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
    cleanup();

    render(
      <CheckoutModal
        open
        onClose={vi.fn()}
        title="Checkout Test"
        entityType="CAREER_ORDER"
        entityId="10101010-1010-4010-8010-101010101010"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Initialize Checkout/i }));
    await waitFor(() => {
      expect(screen.getByText(/XJB-XSS-REF/i)).toBeTruthy();
    });
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it("[F-14] sends null for salaryMin and salaryMax when clearing salary bounds in mobile EmployerJobsScreen edit modal", async () => {
    setAuthSession({ accessToken: "emp-jwt", user: SAMPLE_EMPLOYER_USER });
    const jobId = "55555555-5555-4555-8555-555555555555";
    const existingJob = {
      id: jobId,
      employerId: "44444444-4444-4444-8444-444444444444",
      employerName: "Victoria Island FinTech Ltd",
      title: "Mobile Platform Engineer",
      slug: "mobile-platform-engineer",
      description: "Build cross-platform Capacitor applications for Nigerian talent.",
      requirements: "4+ years TypeScript and React.",
      industry: "Technology & Software",
      location: "Lagos",
      salaryMin: 400000,
      salaryMax: 700000,
      salaryCurrency: "NGN" as const,
      salaryPeriod: "MONTHLY" as const,
      experienceLevel: "MID" as const,
      employmentType: "FULL_TIME" as const,
      workMode: "HYBRID" as const,
      status: "PENDING_APPROVAL" as const,
      moderationReason: null,
      applicationDeadline: null,
      publishedAt: null,
      createdAt: "2026-11-25T10:00:00.000Z",
      updatedAt: "2026-11-25T10:00:00.000Z",
    };

    let patchPayload: Record<string, unknown> | null = null;
    installFetchMock((url, init) => {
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
            id: "44444444-4444-4444-8444-444444444444",
            ownerUserId: SAMPLE_EMPLOYER_USER.id,
            companyName: "Victoria Island FinTech Ltd",
            slug: "vi-fintech",
            industry: "Technology & Software",
            companySize: "ENTERPRISE_250_PLUS",
            website: "https://vifintech.example.ng",
            location: "Lagos",
            description: "FinTech",
            cacNumber: "RC-123456",
            tinNumber: null,
            contactPersonName: "Funke Adewale",
            contactPhone: "+2348032223344",
            verificationStatus: "VERIFIED",
            verificationNotes: null,
            verifiedAt: "2026-11-20T10:00:00.000Z",
            subscriptionTier: "ENTERPRISE_PRO",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-11-20T10:00:00.000Z",
            updatedAt: "2026-11-20T10:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/employer/jobs") && (!init.method || init.method === "GET")) {
        return jsonResponse({ items: [existingJob] });
      }
      if (url.endsWith(`/api/v1/employer/jobs/${jobId}`) && init.method === "PATCH") {
        patchPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({ job: { ...existingJob, ...patchPayload } });
      }
      return jsonResponse({ items: [] });
    });

    render(
      <NetworkProvider>
        <AuthProvider>
          <EmployerJobsScreen onNavigate={vi.fn()} />
        </AuthProvider>
      </NetworkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Mobile Platform Engineer")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    const minInput = await screen.findByLabelText(/Min Salary/i);
    const maxInput = screen.getByLabelText(/Max Salary/i);
    fireEvent.change(minInput, { target: { value: "" } });
    fireEvent.change(maxInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Update Job/i }));

    await waitFor(() => {
      expect(patchPayload).not.toBeNull();
    });
    expect(patchPayload!.salaryMin).toBeNull();
    expect(patchPayload!.salaryMax).toBeNull();
  });
});
