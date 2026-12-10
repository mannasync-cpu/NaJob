import { BRAND_CONFIG } from "@xjobs/config";
import type { PaginatedJobsResponse } from "@xjobs/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { JobsBrowser, type JobFiltersState } from "@/components/jobs-browser";
import { serverFetchJson } from "@/lib/api-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.stacks.hire.byTitle} — Verified Jobs & Applicant Tracking`,
  },
};

type SearchParamsInput = Promise<Record<string, string | string[] | undefined>>;

function pickParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function JobsPage({ searchParams }: { searchParams: SearchParamsInput }) {
  const resolved = await searchParams;
  const pageNum = Math.max(1, Number.parseInt(pickParam(resolved.page) || "1", 10) || 1);

  const initialFilters: JobFiltersState = {
    q: pickParam(resolved.q),
    industry: pickParam(resolved.industry),
    location: pickParam(resolved.location),
    salaryMin: pickParam(resolved.salaryMin),
    salaryMax: pickParam(resolved.salaryMax),
    currency: pickParam(resolved.currency),
    experienceLevel: pickParam(resolved.experienceLevel),
    employmentType: pickParam(resolved.employmentType),
    workMode: pickParam(resolved.workMode),
    page: pageNum,
  };

  const params = new URLSearchParams();
  if (initialFilters.q) params.set("q", initialFilters.q);
  if (initialFilters.industry) params.set("industry", initialFilters.industry);
  if (initialFilters.location) params.set("location", initialFilters.location);
  if (initialFilters.salaryMin) params.set("salaryMin", initialFilters.salaryMin);
  if (initialFilters.salaryMax) params.set("salaryMax", initialFilters.salaryMax);
  if (initialFilters.currency) params.set("currency", initialFilters.currency);
  if (initialFilters.experienceLevel) params.set("experienceLevel", initialFilters.experienceLevel);
  if (initialFilters.employmentType) params.set("employmentType", initialFilters.employmentType);
  if (initialFilters.workMode) params.set("workMode", initialFilters.workMode);
  params.set("page", String(initialFilters.page));
  params.set("limit", "12");

  const initialData = (await serverFetchJson<PaginatedJobsResponse>(
    `/api/v1/jobs?${params.toString()}`,
  )) ?? {
    items: [],
    total: 0,
    page: initialFilters.page,
    limit: 12,
    totalPages: 0,
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
            Discover Opportunities. Build Your Future.
          </p>
          <h1 className="text-3xl font-bold text-navy">
            Jobs Across Nigeria &amp; Remote ({BRAND_CONFIG.productName})
          </h1>
          <p className="text-sm text-slate">
            Filter verified openings from graduate &amp; NYSC roles to executive &amp; international
            positions across all 36 states, Abuja (FCT), and remote teams.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/candidate"
            className="rounded-md bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover"
          >
            Create Your Profile
          </Link>
          <Link
            href="/candidate"
            className="rounded-md border border-navy px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint"
          >
            Upload Your CV
          </Link>
        </div>
      </div>

      <JobsBrowser initialData={initialData} initialFilters={initialFilters} />
    </div>
  );
}
