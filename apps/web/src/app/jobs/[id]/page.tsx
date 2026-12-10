import type { JobDetailResponse } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { Briefcase, Building2, Calendar, CheckCircle2, Globe, MapPin } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobDetailActions } from "@/components/job-detail-actions";
import { serverFetchJson } from "@/lib/api-client";
import { formatDate, formatEnumLabel, formatSalaryRange, toSafeHttpUrl } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await serverFetchJson<JobDetailResponse>(`/api/v1/jobs/${encodeURIComponent(id)}`);

  if (!res?.job) {
    notFound();
  }

  const job = res.job;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="text-sm text-slate">
        <Link href="/jobs" className="font-medium text-navy hover:underline">
          ← Back to Jobs
        </Link>
      </div>

      <Card>
        <CardHeader className="space-y-3 border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate">
              <Building2 className="h-4 w-4 text-navy" />
              <span>{job.employerName}</span>
              {job.employerVerified ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-navy-tint px-2.5 py-0.5 text-xs font-semibold text-navy">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  CAC Verified Employer
                </span>
              ) : null}
            </div>
            <Badge variant="outline">{job.industry}</Badge>
          </div>

          <h1 className="text-2xl font-bold text-navy sm:text-3xl">{job.title}</h1>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 font-medium text-ink">
              <MapPin className="h-3.5 w-3.5 text-crimson" />
              {job.location}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 font-medium text-ink">
              <Briefcase className="h-3.5 w-3.5 text-navy" />
              {formatEnumLabel(job.employmentType)}
            </span>
            <Badge variant="neutral">{formatEnumLabel(job.workMode)}</Badge>
            <Badge variant="navy">{formatEnumLabel(job.experienceLevel)}</Badge>
            {job.applicationDeadline ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 text-slate">
                <Calendar className="h-3.5 w-3.5" />
                Deadline: {formatDate(job.applicationDeadline)}
              </span>
            ) : null}
          </div>

          <p className="text-lg font-bold text-navy">
            {formatSalaryRange(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod)}
          </p>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          <JobDetailActions
            jobId={job.id}
            jobTitle={job.title}
            defaultCurrency={job.salaryCurrency}
          />

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy">Role Description</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
              {job.description}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-navy">Requirements & Qualifications</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
              {job.requirements}
            </p>
          </section>

          <Card className="bg-surface-muted">
            <CardHeader>
              <CardTitle className="text-base">About {job.employerName}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-6 text-sm text-ink">
              <div>
                <span className="text-xs text-slate">Industry</span>
                <p className="font-medium">{job.employerIndustry}</p>
              </div>
              <div>
                <span className="text-xs text-slate">Headquarters / State</span>
                <p className="font-medium">{job.employerLocation}</p>
              </div>
              {toSafeHttpUrl(job.employerWebsite) ? (
                <div>
                  <span className="text-xs text-slate">Website</span>
                  <p>
                    <a
                      href={toSafeHttpUrl(job.employerWebsite)!}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-crimson hover:underline"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      {job.employerWebsite}
                    </a>
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    </div>
  );
}
