import type {
  EmployerApplicationDto,
  EmployerJobDto,
  UpdateApplicationStatus,
} from "@xjobs/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { Download, Users } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatMinorCurrency, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import {
  cacheGet,
  cacheSet,
  isEmployerApplicationArray,
  isEmployerJobArray,
} from "../lib/storage";

export interface EmployerApplicantsScreenProps {
  initialJobId?: string;
  onNavigate: (route: MobileRoute) => void;
}

const APP_STATUS_OPTIONS = [
  { value: "SUBMITTED", label: "Submitted" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "INTERVIEW", label: "Interview" },
  { value: "OFFERED", label: "Offered" },
  { value: "REJECTED", label: "Rejected" },
] as const;

export function EmployerApplicantsScreen({
  initialJobId,
  onNavigate,
}: EmployerApplicantsScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [jobs, setJobs] = useState<EmployerJobDto[]>([]);
  const [selectedJobId, setSelectedJobId] = useState(initialJobId ?? "");
  const [applications, setApplications] = useState<EmployerApplicationDto[]>([]);
  const [editingApp, setEditingApp] = useState<EmployerApplicationDto | null>(null);
  const [nextStatus, setNextStatus] =
    useState<UpdateApplicationStatus["status"]>("SHORTLISTED");
  const [employerNotes, setEmployerNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    if (!user || user.role !== "EMPLOYER") return;
    try {
      const res = await apiClient.getEmployerJobs();
      setJobs(res.items);
      cacheSet(`employer.jobs.${user.id}`, res.items);
      if (!selectedJobId && res.items[0]) {
        setSelectedJobId(res.items[0].id);
      }
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<EmployerJobDto[]>(
          `employer.jobs.${user.id}`,
          isEmployerJobArray,
        );
        if (cached) {
          setJobs(cached.data);
          if (!selectedJobId && cached.data[0]) setSelectedJobId(cached.data[0].id);
        }
        markOfflineFallback(cached?.cachedAt ?? null);
      }
    }
  }, [user, selectedJobId, markOnlineSync, markOfflineFallback]);

  const loadApplicants = useCallback(async () => {
    if (!user || user.role !== "EMPLOYER" || !selectedJobId) return;
    setError(null);
    try {
      const res = await apiClient.getEmployerJobApplications(selectedJobId);
      setApplications(res.items);
      cacheSet(`employer.apps.${selectedJobId}`, res.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<EmployerApplicationDto[]>(
          `employer.apps.${selectedJobId}`,
          isEmployerApplicationArray,
        );
        if (cached) setApplications(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load applicants.");
      }
    }
  }, [user, selectedJobId, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs, retryTick]);

  useEffect(() => {
    void loadApplicants();
  }, [loadApplicants, retryTick]);

  if (!user || user.role !== "EMPLOYER") {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="Employer Sign-In Required"
        description="Sign in as an Employer to review and shortlist applicants."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const handleDownloadCv = async (cvFileId: string) => {
    setError(null);
    try {
      const { blob, filename } = await apiClient.downloadCv(cvFileId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to download candidate CV.");
    }
  };

  const handleUpdateApplication = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingApp) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.updateEmployerApplicationStatus(editingApp.id, {
        status: nextStatus,
        employerNotes: employerNotes.trim() || undefined,
      });
      const updated = applications.map((a) => (a.id === res.application.id ? res.application : a));
      setApplications(updated);
      if (selectedJobId) cacheSet(`employer.apps.${selectedJobId}`, updated);
      setEditingApp(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update applicant status.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-lg font-bold text-[#14274E]">Applicant Shortlisting</h1>

      {jobs.length > 0 ? (
        <Select
          label="Select Job Posting"
          value={selectedJobId}
          onChange={(e) => setSelectedJobId(e.target.value)}
          options={jobs.map((j) => ({ value: j.id, label: `${j.title} (${j.status})` }))}
        />
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {jobs.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No jobs available"
          description="Post a job first to receive candidate applications."
          actionLabel="Employer Jobs"
          onAction={() => onNavigate("employer-jobs")}
        />
      ) : applications.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No applications for this role yet"
          description="Applications from candidates will appear here for shortlisting."
        />
      ) : (
        <div className="space-y-3">
          {applications.map((app) => (
            <Card key={app.id}>
              <CardContent className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-[#14274E]">
                      {app.candidateName}
                    </h3>
                    <p className="text-xs text-[#64748B]">{app.candidateEmail}</p>
                  </div>
                  <StatusPill status={app.status} />
                </div>

                {app.expectedSalaryMinor !== null ? (
                  <p className="text-xs font-medium text-[#14274E]">
                    Expected: {formatMinorCurrency(app.expectedSalaryMinor, app.currency)}
                  </p>
                ) : null}

                {app.coverNote ? (
                  <p className="rounded bg-[#F3F5F8] p-2 text-xs text-[#252B36]">
                    {app.coverNote}
                  </p>
                ) : null}

                {app.employerNotes ? (
                  <p className="text-xs text-[#64748B]">Notes: {app.employerNotes}</p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2.5">
                  <span className="text-[11px] text-[#64748B]">
                    Applied {formatShortDate(app.appliedAt)}
                  </span>
                  <div className="flex gap-2">
                    {app.cvFileId ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDownloadCv(app.cvFileId!)}
                      >
                        <Download aria-hidden="true" className="h-3.5 w-3.5" />
                        CV
                      </Button>
                    ) : null}
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setEditingApp(app);
                        setNextStatus(
                          app.status === "WITHDRAWN" ? "SHORTLISTED" : app.status,
                        );
                        setEmployerNotes(app.employerNotes ?? "");
                      }}
                    >
                      Review / Shortlist
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(editingApp)}
        onClose={() => setEditingApp(null)}
        title={`Review: ${editingApp?.candidateName ?? "Applicant"}`}
      >
        <form onSubmit={(e) => void handleUpdateApplication(e)} className="space-y-3">
          <Select
            label="Application Stage"
            value={nextStatus}
            onChange={(e) =>
              setNextStatus(e.target.value as UpdateApplicationStatus["status"])
            }
            options={APP_STATUS_OPTIONS}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[#14274E]">Recruiter Notes</label>
            <textarea
              rows={3}
              value={employerNotes}
              onChange={(e) => setEmployerNotes(e.target.value)}
              placeholder="Interview score, availability, or shortlisting notes..."
              className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingApp(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={busy}>
              Save Decision
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
