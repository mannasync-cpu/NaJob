import { BRAND_CONFIG } from "@xjobs/config";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { getAuthSession, setAuthSession } from "../lib/storage";
import { installFetchMock, jsonResponse, SAMPLE_CANDIDATE_USER } from "./test-helpers";

describe("Auth & NDPA privacy, consents and erasure workflows", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("enforces explicit NDPA privacyNotice checkbox and supports Employer registration with companyName", async () => {
    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/register")) {
        const body = JSON.parse(String(init.body));
        return jsonResponse(
          {
            accessToken: "emp-jwt-token",
            user: {
              ...SAMPLE_CANDIDATE_USER,
              email: body.email,
              fullName: body.fullName,
              role: body.role,
            },
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/employer/profile")) {
        return jsonResponse({
          profile: {
            id: "emp-1",
            ownerUserId: SAMPLE_CANDIDATE_USER.id,
            companyName: "Lagos Logistics Ltd",
            slug: "lagos-logistics-ltd",
            industry: "Logistics, Supply Chain & Maritime",
            companySize: "SME_11_50",
            website: null,
            location: "Lagos",
            description: null,
            cacNumber: null,
            tinNumber: null,
            contactPersonName: null,
            contactPhone: null,
            verificationStatus: "UNSUBMITTED",
            verificationNotes: null,
            verifiedAt: null,
            subscriptionTier: "SME_FREE",
            subscriptionStatus: "ACTIVE",
            createdAt: "2026-02-01T00:00:00.000Z",
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
        });
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="auth" />);

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));
    fireEvent.change(screen.getByLabelText(/Account Type/i), {
      target: { value: "EMPLOYER" },
    });
    expect(screen.getByLabelText(/Company Name/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: "Emeka Obi" },
    });
    fireEvent.change(screen.getByLabelText(/Company Name/i), {
      target: { value: "Lagos Logistics Ltd" },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "hr@lagoslogistics.ng" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "StrongPass!2026" },
    });

    // Submit without privacyNotice checkbox -> blocked client-side
    const submitCreateBtn = screen.getAllByRole("button", { name: /^Create Account$/i }).at(-1)!;
    fireEvent.click(submitCreateBtn);
    expect(
      await screen.findByText(/Explicit acceptance of the NDPA Privacy Notice is required/i),
    ).toBeTruthy();

    // Check explicit privacy notice + optional job alerts
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[2]!);

    fireEvent.click(submitCreateBtn);

    await waitFor(() => {
      const regCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).endsWith("/api/v1/auth/register"),
      );
      expect(regCall).toBeTruthy();
      const payload = JSON.parse(String(regCall![1]?.body));
      expect(payload.role).toBe("EMPLOYER");
      expect(payload.companyName).toBe("Lagos Logistics Ltd");
      expect(payload.consents).toEqual({
        privacyNotice: true,
        talentNetwork: false,
        jobAlerts: true,
      });
    });

    expect(await screen.findByText(/Employer Overview/i)).toBeTruthy();
    expect(getAuthSession()?.accessToken).toBe("emp-jwt-token");
  });

  it("directs privileged MFA roles to Admin Console on login", async () => {
    installFetchMock((url) => {
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse({
          mfaRequired: true,
          mfaChallengeToken: "challenge-123",
          user: {
            ...SAMPLE_CANDIDATE_USER,
            role: "FINANCE_ADMIN",
          },
        });
      }
      return jsonResponse({});
    });

    render(<App initialRoute="auth" />);

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "finance@bvodac.internal" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "AdminPass!2026" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Sign In$/i }).at(-1)!);

    expect(await screen.findByText(/Admin Console MFA Required/i)).toBeTruthy();
    expect(screen.getByText(new RegExp(BRAND_CONFIG.domains.admin))).toBeTruthy();
    expect(getAuthSession()).toBeNull();
  });

  it("loads NDPA privacy notice, updates consents, and erases account & local session", async () => {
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
      if (url.endsWith("/api/v1/ndpa/privacy-notice")) {
        return jsonResponse({
          version: "1.0.0",
          effectiveDate: "2026-01-01",
          controller: BRAND_CONFIG.legalEntity,
          privacyEmail: BRAND_CONFIG.privacyEmail,
          summary: "NDPA 2023 compliant processing notice.",
          lawfulBases: ["Consent", "Contract"],
          retentionSchedule: [
            { category: "Candidate CVs", period: "24 months", basis: "User control" },
          ],
          subjectRights: ["Right to erasure"],
        });
      }
      if (url.endsWith("/api/v1/ndpa/consents") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          consents: [
            {
              id: "c-1",
              consentType: "TALENT_NETWORK",
              version: "1.0.0",
              granted: false,
              grantedAt: "2026-01-10T00:00:00.000Z",
              withdrawnAt: null,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/ndpa/consents") && init.method === "PUT") {
        return jsonResponse({
          consents: [
            {
              id: "c-1",
              consentType: "TALENT_NETWORK",
              version: "1.0.0",
              granted: true,
              grantedAt: "2026-02-01T00:00:00.000Z",
              withdrawnAt: null,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/account/delete")) {
        return jsonResponse({
          deleted: true,
          deletionReceiptId: "99999999-9999-4999-8999-999999999999",
          erasedAt: "2026-02-02T00:00:00.000Z",
          anonymizedInvoicesCount: 1,
        });
      }
      return jsonResponse({});
    });

    render(<App initialRoute="ndpa-privacy" />);

    expect(await screen.findByText(/Privacy Notice \(v1\.0\.0/i)).toBeTruthy();

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]!); // Talent Network consent
    fireEvent.click(screen.getByRole("button", { name: /Save Consent Preferences/i }));
    expect(await screen.findByText(/NDPA consent preferences updated/i)).toBeTruthy();

    // Account deletion
    fireEvent.change(screen.getByLabelText(/Confirm Current Password/i), {
      target: { value: "MyPassword!2026" },
    });
    const deleteConfirm = screen.getByLabelText(/permanently deletes my account/i);
    fireEvent.click(deleteConfirm);
    fireEvent.click(screen.getByRole("button", { name: /Permanently Delete My Account/i }));

    expect(await screen.findByText(/Account Permanently Erased/i)).toBeTruthy();
    expect(getAuthSession()).toBeNull();
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).endsWith("/api/v1/account/delete")),
    ).toBe(true);
  });
});
