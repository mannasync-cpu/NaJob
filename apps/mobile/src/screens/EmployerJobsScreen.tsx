import {
  CURRENCIES,
  type Currency,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  EXPERIENCE_LEVELS,
  type ExperienceLevel,
  INDUSTRIES,
  NIGERIAN_LOCATIONS,
  SALARY_PERIODS,
  type SalaryPeriod,
  WORK_MODES,
  type WorkMode,
} from "@xjobs/config";
import type { EmployerJobDto, EmployerProfileDto } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { Briefcase, Edit3, Plus, Users } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatSalaryRange } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isEmployerJobArray, isEmployerProfileDto } from "../lib/storage";

export interface EmployerJobsScreenProps {
  onNavigate: (route: MobileRoute, params?: { jobId?: string }) => void;
}

export function EmployerJobsScreen({ onNavigate }: EmployerJobsScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [profile, setProfile] = useState<EmployerProfileDto | null>(() => {
    if (!user) return null;
    return (
      cacheGet<EmployerProfileDto>(`employer.profile.${user.id}`, isEmployerProfileDto)?.data ??
      null
    );
  });
  const [jobs, setJobs] = useState<EmployerJobDto[]>(() => {
    if (!user) return [];
    return (
      cacheGet<EmployerJobDto[]>(`employer.jobs.${user.id}`, isEmployerJobArray)?.data ?? []
    );
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<EmployerJobDto | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [requirements, setRequirements] = useState("");
  const [industry, setIndustry] = useState<string>(INDUSTRIES[0]);
  const [location, setLocation] = useState("Lagos");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [salaryCurrency, setSalaryCurrency] = useState<Currency>("NGN");
  const [salaryPeriod, setSalaryPeriod] = useState<SalaryPeriod>("MONTHLY");
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>("MID");
  const [employmentType, setEmploymentType] = useState<EmploymentType>("FULL_TIME");
  const [workMode, setWorkMode] = useState<WorkMode>("HYBRID");
  const [jobStatus, setJobStatus] = useState<"DRAFT" | "PENDING_APPROVAL" | "CLOSED">(
    "PENDING_APPROVAL",
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "EMPLOYER") return;
    setError(null);
    try {
      const [profRes, jobsRes] = await Promise.all([
        apiClient.getEmployerProfile(),
        apiClient.getEmployerJobs(),
      ]);
      setProfile(profRes.profile);
      setJobs(jobsRes.items);
      cacheSet(`employer.profile.${user.id}`, profRes.profile);
      cacheSet(`employer.jobs.${user.id}`, jobsRes.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cProf = cacheGet<EmployerProfileDto>(
          `employer.profile.${user.id}`,
          isEmployerProfileDto,
        );
        const cJobs = cacheGet<EmployerJobDto[]>(
          `employer.jobs.${user.id}`,
          isEmployerJobArray,
        );
        if (cProf) setProfile(cProf.data);
        if (cJobs) setJobs(cJobs.data);
        markOfflineFallback(cJobs?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load employer jobs.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryTick]);

  if (!user || user.role !== "EMPLOYER") {
    return (
      <EmptyState
        icon={<Briefcase className="h-6 w-6" />}
        title="Employer Sign-In Required"
        description="Sign in as an Employer to create and manage job postings."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const isVerified = profile?.verificationStatus === "VERIFIED";

  const openCreate = () => {
    setEditingJob(null);
    setTitle("");
    setDescription("");
    setRequirements("");
    setIndustry(profile?.industry || INDUSTRIES[0]);
    setLocation(profile?.location || "Lagos");
    setSalaryMin("");
    setSalaryMax("");
    setSalaryCurrency("NGN");
    setSalaryPeriod("MONTHLY");
    setExperienceLevel("MID");
    setEmploymentType("FULL_TIME");
    setWorkMode("HYBRID");
    setJobStatus("PENDING_APPROVAL");
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (job: EmployerJobDto) => {
    setEditingJob(job);
    setTitle(job.title);
    setDescription(job.description);
    setRequirements(job.requirements);
    setIndustry(job.industry);
    setLocation(job.location);
    setSalaryMin(job.salaryMin !== null ? String(job.salaryMin) : "");
    setSalaryMax(job.salaryMax !== null ? String(job.salaryMax) : "");
    setSalaryCurrency(job.salaryCurrency);
    setSalaryPeriod(job.salaryPeriod);
    setExperienceLevel(job.experienceLevel);
    setEmploymentType(job.employmentType);
    setWorkMode(job.workMode);
    setJobStatus(
      job.status === "DRAFT" || job.status === "CLOSED" ? job.status : "PENDING_APPROVAL",
    );
    setError(null);
    setModalOpen(true);
  };

  const handleSaveJob = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const parsedMin = salaryMin.trim() ? Number.parseInt(salaryMin, 10) : undefined;
      const parsedMax = salaryMax.trim() ? Number.parseInt(salaryMax, 10) : undefined;

      if (editingJob) {
        const res = await apiClient.updateEmployerJob(editingJob.id, {
          title: title.trim(),
          description: description.trim(),
          requirements: requirements.trim(),
          industry,
          location,
          salaryMin: Number.isFinite(parsedMin) ? parsedMin : null,
          salaryMax: Number.isFinite(parsedMax) ? parsedMax : null,
          salaryCurrency,
          salaryPeriod,
          experienceLevel,
          employmentType,
          workMode,
          status: jobStatus,
        });
        const next = jobs.map((j) => (j.id === res.job.id ? res.job : j));
        setJobs(next);
        cacheSet(`employer.jobs.${user.id}`, next);
      } else {
        const res = await apiClient.createEmployerJob({
          title: title.trim(),
          description: description.trim(),
          requirements: requirements.trim(),
          industry,
          location,
          salaryMin: Number.isFinite(parsedMin) ? parsedMin : undefined,
          salaryMax: Number.isFinite(parsedMax) ? parsedMax : undefined,
          salaryCurrency,
          salaryPeriod,
          experienceLevel,
          employmentType,
          workMode,
        });
        const next = [res.job, ...jobs];
        setJobs(next);
        cacheSet(`employer.jobs.${user.id}`, next);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save job posting.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-heading text-lg font-bold text-[#14274E]">Employer Jobs</h1>
          <p className="text-xs text-[#64748B]">{jobs.length} posting(s)</p>
        </div>
        <Button variant="accent" size="sm" disabled={!isVerified} onClick={openCreate}>
          <Plus aria-hidden="true" className="h-4 w-4" />
          Post New Job
        </Button>
      </div>

      {!isVerified ? (
        <Alert variant="warning" title="Verification Required to Post Jobs">
          Current KYB status: <strong>{profile?.verificationStatus ?? "UNSUBMITTED"}</strong>.{" "}
          <button
            type="button"
            onClick={() => onNavigate("employer-overview")}
            className="font-semibold underline"
          >
            Complete KYB Verification
          </button>{" "}
          to enable job posting.
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {jobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No jobs posted yet"
          description={
            isVerified
              ? "Publish your first vacancy to attract verified candidates."
              : "Complete KYB verification first to unlock job publishing."
          }
          actionLabel={isVerified ? "Post New Job" : "Go to KYB Overview"}
          onAction={() => (isVerified ? openCreate() : onNavigate("employer-overview"))}
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <Card key={job.id}>
              <CardContent className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-[#14274E]">
                      {job.title}
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      {job.location} • {job.industry}
                    </p>
                  </div>
                  <StatusPill status={job.status} />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="navy">{formatEnumLabel(job.workMode)}</Badge>
                  <Badge variant="neutral">{formatEnumLabel(job.employmentType)}</Badge>
                </div>

                <p className="text-xs font-semibold text-[#14274E]">
                  {formatSalaryRange(
                    job.salaryMin,
                    job.salaryMax,
                    job.salaryCurrency,
                    job.salaryPeriod,
                  )}
                </p>

                {job.moderationReason ? (
                  <p className="rounded bg-[#FEE2E2] p-2 text-xs text-[#D52D3A]">
                    Moderation note: {job.moderationReason}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-2.5">
                  <Button variant="outline" size="sm" onClick={() => openEdit(job)}>
                    <Edit3 aria-hidden="true" className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onNavigate("employer-applicants", { jobId: job.id })}
                  >
                    <Users aria-hidden="true" className="h-3.5 w-3.5" />
                    Applicants
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingJob ? `Edit: ${editingJob.title}` : "Post New Job"}
      >
        <form onSubmit={(e) => void handleSaveJob(e)} className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
          <Input
            label="Job Title"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Senior FinTech Product Engineer"
          />
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
            />
            <Select
              label="Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              options={NIGERIAN_LOCATIONS.map((l) => ({ value: l.name, label: l.name }))}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Select
              label="Experience"
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
              options={EXPERIENCE_LEVELS.map((l) => ({ value: l, label: formatEnumLabel(l) }))}
            />
            <Select
              label="Type"
              value={employmentType}
              onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}
              options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: formatEnumLabel(t) }))}
            />
            <Select
              label="Work Mode"
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value as WorkMode)}
              options={WORK_MODES.map((m) => ({ value: m, label: formatEnumLabel(m) }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              label="Min Salary"
              type="number"
              min={0}
              value={salaryMin}
              onChange={(e) => setSalaryMin(e.target.value)}
            />
            <Input
              label="Max Salary"
              type="number"
              min={0}
              value={salaryMax}
              onChange={(e) => setSalaryMax(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Currency"
              value={salaryCurrency}
              onChange={(e) => setSalaryCurrency(e.target.value as Currency)}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Period"
              value={salaryPeriod}
              onChange={(e) => setSalaryPeriod(e.target.value as SalaryPeriod)}
              options={SALARY_PERIODS.map((p) => ({ value: p, label: formatEnumLabel(p) }))}
            />
          </div>
          {editingJob ? (
            <Select
              label="Listing Status"
              value={jobStatus}
              onChange={(e) =>
                setJobStatus(e.target.value as "DRAFT" | "PENDING_APPROVAL" | "CLOSED")
              }
              options={[
                { value: "PENDING_APPROVAL", label: "Pending Approval" },
                { value: "DRAFT", label: "Draft" },
                { value: "CLOSED", label: "Closed" },
              ]}
            />
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#14274E]">
              Description <span className="text-[#D52D3A]">*</span>
            </label>
            <textarea
              rows={3}
              required
              minLength={20}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#14274E]">
              Requirements <span className="text-[#D52D3A]">*</span>
            </label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={requirements}
              onChange={(e) => setRequirements(e.target.value)}
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={busy}>
              {editingJob ? "Update Job" : "Submit Job"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
