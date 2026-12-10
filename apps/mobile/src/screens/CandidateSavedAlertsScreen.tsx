import {
  EMPLOYMENT_TYPES,
  INDUSTRIES,
  NIGERIAN_LOCATIONS,
  WORK_MODES,
} from "@xjobs/config";
import type { AlertFrequency, JobAlertDto, SavedJobDto } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@xjobs/ui";
import { Bell, Bookmark, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { JobCard } from "../components/JobCard";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel, formatMajorCurrency } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isJobAlertArray, isSavedJobArray } from "../lib/storage";

export interface CandidateSavedAlertsScreenProps {
  onNavigate: (route: MobileRoute, params?: { jobId?: string }) => void;
}

export function CandidateSavedAlertsScreen({ onNavigate }: CandidateSavedAlertsScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [tab, setTab] = useState<"saved" | "alerts">("saved");

  const [savedJobs, setSavedJobs] = useState<SavedJobDto[]>(() => {
    if (!user) return [];
    return cacheGet<SavedJobDto[]>(`candidate.saved.${user.id}`, isSavedJobArray)?.data ?? [];
  });
  const [alerts, setAlerts] = useState<JobAlertDto[]>(() => {
    if (!user) return [];
    return cacheGet<JobAlertDto[]>(`candidate.alerts.${user.id}`, isJobAlertArray)?.data ?? [];
  });

  const [alertName, setAlertName] = useState("");
  const [keywords, setKeywords] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [workMode, setWorkMode] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [minSalaryNgn, setMinSalaryNgn] = useState("");
  const [frequency, setFrequency] = useState<AlertFrequency>("DAILY");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "CANDIDATE") return;
    setError(null);
    try {
      const [savedRes, alertsRes] = await Promise.all([
        apiClient.getSavedJobs(),
        apiClient.getJobAlerts(),
      ]);
      setSavedJobs(savedRes.items);
      setAlerts(alertsRes.items);
      cacheSet(`candidate.saved.${user.id}`, savedRes.items);
      cacheSet(`candidate.alerts.${user.id}`, alertsRes.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cSaved = cacheGet<SavedJobDto[]>(`candidate.saved.${user.id}`, isSavedJobArray);
        const cAlerts = cacheGet<JobAlertDto[]>(`candidate.alerts.${user.id}`, isJobAlertArray);
        if (cSaved) setSavedJobs(cSaved.data);
        if (cAlerts) setAlerts(cAlerts.data);
        markOfflineFallback(cSaved?.cachedAt ?? cAlerts?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load saved items.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryTick]);

  if (!user || user.role !== "CANDIDATE") {
    return (
      <EmptyState
        icon={<Bookmark className="h-6 w-6" />}
        title="Candidate Sign-In Required"
        description="Sign in with a Candidate account to manage saved jobs and job alerts."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const handleUnsave = async (jobId: string) => {
    setError(null);
    try {
      await apiClient.unsaveJob(jobId);
      const next = savedJobs.filter((item) => item.jobId !== jobId);
      setSavedJobs(next);
      cacheSet(`candidate.saved.${user.id}`, next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove saved job.");
    }
  };

  const handleCreateAlert = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const parsedMin = minSalaryNgn.trim() ? Number.parseInt(minSalaryNgn, 10) : undefined;
      const res = await apiClient.createJobAlert({
        name: alertName.trim(),
        keywords: keywords.trim() || undefined,
        industry: industry || undefined,
        location: location || undefined,
        workMode: (workMode || undefined) as never,
        employmentType: (employmentType || undefined) as never,
        minSalaryNgn: Number.isFinite(parsedMin) ? parsedMin : undefined,
        frequency,
      });
      setAlerts((prev) => {
        const next = [res.alert, ...prev];
        cacheSet(`candidate.alerts.${user.id}`, next);
        return next;
      });
      setAlertName("");
      setKeywords("");
      setMinSalaryNgn("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create job alert.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAlert = async (id: string) => {
    setError(null);
    try {
      await apiClient.deleteJobAlert(id);
      setAlerts((prev) => {
        const next = prev.filter((a) => a.id !== id);
        cacheSet(`candidate.alerts.${user.id}`, next);
        return next;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete alert.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1">
        <button
          type="button"
          onClick={() => setTab("saved")}
          className={`rounded-md py-2 text-sm font-semibold ${
            tab === "saved" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Saved Jobs ({savedJobs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("alerts")}
          className={`rounded-md py-2 text-sm font-semibold ${
            tab === "alerts" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Job Alerts ({alerts.length})
        </button>
      </div>

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {tab === "saved" ? (
        savedJobs.length === 0 ? (
          <EmptyState
            icon={<Bookmark className="h-6 w-6" />}
            title="No saved jobs yet"
            description="Bookmark roles while browsing to compare and apply later."
            actionLabel="Browse Jobs"
            onAction={() => onNavigate("jobs")}
          />
        ) : (
          <div className="space-y-3">
            {savedJobs.map((item) => (
              <JobCard
                key={item.id}
                job={item.job}
                isSaved
                onToggleSave={(id) => void handleUnsave(id)}
                onSelect={(id) => onNavigate("job-detail", { jobId: id })}
              />
            ))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Create Job Alert</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleCreateAlert(e)} className="space-y-3">
                <Input
                  label="Alert Name"
                  required
                  value={alertName}
                  onChange={(e) => setAlertName(e.target.value)}
                  placeholder="Lagos TypeScript Roles"
                />
                <Input
                  label="Keywords"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="Fastify, FinTech, HSE"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    label="Industry"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="Any"
                    options={INDUSTRIES.map((ind) => ({ value: ind, label: ind }))}
                  />
                  <Select
                    label="Location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Any"
                    options={NIGERIAN_LOCATIONS.map((loc) => ({
                      value: loc.name,
                      label: loc.name,
                    }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    label="Work Mode"
                    value={workMode}
                    onChange={(e) => setWorkMode(e.target.value)}
                    placeholder="Any"
                    options={WORK_MODES.map((m) => ({ value: m, label: formatEnumLabel(m) }))}
                  />
                  <Select
                    label="Employment Type"
                    value={employmentType}
                    onChange={(e) => setEmploymentType(e.target.value)}
                    placeholder="Any"
                    options={EMPLOYMENT_TYPES.map((t) => ({
                      value: t,
                      label: formatEnumLabel(t),
                    }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="Min Salary (NGN)"
                    type="number"
                    min={0}
                    value={minSalaryNgn}
                    onChange={(e) => setMinSalaryNgn(e.target.value)}
                    placeholder="500000"
                  />
                  <Select
                    label="Frequency"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as AlertFrequency)}
                    options={[
                      { value: "INSTANT", label: "Instant" },
                      { value: "DAILY", label: "Daily Digest" },
                      { value: "WEEKLY", label: "Weekly Digest" },
                    ]}
                  />
                </div>
                <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
                  <Bell aria-hidden="true" className="h-4 w-4" />
                  Save Job Alert
                </Button>
              </form>
            </CardContent>
          </Card>

          {alerts.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-6 w-6" />}
              title="No active job alerts"
              description="Create an alert above to get notified of matching opportunities."
            />
          ) : (
            <div className="space-y-2.5">
              {alerts.map((alert) => (
                <Card key={alert.id}>
                  <CardContent className="flex items-start justify-between gap-3 p-4">
                    <div className="space-y-1 text-xs">
                      <p className="font-heading text-sm font-semibold text-[#14274E]">
                        {alert.name}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="navy">{alert.frequency}</Badge>
                        {alert.location ? <Badge variant="neutral">{alert.location}</Badge> : null}
                        {alert.workMode ? (
                          <Badge variant="outline">{formatEnumLabel(alert.workMode)}</Badge>
                        ) : null}
                      </div>
                      {alert.keywords ? (
                        <p className="text-[#64748B]">Keywords: {alert.keywords}</p>
                      ) : null}
                      {alert.minSalaryNgn ? (
                        <p className="text-[#64748B]">
                          Min salary: {formatMajorCurrency(alert.minSalaryNgn, "NGN")}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete alert ${alert.name}`}
                      onClick={() => void handleDeleteAlert(alert.id)}
                      className="rounded-md p-2 text-[#D52D3A] hover:bg-[#FEE2E2]"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
