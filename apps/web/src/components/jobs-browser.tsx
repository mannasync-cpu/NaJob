"use client";

import {
  CURRENCIES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  EXPERIENCE_LEVEL_LABELS,
  INDUSTRIES,
  LOCATION_NAMES,
  WORK_MODES,
} from "@xjobs/config";
import type { PaginatedJobsResponse, SavedJobDto } from "@xjobs/contracts";
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import { JobCard } from "./job-card";
import { Alert, Badge, Button, Input, Select, SkeletonCard } from "./ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatEnumLabel } from "@/lib/format";

export interface JobFiltersState {
  q: string;
  industry: string;
  location: string;
  salaryMin: string;
  salaryMax: string;
  currency: string;
  experienceLevel: string;
  employmentType: string;
  workMode: string;
  page: number;
}

interface JobsBrowserProps {
  initialData: PaginatedJobsResponse;
  initialFilters: JobFiltersState;
}

const EMPTY_FILTERS: JobFiltersState = {
  q: "",
  industry: "",
  location: "",
  salaryMin: "",
  salaryMax: "",
  currency: "",
  experienceLevel: "",
  employmentType: "",
  workMode: "",
  page: 1,
};

export function JobsBrowser({ initialData, initialFilters }: JobsBrowserProps) {
  const router = useRouter();
  const { token, user } = useAuth();
  const [filters, setFilters] = useState<JobFiltersState>(initialFilters);
  const [data, setData] = useState<PaginatedJobsResponse>(initialData);
  const [loading, setLoading] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(true);

  useEffect(() => {
    setFilters(initialFilters);
    setData(initialData);
  }, [initialFilters, initialData]);
  const [error, setError] = useState<string | null>(null);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!token || user?.role !== "CANDIDATE") {
      setSavedJobIds(new Set());
      return;
    }
    void apiRequest<{ items: SavedJobDto[] }>("/api/v1/candidate/saved-jobs", { token })
      .then((res) => setSavedJobIds(new Set(res.items.map((item) => item.jobId))))
      .catch(() => {
        // ignore transient saved-jobs fetch errors
      });
  }, [token, user?.role]);

  const buildQueryString = useCallback((next: JobFiltersState) => {
    const params = new URLSearchParams();
    if (next.q.trim()) params.set("q", next.q.trim());
    if (next.industry) params.set("industry", next.industry);
    if (next.location) params.set("location", next.location);
    if (next.salaryMin.trim()) params.set("salaryMin", next.salaryMin.trim());
    if (next.salaryMax.trim()) params.set("salaryMax", next.salaryMax.trim());
    if (next.currency) params.set("currency", next.currency);
    if (next.experienceLevel) params.set("experienceLevel", next.experienceLevel);
    if (next.employmentType) params.set("employmentType", next.employmentType);
    if (next.workMode) params.set("workMode", next.workMode);
    params.set("page", String(next.page));
    params.set("limit", "12");
    return params.toString();
  }, []);

  const fetchJobs = useCallback(
    async (next: JobFiltersState) => {
      setLoading(true);
      setError(null);
      try {
        const qs = buildQueryString(next);
        const res = await apiRequest<PaginatedJobsResponse>(`/api/v1/jobs?${qs}`);
        setData(res);
        router.replace(qs ? `/jobs?${qs}` : "/jobs", { scroll: false });
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Could not load jobs matching your filters.",
        );
      } finally {
        setLoading(false);
      }
    },
    [buildQueryString, router],
  );

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...filters, page: 1 };
    setFilters(next);
    void fetchJobs(next);
  }

  function handleReset() {
    setFilters(EMPTY_FILTERS);
    void fetchJobs(EMPTY_FILTERS);
  }

  function removeFilterKey(key: keyof Omit<JobFiltersState, "page">) {
    const next: JobFiltersState = { ...filters, [key]: "", page: 1 };
    setFilters(next);
    void fetchJobs(next);
  }

  const activeChips: Array<{ key: keyof Omit<JobFiltersState, "page">; label: string }> = [
    ...(filters.q.trim() ? [{ key: "q" as const, label: `Search: ${filters.q.trim()}` }] : []),
    ...(filters.location ? [{ key: "location" as const, label: filters.location }] : []),
    ...(filters.industry ? [{ key: "industry" as const, label: filters.industry }] : []),
    ...(filters.experienceLevel
      ? [
          {
            key: "experienceLevel" as const,
            label:
              EXPERIENCE_LEVEL_LABELS[
                filters.experienceLevel as keyof typeof EXPERIENCE_LEVEL_LABELS
              ] ?? filters.experienceLevel,
          },
        ]
      : []),
    ...(filters.employmentType
      ? [{ key: "employmentType" as const, label: formatEnumLabel(filters.employmentType) }]
      : []),
    ...(filters.workMode
      ? [{ key: "workMode" as const, label: formatEnumLabel(filters.workMode) }]
      : []),
    ...(filters.currency ? [{ key: "currency" as const, label: filters.currency }] : []),
    ...(filters.salaryMin.trim()
      ? [{ key: "salaryMin" as const, label: `Min: ${filters.salaryMin.trim()}` }]
      : []),
    ...(filters.salaryMax.trim()
      ? [{ key: "salaryMax" as const, label: `Max: ${filters.salaryMax.trim()}` }]
      : []),
  ];

  async function toggleSaveJob(jobId: string) {
    if (!token || user?.role !== "CANDIDATE") {
      router.push("/login");
      return;
    }
    setSavingId(jobId);
    try {
      if (savedJobIds.has(jobId)) {
        await apiRequest(`/api/v1/candidate/saved-jobs/${jobId}`, {
          method: "DELETE",
          token,
        });
        setSavedJobIds((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
      } else {
        await apiRequest(`/api/v1/candidate/saved-jobs/${jobId}`, {
          method: "POST",
          token,
          body: {},
        });
        setSavedJobIds((prev) => new Set(prev).add(jobId));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update saved job.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSearch}
        className="space-y-4 rounded-2xl border border-border bg-surface-muted p-5 shadow-[0_1px_2px_rgba(20,39,78,0.05)]"
      >
        <div className="grid gap-4 md:grid-cols-3">
          <Input
            label="Search Keyword"
            placeholder="Job title, skills, or company"
            value={filters.q}
            onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
          />
          <Select
            label="Location"
            placeholder="All Nigerian States & Remote"
            value={filters.location}
            onChange={(e) => setFilters((prev) => ({ ...prev, location: e.target.value }))}
            options={LOCATION_NAMES.map((name) => ({ value: name, label: name }))}
          />
          <Select
            label="Industry"
            placeholder="All Industries"
            value={filters.industry}
            onChange={(e) => setFilters((prev) => ({ ...prev, industry: e.target.value }))}
            options={INDUSTRIES.map((ind) => ({ value: ind, label: ind }))}
          />
        </div>

        {showAdvancedFilters ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <Select
              label="Experience Level"
              placeholder="Any Level"
              value={filters.experienceLevel}
              onChange={(e) => setFilters((prev) => ({ ...prev, experienceLevel: e.target.value }))}
              options={EXPERIENCE_LEVELS.map((lvl) => ({
                value: lvl,
                label: EXPERIENCE_LEVEL_LABELS[lvl],
              }))}
            />
            <Select
              label="Employment Type"
              placeholder="Any Type"
              value={filters.employmentType}
              onChange={(e) => setFilters((prev) => ({ ...prev, employmentType: e.target.value }))}
              options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: formatEnumLabel(t) }))}
            />
            <Select
              label="Work Mode"
              placeholder="Any Mode"
              value={filters.workMode}
              onChange={(e) => setFilters((prev) => ({ ...prev, workMode: e.target.value }))}
              options={WORK_MODES.map((mode) => ({ value: mode, label: formatEnumLabel(mode) }))}
            />
            <Select
              label="Currency"
              placeholder="Any Currency"
              value={filters.currency}
              onChange={(e) => setFilters((prev) => ({ ...prev, currency: e.target.value }))}
              options={CURRENCIES.map((cur) => ({ value: cur, label: cur }))}
            />
            <Input
              label="Min Salary"
              type="number"
              min={0}
              placeholder="e.g. 250000"
              value={filters.salaryMin}
              onChange={(e) => setFilters((prev) => ({ ...prev, salaryMin: e.target.value }))}
            />
            <Input
              label="Max Salary"
              type="number"
              min={0}
              placeholder="e.g. 900000"
              value={filters.salaryMax}
              onChange={(e) => setFilters((prev) => ({ ...prev, salaryMax: e.target.value }))}
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <p aria-live="polite" className="text-xs text-slate tabular-nums">
              Showing <strong className="text-navy">{data.items.length}</strong> of{" "}
              <strong className="text-navy">{data.total}</strong> approved roles
            </p>
            {activeChips.length > 0 ? (
              <Badge variant="crimson">{activeChips.length} active</Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showAdvancedFilters}
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
            >
              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{showAdvancedFilters ? "Fewer Filters" : "More Filters"}</span>
              {showAdvancedFilters ? (
                <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleReset}>
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              Reset
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={loading}>
              <Search aria-hidden="true" className="h-3.5 w-3.5" />
              Apply Filters
            </Button>
          </div>
        </div>
      </form>

      {activeChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate">Active filters:</span>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => removeFilterKey(chip.key)}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-navy/20 bg-navy-tint px-3 py-1 text-xs font-medium text-navy transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            >
              <span>{chip.label}</span>
              <X aria-hidden="true" className="h-3 w-3 text-crimson" />
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <Alert variant="error" title="Filter error">
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-label="Loading jobs"
          className="grid gap-5 md:grid-cols-2 lg:grid-cols-3"
        >
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : data.items.length > 0 ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {data.items.map((job) => {
            const isSaved = savedJobIds.has(job.id);
            return (
              <div key={job.id} className="relative flex flex-col">
                <JobCard job={job} />
                {user?.role === "CANDIDATE" ? (
                  <button
                    type="button"
                    disabled={savingId === job.id}
                    onClick={() => void toggleSaveJob(job.id)}
                    aria-label={isSaved ? `Unsave ${job.title}` : `Save ${job.title}`}
                    className="mt-2 inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-navy transition-colors hover:bg-navy-tint disabled:opacity-50"
                  >
                    {isSaved ? (
                      <>
                        <BookmarkCheck aria-hidden="true" className="h-3.5 w-3.5 text-crimson" />
                        Saved
                      </>
                    ) : (
                      <>
                        <Bookmark aria-hidden="true" className="h-3.5 w-3.5" />
                        Save Job
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-white p-10 text-center shadow-[0_1px_2px_rgba(20,39,78,0.05)]">
          <p className="text-base font-semibold text-navy">No matching jobs found</p>
          <p className="mt-1 text-sm text-slate">
            Try clearing one or more filters or broadening your location to International / Remote.
          </p>
          {activeChips.length > 0 ? (
            <div className="mt-4">
              <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                Clear all filters
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {data.totalPages > 1 ? (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={data.page <= 1 || loading}
            onClick={() => {
              const next = { ...filters, page: Math.max(1, data.page - 1) };
              setFilters(next);
              void fetchJobs(next);
            }}
          >
            Previous Page
          </Button>
          <span className="text-sm text-slate tabular-nums">
            Page <strong className="text-navy">{data.page}</strong> of{" "}
            <strong className="text-navy">{data.totalPages}</strong>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={data.page >= data.totalPages || loading}
            onClick={() => {
              const next = { ...filters, page: data.page + 1 };
              setFilters(next);
              void fetchJobs(next);
            }}
          >
            Next Page
          </Button>
        </div>
      ) : null}
    </div>
  );
}
