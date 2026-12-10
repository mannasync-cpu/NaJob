import { vi } from "vitest";

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function installFetchMock(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return handler(url, init ?? {});
  });
  vi.stubGlobal("fetch", spy);
  return spy;
}

export const SAMPLE_CANDIDATE_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "adaeze@example.ng",
  fullName: "Adaeze Nwachukwu",
  phone: "+2348021112233",
  role: "CANDIDATE" as const,
  status: "ACTIVE" as const,
  mfaEnabled: false,
  createdAt: "2026-01-10T10:00:00.000Z",
};

export const SAMPLE_EMPLOYER_USER = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "talent@vifintech.example.ng",
  fullName: "Funke Adewale",
  phone: "+2348032223344",
  role: "EMPLOYER" as const,
  status: "ACTIVE" as const,
  mfaEnabled: false,
  createdAt: "2026-01-10T10:00:00.000Z",
};

export const SAMPLE_JOB = {
  id: "33333333-3333-4333-8333-333333333333",
  employerId: "44444444-4444-4444-8444-444444444444",
  employerName: "Victoria Island FinTech Ltd",
  employerVerified: true,
  title: "Senior TypeScript Engineer",
  slug: "senior-typescript-engineer-lagos",
  industry: "Technology & Software",
  location: "Lagos",
  salaryMin: 950000,
  salaryMax: 1500000,
  salaryCurrency: "NGN" as const,
  salaryPeriod: "MONTHLY" as const,
  experienceLevel: "SENIOR" as const,
  employmentType: "FULL_TIME" as const,
  workMode: "HYBRID" as const,
  status: "APPROVED" as const,
  applicationDeadline: "2026-12-31T23:59:59.000Z",
  publishedAt: "2026-02-01T08:00:00.000Z",
};
