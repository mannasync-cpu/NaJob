import type { JobSummaryDto } from "@xjobs/contracts";
import { Badge, Button, Card, CardContent } from "@xjobs/ui";
import { Bookmark, BookmarkCheck, Briefcase, CheckCircle2, MapPin } from "lucide-react";
import { formatEnumLabel, formatSalaryRange } from "../lib/format";

export interface JobCardProps {
  job: JobSummaryDto;
  isSaved?: boolean;
  onToggleSave?: (jobId: string) => void;
  onSelect: (jobId: string) => void;
  saveBusy?: boolean;
}

function getEmployerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "NJ";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

export function JobCard({
  job,
  isSaved = false,
  onToggleSave,
  onSelect,
  saveBusy = false,
}: JobCardProps) {
  return (
    <Card interactive className="overflow-hidden">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E8EDF5] text-xs font-bold tracking-tight text-[#14274E]"
            >
              {getEmployerInitials(job.employerName)}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <button
                type="button"
                onClick={() => onSelect(job.id)}
                className="cursor-pointer text-left font-heading text-base font-semibold text-[#14274E] transition-colors hover:text-[#D52D3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
              >
                {job.title}
              </button>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#64748B]">
                <span className="font-medium text-[#252B36]">{job.employerName}</span>
                {job.employerVerified ? (
                  <span
                    title="Verified Employer"
                    className="inline-flex items-center gap-0.5 rounded-full bg-[#E8EDF5] px-2 py-0.5 text-[11px] font-semibold text-[#14274E]"
                  >
                    <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                    Verified
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          {onToggleSave ? (
            <button
              type="button"
              disabled={saveBusy}
              onClick={() => onToggleSave(job.id)}
              aria-label={isSaved ? `Unsave ${job.title}` : `Save ${job.title}`}
              className="flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-[#E2E8F0] p-2 text-[#14274E] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
            >
              {isSaved ? (
                <BookmarkCheck aria-hidden="true" className="h-4 w-4 text-[#D52D3A]" />
              ) : (
                <Bookmark aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
          <span className="inline-flex items-center gap-1">
            <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-[#D52D3A]" />
            {job.location}
          </span>
          <span className="inline-flex items-center gap-1">
            <Briefcase aria-hidden="true" className="h-3.5 w-3.5 text-[#14274E]" />
            {job.industry}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Badge variant="navy">{formatEnumLabel(job.workMode)}</Badge>
          <Badge variant="neutral">{formatEnumLabel(job.employmentType)}</Badge>
          <Badge variant="outline">{formatEnumLabel(job.experienceLevel)}</Badge>
        </div>

        <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3">
          <span className="text-sm font-bold tabular-nums text-[#14274E]">
            {formatSalaryRange(
              job.salaryMin,
              job.salaryMax,
              job.salaryCurrency,
              job.salaryPeriod,
            )}
          </span>
          <Button variant="primary" size="sm" onClick={() => onSelect(job.id)}>
            View Job
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
