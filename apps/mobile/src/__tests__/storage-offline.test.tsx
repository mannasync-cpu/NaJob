import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import {
  addUserCv,
  cacheGet,
  cacheSet,
  clearUserScopedData,
  getAuthSession,
  getUserCvs,
  isAcademyProgramArray,
  isCareerServiceArray,
  isCommunityPostArray,
  isEmployerBillingResponse,
  isHrPackageArray,
  isInvoiceArray,
  isJobAlertArray,
  isJobSummaryArray,
  isPaginatedJobsResponse,
  isPrivacyNoticeDto,
  isPublicContentDto,
  setAuthSession,
} from "../lib/storage";
import { installFetchMock, jsonResponse, SAMPLE_CANDIDATE_USER, SAMPLE_JOB } from "./test-helpers";

describe("localStorage caching & offline resilience", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("persists cache entries, handles corrupt JSON safely, and clears user-scoped data", () => {
    cacheSet("jobs.last", { items: [SAMPLE_JOB], total: 1, page: 1, limit: 10, totalPages: 1 });
    const loaded = cacheGet<{ total: number }>("jobs.last");
    expect(loaded?.data.total).toBe(1);

    localStorage.setItem("xjobs.mobile.cache.broken", "{not-json");
    expect(cacheGet("broken")).toBeNull();

    setAuthSession({ accessToken: "tok", user: SAMPLE_CANDIDATE_USER });
    addUserCv(SAMPLE_CANDIDATE_USER.id, {
      id: "cv-1",
      originalFilename: "adaeze.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
      isPrimary: true,
      uploadedAt: "2026-02-01T00:00:00.000Z",
    });
    expect(getUserCvs(SAMPLE_CANDIDATE_USER.id)).toHaveLength(1);

    clearUserScopedData(SAMPLE_CANDIDATE_USER.id);
    expect(getUserCvs(SAMPLE_CANDIDATE_USER.id)).toEqual([]);
    expect(cacheGet("jobs.last")).toBeNull();
  });

  it("shows OfflineBanner with cached jobs when network fails and recovers on Retry", async () => {
    cacheSet("jobs.last", {
      items: [SAMPLE_JOB],
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
    });

    let failNetwork = true;
    installFetchMock(() => {
      if (failNetwork) {
        return Promise.reject(new TypeError("Network offline"));
      }
      return jsonResponse({
        items: [{ ...SAMPLE_JOB, title: "Recovered Cloud Engineer" }],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    });

    render(<App initialRoute="jobs" />);

    expect(await screen.findByText("Senior TypeScript Engineer")).toBeTruthy();
    expect(await screen.findByText(/Offline or Unreachable API/i)).toBeTruthy();

    failNetwork = false;
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));

    expect(await screen.findByText("Recovered Cloud Engineer")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText(/Offline or Unreachable API/i)).toBeNull();
    });
  });

  it("renders EmptyState with retry when offline and no cache is present", async () => {
    installFetchMock(() => Promise.reject(new TypeError("Offline")));

    render(<App initialRoute="jobs" />);

    expect(await screen.findByText(/No matching jobs found/i)).toBeTruthy();
    expect(await screen.findByText(/Offline or Unreachable API/i)).toBeTruthy();
  });

  it("recovers safely from partial or wrong-shaped localStorage session and caches without crashing", async () => {
    localStorage.setItem(
      "xjobs.mobile.session",
      JSON.stringify({ accessToken: "tok123", user: { id: "u1" } }),
    );
    localStorage.setItem(
      "xjobs.mobile.cache.home.jobs",
      JSON.stringify({ data: { wrong: true }, cachedAt: "2026-11-27T00:00:00Z" }),
    );
    localStorage.setItem(
      "xjobs.mobile.cache.jobs.last",
      JSON.stringify({ data: { wrong: true }, cachedAt: "2026-11-27T00:00:00Z" }),
    );

    expect(getAuthSession()).toBeNull();
    expect(localStorage.getItem("xjobs.mobile.session")).toBeNull();
    expect(cacheGet("home.jobs", isJobSummaryArray)).toBeNull();
    expect(cacheGet("jobs.last", isPaginatedJobsResponse)).toBeNull();

    // Re-seed corrupt values right before rendering Home and Jobs offline
    localStorage.setItem(
      "xjobs.mobile.session",
      JSON.stringify({ accessToken: "tok123", user: { id: "u1" } }),
    );
    localStorage.setItem(
      "xjobs.mobile.cache.home.jobs",
      JSON.stringify({ data: { wrong: true }, cachedAt: "2026-11-27T00:00:00Z" }),
    );
    localStorage.setItem(
      "xjobs.mobile.cache.jobs.last",
      JSON.stringify({ data: { wrong: true }, cachedAt: "2026-11-27T00:00:00Z" }),
    );

    installFetchMock(() => Promise.reject(new TypeError("Offline")));

    const homeView = render(<App initialRoute="home" />);
    expect(await screen.findByText(/No jobs loaded yet/i)).toBeTruthy();
    homeView.unmount();

    render(<App initialRoute="jobs" />);
    expect(await screen.findByText(/No matching jobs found/i)).toBeTruthy();
  });

  it("evicts deep-nested corrupt caches for public.content, ndpa.notice, invoices, and community.posts and renders safely offline", async () => {
    installFetchMock(() => Promise.reject(new TypeError("Offline")));

    // 1. public.content with shallow-valid top level but corrupt nested pricing/faq/aboutBvodac/terms
    localStorage.setItem(
      "xjobs.mobile.cache.public.content",
      JSON.stringify({
        data: {
          aboutBvodac: { headline: "BVODAC", summary: "Summary", mission: "Mission" },
          pricing: [{ tier: "Pro", segment: "SME", priceLabel: "₦25k" }],
          faq: [null],
          terms: { version: "1.0", summary: "Terms" },
        },
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("public.content", isPublicContentDto)).toBeNull();
    expect(localStorage.getItem("xjobs.mobile.cache.public.content")).toBeNull();

    // Re-seed right before rendering PublicInfoScreen offline
    localStorage.setItem(
      "xjobs.mobile.cache.public.content",
      JSON.stringify({
        data: {
          aboutBvodac: {
            headline: "BVODAC",
            summary: "Summary",
            mission: "Mission",
            ownershipStatement: "BVODAC Ltd",
          },
          pricing: [{ tier: "Pro", segment: "SME", priceLabel: "₦25k" }],
          faq: [{ question: "Q?", answer: "A." }],
          terms: { version: "1.0", updatedAt: "2026-01-01", summary: "Terms" },
        },
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    const publicView = render(<App initialRoute="public-info" />);
    expect(
      await screen.findByText(/Connect to the API to load pricing, FAQ/i),
    ).toBeTruthy();
    expect(localStorage.getItem("xjobs.mobile.cache.public.content")).toBeNull();
    publicView.unmount();

    // 2. ndpa.notice with corrupt retentionSchedule: [null]
    localStorage.setItem(
      "xjobs.mobile.cache.ndpa.notice",
      JSON.stringify({
        data: {
          version: "1.0.0",
          effectiveDate: "2026-01-01",
          controller: "BVODAC Ltd",
          privacyEmail: "privacy@bvodac.ng",
          summary: "Notice summary",
          lawfulBases: ["Consent"],
          retentionSchedule: [null],
          subjectRights: ["Erasure"],
        },
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    const ndpaView = render(<App initialRoute="ndpa-privacy" />);
    expect(await screen.findByText(/NDPA 2023 Privacy & Data Rights/i)).toBeTruthy();
    await waitFor(() => {
      expect(localStorage.getItem("xjobs.mobile.cache.ndpa.notice")).toBeNull();
    });
    expect(cacheGet("ndpa.notice", isPrivacyNoticeDto)).toBeNull();
    ndpaView.unmount();

    // 3. invoices.<userId> with corrupt lineItems: [null]
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });
    const invoicesKey = `xjobs.mobile.cache.invoices.${SAMPLE_CANDIDATE_USER.id}`;
    localStorage.setItem(
      invoicesKey,
      JSON.stringify({
        data: [
          {
            id: "inv-1",
            invoiceNumber: "INV-2026-0001",
            status: "ISSUED",
            issuedAt: "2026-02-01T00:00:00.000Z",
            totalMinor: 2500000,
            currency: "NGN",
            lineItems: [null],
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    const invoicesView = render(<App initialRoute="invoices" />);
    expect(await screen.findByText(/No invoices issued yet/i)).toBeTruthy();
    expect(localStorage.getItem(invoicesKey)).toBeNull();
    expect(cacheGet(`invoices.${SAMPLE_CANDIDATE_USER.id}`, isInvoiceArray)).toBeNull();
    invoicesView.unmount();
    localStorage.clear();

    // 4. community.posts with corrupt comments: "corrupt-string-has-length" and comments: [null]
    localStorage.setItem(
      "xjobs.mobile.cache.community.posts",
      JSON.stringify({
        data: [
          {
            id: "post-1",
            title: "FinTech Engineering",
            body: "Detailed post body",
            category: "CAREER_ADVICE",
            authorName: "Adaeze",
            createdAt: "2026-02-01T00:00:00.000Z",
            comments: "corrupt-string-has-length",
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    const communityView = render(<App initialRoute="community" />);
    expect(await screen.findByText(/No community posts yet/i)).toBeTruthy();
    expect(localStorage.getItem("xjobs.mobile.cache.community.posts")).toBeNull();
    communityView.unmount();

    localStorage.setItem(
      "xjobs.mobile.cache.community.posts",
      JSON.stringify({
        data: [
          {
            id: "post-2",
            title: "FinTech Engineering",
            body: "Detailed post body",
            category: "CAREER_ADVICE",
            authorName: "Adaeze",
            createdAt: "2026-02-01T00:00:00.000Z",
            comments: [null],
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("community.posts", isCommunityPostArray)).toBeNull();
  });

  it("rejects and evicts invalid currency, missing nullable numbers, and corrupt nested transaction/alert fields", () => {
    localStorage.setItem(
      "xjobs.mobile.cache.home.jobs",
      JSON.stringify({
        data: [{ ...SAMPLE_JOB, salaryCurrency: "BOGUS" }],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("home.jobs", isJobSummaryArray)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.jobs.last",
      JSON.stringify({
        data: {
          items: [{ ...SAMPLE_JOB, salaryMin: undefined }],
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        },
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("jobs.last", isPaginatedJobsResponse)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.employer.billing.u1",
      JSON.stringify({
        data: {
          subscriptionTier: "SME_FREE",
          subscriptionStatus: "ACTIVE",
          transactions: [null],
          invoices: [],
        },
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("employer.billing.u1", isEmployerBillingResponse)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.future.academy",
      JSON.stringify({
        data: [
          {
            id: "prog-1",
            title: "Bootcamp",
            trainingArea: "Tech",
            durationWeeks: 8,
            certificateType: "Completion",
            accreditationNote: "Note",
            description: "Desc",
            priceMinor: null,
            currency: "BOGUS",
            deliveryModes: ["Virtual"],
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("future.academy", isAcademyProgramArray)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.future.hr",
      JSON.stringify({
        data: [
          {
            id: "pkg-1",
            title: "HR Setup",
            targetSegment: "SME",
            description: "Desc",
            currency: "NGN",
            scopePillars: ["Policies"],
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("future.hr", isHrPackageArray)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.careers.catalogue",
      JSON.stringify({
        data: [
          {
            id: "svc-1",
            title: "ATS CV",
            category: "ATS_CV",
            description: "Desc",
            deliverables: ["PDF"],
            priceMinor: 2500000,
            currency: "BOGUS",
            turnaroundDays: 3,
          },
        ],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("careers.catalogue", isCareerServiceArray)).toBeNull();

    localStorage.setItem(
      "xjobs.mobile.cache.candidate.alerts.u1",
      JSON.stringify({
        data: [{ id: "a1", name: "Alert", frequency: "DAILY", workMode: 123 }],
        cachedAt: "2026-11-27T00:00:00Z",
      }),
    );
    expect(cacheGet("candidate.alerts.u1", isJobAlertArray)).toBeNull();
  });
});
