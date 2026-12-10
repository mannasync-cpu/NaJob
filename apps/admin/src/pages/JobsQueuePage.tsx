import type { EmployerJobDto } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  StatusPill,
} from "@xjobs/ui";
import { Archive, Briefcase, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateTime, formatMinorCurrency } from "../lib/format";

export function JobsQueuePage() {
  const { accessToken } = useAuth();
  const [jobs, setJobs] = useState<EmployerJobDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedJob, setSelectedJob] = useState<EmployerJobDto | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED" | "ARCHIVED">("APPROVED");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getPendingJobs(accessToken);
      setJobs(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pending jobs.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const openModerateModal = (
    job: EmployerJobDto,
    nextDecision: "APPROVED" | "REJECTED" | "ARCHIVED",
  ) => {
    setSelectedJob(job);
    setDecision(nextDecision);
    setReason("");
    setModalError(null);
  };

  const closeModerateModal = () => {
    setSelectedJob(null);
    setModalError(null);
  };

  const submitModeration = async () => {
    if (!accessToken || !selectedJob) return;
    const trimmedReason = reason.trim();
    if (decision === "REJECTED" && trimmedReason.length < 3) {
      setModalError(
        "A moderation reason of at least 3 characters is required when rejecting a job posting.",
      );
      return;
    }
    setSubmitting(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await adminApi.moderateJob(accessToken, selectedJob.id, {
        decision,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      });
      setJobs((prev) => prev.filter((item) => item.id !== selectedJob.id));
      setNotice(`Job "${res.job.title}" updated to ${res.job.status}.`);
      closeModerateModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to moderate job posting.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Moderation & Approval Queue"
        description="Review employer job postings for policy, compensation clarity, and market compliance."
        actions={
          <Button variant="outline" size="sm" isLoading={loading} onClick={() => void loadPending()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Queue</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="Job Moderated" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading pending job postings...
          </CardContent>
        </Card>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No Pending Job Approvals"
          description="All submitted job listings have been reviewed."
        />
      ) : (
        <div className="grid gap-4">
          {jobs.map((job) => (
            <Card key={job.id}>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{job.title}</CardTitle>
                      <StatusPill status={job.status} />
                      <Badge variant="outline">{job.workMode}</Badge>
                      <Badge variant="neutral">{job.employmentType.replace(/_/g, " ")}</Badge>
                    </div>
                    <CardDescription>
                      {job.employerName ?? "Employer"} • {job.industry} • {job.location} •{" "}
                      {formatDateTime(job.createdAt)}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openModerateModal(job, "APPROVED")}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                      <span>Approve</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => openModerateModal(job, "REJECTED")}
                    >
                      <XCircle aria-hidden="true" className="h-4 w-4" />
                      <span>Reject</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openModerateModal(job, "ARCHIVED")}
                    >
                      <Archive aria-hidden="true" className="h-4 w-4" />
                      <span>Archive</span>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid gap-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-[#64748B]">Experience Level: </span>
                    <span className="font-semibold text-[#14274E]">{job.experienceLevel}</span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Compensation: </span>
                    <span className="font-semibold text-[#14274E]">
                      {job.salaryMin !== null || job.salaryMax !== null
                        ? `${job.salaryMin !== null ? formatMinorCurrency(job.salaryMin, job.salaryCurrency) : "—"} to ${job.salaryMax !== null ? formatMinorCurrency(job.salaryMax, job.salaryCurrency) : "—"} (${job.salaryPeriod})`
                        : "Not disclosed"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Job ID: </span>
                    <span className="font-mono text-[#252B36]">{job.id}</span>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                    Description
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-[#252B36]">
                    {job.description}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                    Requirements
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-[#64748B]">
                    {job.requirements}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selectedJob)}
        onClose={closeModerateModal}
        title={`${decision} Job Posting`}
        description={selectedJob?.title}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeModerateModal}>
              Cancel
            </Button>
            <Button
              variant={decision === "REJECTED" ? "danger" : "primary"}
              size="sm"
              isLoading={submitting}
              onClick={() => void submitModeration()}
            >
              Confirm {decision}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError ? (
            <Alert variant="error" title="Moderation Failed" onDismiss={() => setModalError(null)}>
              {modalError}
            </Alert>
          ) : null}
          <Input
            label={
              decision === "REJECTED"
                ? "Moderation Reason (required for rejection)"
                : "Moderation Reason (optional)"
            }
            required={decision === "REJECTED"}
            placeholder="Provide context for the employer and audit log"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
