import { BRAND_CONFIG } from "@xjobs/config";
import type { ConsentRecordDto, PrivacyNoticeDto } from "@xjobs/contracts";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@xjobs/ui";
import { ShieldCheck, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isPrivacyNoticeDto } from "../lib/storage";

export interface NdpaPrivacyScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function NdpaPrivacyScreen({ onNavigate }: NdpaPrivacyScreenProps) {
  const { user, eraseLocalSession } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [notice, setNotice] = useState<PrivacyNoticeDto | null>(
    () => cacheGet<PrivacyNoticeDto>("ndpa.notice", isPrivacyNoticeDto)?.data ?? null,
  );
  const [consents, setConsents] = useState<ConsentRecordDto[]>([]);
  const [talentNetwork, setTalentNetwork] = useState(false);
  const [jobAlerts, setJobAlerts] = useState(false);
  const [marketing, setMarketing] = useState(false);

  // Account deletion
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmErasure, setConfirmErasure] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deletionReceipt, setDeletionReceipt] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hydrateConsents = (records: ConsentRecordDto[]) => {
    setConsents(records);
    setTalentNetwork(
      records.find((r) => r.consentType === "TALENT_NETWORK")?.granted ?? false,
    );
    setJobAlerts(records.find((r) => r.consentType === "JOB_ALERTS")?.granted ?? false);
    setMarketing(records.find((r) => r.consentType === "MARKETING")?.granted ?? false);
  };

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const noticeRes = await apiClient.getPrivacyNotice();
      setNotice(noticeRes);
      cacheSet("ndpa.notice", noticeRes);

      if (user) {
        const consentRes = await apiClient.getConsents();
        hydrateConsents(consentRes.consents);
      }
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<PrivacyNoticeDto>("ndpa.notice", isPrivacyNoticeDto);
        if (cached) setNotice(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load privacy information.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryTick]);

  const handleSaveConsents = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.updateConsents({
        talentNetwork,
        jobAlerts,
        marketing,
      });
      hydrateConsents(res.consents);
      setMessage("NDPA consent preferences updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update consents.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!confirmErasure) {
      setError("Please confirm permanent account erasure.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.deleteAccount({
        password: deletePassword,
        confirmErasure: true,
        reason: deleteReason.trim() || undefined,
      });
      const erasedUserId = user.id;
      eraseLocalSession(erasedUserId);
      setDeletionReceipt(
        `Account erased (Receipt ID: ${res.deletionReceiptId}, anonymized invoices: ${res.anonymizedInvoicesCount}).`,
      );
      setDeletePassword("");
      setConfirmErasure(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Account deletion failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <ShieldCheck aria-hidden="true" className="h-6 w-6 text-[#14274E]" />
        <div>
          <h1 className="font-heading text-lg font-bold text-[#14274E]">
            NDPA 2023 Privacy &amp; Data Rights
          </h1>
          <p className="text-xs text-[#64748B]">
            {BRAND_CONFIG.legalEntity} • {BRAND_CONFIG.privacyEmail}
          </p>
        </div>
      </div>

      {deletionReceipt ? (
        <Alert variant="success" title="Account Permanently Erased">
          <p>{deletionReceipt}</p>
          <Button
            variant="primary"
            size="sm"
            className="mt-2"
            onClick={() => onNavigate("home")}
          >
            Return Home
          </Button>
        </Alert>
      ) : null}

      {message ? (
        <Alert variant="success" title="Saved">
          {message}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {notice ? (
        <Card>
          <CardHeader>
            <CardTitle>
              Privacy Notice (v{notice.version} • Effective {notice.effectiveDate})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-[#252B36]">
            <p className="font-medium text-[#14274E]">Controller: {notice.controller}</p>
            <p>{notice.summary}</p>
            <div>
              <p className="font-semibold text-[#14274E]">Lawful Bases</p>
              <ul className="list-disc pl-4 text-[#64748B]">
                {notice.lawfulBases.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-[#14274E]">Retention Schedule</p>
              <div className="mt-1 space-y-1">
                {notice.retentionSchedule.map((row) => (
                  <div
                    key={row.category}
                    className="rounded border border-[#E2E8F0] bg-[#F3F5F8] p-2"
                  >
                    <p className="font-semibold text-[#14274E]">
                      {row.category} ({row.period})
                    </p>
                    <p className="text-[#64748B]">{row.basis}</p>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="font-semibold text-[#14274E]">Data Subject Rights</p>
              <ul className="list-disc pl-4 text-[#64748B]">
                {notice.subjectRights.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {user ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Manage Unbundled Consents</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSaveConsents(e)} className="space-y-3 text-sm">
                <p className="text-xs text-[#64748B]">
                  Active records tracked: {consents.length}. Core Privacy Notice acceptance remains
                  active while your account is open.
                </p>

                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={talentNetwork}
                    onChange={(e) => setTalentNetwork(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>
                    <strong className="text-[#14274E]">Talent Network Directory</strong>
                    <span className="block text-xs text-[#64748B]">
                      Allow your opt-in talent profile to appear to employers. Withdrawing hides your
                      profile immediately.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={jobAlerts}
                    onChange={(e) => setJobAlerts(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>
                    <strong className="text-[#14274E]">Job Alert Notifications</strong>
                    <span className="block text-xs text-[#64748B]">
                      Receive email digests matching your saved job alerts.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={marketing}
                    onChange={(e) => setMarketing(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>
                    <strong className="text-[#14274E]">
                      {BRAND_CONFIG.productName} Academy &amp; Updates
                    </strong>
                    <span className="block text-xs text-[#64748B]">
                      Optional career events and programme announcements.
                    </span>
                  </span>
                </label>

                <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
                  Save Consent Preferences
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-[#D52D3A]/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-[#D52D3A]">
                <Trash2 aria-hidden="true" className="h-5 w-5" />
                Delete Account &amp; Erase Personal Data
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-3">
                <p className="text-xs text-[#64748B]">
                  Permanent NDPA erasure removes personal data, CVs, alerts, and active sessions.
                  Statutory financial invoices are anonymized as required by law.
                </p>
                <Input
                  label="Confirm Current Password"
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your password"
                />
                <Input
                  label="Reason (Optional)"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                />
                <label className="flex items-start gap-2 text-xs text-[#252B36]">
                  <input
                    type="checkbox"
                    checked={confirmErasure}
                    onChange={(e) => setConfirmErasure(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#D52D3A]"
                  />
                  <span>I understand this permanently deletes my account and cannot be undone.</span>
                </label>
                <Button type="submit" variant="danger" className="w-full" isLoading={busy}>
                  Permanently Delete My Account
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
