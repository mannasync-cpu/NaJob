import { BRAND_CONFIG } from "@xjobs/config";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/careers",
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

import { AcademyCertificateTool } from "@/components/academy-certificate-tool";
import { AuthProvider } from "@/components/auth-provider";
import { CareersHub } from "@/components/careers-hub";

describe("ATS CV Scorer & Academy Completion Certificate UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("submits CV text to /api/v1/career-services/ats-score and renders score breakdown", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/career-services")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          assessment: {
            overallScore: 84,
            readinessTier: "ATS_READY",
            breakdown: {
              keywordMatch: 88,
              formattingStructure: 80,
              impactMetrics: 85,
              roleReadiness: 82,
            },
            matchedKeywords: ["typescript", "paystack"],
            missingKeywords: ["kubernetes"],
            recommendations: ["Add Kubernetes deployment metrics."],
            interviewPrepQuestions: ["Describe your Paystack webhook idempotency design."],
            coverLetterAngles: ["Highlight FinTech latency reduction."],
            engine: "deterministic",
          },
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <CareersHub initialServices={[]} />
      </AuthProvider>,
    );

    fireEvent.change(screen.getByLabelText(/^Target Role/i), {
      target: { value: "Senior FinTech Engineer" },
    });
    fireEvent.change(screen.getByLabelText(/^Paste CV Content/i), {
      target: {
        value:
          "Summary: TypeScript engineer with 5 years building Paystack payment APIs in Lagos with 99.9% SLA uptime.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Score CV & Generate Prep/i }));

    await waitFor(() => {
      expect(screen.getByText(/84 \/ 100/)).toBeTruthy();
    });
    expect(screen.getByText(/Add Kubernetes deployment metrics./i)).toBeTruthy();
  });

  it("issues and displays an Academy completion certificate", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          certificate: {
            certificateCode: `${BRAND_CONFIG.certificatePrefix}-2026-ABCDEF12`,
            programId: "11111111-1111-4111-8111-111111111111",
            programTitle: "People Operations & Nigerian Labour Compliance Bootcamp",
            trainingArea: "Human Resource Management",
            participantName: "Ngozi Okafor",
            certificateType: "Certificate of Participation",
            accreditationNote: `Issued by ${BRAND_CONFIG.legalEntity}.`,
            issuedAt: new Date().toISOString(),
            verificationHash: "a".repeat(64),
          },
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AcademyCertificateTool
        programs={[
          {
            id: "11111111-1111-4111-8111-111111111111",
            title: "People Operations & Nigerian Labour Compliance Bootcamp",
          },
        ]}
      />,
    );

    fireEvent.change(screen.getByLabelText(/^Participant Full Name/i), {
      target: { value: "Ngozi Okafor" },
    });
    fireEvent.change(screen.getByLabelText(/^Participant Email/i), {
      target: { value: "ngozi@example.ng" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Issue Verifiable Certificate/i }));

    await waitFor(() => {
      expect(screen.getByText(`${BRAND_CONFIG.certificatePrefix}-2026-ABCDEF12`)).toBeTruthy();
    });
    expect(screen.getByText("Ngozi Okafor")).toBeTruthy();
  });
});
