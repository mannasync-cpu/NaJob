import type { CvFileDto, JobDetailDto } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
} from "@xjobs/ui";
import { ArrowLeft, Bookmark, BookmarkCheck, CheckCircle2, Globe, MapPin } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatSalaryRange, formatShortDate, toSafeHttpUrl } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, getUserCvs, isJobDetailDto } from "../lib/storage";

const MAX_PG_INT32 = 2_147_483_647;
const MAX_EXPECTED_SALARY_MAJOR = Math.floor(MAX_PG_INT32 / 100);

export interface JobDetailScreenProps {
  jobId: string;
  onNavigate: (route: MobileRoute) => void;
}

export function JobDetailScreen({ jobId, onNavigate }: JobDetailScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [job, setJob] = useState<JobDetailDto | null>(
    () => cacheGet<JobDetailDto>(`job.${jobId}`, isJobDetailDto)?.data ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  const [applyOpen, setApplyOpen] = useState(false);
  const [cvFiles, setCvFiles] = useState<CvFileDto[]>([]);
  const [selectedCvId, setSelectedCvId] = useState("");
  const [coverNote, setCoverNote] = useState("");
  const [expectedSalary, setExpectedSalary] = useState("");
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [appliedSuccess, setAppliedSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiClient
      .getJobDetail(jobId)
      .then((res) => {
        if (!active) return;
        setJob(res.job);
        cacheSet(`job.${jobId}`, res.job);
        cacheSet(`job.${res.job.id}`, res.job);
        markOnlineSync();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.isNetworkError) {
          const cached = cacheGet<JobDetailDto>(`job.${jobId}`, isJobDetailDto);
          if (cached) setJob(cached.data);
          markOfflineFallback(cached?.cachedAt ?? null);
        } else {
          setError(err instanceof ApiError ? err.message : "Failed to load job details.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [jobId, retryTick, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    if (user?.role === "CANDIDATE") {
      const localCvs = getUserCvs(user.id);
      setCvFiles(localCvs);
      const primary = localCvs.find((c) => c.isPrimary) ?? localCvs[0];
      if (primary) setSelectedCvId(primary.id);
      apiClient
        .getSavedJobs()
        .then((res) => {
          if (job) {
            setIsSaved(res.items.some((item) => item.jobId === job.id));
          }
        })
        .catch(() => {});
    }
  }, [user, job]);

  const handleToggleSave = async () => {
    if (!user) {
      onNavigate("auth");
      return;
    }
    if (!job || user.role !== "CANDIDATE") return;
    try {
      if (isSaved) {
        await apiClient.unsaveJob(job.id);
        setIsSaved(false);
      } else {
        await apiClient.saveJob(job.id);
        setIsSaved(true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to save job.");
    }
  };

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    if (!job) return;
    setApplyError(null);

    let expectedSalaryMinor: number | undefined;
    if (expectedSalary.trim()) {
      const majorVal = Number(expectedSalary.trim());
      const minorVal = Math.round(majorVal * 100);
      if (!Number.isFinite(majorVal) || majorVal < 0 || minorVal > MAX_PG_INT32) {
        setApplyError(
          `Expected salary must be between 0 and ${MAX_EXPECTED_SALARY_MAJOR.toLocaleString("en-NG")} ${job.salaryCurrency}.`,
        );
        return;
      }
      expectedSalaryMinor = minorVal;
    }

    setApplyBusy(true);
    try {
      const res = await apiClient.applyToJob(job.id, {
        cvFileId: selectedCvId || undefined,
        coverNote: coverNote.trim() || undefined,
        expectedSalaryMinor,
        currency: job.salaryCurrency,
      });
      setAppliedSuccess(`Application submitted (Ref: ${res.application.id}).`);
      setApplyOpen(false);
    } catch (err) {
      setApplyError(err instanceof ApiError ? err.message : "Failed to submit application.");
    } finally {
      setApplyBusy(false);
    }
  };

  if (loading && !job) {
    return <Alert variant="info">Loading job details...</Alert>;
  }

  if (!job) {
    return (
      <EmptyState
        title="Job unavailable"
        description={error ?? "This job could not be loaded right now."}
        actionLabel="Back to Jobs"
        onAction={() => onNavigate("jobs")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => onNavigate("jobs")}
        className="inline-flex items-center gap-1 text-sm font-medium text-[#14274E] hover:text-[#D52D3A]"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to Jobs
      </button>

      {appliedSuccess ? (
        <Alert variant="success" title="Application Submitted">
          {appliedSuccess}{" "}
          <button
            type="button"
            onClick={() => onNavigate("applications")}
            className="font-semibold underline"
          >
            Track applications
          </button>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>{job.title}</CardTitle>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#64748B]">
                <span className="font-medium text-[#252B36]">{job.employerName}</span>
                {job.employerVerified ? (
                  <Badge variant="navy">
                    <CheckCircle2 aria-hidden="true" className="mr-1 h-3 w-3" />
                    KYB Verified
                  </Badge>
                ) : null}
              </div>
            </div>
            {!user || user.role === "CANDIDATE" ? (
              <Button variant="outline" size="sm" onClick={() => void handleToggleSave()}>
                {isSaved ? (
                  <>
                    <BookmarkCheck aria-hidden="true" className="h-4 w-4 text-[#D52D3A]" />
                    Saved
                  </>
                ) : (
                  <>
                    <Bookmark aria-hidden="true" className="h-4 w-4" />
                    Save
                  </>
                )}
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="navy">{formatEnumLabel(job.workMode)}</Badge>
            <Badge variant="neutral">{formatEnumLabel(job.employmentType)}</Badge>
            <Badge variant="outline">{formatEnumLabel(job.experienceLevel)}</Badge>
          </div>

          <div className="space-y-1 rounded-md bg-[#F3F5F8] p-3 text-xs text-[#252B36]">
            <p className="text-sm font-semibold text-[#14274E]">
              {formatSalaryRange(
                job.salaryMin,
                job.salaryMax,
                job.salaryCurrency,
                job.salaryPeriod,
              )}
            </p>
            <p className="inline-flex items-center gap-1 text-[#64748B]">
              <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
              {job.location} • {job.industry}
            </p>
            {job.applicationDeadline ? (
              <p className="text-[#64748B]">
                Deadline: {formatShortDate(job.applicationDeadline)}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <h3 className="font-heading text-sm font-semibold text-[#14274E]">Role Description</h3>
            <p className="whitespace-pre-line text-sm text-[#252B36]">{job.description}</p>
          </div>

          <div className="space-y-2">
            <h3 className="font-heading text-sm font-semibold text-[#14274E]">Requirements</h3>
            <p className="whitespace-pre-line text-sm text-[#252B36]">{job.requirements}</p>
          </div>

          <div className="space-y-1 border-t border-[#E2E8F0] pt-3 text-xs text-[#64748B]">
            <p className="font-semibold text-[#14274E]">About Employer</p>
            <p>
              {job.employerIndustry} • {job.employerLocation}
            </p>
            {(() => {
              const safeWebsite = toSafeHttpUrl(job.employerWebsite);
              return safeWebsite ? (
                <a
                  href={safeWebsite}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#14274E] underline"
                >
                  <Globe aria-hidden="true" className="h-3.5 w-3.5" />
                  {safeWebsite}
                </a>
              ) : null;
            })()}
          </div>

          <div className="pt-2">
            {user?.role === "CANDIDATE" ? (
              <Button variant="accent" className="w-full" onClick={() => setApplyOpen(true)}>
                Apply for this Role
              </Button>
            ) : !user ? (
              <Button variant="accent" className="w-full" onClick={() => onNavigate("auth")}>
                Sign In as Candidate to Apply
              </Button>
            ) : (
              <Alert variant="info">
                Switch to a Candidate account to apply for jobs.
              </Alert>
            )}
          </div>
        </CardContent>
      </Card>

      <Modal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title={`Apply: ${job.title}`}
        description={job.employerName}
      >
        <form onSubmit={(e) => void handleApply(e)} className="space-y-3">
          {applyError ? (
            <Alert variant="error" title="Application Error">
              {applyError}
            </Alert>
          ) : null}

          {cvFiles.length > 0 ? (
            <Select
              label="Attach Uploaded CV"
              value={selectedCvId}
              onChange={(e) => setSelectedCvId(e.target.value)}
              placeholder="No CV attached (optional)"
              options={cvFiles.map((cv) => ({
                value: cv.id,
                label: `${cv.originalFilename}${cv.isPrimary ? " (Primary)" : ""}`,
              }))}
            />
          ) : (
            <Alert variant="info">
              No uploaded CV found in this session. You can{" "}
              <button
                type="button"
                onClick={() => {
                  setApplyOpen(false);
                  onNavigate("candidate-profile");
                }}
                className="font-semibold underline"
              >
                upload a PDF/DOCX CV
              </button>{" "}
              or apply with a cover note.
            </Alert>
          )}

          <Input
            label={`Expected Salary (${job.salaryCurrency})`}
            type="number"
            min={0}
            max={MAX_EXPECTED_SALARY_MAJOR}
            value={expectedSalary}
            onChange={(e) => setExpectedSalary(e.target.value)}
            placeholder="e.g. 600000"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#14274E]">Cover Note</label>
            <textarea
              rows={4}
              value={coverNote}
              onChange={(e) => setCoverNote(e.target.value)}
              placeholder="Highlight your relevant experience and notice period..."
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={applyBusy}>
              Submit Application
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
