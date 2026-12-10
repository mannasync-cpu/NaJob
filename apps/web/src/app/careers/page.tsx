import { BRAND_CONFIG } from "@xjobs/config";
import type { CareerServiceDto } from "@xjobs/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CareersHub } from "@/components/careers-hub";
import { serverFetchJson } from "@/lib/api-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.stacks.hire.pipeTitle} — AI ATS Scorer & Career Services`,
  },
};

export default async function CareersPage() {
  const res = await serverFetchJson<{ items: CareerServiceDto[] }>("/api/v1/career-services");

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
            Your Career Deserves a Strategy.
          </p>
          <h1 className="text-3xl font-bold text-navy">
            {BRAND_CONFIG.productName} Career Services &amp; AI ATS Readiness
          </h1>
          <p className="text-sm text-slate">
            Professional CV writing &amp; optimisation, ATS-friendly CVs, cover letters, LinkedIn
            optimisation, interview coaching, career counselling, career transition support, and
            executive career services—paired with instant AI-assisted ATS CV scoring.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="#ats-scorer"
            className="rounded-md bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover"
          >
            Request CV Review / AI Score
          </a>
          <Link
            href="/contact"
            className="rounded-md border border-navy px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint"
          >
            Book Career Consultation
          </Link>
        </div>
      </div>

      <Suspense fallback={<p className="text-sm text-slate">Loading career services...</p>}>
        <CareersHub initialServices={res?.items ?? []} />
      </Suspense>
    </div>
  );
}
