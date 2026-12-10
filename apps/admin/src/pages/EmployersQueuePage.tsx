import type { EmployerProfileDto } from "@xjobs/contracts";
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
import { Building2, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateTime, toSafeHttpUrl } from "../lib/format";

export function EmployersQueuePage() {
  const { accessToken } = useAuth();
  const [employers, setEmployers] = useState<EmployerProfileDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedEmployer, setSelectedEmployer] = useState<EmployerProfileDto | null>(null);
  const [decision, setDecision] = useState<"VERIFIED" | "REJECTED">("VERIFIED");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getPendingEmployers(accessToken);
      setEmployers(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pending employers.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const openDecisionModal = (emp: EmployerProfileDto, nextDecision: "VERIFIED" | "REJECTED") => {
    setSelectedEmployer(emp);
    setDecision(nextDecision);
    setNotes("");
    setModalError(null);
  };

  const closeDecisionModal = () => {
    setSelectedEmployer(null);
    setModalError(null);
  };

  const submitDecision = async () => {
    if (!accessToken || !selectedEmployer) return;
    setSubmitting(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await adminApi.verifyEmployer(accessToken, selectedEmployer.id, {
        decision,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setEmployers((prev) => prev.filter((item) => item.id !== selectedEmployer.id));
      setNotice(
        `${res.employer.companyName} marked as ${res.employer.verificationStatus}.`,
      );
      closeDecisionModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Unable to submit verification decision.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employer KYB Approval Queue"
        description="Verify CAC/TIN business registration filings before employers can publish live jobs."
        actions={
          <Button variant="outline" size="sm" isLoading={loading} onClick={() => void loadPending()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Queue</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="KYB Updated" onDismiss={() => setNotice(null)}>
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
            Loading pending employer KYB submissions...
          </CardContent>
        </Card>
      ) : employers.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No Pending Employer Verifications"
          description="All submitted CAC/TIN employer profiles have been reviewed."
        />
      ) : (
        <div className="grid gap-4">
          {employers.map((emp) => (
            <Card key={emp.id}>
              <CardHeader>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{emp.companyName}</CardTitle>
                      <StatusPill status={emp.verificationStatus} />
                      <Badge variant="neutral">{emp.companySize.replace(/_/g, " ")}</Badge>
                    </div>
                    <CardDescription>
                      {emp.industry} • {emp.location} • Submitted {formatDateTime(emp.updatedAt)}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openDecisionModal(emp, "VERIFIED")}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                      <span>Verify</span>
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => openDecisionModal(emp, "REJECTED")}
                    >
                      <XCircle aria-hidden="true" className="h-4 w-4" />
                      <span>Reject</span>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <dl className="grid gap-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-[#64748B]">CAC Number</dt>
                    <dd className="font-mono font-semibold text-[#14274E]">
                      {emp.cacNumber ?? "Not provided"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">TIN Number</dt>
                    <dd className="font-mono font-semibold text-[#14274E]">
                      {emp.tinNumber ?? "Not provided"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Contact Person</dt>
                    <dd className="font-medium text-[#252B36]">
                      {emp.contactPersonName ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Contact Phone</dt>
                    <dd className="font-medium text-[#252B36]">{emp.contactPhone ?? "—"}</dd>
                  </div>
                </dl>
                {emp.description ? <p className="text-sm text-[#252B36]">{emp.description}</p> : null}
                {(() => {
                  const safeWebsite = toSafeHttpUrl(emp.website);
                  return safeWebsite ? (
                    <p className="text-xs text-[#64748B]">
                      Website:{" "}
                      <a
                        href={safeWebsite}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#1E3A8A] underline"
                      >
                        {safeWebsite}
                      </a>
                    </p>
                  ) : null;
                })()}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selectedEmployer)}
        onClose={closeDecisionModal}
        title={
          decision === "VERIFIED"
            ? `Verify ${selectedEmployer?.companyName ?? "Employer"}`
            : `Reject ${selectedEmployer?.companyName ?? "Employer"}`
        }
        description="This decision is logged to the immutable administrative audit trail."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeDecisionModal}>
              Cancel
            </Button>
            <Button
              variant={decision === "VERIFIED" ? "primary" : "danger"}
              size="sm"
              isLoading={submitting}
              onClick={() => void submitDecision()}
            >
              Confirm {decision === "VERIFIED" ? "Verification" : "Rejection"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalError ? (
            <Alert variant="error" title="Verification Failed" onDismiss={() => setModalError(null)}>
              {modalError}
            </Alert>
          ) : null}
          <Input
            label="Verification Notes (optional)"
            placeholder={
              decision === "VERIFIED"
                ? "CAC registration confirmed"
                : "Specify missing or invalid KYB details"
            }
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
