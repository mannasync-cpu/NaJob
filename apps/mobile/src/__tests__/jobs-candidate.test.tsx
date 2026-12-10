import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { addUserCv, getUserCvs, setAuthSession } from "../lib/storage";
import { installFetchMock, jsonResponse, SAMPLE_CANDIDATE_USER, SAMPLE_JOB } from "./test-helpers";

describe("Jobs marketplace & Candidate workflows", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("filters jobs with query params, saves/unsaves, and applies using job.id UUID and uploaded cvFileId", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });
    const cvId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    addUserCv(SAMPLE_CANDIDATE_USER.id, {
      id: cvId,
      originalFilename: "adaeze-cv.pdf",
      mimeType: "application/pdf",
      sizeBytes: 24000,
      isPrimary: true,
      uploadedAt: "2026-02-01T00:00:00.000Z",
    });

    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own", "jobs:apply"],
        });
      }
      if (url.includes("/api/v1/jobs?")) {
        return jsonResponse({
          items: [SAMPLE_JOB],
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        });
      }
      if (url.endsWith(`/api/v1/jobs/${SAMPLE_JOB.id}`)) {
        return jsonResponse({
          job: {
            ...SAMPLE_JOB,
            description: "Build scalable NGN payment rails.",
            requirements: "4+ years TypeScript & PostgreSQL.",
            employerIndustry: "Banking, Finance & FinTech",
            employerLocation: "Lagos",
            employerWebsite: "https://vifintech.example.ng",
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/candidate/saved-jobs") && (!init.method || init.method === "GET")) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith(`/api/v1/candidate/saved-jobs/${SAMPLE_JOB.id}`) && init.method === "POST") {
        return jsonResponse(
          {
            savedJob: {
              id: "save-1",
              jobId: SAMPLE_JOB.id,
              createdAt: "2026-02-01T00:00:00.000Z",
              job: SAMPLE_JOB,
            },
          },
          201,
        );
      }
      if (url.endsWith(`/api/v1/jobs/${SAMPLE_JOB.id}/apply`) && init.method === "POST") {
        return jsonResponse(
          {
            application: {
              id: "app-uuid-1",
              jobId: SAMPLE_JOB.id,
              candidateId: SAMPLE_CANDIDATE_USER.id,
              cvFileId: cvId,
              coverNote: "Ready to join immediately.",
              expectedSalaryMinor: 120000000,
              currency: "NGN",
              status: "SUBMITTED",
              appliedAt: "2026-02-02T00:00:00.000Z",
              updatedAt: "2026-02-02T00:00:00.000Z",
            },
          },
          201,
        );
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="jobs" />);

    expect(await screen.findByText("Senior TypeScript Engineer")).toBeTruthy();

    // Open filters and search with location + workMode
    fireEvent.click(screen.getByRole("button", { name: /Filters/i }));
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Lagos" } });
    fireEvent.change(screen.getByLabelText("Work Mode"), { target: { value: "HYBRID" } });
    fireEvent.change(screen.getByLabelText("Search Jobs"), { target: { value: "TypeScript" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply search/i }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([url]) => {
          const s = String(url);
          return s.includes("q=TypeScript") && s.includes("location=Lagos") && s.includes("workMode=HYBRID");
        }),
      ).toBe(true);
    });

    // Save job
    fireEvent.click(screen.getByRole("button", { name: /Save Senior TypeScript Engineer/i }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([url, init]) =>
            String(url).endsWith(`/api/v1/candidate/saved-jobs/${SAMPLE_JOB.id}`) &&
            init?.method === "POST",
        ),
      ).toBe(true);
    });

    // Open Job Detail and apply using UUID + CV
    fireEvent.click(screen.getByRole("button", { name: /View Job/i }));
    expect(await screen.findByText(/Build scalable NGN payment rails/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Apply for this Role/i }));
    fireEvent.change(screen.getByLabelText(/Expected Salary/i), { target: { value: "1200000" } });
    fireEvent.change(screen.getByPlaceholderText(/Highlight your relevant experience/i), {
      target: { value: "Ready to join immediately." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Application/i }));

    expect(await screen.findByText(/Ref: app-uuid-1/i)).toBeTruthy();
    const applyCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).endsWith(`/api/v1/jobs/${SAMPLE_JOB.id}/apply`),
    );
    expect(applyCall).toBeTruthy();
    expect(JSON.parse(String(applyCall![1]?.body))).toMatchObject({
      cvFileId: cvId,
      coverNote: "Ready to join immediately.",
      expectedSalaryMinor: 120000000,
    });
  });

  it("validates CV upload size/type client-side, uploads valid PDF, and updates candidate profile", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });

    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own"],
        });
      }
      if (url.endsWith("/api/v1/candidate/profile")) {
        return jsonResponse({
          profile: {
            id: "prof-1",
            userId: SAMPLE_CANDIDATE_USER.id,
            fullName: SAMPLE_CANDIDATE_USER.fullName,
            email: SAMPLE_CANDIDATE_USER.email,
            phone: SAMPLE_CANDIDATE_USER.phone,
            headline: "Backend Engineer",
            summary: "FinTech engineer",
            location: "Lagos",
            skills: ["TypeScript"],
            yearsExperience: 5,
            currentRole: "Senior Engineer",
            preferredIndustries: ["Technology & Software"],
            expectedSalaryMin: 800000,
            expectedSalaryCurrency: "NGN",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      if (url.endsWith("/api/v1/candidate/cv") && init.method === "POST") {
        return jsonResponse(
          {
            cv: {
              id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
              originalFilename: "valid-cv.pdf",
              mimeType: "application/pdf",
              sizeBytes: 1200,
              isPrimary: true,
              uploadedAt: "2026-02-02T00:00:00.000Z",
            },
          },
          201,
        );
      }
      return jsonResponse({});
    });

    render(<App initialRoute="candidate-profile" />);
    expect(await screen.findByDisplayValue("Backend Engineer")).toBeTruthy();

    const fileInput = screen.getByLabelText(/Upload CV file/i) as HTMLInputElement;

    // Reject .exe file
    const badFile = new File(["MZ"], "malware.exe", { type: "application/x-msdownload" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Only \.pdf or \.docx CV documents are allowed/i)).toBeTruthy();

    // Reject >5MB PDF
    const oversized = new File(["%PDF"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(oversized, "size", { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(await screen.findByText(/must not exceed 5 MB/i)).toBeTruthy();

    // Upload valid PDF
    const goodPdf = new File(["%PDF-1.4 content"], "valid-cv.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [goodPdf] } });

    expect(await screen.findByText(/Uploaded valid-cv\.pdf as primary CV/i)).toBeTruthy();
    expect(getUserCvs(SAMPLE_CANDIDATE_USER.id)).toHaveLength(1);

    // Save profile
    fireEvent.click(screen.getByRole("button", { name: /Save Profile/i }));
    expect(await screen.findByText(/Candidate profile saved/i)).toBeTruthy();
    expect(
      fetchSpy.mock.calls.some(
        ([url, init]) => String(url).endsWith("/api/v1/candidate/profile") && init?.method === "PUT",
      ),
    ).toBe(true);
  });

  it("manages job alerts and displays candidate application status tracking", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });

    let alertCreated = false;
    let alertDeleted = false;

    installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own"],
        });
      }
      if (url.endsWith("/api/v1/candidate/saved-jobs")) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith("/api/v1/candidate/alerts") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          items:
            alertCreated && !alertDeleted
              ? [
                  {
                    id: "alert-1",
                    name: "Lagos Node Alerts",
                    keywords: "TypeScript",
                    industry: null,
                    location: "Lagos",
                    workMode: null,
                    employmentType: null,
                    minSalaryNgn: 500000,
                    frequency: "DAILY",
                    isActive: true,
                    createdAt: "2026-02-02T00:00:00.000Z",
                  },
                ]
              : [],
        });
      }
      if (url.endsWith("/api/v1/candidate/alerts") && init.method === "POST") {
        alertCreated = true;
        return jsonResponse(
          {
            alert: {
              id: "alert-1",
              name: "Lagos Node Alerts",
              keywords: "TypeScript",
              industry: null,
              location: "Lagos",
              workMode: null,
              employmentType: null,
              minSalaryNgn: 500000,
              frequency: "DAILY",
              isActive: true,
              createdAt: "2026-02-02T00:00:00.000Z",
            },
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/candidate/alerts/alert-1") && init.method === "DELETE") {
        alertDeleted = true;
        return jsonResponse({ deleted: true, id: "alert-1" });
      }
      return jsonResponse({});
    });

    render(<App initialRoute="saved-alerts" />);
    fireEvent.click(await screen.findByRole("button", { name: /Job Alerts/i }));
    fireEvent.change(screen.getByLabelText(/Alert Name/i), {
      target: { value: "Lagos Node Alerts" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Job Alert/i }));

    expect(await screen.findByText("Lagos Node Alerts")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Delete alert Lagos Node Alerts/i }));
    await waitFor(() => {
      expect(screen.queryByText("Lagos Node Alerts")).toBeNull();
    });
  });

  it("renders candidate applications tracking screen", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });
    installFetchMock((url) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own"],
        });
      }
      if (url.endsWith("/api/v1/candidate/applications")) {
        return jsonResponse({
          items: [
            {
              id: "app-1",
              jobId: SAMPLE_JOB.id,
              candidateId: SAMPLE_CANDIDATE_USER.id,
              cvFileId: null,
              coverNote: null,
              expectedSalaryMinor: 90000000,
              currency: "NGN",
              status: "INTERVIEW",
              appliedAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-02T00:00:00.000Z",
              jobTitle: SAMPLE_JOB.title,
              employerName: SAMPLE_JOB.employerName,
              location: "Lagos",
              workMode: "HYBRID",
            },
          ],
        });
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="applications" />);
    expect(await screen.findByText(SAMPLE_JOB.title)).toBeTruthy();
    expect(screen.getByText("INTERVIEW")).toBeTruthy();
  });

  it("rejects expectedSalary exceeding PG int32 minor-unit limit client-side before fetch", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });

    const fetchSpy = installFetchMock((url) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["candidate:manage_own", "jobs:apply"],
        });
      }
      if (url.endsWith(`/api/v1/jobs/${SAMPLE_JOB.id}`)) {
        return jsonResponse({
          job: {
            ...SAMPLE_JOB,
            description: "Build scalable NGN payment rails.",
            requirements: "4+ years TypeScript & PostgreSQL.",
            employerIndustry: "Banking, Finance & FinTech",
            employerLocation: "Lagos",
            employerWebsite: null,
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="job-detail" initialJobId={SAMPLE_JOB.id} />);
    fireEvent.click(await screen.findByRole("button", { name: /Apply for this Role/i }));

    const salaryInput = screen.getByLabelText(/Expected Salary/i) as HTMLInputElement;
    expect(salaryInput.max).toBe("21474836");
    fireEvent.change(salaryInput, { target: { value: "25000000" } });
    fireEvent.submit(salaryInput.closest("form")!);

    expect(
      await screen.findByText(/Expected salary must be between 0 and 21,474,836 NGN/i),
    ).toBeTruthy();
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).endsWith(`/api/v1/jobs/${SAMPLE_JOB.id}/apply`)),
    ).toBe(false);
  });

  it("resets initialJobQuery when navigating to jobs without a q parameter", async () => {
    const fetchSpy = installFetchMock((url) => {
      if (url.includes("/api/v1/jobs")) {
        return jsonResponse({
          items: [SAMPLE_JOB],
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        });
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="home" />);
    const quickInput = await screen.findByLabelText(/Quick job search/i);
    fireEvent.change(quickInput, { target: { value: "FinTech" } });
    fireEvent.click(screen.getByRole("button", { name: /Search jobs/i }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([url]) => String(url).includes("q=FinTech")),
      ).toBe(true);
    });

    // Navigate to Careers tab, then back to Jobs tab without params
    fireEvent.click(screen.getByRole("button", { name: /^Careers$/i }));
    expect(await screen.findByText(/ATS CVs, cover letters/i)).toBeTruthy();

    fetchSpy.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /^Jobs$/i }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([url]) => String(url).includes("/api/v1/jobs?")),
      ).toBe(true);
    });
    const jobsSearchInput = screen.getByLabelText(/Search Jobs/i) as HTMLInputElement;
    expect(jobsSearchInput.value).toBe("");
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).includes("q=FinTech")),
    ).toBe(false);
  });
});
