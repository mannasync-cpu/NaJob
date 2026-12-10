"use client";

import {
  BRAND_CONFIG,
  CURRENCIES,
  CV_UPLOAD_MAX_BYTES,
  EMPLOYMENT_TYPES,
  INDUSTRIES,
  LOCATION_NAMES,
  WORK_MODES,
  type Currency,
} from "@xjobs/config";
import type {
  AccountDeleteResponse,
  AlertFrequency,
  CandidateApplicationDto,
  CandidateProfileDto,
  ConsentRecordDto,
  CvFileDto,
  JobAlertDto,
  SavedJobDto,
} from "@xjobs/contracts";
import {
  Bell,
  Bookmark,
  Download,
  FileText,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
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
  Select,
  StatusPill,
  cn,
} from "./ui/client-ui";
import {
  ApiClientError,
  apiRequest,
  downloadProtectedFile,
  triggerBrowserDownload,
} from "@/lib/api-client";
import { formatDate, formatEnumLabel, formatSalaryRange } from "@/lib/format";

export type CandidateTab =
  | "profile"
  | "cv"
  | "saved"
  | "alerts"
  | "applications"
  | "privacy";

export function CandidatePortal({ initialTab = "profile" }: { initialTab?: CandidateTab }) {
  const { user, token, isLoading, cachedCvs, rememberCv, clearLocalSession } = useAuth();
  const [tab, setTab] = useState<CandidateTab>(initialTab);
  const [profile, setProfile] = useState<CandidateProfileDto | null>(null);
  const [savedJobs, setSavedJobs] = useState<SavedJobDto[]>([]);
  const [alerts, setAlerts] = useState<JobAlertDto[]>([]);
  const [applications, setApplications] = useState<CandidateApplicationDto[]>([]);
  const [consents, setConsents] = useState<ConsentRecordDto[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  // Profile form state
  const [headline, setHeadline] = useState("");
  const [currentRole, setCurrentRole] = useState("");
  const [location, setLocation] = useState("");
  const [yearsExperience, setYearsExperience] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [preferredIndustry, setPreferredIndustry] = useState("");
  const [expectedSalaryMin, setExpectedSalaryMin] = useState("");
  const [expectedSalaryCurrency, setExpectedSalaryCurrency] = useState<Currency>("NGN");
  const [phone, setPhone] = useState("");
  const [summary, setSummary] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // CV upload state
  const [uploadingCv, setUploadingCv] = useState(false);

  // Job Alert form state
  const [alertName, setAlertName] = useState("");
  const [alertKeywords, setAlertKeywords] = useState("");
  const [alertIndustry, setAlertIndustry] = useState("");
  const [alertLocation, setAlertLocation] = useState("");
  const [alertWorkMode, setAlertWorkMode] = useState("");
  const [alertEmploymentType, setAlertEmploymentType] = useState("");
  const [alertMinSalary, setAlertMinSalary] = useState("");
  const [alertFrequency, setAlertFrequency] = useState<AlertFrequency>("DAILY");
  const [creatingAlert, setCreatingAlert] = useState(false);

  // Erasure modal state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmErasure, setConfirmErasure] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletionReceipt, setDeletionReceipt] = useState<AccountDeleteResponse | null>(null);

  const loadPortalData = useCallback(async () => {
    if (!token || user?.role !== "CANDIDATE") return;
    setLoadingData(true);
    try {
      const [profileRes, savedRes, alertsRes, appsRes, consentsRes] = await Promise.all([
        apiRequest<{ profile: CandidateProfileDto }>("/api/v1/candidate/profile", { token }),
        apiRequest<{ items: SavedJobDto[] }>("/api/v1/candidate/saved-jobs", { token }),
        apiRequest<{ items: JobAlertDto[] }>("/api/v1/candidate/alerts", { token }),
        apiRequest<{ items: CandidateApplicationDto[] }>("/api/v1/candidate/applications", {
          token,
        }),
        apiRequest<{ consents: ConsentRecordDto[] }>("/api/v1/ndpa/consents", { token }),
      ]);

      const p = profileRes.profile;
      setProfile(p);
      setHeadline(p.headline ?? "");
      setCurrentRole(p.currentRole ?? "");
      setLocation(p.location ?? "");
      setYearsExperience(p.yearsExperience !== null ? String(p.yearsExperience) : "");
      setSkillsText(p.skills.join(", "));
      setPreferredIndustry(p.preferredIndustries[0] ?? "");
      setExpectedSalaryMin(p.expectedSalaryMin !== null ? String(p.expectedSalaryMin) : "");
      setExpectedSalaryCurrency(p.expectedSalaryCurrency);
      setPhone(p.phone ?? "");
      setSummary(p.summary ?? "");

      setSavedJobs(savedRes.items);
      setAlerts(alertsRes.items);
      setApplications(appsRes.items);
      setConsents(consentsRes.consents);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not load candidate portal.",
      });
    } finally {
      setLoadingData(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setFeedback(null);
    setSavingProfile(true);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: Record<string, unknown> = {
        skills,
        preferredIndustries: preferredIndustry ? [preferredIndustry] : [],
        expectedSalaryCurrency,
      };
      if (headline.trim()) payload.headline = headline.trim();
      if (currentRole.trim()) payload.currentRole = currentRole.trim();
      if (location) payload.location = location;
      if (summary.trim()) payload.summary = summary.trim();
      if (phone.trim()) payload.phone = phone.trim();
      if (yearsExperience.trim()) {
        payload.yearsExperience = Number.parseInt(yearsExperience, 10);
      }
      if (expectedSalaryMin.trim()) {
        payload.expectedSalaryMin = Number.parseInt(expectedSalaryMin, 10);
      }

      const res = await apiRequest<{ profile: CandidateProfileDto }>("/api/v1/candidate/profile", {
        method: "PUT",
        token,
        body: payload,
      });
      setProfile(res.profile);
      setFeedback({ type: "success", text: "Candidate profile updated successfully." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not update profile.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleUploadCv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !token) return;
    setFeedback(null);
    if (file.size > CV_UPLOAD_MAX_BYTES) {
      setFeedback({ type: "error", text: "File exceeds 5 MB maximum upload limit." });
      return;
    }

    setUploadingCv(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest<{ cv: CvFileDto }>("/api/v1/candidate/cv", {
        method: "POST",
        token,
        body: formData,
      });
      rememberCv(res.cv);
      setFeedback({
        type: "success",
        text: `CV "${res.cv.originalFilename}" uploaded securely.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to upload CV.",
      });
    } finally {
      setUploadingCv(false);
    }
  }

  async function handleDownloadCv(cvId: string, filename?: string) {
    if (!token) return;
    setFeedback(null);
    try {
      const { blob, filename: resolvedName } = await downloadProtectedFile(
        `/api/v1/candidate/cv/${cvId}`,
        token,
        filename ?? "candidate-cv.pdf",
      );
      triggerBrowserDownload(blob, resolvedName);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not download CV.",
      });
    }
  }

  async function handleRemoveSavedJob(jobId: string) {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/candidate/saved-jobs/${jobId}`, {
        method: "DELETE",
        token,
      });
      setSavedJobs((prev) => prev.filter((item) => item.jobId !== jobId));
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not remove saved job.",
      });
    }
  }

  async function handleCreateAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setFeedback(null);
    setCreatingAlert(true);
    try {
      const payload: Record<string, unknown> = {
        name: alertName.trim(),
        frequency: alertFrequency,
      };
      if (alertKeywords.trim()) payload.keywords = alertKeywords.trim();
      if (alertIndustry) payload.industry = alertIndustry;
      if (alertLocation) payload.location = alertLocation;
      if (alertWorkMode) payload.workMode = alertWorkMode;
      if (alertEmploymentType) payload.employmentType = alertEmploymentType;
      if (alertMinSalary.trim()) {
        payload.minSalaryNgn = Number.parseInt(alertMinSalary, 10);
      }

      const res = await apiRequest<{ alert: JobAlertDto }>("/api/v1/candidate/alerts", {
        method: "POST",
        token,
        body: payload,
      });
      setAlerts((prev) => [res.alert, ...prev]);
      setAlertName("");
      setAlertKeywords("");
      setFeedback({ type: "success", text: `Job alert "${res.alert.name}" created.` });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not create job alert.",
      });
    } finally {
      setCreatingAlert(false);
    }
  }

  async function handleDeleteAlert(alertId: string) {
    if (!token) return;
    try {
      await apiRequest(`/api/v1/candidate/alerts/${alertId}`, {
        method: "DELETE",
        token,
      });
      setAlerts((prev) => prev.filter((item) => item.id !== alertId));
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not delete job alert.",
      });
    }
  }

  async function handleToggleConsent(
    field: "talentNetwork" | "jobAlerts" | "marketing",
    granted: boolean,
  ) {
    if (!token) return;
    setFeedback(null);
    try {
      const res = await apiRequest<{ consents: ConsentRecordDto[] }>("/api/v1/ndpa/consents", {
        method: "PUT",
        token,
        body: { [field]: granted },
      });
      setConsents(res.consents);
      setFeedback({
        type: "success",
        text: `Updated NDPA consent preference (${field}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to update consent.",
      });
    }
  }

  async function handleDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setFeedback(null);
    setDeleteError(null);
    if (!confirmErasure) {
      setDeleteError("You must tick the confirmation checkbox to erase your account.");
      return;
    }

    setDeletingAccount(true);
    try {
      const payload: Record<string, unknown> = {
        password: deletePassword,
        confirmErasure: true,
      };
      if (deleteReason.trim()) payload.reason = deleteReason.trim();

      const res = await apiRequest<AccountDeleteResponse>("/api/v1/account/delete", {
        method: "POST",
        token,
        body: payload,
        skipUnauthorizedHandler: true,
      });
      setDeletionReceipt(res);
      setDeleteOpen(false);
      clearLocalSession(true);
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : "Account erasure failed.");
    } finally {
      setDeletingAccount(false);
    }
  }

  if (deletionReceipt) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Alert variant="success" title="Account Deleted & Personal Data Erased">
          <p className="mt-1">
            Your {BRAND_CONFIG.productName} account has been permanently deleted in accordance with
            NDPA 2023.
          </p>
          <ul className="mt-3 space-y-1 text-xs">
            <li>
              <strong>Deletion Receipt ID:</strong>{" "}
              <span className="font-mono">{deletionReceipt.deletionReceiptId}</span>
            </li>
            <li>
              <strong>Erased At:</strong> {formatDate(deletionReceipt.erasedAt)}
            </li>
            <li>
              <strong>Anonymized Statutory Invoices:</strong>{" "}
              {deletionReceipt.anonymizedInvoicesCount}
            </li>
          </ul>
          <Link href="/" className="mt-4 inline-block font-semibold text-navy underline">
            Return to Home →
          </Link>
        </Alert>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-sm text-slate">
        Loading Candidate Portal...
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Candidate Portal Sign-In Required</CardTitle>
            <CardDescription>
              Log in with your Candidate account to manage CVs, saved jobs, alerts, applications,
              and NDPA privacy controls.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/login">
              <Button variant="primary">Log In</Button>
            </Link>
            <Link href="/register">
              <Button variant="accent">Create Candidate Account</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (user.role !== "CANDIDATE") {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Alert variant="info" title="Candidate Role Required">
          You are currently signed in as <strong>{user.role}</strong>.{" "}
          <Link href="/employer" className="font-semibold underline">
            Go to Employer Portal →
          </Link>
        </Alert>
      </div>
    );
  }

  const appliedCvIds = Array.from(
    new Set(
      applications
        .map((app) => app.cvFileId)
        .filter((id): id is string => Boolean(id))
        .filter((id) => !cachedCvs.some((cv) => cv.id === id)),
    ),
  );

  const consentMap = new Map(consents.map((c) => [c.consentType, c]));

  const tabs: Array<{ id: CandidateTab; label: string }> = [
    { id: "profile", label: "Profile" },
    { id: "cv", label: `CV Manager (${cachedCvs.length})` },
    { id: "saved", label: `Saved Jobs (${savedJobs.length})` },
    { id: "alerts", label: `Job Alerts (${alerts.length})` },
    { id: "applications", label: `Applications (${applications.length})` },
    { id: "privacy", label: "NDPA Privacy & Deletion" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Badge variant="navy">Candidate Portal</Badge>
          <h1 className="mt-2 text-2xl font-bold text-navy sm:text-3xl">
            Welcome, {user.fullName}
          </h1>
          <p className="text-sm text-slate">
            {profile?.headline || "Complete your profile and upload a CV to apply across Nigeria."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/jobs">
            <Button variant="accent" size="sm">
              Browse Jobs
            </Button>
          </Link>
          <Link href="/careers">
            <Button variant="outline" size="sm">
              Career Services
            </Button>
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-md px-3.5 py-2 text-sm font-medium transition-colors",
              tab === t.id
                ? "bg-navy text-white"
                : "bg-surface-muted text-ink hover:bg-navy-tint hover:text-navy",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {feedback ? (
        <Alert
          variant={feedback.type === "success" ? "success" : "error"}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.text}
        </Alert>
      ) : null}

      {loadingData ? <p className="text-sm text-slate">Syncing candidate data...</p> : null}

      {tab === "profile" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-navy" />
              Candidate Profile
            </CardTitle>
            <CardDescription>
              Keep your skills, location, and salary expectations current for Nigerian and remote
              roles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Professional Headline"
                  placeholder="e.g. Full-Stack FinTech Engineer (Lagos)"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                />
                <Input
                  label="Current Role"
                  placeholder="e.g. Senior Backend Engineer"
                  value={currentRole}
                  onChange={(e) => setCurrentRole(e.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Select
                  label="Location"
                  placeholder="Select State or Remote"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  options={LOCATION_NAMES.map((name) => ({ value: name, label: name }))}
                />
                <Select
                  label="Preferred Industry"
                  placeholder="Select Industry"
                  value={preferredIndustry}
                  onChange={(e) => setPreferredIndustry(e.target.value)}
                  options={INDUSTRIES.map((ind) => ({ value: ind, label: ind }))}
                />
                <Input
                  label="Years of Experience"
                  type="number"
                  min={0}
                  max={60}
                  value={yearsExperience}
                  onChange={(e) => setYearsExperience(e.target.value)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Input
                  label="Skills (comma-separated)"
                  placeholder="TypeScript, Node.js, PostgreSQL, FinTech"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                />
                <Input
                  label="Expected Min Salary"
                  type="number"
                  min={0}
                  value={expectedSalaryMin}
                  onChange={(e) => setExpectedSalaryMin(e.target.value)}
                />
                <Select
                  label="Salary Currency"
                  value={expectedSalaryCurrency}
                  onChange={(e) => setExpectedSalaryCurrency(e.target.value as Currency)}
                  options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                />
              </div>

              <Input
                label="Phone Number"
                placeholder="+2348091234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />

              <div>
                <label
                  htmlFor="candidate-summary"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Career Summary
                </label>
                <textarea
                  id="candidate-summary"
                  rows={4}
                  maxLength={3000}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>

              <Button type="submit" variant="primary" isLoading={savingProfile}>
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {tab === "cv" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-crimson" />
                Upload PDF or DOCX CV
              </CardTitle>
              <CardDescription>
                Server validates real file magic bytes, MIME type, and 5 MB maximum size.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-surface-muted p-8 text-center hover:border-navy">
                <FileText className="mb-2 h-8 w-8 text-navy" />
                <span className="text-sm font-semibold text-navy">
                  {uploadingCv ? "Uploading and verifying CV..." : "Choose PDF or DOCX file"}
                </span>
                <span className="mt-1 text-xs text-slate">Maximum size: 5 MB</span>
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  disabled={uploadingCv}
                  onChange={(e) => void handleUploadCv(e)}
                  className="sr-only"
                />
              </label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your Uploaded CVs</CardTitle>
              <CardDescription>
                Download securely using authenticated headers or reuse in job applications.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {cachedCvs.length === 0 && appliedCvIds.length === 0 ? (
                <p className="text-sm text-slate">
                  No CVs uploaded in this browser yet. Upload a PDF or DOCX CV to get started.
                </p>
              ) : null}

              {cachedCvs.map((cv) => (
                <div
                  key={cv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-navy">{cv.originalFilename}</p>
                    <p className="text-xs text-slate">
                      {Math.max(1, Math.round(cv.sizeBytes / 1024))} KB · Uploaded{" "}
                      {formatDate(cv.uploadedAt)}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownloadCv(cv.id, cv.originalFilename)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </Button>
                </div>
              ))}

              {appliedCvIds.map((cvId) => (
                <div
                  key={cvId}
                  className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-navy">Application CV</p>
                    <p className="font-mono text-xs text-slate">{cvId}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDownloadCv(cvId)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "saved" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bookmark className="h-5 w-5 text-navy" />
              Saved Jobs
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {savedJobs.length === 0 ? (
              <p className="text-sm text-slate">
                You have no saved jobs yet.{" "}
                <Link href="/jobs" className="font-semibold text-crimson underline">
                  Browse open jobs →
                </Link>
              </p>
            ) : (
              savedJobs.map((saved) => (
                <div
                  key={saved.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-4"
                >
                  <div>
                    <Link
                      href={`/jobs/${saved.job.id}`}
                      className="text-base font-semibold text-navy hover:underline"
                    >
                      {saved.job.title}
                    </Link>
                    <p className="text-xs text-slate">
                      {saved.job.employerName} · {saved.job.location} ·{" "}
                      {formatSalaryRange(
                        saved.job.salaryMin,
                        saved.job.salaryMax,
                        saved.job.salaryCurrency,
                        saved.job.salaryPeriod,
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/jobs/${saved.job.id}`}>
                      <Button variant="primary" size="sm">
                        Apply
                      </Button>
                    </Link>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRemoveSavedJob(saved.jobId)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "alerts" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-crimson" />
                Create Job Alert
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleCreateAlert(e)} className="space-y-3">
                <Input
                  label="Alert Name"
                  required
                  minLength={2}
                  placeholder="e.g. Lagos FinTech Roles"
                  value={alertName}
                  onChange={(e) => setAlertName(e.target.value)}
                />
                <Input
                  label="Keywords (optional)"
                  placeholder="e.g. TypeScript, Product, HSE"
                  value={alertKeywords}
                  onChange={(e) => setAlertKeywords(e.target.value)}
                />
                <Select
                  label="Industry (optional)"
                  placeholder="Any Industry"
                  value={alertIndustry}
                  onChange={(e) => setAlertIndustry(e.target.value)}
                  options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                />
                <Select
                  label="Location (optional)"
                  placeholder="Any Location"
                  value={alertLocation}
                  onChange={(e) => setAlertLocation(e.target.value)}
                  options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Work Mode"
                    placeholder="Any"
                    value={alertWorkMode}
                    onChange={(e) => setAlertWorkMode(e.target.value)}
                    options={WORK_MODES.map((w) => ({ value: w, label: formatEnumLabel(w) }))}
                  />
                  <Select
                    label="Employment Type"
                    placeholder="Any"
                    value={alertEmploymentType}
                    onChange={(e) => setAlertEmploymentType(e.target.value)}
                    options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: formatEnumLabel(t) }))}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Min Salary (NGN)"
                    type="number"
                    min={0}
                    value={alertMinSalary}
                    onChange={(e) => setAlertMinSalary(e.target.value)}
                  />
                  <Select
                    label="Frequency"
                    value={alertFrequency}
                    onChange={(e) => setAlertFrequency(e.target.value as AlertFrequency)}
                    options={[
                      { value: "INSTANT", label: "Instant" },
                      { value: "DAILY", label: "Daily Digest" },
                      { value: "WEEKLY", label: "Weekly Digest" },
                    ]}
                  />
                </div>
                <Button type="submit" variant="primary" isLoading={creatingAlert}>
                  Save Job Alert
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Job Alerts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {alerts.length === 0 ? (
                <p className="text-sm text-slate">No active job alerts configured yet.</p>
              ) : (
                alerts.map((alertItem) => (
                  <div
                    key={alertItem.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
                  >
                    <div className="space-y-1">
                      <p className="font-semibold text-navy">{alertItem.name}</p>
                      <p className="text-xs text-slate">
                        {[
                          alertItem.keywords,
                          alertItem.location,
                          alertItem.industry,
                          formatEnumLabel(alertItem.frequency),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDeleteAlert(alertItem.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "applications" ? (
        <Card>
          <CardHeader>
            <CardTitle>Application Tracker</CardTitle>
            <CardDescription>
              Real-time status updates from employers across submitted applications.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {applications.length === 0 ? (
              <p className="text-sm text-slate">
                You have not applied to any roles yet.{" "}
                <Link href="/jobs" className="font-semibold text-crimson underline">
                  Find jobs →
                </Link>
              </p>
            ) : (
              applications.map((app) => (
                <div
                  key={app.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-border p-4"
                >
                  <div className="space-y-1">
                    <Link
                      href={`/jobs/${app.jobId}`}
                      className="text-base font-semibold text-navy hover:underline"
                    >
                      {app.jobTitle}
                    </Link>
                    <p className="text-xs text-slate">
                      {app.employerName} · {app.location} · {formatEnumLabel(app.workMode)} ·
                      Applied {formatDate(app.appliedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={app.status} />
                    {app.cvFileId ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDownloadCv(app.cvFileId!)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        CV
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "privacy" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>NDPA 2023 Consent Controls</CardTitle>
              <CardDescription>
                Manage your unbundled consents anytime. Withdrawal takes effect immediately.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-md border border-border bg-surface-muted p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-navy">NDPA Privacy Notice</span>
                  <Badge variant="navy">Required · Active</Badge>
                </div>
                <p className="mt-1 text-xs text-slate">
                  Core privacy notice consent is required for an active account. To withdraw all
                  processing, use self-service account erasure.
                </p>
              </div>

              {(
                [
                  {
                    type: "TALENT_NETWORK" as const,
                    field: "talentNetwork" as const,
                    title: "Talent Network Visibility",
                    desc: "Allow verified employers to discover your opt-in talent profile.",
                  },
                  {
                    type: "JOB_ALERTS" as const,
                    field: "jobAlerts" as const,
                    title: "Job Alert Emails",
                    desc: "Receive automated job alerts matching your saved criteria.",
                  },
                  {
                    type: "MARKETING" as const,
                    field: "marketing" as const,
                    title: "Career & Training Updates",
                    desc: "Receive optional updates on workshops, Academy cohorts, and events.",
                  },
                ] as const
              ).map((item) => {
                const record = consentMap.get(item.type);
                const granted = record?.granted ?? false;
                return (
                  <div
                    key={item.type}
                    className="flex items-center justify-between gap-4 rounded-md border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-navy">{item.title}</p>
                      <p className="text-xs text-slate">{item.desc}</p>
                    </div>
                    <Button
                      variant={granted ? "primary" : "outline"}
                      size="sm"
                      onClick={() => void handleToggleConsent(item.field, !granted)}
                    >
                      {granted ? "Granted (Withdraw)" : "Opt In"}
                    </Button>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="border-crimson">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-crimson">
                <ShieldAlert className="h-5 w-5" />
                Self-Service Account Deletion & PII Erasure
              </CardTitle>
              <CardDescription>
                Permanently delete your account, CVs, job alerts, and personal profile data under
                NDPA 2023. Statutory invoice references are anonymized.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-ink">
              <p>
                This action is irreversible. Active sessions are revoked immediately and you will
                receive a deletion receipt ID.
              </p>
              <Button
                variant="danger"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
              >
                <Trash2 className="h-4 w-4" />
                Delete Account & Erase Personal Data
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Modal
        open={deleteOpen}
        onClose={() => {
          setDeleteError(null);
          setDeleteOpen(false);
        }}
        title="Confirm Permanent Account Deletion"
        description="Enter your password and confirm permanent NDPA erasure."
      >
        <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-4">
          {deleteError ? (
            <Alert variant="error" onDismiss={() => setDeleteError(null)}>
              {deleteError}
            </Alert>
          ) : null}
          <Input
            label="Current Password"
            type="password"
            required
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
          />
          <Input
            label="Reason (optional)"
            placeholder="e.g. Found a role / no longer job hunting"
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
          />
          <label className="flex items-start gap-2.5 rounded-md border border-crimson bg-crimson-tint p-3 text-xs text-ink">
            <input
              type="checkbox"
              checked={confirmErasure}
              onChange={(e) => setConfirmErasure(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-crimson"
            />
            <span>
              I confirm permanent erasure of my account, uploaded CVs, saved jobs, alerts, and
              personal data.
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" isLoading={deletingAccount}>
              Confirm Erasure
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
