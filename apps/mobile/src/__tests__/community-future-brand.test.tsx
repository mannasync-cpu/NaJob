import { BRAND_CONFIG, BVODAC_PALETTE } from "@xjobs/config";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { EnquiryBookingSheet } from "../components/EnquiryBookingSheet";
import { AuthProvider } from "../context/AuthContext";
import { setAuthSession } from "../lib/storage";
import { installFetchMock, jsonResponse, SAMPLE_CANDIDATE_USER } from "./test-helpers";

describe("Talent Network, Community, Future-Activation & BVODAC Brand Compliance", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("handles Talent Network search, 403 CONSENT_REQUIRED on profile visibility, and Community posts/comments", async () => {
    setAuthSession({ accessToken: "cand-jwt", user: SAMPLE_CANDIDATE_USER });

    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/auth/me")) {
        return jsonResponse({
          user: SAMPLE_CANDIDATE_USER,
          mfaEnabled: false,
          mfaVerified: false,
          permissions: ["talent_network:manage_own", "community:post"],
        });
      }
      if (url.includes("/api/v1/talent-network") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          items: [
            {
              id: "tal-1",
              userId: "u-2",
              displayName: "Musa Abdullahi",
              headline: "DevOps & Site Reliability Engineer",
              bio: "AWS & Kubernetes specialist",
              industry: "Technology & Software",
              location: "Abuja (FCT)",
              experienceLevel: "SENIOR",
              skills: ["Kubernetes", "Terraform"],
              availability: "IMMEDIATE",
              portfolioUrl: null,
              isVisible: true,
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
          totalPages: 1,
        });
      }
      if (url.endsWith("/api/v1/talent-network/profile") && init.method === "PUT") {
        return jsonResponse(
          {
            error: "CONSENT_REQUIRED",
            message: "Enable Talent Network consent under NDPA settings first.",
          },
          403,
        );
      }
      if (url.includes("/api/v1/community/posts") && (!init.method || init.method === "GET")) {
        return jsonResponse({
          items: [
            {
              id: "post-1",
              authorId: "u-2",
              authorName: "Musa Abdullahi",
              title: "Preparing for Nigerian FinTech Interviews",
              body: "Focus on idempotent payment webhooks and SQL indexing.",
              category: "CAREER_ADVICE",
              status: "PUBLISHED",
              moderationReason: null,
              commentsCount: 0,
              comments: [],
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
          totalPages: 1,
        });
      }
      if (url.endsWith("/api/v1/community/posts/post-1/comments") && init.method === "POST") {
        return jsonResponse(
          {
            comment: {
              id: "comm-1",
              postId: "post-1",
              authorId: SAMPLE_CANDIDATE_USER.id,
              authorName: SAMPLE_CANDIDATE_USER.fullName,
              body: "Great advice on idempotency!",
              status: "PUBLISHED",
              createdAt: "2026-02-02T00:00:00.000Z",
            },
          },
          201,
        );
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="talent" />);

    expect(await screen.findByText("Musa Abdullahi")).toBeTruthy();

    // Try saving Talent Profile without consent -> catches 403 CONSENT_REQUIRED
    fireEvent.click(screen.getByRole("button", { name: /My Talent Profile/i }));
    fireEvent.change(screen.getByLabelText(/Headline/i), {
      target: { value: "Senior TypeScript Developer" },
    });
    fireEvent.change(screen.getByLabelText(/Skills/i), {
      target: { value: "TypeScript, PostgreSQL" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Talent Profile/i }));

    expect(
      await screen.findByRole("button", { name: /Enable Talent Network Consent/i }),
    ).toBeTruthy();

    // Switch to Community and add comment
    fireEvent.click(screen.getByRole("button", { name: /^Community$/i }));
    expect(await screen.findByText("Preparing for Nigerian FinTech Interviews")).toBeTruthy();

    const commentBox = screen.getByRole("textbox", {
      name: /Comment on Preparing for Nigerian FinTech Interviews/i,
    });
    fireEvent.change(commentBox, { target: { value: "Great advice on idempotency!" } });
    fireEvent.click(
      screen.getByRole("button", {
        name: /Send comment on Preparing for Nigerian FinTech Interviews/i,
      }),
    );

    expect(await screen.findByText(/Great advice on idempotency!/i)).toBeTruthy();
    expect(
      fetchSpy.mock.calls.some(([url]) =>
        String(url).endsWith("/api/v1/community/posts/post-1/comments"),
      ),
    ).toBe(true);
  });

  it("renders Academy, HR Solutions, and Partnerships and submits enquiries & bookings", async () => {
    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/academy/programs")) {
        return jsonResponse({
          items: [
            {
              id: "prog-1",
              slug: "fintech-engineering-bootcamp",
              title: "FinTech Backend & Compliance Track",
              trainingArea: "Software Engineering",
              deliveryModes: ["Virtual Live", "Lagos Hybrid"],
              durationWeeks: 8,
              certificateType: "Certificate of Completion",
              accreditationNote: "External accreditation only through authorized arrangements.",
              description: "Practical Nigerian FinTech engineering curriculum.",
              priceMinor: 15000000,
              currency: "NGN",
              isActive: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/hr-solutions/packages")) {
        return jsonResponse({
          items: [
            {
              id: "pkg-1",
              slug: "sme-hr-foundation",
              title: "SME HR Setup & Employee Handbook",
              targetSegment: "SME",
              scopePillars: ["HR Policies", "Onboarding", "Performance Management"],
              description: "Complete Nigerian labour-compliant HR setup.",
              startingPriceMinor: 35000000,
              currency: "NGN",
              isActive: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/partnerships/tiers")) {
        return jsonResponse({
          items: [
            {
              id: "tier-1",
              slug: "enterprise-campus-partner",
              title: "University & Workforce Alliance",
              partnerType: "INSTITUTIONAL",
              benefits: ["Co-branded cohorts", "Talent pipeline access"],
              description: "Strategic institutional partnership tier.",
              isActive: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/academy/enquiries") && init.method === "POST") {
        return jsonResponse(
          {
            enquiry: {
              id: "enq-acad-1",
              userId: null,
              domain: "ACADEMY",
              submissionType: "ENQUIRY",
              referenceEntityId: null,
              fullName: "Chinedu Okafor",
              email: "chinedu@example.ng",
              phone: null,
              organisation: null,
              subject: "Academy Enquiry",
              message: "Interested in next cohort dates.",
              preferredDate: null,
              participantCount: null,
              deliveryMode: null,
              metadata: null,
              status: "NEW",
              adminNotes: null,
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          },
          201,
        );
      }
      if (url.endsWith("/api/v1/hr-solutions/bookings") && init.method === "POST") {
        return jsonResponse(
          {
            booking: {
              id: "book-hr-1",
              userId: null,
              domain: "HR_SOLUTIONS",
              submissionType: "BOOKING",
              referenceEntityId: null,
              fullName: "Chinedu Okafor",
              email: "chinedu@example.ng",
              phone: null,
              organisation: "Ikeja Manufacturing",
              subject: "HR Discovery",
              message: null,
              preferredDate: "2026-03-15",
              participantCount: 5,
              deliveryMode: "Virtual",
              metadata: null,
              status: "NEW",
              adminNotes: null,
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          },
          201,
        );
      }
      return jsonResponse({ items: [] });
    });

    render(<App initialRoute="academy" />);

    expect(await screen.findByText("FinTech Backend & Compliance Track")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Send General Enquiry/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: "Chinedu Okafor" } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "chinedu@example.ng" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Share goals/i), {
      target: { value: "Interested in next cohort dates." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Enquiry/i }));

    expect(await screen.findByText(/enq-acad-1/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));

    // Switch to HR Solutions and submit booking
    fireEvent.click(screen.getByRole("button", { name: /^HR Solutions$/i }));
    expect(await screen.findByText("SME HR Setup & Employee Handbook")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Request Consultation \/ Booking/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: "Chinedu Okafor" } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "chinedu@example.ng" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Submit Booking/i }));

    expect(await screen.findByText(/book-hr-1/i)).toBeTruthy();

    // Switch to Partnerships
    fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Partnerships$/i }));
    expect(await screen.findByText("University & Workforce Alliance")).toBeTruthy();

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/api/v1/academy/enquiries")),
      ).toBe(true);
      expect(
        fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/api/v1/hr-solutions/bookings")),
      ).toBe(true);
    });
  });

  it("renders centralized BRAND_CONFIG product name & BVODAC palette with zero green/teal utilities", async () => {
    installFetchMock(() => jsonResponse({ items: [], total: 0, page: 1, limit: 4, totalPages: 0 }));

    const { container } = render(<App initialRoute="home" />);

    expect(await screen.findByText(BRAND_CONFIG.productName)).toBeTruthy();
    expect(screen.getAllByText(BRAND_CONFIG.attribution).length).toBeGreaterThanOrEqual(1);

    const html = container.innerHTML;
    expect(html).toContain(BVODAC_PALETTE.navy);
    expect(html).toContain(BVODAC_PALETTE.crimson);
    expect(html).not.toMatch(/\b(bg|text|border)-(green|emerald|teal|cyan|lime)-\d+/i);
  });

  it("renders Public Info (Pricing, FAQ, About BVODAC, Terms) and submits Contact Us enquiry", async () => {
    const fetchSpy = installFetchMock((url, init) => {
      if (url.endsWith("/api/v1/content/public")) {
        return jsonResponse({
          pricing: [
            {
              tier: "SME Growth",
              segment: "SME",
              priceLabel: "₦25,000 / mo",
              features: ["Verified postings", "Applicant tracking"],
            },
          ],
          faq: [
            {
              question: "How is KYB verified?",
              answer: "Submit your CAC RC number in the Employer portal.",
            },
          ],
          aboutBvodac: {
            headline: `About ${BRAND_CONFIG.legalEntity}`,
            summary: "Nigerian recruitment and workforce infrastructure.",
            mission: "Connect verified employers and talent.",
            ownershipStatement: `Owned and operated by ${BRAND_CONFIG.legalEntity}.`,
          },
          terms: {
            version: "1.0.0",
            updatedAt: "2026-01-01",
            summary: "Standard Nigerian platform terms.",
          },
        });
      }
      if (url.endsWith("/api/v1/enquiries/contact") && init.method === "POST") {
        return jsonResponse(
          {
            enquiry: {
              id: "contact-1",
              userId: null,
              domain: "CONTACT",
              submissionType: "ENQUIRY",
              referenceEntityId: null,
              fullName: "Tunde Bakare",
              email: "tunde@example.ng",
              phone: null,
              organisation: null,
              subject: "Enterprise Support",
              message: "Need details on bulk hiring.",
              preferredDate: null,
              participantCount: null,
              deliveryMode: null,
              metadata: null,
              status: "NEW",
              adminNotes: null,
              createdAt: "2026-02-01T00:00:00.000Z",
              updatedAt: "2026-02-01T00:00:00.000Z",
            },
          },
          201,
        );
      }
      return jsonResponse({});
    });

    render(<App initialRoute="public-info" />);
    expect(await screen.findByText("SME Growth")).toBeTruthy();
    expect(screen.getByText(/How is KYB verified\?/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: "Tunde Bakare" } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: "tunde@example.ng" },
    });
    fireEvent.change(screen.getByLabelText(/Subject/i), {
      target: { value: "Enterprise Support" },
    });
    const msgBox = screen.getByLabelText(/Subject/i).closest("form")!.querySelector("textarea")!;
    fireEvent.change(msgBox, { target: { value: "Need details on bulk hiring." } });
    fireEvent.click(screen.getByRole("button", { name: /Send Contact Enquiry/i }));

    expect(await screen.findByText(/contact-1/i)).toBeTruthy();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/api/v1/enquiries/contact")),
    ).toBe(true);
  });

  it("resets EnquiryBookingSheet message, preferredDate, participantCount, and deliveryMode on reopen", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <AuthProvider>
        <EnquiryBookingSheet
          open
          onClose={onClose}
          domainLabel={`${BRAND_CONFIG.productName} Academy`}
          mode="BOOKING"
          onSubmitEnquiry={vi.fn()}
          onSubmitBooking={vi.fn()}
        />
      </AuthProvider>,
    );

    const msgInput = screen.getByPlaceholderText(/Share goals/i) as HTMLTextAreaElement;
    const dateInput = screen.getByLabelText(/Preferred Date/i) as HTMLInputElement;
    const countInput = screen.getByLabelText(/Participants/i) as HTMLInputElement;
    const modeInput = screen.getByLabelText(/Delivery Mode/i) as HTMLInputElement;

    fireEvent.change(msgInput, { target: { value: "Previous cohort message" } });
    fireEvent.change(dateInput, { target: { value: "2026-04-10" } });
    fireEvent.change(countInput, { target: { value: "12" } });
    fireEvent.change(modeInput, { target: { value: "On-site Lagos" } });

    expect(msgInput.value).toBe("Previous cohort message");

    rerender(
      <AuthProvider>
        <EnquiryBookingSheet
          open={false}
          onClose={onClose}
          domainLabel={`${BRAND_CONFIG.productName} Academy`}
          mode="BOOKING"
          onSubmitEnquiry={vi.fn()}
          onSubmitBooking={vi.fn()}
        />
      </AuthProvider>,
    );

    rerender(
      <AuthProvider>
        <EnquiryBookingSheet
          open
          onClose={onClose}
          domainLabel={`${BRAND_CONFIG.productName} Academy`}
          mode="BOOKING"
          onSubmitEnquiry={vi.fn()}
          onSubmitBooking={vi.fn()}
        />
      </AuthProvider>,
    );

    expect((screen.getByPlaceholderText(/Share goals/i) as HTMLTextAreaElement).value).toBe("");
    expect((screen.getByLabelText(/Preferred Date/i) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Participants/i) as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText(/Delivery Mode/i) as HTMLInputElement).value).toBe(
      "Virtual / Live Cohort",
    );
  });
});
