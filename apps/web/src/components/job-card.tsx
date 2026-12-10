import type { JobSummaryDto } from "@xjobs/contracts";
import { ArrowRight, Briefcase, Building2, CheckCircle2, MapPin } from "lucide-react";
import Link from "next/link";
import { Badge, Card, CardContent, CardFooter, CardHeader, CardTitle } from "./ui/client-ui";
import { formatDate, formatEnumLabel, formatSalaryRange } from "@/lib/format";

function getEmployerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "NJ";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

export function JobCard({ job }: { job: JobSummaryDto }) {
  return (
    <Card interactive className="group flex h-full flex-col justify-between">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-tint text-xs font-bold tracking-tight text-navy"
            >
              {getEmployerInitials(job.employerName)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate">
                <Building2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-navy" />
                <span className="truncate font-semibold text-ink">{job.employerName}</span>
                {job.employerVerified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-navy-tint px-2 py-0.5 text-[11px] font-semibold text-navy">
                    <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                    Verified
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0">
            {job.industry}
          </Badge>
        </div>
        <CardTitle className="pt-2 text-lg leading-snug">
          <Link
            href={`/jobs/${job.id}`}
            className="text-navy transition-colors hover:text-crimson hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
          >
            {job.title}
          </Link>
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 font-medium text-ink">
            <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-crimson" />
            {job.location}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1 font-medium text-ink">
            <Briefcase aria-hidden="true" className="h-3.5 w-3.5 text-navy" />
            {formatEnumLabel(job.employmentType)}
          </span>
          <Badge variant="neutral">{formatEnumLabel(job.workMode)}</Badge>
          <Badge variant="navy">{formatEnumLabel(job.experienceLevel)}</Badge>
        </div>

        <p className="text-sm font-bold tabular-nums text-navy">
          {formatSalaryRange(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod)}
        </p>
      </CardContent>

      <CardFooter className="flex items-center justify-between pt-3 text-xs text-slate">
        <span>
          {job.applicationDeadline ? `Closes ${formatDate(job.applicationDeadline)}` : "Open role"}
        </span>
        <Link
          href={`/jobs/${job.id}`}
          className="inline-flex items-center gap-1 font-semibold text-crimson transition-colors hover:text-crimson-hover hover:underline"
        >
          <span>View &amp; Apply</span>
          <ArrowRight
            aria-hidden="true"
            className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </Link>
      </CardFooter>
    </Card>
  );
}
