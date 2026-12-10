import {
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  INDUSTRIES,
  NIGERIAN_LOCATIONS,
  WORK_MODES,
} from "@xjobs/config";
import type { JobSummaryDto, PaginatedJobsResponse } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, Input, Select, SkeletonCard } from "@xjobs/ui";
import { Briefcase, ChevronLeft, ChevronRight, Filter, Search, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { JobCard } from "../components/JobCard";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isPaginatedJobsResponse } from "../lib/storage";

export interface JobsScreenProps {
  initialQuery?: string;
  onNavigate: (route: MobileRoute, params?: { jobId?: string }) => void;
}

export function JobsScreen({ initialQuery = "", onNavigate }: JobsScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [q, setQ] = useState(initialQuery);
  useEffect(() => {
    setQ(initialQuery);
    setPage(1);
  }, [initialQuery]);
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [workMode, setWorkMode] = useState("");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [jobsData, setJobsData] = useState<PaginatedJobsResponse>(() => {
    return (
      cacheGet<PaginatedJobsResponse>("jobs.last", isPaginatedJobsResponse)?.data ?? {
        items: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      }
    );
  });
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saveBusyId, setSaveBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const parsedMin = salaryMin.trim() ? Number.parseInt(salaryMin, 10) : undefined;
      const parsedMax = salaryMax.trim() ? Number.parseInt(salaryMax, 10) : undefined;
      const res = await apiClient.searchJobs({
        q: q.trim() || undefined,
        industry: industry || undefined,
        location: location || undefined,
        experienceLevel: (experienceLevel || undefined) as never,
        employmentType: (employmentType || undefined) as never,
        workMode: (workMode || undefined) as never,
        salaryMin: Number.isFinite(parsedMin) ? parsedMin : undefined,
        salaryMax: Number.isFinite(parsedMax) ? parsedMax : undefined,
        page,
        limit: 10,
      });
      setJobsData(res);
      cacheSet("jobs.last", res);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<PaginatedJobsResponse>("jobs.last", isPaginatedJobsResponse);
        if (cached) setJobsData(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load jobs.");
      }
    } finally {
      setLoading(false);
    }
  }, [
    q,
    industry,
    location,
    experienceLevel,
    employmentType,
    workMode,
    salaryMin,
    salaryMax,
    page,
    markOnlineSync,
    markOfflineFallback,
  ]);

  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs, retryTick]);

  useEffect(() => {
    if (user?.role !== "CANDIDATE") {
      setSavedIds(new Set());
      return;
    }
    apiClient
      .getSavedJobs()
      .then((res) => {
        setSavedIds(new Set(res.items.map((item) => item.jobId)));
      })
      .catch(() => {
        // Ignore offline saved-job prefill failure
      });
  }, [user]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    void fetchJobs();
  };

  const handleResetFilters = () => {
    setQ("");
    setIndustry("");
    setLocation("");
    setExperienceLevel("");
    setEmploymentType("");
    setWorkMode("");
    setSalaryMin("");
    setSalaryMax("");
    setPage(1);
  };

  const handleToggleSave = async (jobId: string) => {
    if (!user) {
      onNavigate("auth");
      return;
    }
    if (user.role !== "CANDIDATE") return;
    setSaveBusyId(jobId);
    setError(null);
    try {
      if (savedIds.has(jobId)) {
        await apiClient.unsaveJob(jobId);
        setSavedIds((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
      } else {
        await apiClient.saveJob(jobId);
        setSavedIds((prev) => new Set(prev).add(jobId));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update saved job.");
    } finally {
      setSaveBusyId(null);
    }
  };

  const activeFilterChips: Array<{ label: string; clear: () => void }> = [
    ...(q.trim() ? [{ label: `Search: ${q.trim()}`, clear: () => { setQ(""); setPage(1); } }] : []),
    ...(industry ? [{ label: industry, clear: () => { setIndustry(""); setPage(1); } }] : []),
    ...(location ? [{ label: location, clear: () => { setLocation(""); setPage(1); } }] : []),
    ...(experienceLevel ? [{ label: formatEnumLabel(experienceLevel), clear: () => { setExperienceLevel(""); setPage(1); } }] : []),
    ...(workMode ? [{ label: formatEnumLabel(workMode), clear: () => { setWorkMode(""); setPage(1); } }] : []),
    ...(employmentType ? [{ label: formatEnumLabel(employmentType), clear: () => { setEmploymentType(""); setPage(1); } }] : []),
    ...(salaryMin.trim() ? [{ label: `Min: ${salaryMin.trim()}`, clear: () => { setSalaryMin(""); setPage(1); } }] : []),
    ...(salaryMax.trim() ? [{ label: `Max: ${salaryMax.trim()}`, clear: () => { setSalaryMax(""); setPage(1); } }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-heading text-lg font-bold text-[#14274E]">Jobs Marketplace</h1>
          <p aria-live="polite" className="text-xs tabular-nums text-[#64748B]">
            {jobsData.total} matching role(s)
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
        >
          <Filter aria-hidden="true" className="h-4 w-4" />
          <span>Filters</span>
          {activeFilterChips.length > 0 ? (
            <Badge variant="crimson" className="px-1.5 py-0 text-[10px]">
              {activeFilterChips.length}
            </Badge>
          ) : null}
        </Button>
      </div>

      <form onSubmit={handleSearchSubmit} className="flex gap-2">
        <div className="flex-1">
          <Input
            label="Search Jobs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Title, skill, or company..."
          />
        </div>
        {q ? (
          <div className="self-end">
            <Button
              type="button"
              variant="ghost"
              aria-label="Clear search query"
              onClick={() => {
                setQ("");
                setPage(1);
              }}
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
        <div className="self-end">
          <Button type="submit" variant="primary" isLoading={loading} aria-label="Apply search">
            <Search aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      </form>

      {activeFilterChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeFilterChips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.clear}
              aria-label={`Remove ${chip.label}`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#14274E]/20 bg-[#E8EDF5] px-2.5 py-1 text-[11px] font-medium text-[#14274E] hover:bg-[#FFFFFF]"
            >
              <span>{chip.label}</span>
              <X aria-hidden="true" className="h-3 w-3 text-[#D52D3A]" />
            </button>
          ))}
        </div>
      ) : null}

      {filtersOpen ? (
        <Card>
          <CardContent className="space-y-3 p-4">
            <Select
              label="Industry"
              value={industry}
              onChange={(e) => {
                setIndustry(e.target.value);
                setPage(1);
              }}
              placeholder="All Industries"
              options={INDUSTRIES.map((item) => ({ value: item, label: item }))}
            />
            <Select
              label="Location"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setPage(1);
              }}
              placeholder="All Nigerian States & Remote"
              options={NIGERIAN_LOCATIONS.map((loc) => ({
                value: loc.name,
                label: `${loc.name} (${loc.region})`,
              }))}
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Experience"
                value={experienceLevel}
                onChange={(e) => {
                  setExperienceLevel(e.target.value);
                  setPage(1);
                }}
                placeholder="Any Level"
                options={EXPERIENCE_LEVELS.map((lvl) => ({
                  value: lvl,
                  label: formatEnumLabel(lvl),
                }))}
              />
              <Select
                label="Work Mode"
                value={workMode}
                onChange={(e) => {
                  setWorkMode(e.target.value);
                  setPage(1);
                }}
                placeholder="Any Mode"
                options={WORK_MODES.map((wm) => ({
                  value: wm,
                  label: formatEnumLabel(wm),
                }))}
              />
            </div>
            <Select
              label="Employment Type"
              value={employmentType}
              onChange={(e) => {
                setEmploymentType(e.target.value);
                setPage(1);
              }}
              placeholder="Any Type"
              options={EMPLOYMENT_TYPES.map((et) => ({
                value: et,
                label: formatEnumLabel(et),
              }))}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Min Salary"
                type="number"
                min={0}
                value={salaryMin}
                onChange={(e) => setSalaryMin(e.target.value)}
                placeholder="e.g. 250000"
              />
              <Input
                label="Max Salary"
                type="number"
                min={0}
                value={salaryMax}
                onChange={(e) => setSalaryMax(e.target.value)}
                placeholder="e.g. 1500000"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                Clear Filters
              </Button>
              <Button variant="primary" size="sm" onClick={() => void fetchJobs()}>
                Apply Filters
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <Alert variant="error" title="Search Error">
          {error}
        </Alert>
      ) : null}

      {loading && jobsData.items.length === 0 ? (
        <div role="status" aria-label="Loading jobs" className="space-y-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : jobsData.items.length === 0 && !loading ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No matching jobs found"
          description="Try broadening your search filters or retry if offline."
          actionLabel="Retry / Reset Filters"
          onAction={() => {
            handleResetFilters();
            void fetchJobs();
          }}
        />
      ) : (
        <div className="space-y-3">
          {jobsData.items.map((job: JobSummaryDto) => (
            <JobCard
              key={job.id}
              job={job}
              isSaved={savedIds.has(job.id)}
              saveBusy={saveBusyId === job.id}
              onToggleSave={
                !user || user.role === "CANDIDATE"
                  ? (id) => void handleToggleSave(id)
                  : undefined
              }
              onSelect={(id) => onNavigate("job-detail", { jobId: id })}
            />
          ))}
        </div>
      )}

      {jobsData.totalPages > 1 ? (
        <div className="flex items-center justify-between pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-xs font-medium text-[#64748B]">
            Page {jobsData.page} of {jobsData.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= jobsData.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
