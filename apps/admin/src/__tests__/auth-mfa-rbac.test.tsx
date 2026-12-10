import { BRAND_CONFIG } from "@xjobs/config";
import { ROLE_PERMISSIONS, type Permission, type Role } from "@xjobs/contracts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAppRoutes } from "../App";
import { AuthProvider } from "../lib/auth-context";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeUser(role: Role, mfaEnabled = true) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: `${role.toLowerCase()}@bvodac.internal`,
    fullName: `Test ${role}`,
    phone: null,
    role,
    status: "ACTIVE" as const,
    mfaEnabled,
    createdAt: "2026-11-01T10:00:00.000Z",
  };
}

function renderAdminApp(initialEntries: string[] = ["/"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <AdminAppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("Admin Auth, TOTP MFA Gate & RBAC Separation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("rejects non-privileged CANDIDATE login with mfaRequired: false", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse({
          mfaRequired: false,
          accessToken: "candidate-token",
          user: makeUser("CANDIDATE", false),
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAdminApp();

    fireEvent.change(screen.getByLabelText(/Administrative Email/i), {
      target: { value: "candidate@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "Password123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue to MFA Verification/i }));

    await waitFor(() => {
      expect(screen.getByText(/Sign In Denied/i)).toBeTruthy();
    });
    expect(window.sessionStorage.getItem("xjobs_admin_access_token")).toBeNull();
  });

  it("completes first-time MFA enrollment (QR SVG + secret + backupCodes) and hydrates /auth/me", async () => {
    const calls: Array<{ url: string; method: string; headers: Headers; body: string | null }> = [];
    const user = makeUser("MODERATOR", false);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : null;
      calls.push({ url, method, headers, body });

      if (url.endsWith("/api/v1/auth/login")) {
        return jsonResponse({
          mfaRequired: true,
          mfaChallengeToken: "challenge-jwt-1",
          mfaSetupRequired: true,
          user,
        });
      }
      if (url.endsWith("/api/v1/auth/mfa/setup")) {
        return jsonResponse({
          secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
          otpauthUrl: `otpauth://totp/${BRAND_CONFIG.productName}:${user.email}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=${BRAND_CONFIG.productName}&algorithm=SHA1&digits=6&period=30`,
          backupCodes: ["ABCD-EFGH", "JKLM-NPQR", "STUV-WXYZ", "2345-6789"],
        });
      }
      if (url.endsWith("/api/v1/auth/mfa/verify")) {
        return jsonResponse({
          verified: true,
          accessToken: "admin-access-jwt-1",
          user: { ...user, mfaEnabled: true },
        });
      }
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: { ...user, mfaEnabled: true },
          mfaEnabled: true,
          mfaVerified: true,
          permissions: ROLE_PERMISSIONS.MODERATOR,
        });
      }
      if (url.endsWith("/health")) {
        return jsonResponse({
          status: "ok",
          productName: BRAND_CONFIG.productName,
          dbOk: true,
          timestamp: "2026-11-27T08:00:00.000Z",
        });
      }
      if (url.endsWith("/api/v1/admin/employers/pending")) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith("/api/v1/admin/jobs/pending")) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith("/api/v1/auth/logout")) {
        return jsonResponse({ loggedOut: true });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderAdminApp();

    fireEvent.change(screen.getByLabelText(/Administrative Email/i), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue to MFA Verification/i }));

    await waitFor(() => {
      expect(screen.getByTestId("mfa-manual-secret").textContent).toContain("JBSWY3DPEHPK3PXP");
    });

    const qrContainer = screen.getByTestId("mfa-qr-code");
    await waitFor(() => {
      expect(qrContainer.innerHTML).toContain("<svg");
    });
    expect(screen.getByTestId("mfa-backup-codes").textContent).toContain("ABCD-EFGH");

    const setupCall = calls.find((c) => c.url.endsWith("/api/v1/auth/mfa/setup"));
    expect(setupCall?.body).toBe("{}");
    expect(setupCall?.headers.get("Content-Type")).toBe("application/json");
    expect(setupCall?.headers.get("Authorization")).toBe("Bearer challenge-jwt-1");

    fireEvent.change(screen.getByLabelText(/6-Digit TOTP or Backup Code/i), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Enter Console/i }));

    await waitFor(() => {
      expect(screen.getByText(/Console Overview & System Health/i)).toBeTruthy();
    });
    expect(window.sessionStorage.getItem("xjobs_admin_access_token")).toBe("admin-access-jwt-1");

    const meCall = calls.find((c) => c.url.endsWith("/api/v1/auth/me"));
    expect(meCall?.headers.get("Content-Type")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Sign Out/i }));
    await waitFor(() => {
      expect(screen.getByText(/Privileged Sign In/i)).toBeTruthy();
    });

    const logoutCall = calls.find((c) => c.url.endsWith("/api/v1/auth/logout"));
    expect(logoutCall?.body).toBe("{}");
    expect(window.sessionStorage.getItem("xjobs_admin_access_token")).toBeNull();
  });

  it("skips /mfa/setup when mfaSetupRequired is false to avoid 409", async () => {
    let setupCalled = false;
    const user = makeUser("SUPPORT", true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/login")) {
          return jsonResponse({
            mfaRequired: true,
            mfaChallengeToken: "challenge-jwt-2",
            mfaSetupRequired: false,
            user,
          });
        }
        if (url.endsWith("/api/v1/auth/mfa/setup")) {
          setupCalled = true;
          return jsonResponse({ error: "MFA_ALREADY_ENABLED" }, 409);
        }
        if (url.endsWith("/api/v1/auth/mfa/verify")) {
          return jsonResponse({
            verified: true,
            accessToken: "support-access-jwt",
            user,
          });
        }
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.SUPPORT,
          });
        }
        if (url.endsWith("/health")) {
          return jsonResponse({
            status: "ok",
            productName: BRAND_CONFIG.productName,
            dbOk: true,
            timestamp: "2026-11-27T08:00:00.000Z",
          });
        }
        if (url.endsWith("/api/v1/admin/career-orders")) {
          return jsonResponse({ orders: [] });
        }
        if (url.endsWith("/api/v1/admin/enquiries")) {
          return jsonResponse({ items: [] });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderAdminApp();
    fireEvent.change(screen.getByLabelText(/Administrative Email/i), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue to MFA Verification/i }));

    await waitFor(() => {
      expect(screen.getByText(/Enter Authenticator Code/i)).toBeTruthy();
    });
    expect(setupCalled).toBe(false);

    fireEvent.change(screen.getByLabelText(/6-Digit TOTP or Backup Code/i), {
      target: { value: "654321" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Verify & Enter Console/i }));

    await waitFor(() => {
      expect(screen.getByText(/Console Overview & System Health/i)).toBeTruthy();
    });
  });

  it("enforces strict Finance vs Developer separation for DEVELOPER_OPS", async () => {
    window.sessionStorage.setItem("xjobs_admin_access_token", "devops-token");
    const user = makeUser("DEVELOPER_OPS", true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.DEVELOPER_OPS as readonly Permission[],
          });
        }
        if (url.endsWith("/health")) {
          return jsonResponse({
            status: "ok",
            productName: BRAND_CONFIG.productName,
            dbOk: true,
            timestamp: "2026-11-27T08:00:00.000Z",
          });
        }
        if (url.endsWith("/api/v1/openapi.json")) {
          return jsonResponse({
            openapi: "3.1.0",
            info: { title: `${BRAND_CONFIG.productName} API`, version: "1.0.0" },
            paths: { "/health": {}, "/api/v1/jobs": {} },
          });
        }
        if (url.includes("/api/v1/admin/users")) {
          return jsonResponse({
            items: [makeUser("CANDIDATE", false)],
            total: 1,
            page: 1,
            limit: 15,
            totalPages: 1,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const { unmount } = renderAdminApp(["/"]);

    await waitFor(() => {
      expect(screen.getByTestId("ops-diagnostics-card")).toBeTruthy();
    });
    expect(screen.queryByRole("link", { name: /Payments & Refunds/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Owner Analytics/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Employer KYB/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Support & Enquiries/i })).toBeNull();
    expect(screen.getAllByRole("link", { name: /Users & Access/i }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole("link", { name: /Users & Access/i })[0]!);
    await waitFor(() => {
      expect(screen.getByTestId("users-readonly-banner")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /Suspend/i })).toBeNull();
    expect(screen.queryByLabelText(/Change role/i)).toBeNull();

    unmount();

    window.sessionStorage.setItem("xjobs_admin_access_token", "devops-token");
    renderAdminApp(["/finance"]);
    await waitFor(() => {
      expect(screen.getByText(/Access Restricted/i)).toBeTruthy();
    });
  });

  it("enforces Finance-only scope and read-only Career Orders for FINANCE_ADMIN", async () => {
    window.sessionStorage.setItem("xjobs_admin_access_token", "finance-token");
    const user = makeUser("FINANCE_ADMIN", true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({
            user,
            mfaEnabled: true,
            mfaVerified: true,
            permissions: ROLE_PERMISSIONS.FINANCE_ADMIN,
          });
        }
        if (url.endsWith("/api/v1/admin/career-orders")) {
          return jsonResponse({
            orders: [
              {
                id: "22222222-2222-4222-8222-222222222222",
                orderNumber: "ORD-2026-001",
                userId: "33333333-3333-4333-8333-333333333333",
                serviceId: "44444444-4444-4444-8444-444444444444",
                serviceTitle: "ATS CV Optimisation",
                cvFileId: "55555555-5555-4555-8555-555555555555",
                amountMinor: 2500000,
                currency: "NGN",
                paymentStatus: "PAID",
                deliveryStatus: "PENDING",
                targetRole: "Backend Engineer",
                notes: null,
                deliveryNotes: null,
                deliverableUrl: null,
                createdAt: "2026-11-26T10:00:00.000Z",
                updatedAt: "2026-11-26T10:00:00.000Z",
              },
            ],
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const { unmount } = renderAdminApp(["/career-orders"]);

    await waitFor(() => {
      expect(screen.getByText("ORD-2026-001")).toBeTruthy();
    });
    expect(screen.getByText(/Read-Only Access/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Update Delivery/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Download CV/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Users & Access/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Owner Analytics/i })).toBeNull();

    unmount();

    window.sessionStorage.setItem("xjobs_admin_access_token", "finance-token");
    renderAdminApp(["/users"]);
    await waitFor(() => {
      expect(screen.getByText(/Access Restricted/i)).toBeTruthy();
    });
  });

  it("clears session on 401 UNAUTHORIZED from protected endpoint", async () => {
    window.sessionStorage.setItem("xjobs_admin_access_token", "expired-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/api/v1/auth/me")) {
          return jsonResponse({ error: "UNAUTHORIZED", message: "Token expired", statusCode: 401 }, 401);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    renderAdminApp(["/"]);

    await waitFor(() => {
      expect(screen.getByText(/Privileged Sign In/i)).toBeTruthy();
    });
    expect(window.sessionStorage.getItem("xjobs_admin_access_token")).toBeNull();
  });
});
