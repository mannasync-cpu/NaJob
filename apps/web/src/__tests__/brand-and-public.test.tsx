import { readFileSync } from "node:fs";
import path from "node:path";
import { BRAND_CONFIG, BVODAC_PALETTE } from "@xjobs/config";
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
  usePathname: () => "/",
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

import AboutPage from "@/app/about/page";
import AcademyPage from "@/app/academy/page";
import FaqPage from "@/app/faq/page";
import HrSolutionsPage from "@/app/hr-solutions/page";
import LoginPage from "@/app/login/page";
import HomePage from "@/app/page";
import PartnershipsPage from "@/app/partnerships/page";
import PricingPage from "@/app/pricing/page";
import PrivacyPage from "@/app/privacy/page";
import RegisterPage from "@/app/register/page";
import TermsPage from "@/app/terms/page";
import { AuthProvider } from "@/components/auth-provider";
import { ContactForm } from "@/components/contact-form";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

function renderWithAuth(ui: ReactNode) {
  return render(<AuthProvider>{ui}</AuthProvider>);
}

describe("BVODAC Brand, Manifest & Public Pages", () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    replaceMock.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps manifest.webmanifest and globals.css aligned with centralized BVODAC config", () => {
    const manifestPath = path.resolve(process.cwd(), "public/manifest.webmanifest");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, string>;

    expect(manifest.name).toBe(BRAND_CONFIG.productName);
    expect(manifest.short_name).toBe(BRAND_CONFIG.productName);
    expect(manifest.description).toBe(`${BRAND_CONFIG.productName} — ${BRAND_CONFIG.attribution}`);
    expect(manifest.theme_color).toBe(BVODAC_PALETTE.navy);
    expect(manifest.background_color).toBe(BVODAC_PALETTE.white);

    const globalsCss = readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(globalsCss).toContain(BVODAC_PALETTE.navy);
    expect(globalsCss).toContain(BVODAC_PALETTE.crimson);
    expect(globalsCss).toContain("@xjobs/ui/fonts.css");
    expect(globalsCss).not.toMatch(/green|emerald|teal|cyan|lime/i);
  });

  it("renders responsive header & footer with centralized brand and navigation links", () => {
    renderWithAuth(
      <>
        <SiteHeader />
        <SiteFooter />
      </>,
    );

    expect(screen.getAllByText(BRAND_CONFIG.productName).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(BRAND_CONFIG.attribution).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("link", { name: "Jobs" })[0]?.getAttribute("href")).toBe("/jobs");
    expect(screen.getAllByRole("link", { name: "Career Services" })[0]?.getAttribute("href")).toBe(
      "/careers",
    );
    expect(screen.getAllByRole("link", { name: "Academy" })[0]?.getAttribute("href")).toBe(
      "/academy",
    );

    const menuToggle = screen.getByRole("button", { name: /open navigation menu/i });
    fireEvent.click(menuToggle);
    expect(screen.getByRole("navigation", { name: /mobile navigation/i })).toBeTruthy();
  });

  it("renders SSR public pages cleanly even when backend API is offline", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("API offline")));

    const homeTree = await HomePage();
    renderWithAuth(homeTree);
    expect(screen.getAllByText(new RegExp(BRAND_CONFIG.productName)).length).toBeGreaterThanOrEqual(
      1,
    );
    cleanup();

    for (const pageFn of [
      PricingPage,
      FaqPage,
      AboutPage,
      PrivacyPage,
      TermsPage,
      AcademyPage,
      HrSolutionsPage,
      PartnershipsPage,
    ]) {
      const tree = await pageFn();
      renderWithAuth(tree);
      expect(document.body.textContent?.length).toBeGreaterThan(50);
      cleanup();
    }
  });

  it("submits contact enquiry via POST /api/v1/enquiries/contact", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          enquiry: {
            id: "11111111-1111-4111-8111-111111111111",
            userId: null,
            domain: "CONTACT",
            submissionType: "ENQUIRY",
            referenceEntityId: null,
            fullName: "Ngozi Eze",
            email: "ngozi@example.ng",
            phone: null,
            organisation: null,
            subject: "Enterprise Hiring",
            message: "We need 20 factory engineers in Ogun State.",
            preferredDate: null,
            participantCount: null,
            deliveryMode: null,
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

    renderWithAuth(<ContactForm />);
    fireEvent.change(screen.getByLabelText(/^Full Name/i), { target: { value: "Ngozi Eze" } });
    fireEvent.change(screen.getByLabelText(/^Email Address/i), {
      target: { value: "ngozi@example.ng" },
    });
    fireEvent.change(screen.getByLabelText(/^Subject/i), {
      target: { value: "Enterprise Hiring" },
    });
    fireEvent.change(screen.getByLabelText(/^Message/i), {
      target: { value: "We need 20 factory engineers in Ogun State." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Enquiry" }));

    await waitFor(() => {
      expect(screen.getByText(/Enquiry received/i)).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/enquiries/contact"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("handles privileged admin mfaRequired guidance on /login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            mfaRequired: true,
            mfaChallengeToken: "challenge-jwt",
            mfaSetupRequired: false,
            user: {
              id: "22222222-2222-4222-8222-222222222222",
              email: "superadmin@bvodac.internal",
              fullName: "Super Admin",
              phone: null,
              role: "SUPER_ADMIN",
              status: "ACTIVE",
              mfaEnabled: true,
              createdAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        ),
      ),
    );

    renderWithAuth(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/^Email Address/i), {
      target: { value: "superadmin@bvodac.internal" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "BvodacSeed!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Log In" }));

    await waitFor(() => {
      expect(screen.getByText(/Privileged Admin Account — MFA Required/i)).toBeTruthy();
    });
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("enforces unbundled NDPA privacyNotice consent and employer companyName on /register", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderWithAuth(<RegisterPage />);
    fireEvent.click(screen.getByRole("button", { name: "I am an Employer" }));
    expect(screen.getByLabelText(/^Company \/ Organisation Name/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/^Full Name/i), { target: { value: "Tunde Bakare" } });
    fireEvent.change(screen.getByLabelText(/^Company \/ Organisation Name/i), {
      target: { value: "Ikeja Logistics Ltd" },
    });
    fireEvent.change(screen.getByLabelText(/^Email Address/i), {
      target: { value: "tunde@ikeja.ng" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "SecurePass!2026" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create Employer Account" }));
    await waitFor(() => {
      expect(
        screen.getByText(/You must explicitly accept the NDPA 2023 Privacy Notice/i),
      ).toBeTruthy();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
