"use client";

import {
  BRAND_CONFIG,
  COMPANY_SIZES,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  EXPERIENCE_LEVEL_LABELS,
  INDUSTRIES,
  LOCATION_NAMES,
  SALARY_PERIODS,
  WORK_MODES,
  type CompanySize,
  type Currency,
  type EmploymentType,
  type ExperienceLevel,
  type SalaryPeriod,
  type WorkMode,
} from "@xjobs/config";
import type {
  EmployerApplicationDto,
  EmployerBillingResponse,
  EmployerJobDto,
  EmployerProfileDto,
  EnquiryBookingDto,
  OnboardToHrisResponse,
  PaymentCheckoutResponse,
  PaymentProvider,
  PaymentVerifyResponse,
} from "@xjobs/contracts";
import {
  Briefcase,
  Building2,
  CreditCard,
  Download,
  ExternalLink,
  Layers,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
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
import { formatCurrencyMinor, formatDate, formatEnumLabel, toSafeHttpUrl } from "@/lib/format";

export type EmployerTab =
  | "profile"
  | "verification"
  | "jobs"
  | "applicants"
  | "bulk"
  | "billing";

export function EmployerPortal({ initialTab = "profile" }: { initialTab?: EmployerTab }) {
  const { user, token, isLoading, cachedBulkBookings, rememberBulkBooking } = useAuth();
  const [tab, setTab] = useState<EmployerTab>(initialTab);
  const [profile, setProfile] = useState<EmployerProfileDto | null>(null);
  const [jobs, setJobs] = useState<EmployerJobDto[]>([]);
  const [billing, setBilling] = useState<EmployerBillingResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [loadingData, setLoadingData] = useState(false);

  // Company profile form
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState<string>(INDUSTRIES[0]);
  const [companySize, setCompanySize] = useState<CompanySize>("SME_11_50");
  const [website, setWebsite] = useState("");
  const [location, setLocation] = useState<string>("Lagos");
  const [description, setDescription] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // KYB form
  const [cacNumber, setCacNumber] = useState("");
  const [tinNumber, setTinNumber] = useState("");
  const [registrationDocRef, setRegistrationDocRef] = useState("");
  const [contactPersonName, setContactPersonName] = useState("");
  const [kybPhone, setKybPhone] = useState("");
  const [kybNotes, setKybNotes] = useState("");
  const [submittingKyb, setSubmittingKyb] = useState(false);

  // New Job form
  const [jobTitle, setJobTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [jobRequirements, setJobRequirements] = useState("");
  const [jobIndustry, setJobIndustry] = useState<string>(INDUSTRIES[0]);
  const [jobLocation, setJobLocation] = useState<string>("Lagos");
  const [jobSalaryMin, setJobSalaryMin] = useState("");
  const [jobSalaryMax, setJobSalaryMax] = useState("");
  const [jobCurrency, setJobCurrency] = useState<Currency>("NGN");
  const [jobPeriod, setJobPeriod] = useState<SalaryPeriod>("MONTHLY");
  const [jobExp, setJobExp] = useState<ExperienceLevel>("MID");
  const [jobType, setJobType] = useState<EmploymentType>("FULL_TIME");
  const [jobWorkMode, setJobWorkMode] = useState<WorkMode>("HYBRID");
  const [jobDeadline, setJobDeadline] = useState("");
  const [postingJob, setPostingJob] = useState(false);

  // Edit Job modal state
  const [editingJob, setEditingJob] = useState<EmployerJobDto | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editRequirements, setEditRequirements] = useState("");
  const [editIndustry, setEditIndustry] = useState<string>(INDUSTRIES[0]);
  const [editLocation, setEditLocation] = useState<string>("Lagos");
  const [editSalaryMin, setEditSalaryMin] = useState("");
  const [editSalaryMax, setEditSalaryMax] = useState("");
  const [editCurrency, setEditCurrency] = useState<Currency>("NGN");
  const [editPeriod, setEditPeriod] = useState<SalaryPeriod>("MONTHLY");
  const [editExp, setEditExp] = useState<ExperienceLevel>("MID");
  const [editType, setEditType] = useState<EmploymentType>("FULL_TIME");
  const [editWorkMode, setEditWorkMode] = useState<WorkMode>("HYBRID");
  const [editDeadline, setEditDeadline] = useState("");
  const [editStatus, setEditStatus] = useState<"" | "DRAFT" | "PENDING_APPROVAL" | "CLOSED">("");
  const [savingEditJob, setSavingEditJob] = useState(false);
  const [editJobError, setEditJobError] = useState<string | null>(null);

  // Applicant Inbox
  const [selectedJobId, setSelectedJobId] = useState("");
  const [applicants, setApplicants] = useState<EmployerApplicationDto[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [notesByApp, setNotesByApp] = useState<Record<string, string>>({});

  // Bulk recruitment
  const [bulkMode, setBulkMode] = useState<"BULK" | "PROJECT">("BULK");
  const [rolesCount, setRolesCount] = useState("10");
  const [bulkIndustry, setBulkIndustry] = useState<string>(INDUSTRIES[0]);
  const [bulkLocation, setBulkLocation] = useState<string>("Lagos");
  const [timeline, setTimeline] = useState("4 weeks");
  const [budgetRange, setBudgetRange] = useState("");
  const [bulkBrief, setBulkBrief] = useState("");
  const [submittingBulk, setSubmittingBulk] = useState(false);
  const [bulkBookingId, setBulkBookingId] = useState("");

  // Payments / Billing
  const [provider, setProvider] = useState<PaymentProvider>("sandbox");
  const [checkoutRes, setCheckoutRes] = useState<PaymentCheckoutResponse | null>(null);
  const [verifyRef, setVerifyRef] = useState("");
  const [verifyRes, setVerifyRes] = useState<PaymentVerifyResponse | null>(null);
  const [processingPay, setProcessingPay] = useState(false);

  const loadEmployerData = useCallback(async () => {
    if (!token || user?.role !== "EMPLOYER") return;
    setLoadingData(true);
    try {
      const [profRes, jobsRes, billingRes] = await Promise.all([
        apiRequest<{ profile: EmployerProfileDto }>("/api/v1/employer/profile", { token }),
        apiRequest<{ items: EmployerJobDto[] }>("/api/v1/employer/jobs", { token }),
        apiRequest<EmployerBillingResponse>("/api/v1/employer/billing", { token }),
      ]);
      const p = profRes.profile;
      setProfile(p);
      setCompanyName(p.companyName);
      setIndustry(p.industry);
      setCompanySize(p.companySize);
      setWebsite(p.website ?? "");
      setLocation(p.location);
      setDescription(p.description ?? "");
      setContactPhone(p.contactPhone ?? "");
      setCacNumber(p.cacNumber ?? "");
      setTinNumber(p.tinNumber ?? "");
      setContactPersonName(p.contactPersonName ?? user.fullName);
      setKybPhone(p.contactPhone ?? "");

      setJobs(jobsRes.items);
      setSelectedJobId((prev) => {
        if (prev && jobsRes.items.some((j) => j.id === prev)) return prev;
        return jobsRes.items[0]?.id ?? "";
      });
      setBilling(billingRes);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not load employer workspace.",
      });
    } finally {
      setLoadingData(false);
    }
  }, [token, user?.fullName, user?.role]);

  useEffect(() => {
    void loadEmployerData();
  }, [loadEmployerData]);

  const loadApplicantsForJob = useCallback(
    async (jobId: string) => {
      if (!token || !jobId) return;
      setLoadingApplicants(true);
      try {
        const res = await apiRequest<{ items: EmployerApplicationDto[] }>(
          `/api/v1/employer/jobs/${jobId}/applications`,
          { token },
        );
        setApplicants(res.items);
      } catch (err) {
        setFeedback({
          type: "error",
          text: err instanceof ApiClientError ? err.message : "Could not load applicants.",
        });
      } finally {
        setLoadingApplicants(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (tab === "applicants" && selectedJobId) {
      void loadApplicantsForJob(selectedJobId);
    }
  }, [loadApplicantsForJob, selectedJobId, tab]);

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setSavingProfile(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        companyName: companyName.trim(),
        industry,
        companySize,
        website: website.trim(),
        location,
      };
      if (description.trim()) payload.description = description.trim();
      if (contactEmail.trim()) payload.contactEmail = contactEmail.trim();
      if (contactPhone.trim()) payload.contactPhone = contactPhone.trim();

      const res = await apiRequest<{ profile: EmployerProfileDto }>("/api/v1/employer/profile", {
        method: "PUT",
        token,
        body: payload,
      });
      setProfile(res.profile);
      setFeedback({ type: "success", text: "Company profile updated." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to update company profile.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSubmitKyb(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setSubmittingKyb(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        cacNumber: cacNumber.trim(),
        contactPersonName: contactPersonName.trim(),
        contactPhone: kybPhone.trim(),
      };
      if (tinNumber.trim()) payload.tinNumber = tinNumber.trim();
      if (registrationDocRef.trim()) payload.registrationDocRef = registrationDocRef.trim();
      if (kybNotes.trim()) payload.notes = kybNotes.trim();

      const res = await apiRequest<{ employer: EmployerProfileDto }>(
        "/api/v1/employer/verification",
        {
          method: "POST",
          token,
          body: payload,
        },
      );
      setProfile(res.employer);
      setFeedback({
        type: "success",
        text: "KYB verification submitted! An admin will review your CAC credentials.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "KYB submission failed.",
      });
    } finally {
      setSubmittingKyb(false);
    }
  }

  async function handlePostJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setPostingJob(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        title: jobTitle.trim(),
        description: jobDescription.trim(),
        requirements: jobRequirements.trim(),
        industry: jobIndustry,
        location: jobLocation,
        salaryCurrency: jobCurrency,
        salaryPeriod: jobPeriod,
        experienceLevel: jobExp,
        employmentType: jobType,
        workMode: jobWorkMode,
      };
      if (jobSalaryMin.trim()) payload.salaryMin = Number.parseInt(jobSalaryMin, 10);
      if (jobSalaryMax.trim()) payload.salaryMax = Number.parseInt(jobSalaryMax, 10);
      if (jobDeadline.trim()) payload.applicationDeadline = jobDeadline.trim();

      const res = await apiRequest<{ job: EmployerJobDto }>("/api/v1/employer/jobs", {
        method: "POST",
        token,
        body: payload,
      });
      setJobs((prev) => [res.job, ...prev]);
      setJobTitle("");
      setJobDescription("");
      setJobRequirements("");
      setJobDeadline("");
      setFeedback({
        type: "success",
        text: `Job "${res.job.title}" submitted (${res.job.status}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiClientError && err.error === "EMPLOYER_NOT_VERIFIED"
            ? "Your company must complete CAC KYB Verification before posting jobs."
            : err instanceof ApiClientError
              ? err.message
              : "Could not publish job.",
      });
    } finally {
      setPostingJob(false);
    }
  }

  function openEditJobModal(job: EmployerJobDto) {
    setEditTitle(job.title);
    setEditDescription(job.description);
    setEditRequirements(job.requirements);
    setEditIndustry(job.industry);
    setEditLocation(job.location);
    setEditSalaryMin(job.salaryMin !== null ? String(job.salaryMin) : "");
    setEditSalaryMax(job.salaryMax !== null ? String(job.salaryMax) : "");
    setEditCurrency(job.salaryCurrency);
    setEditPeriod(job.salaryPeriod);
    setEditExp(job.experienceLevel);
    setEditType(job.employmentType);
    setEditWorkMode(job.workMode);
    setEditDeadline(job.applicationDeadline ? job.applicationDeadline.slice(0, 10) : "");
    setEditStatus(
      job.status === "DRAFT" || job.status === "PENDING_APPROVAL" || job.status === "CLOSED"
        ? job.status
        : "",
    );
    setEditJobError(null);
    setEditingJob(job);
  }

  async function handleUpdateJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !editingJob) return;
    setSavingEditJob(true);
    setEditJobError(null);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        title: editTitle.trim(),
        description: editDescription.trim(),
        requirements: editRequirements.trim(),
        industry: editIndustry,
        location: editLocation,
        salaryCurrency: editCurrency,
        salaryPeriod: editPeriod,
        experienceLevel: editExp,
        employmentType: editType,
        workMode: editWorkMode,
        applicationDeadline: editDeadline.trim(),
      };
      payload.salaryMin = editSalaryMin.trim() ? Number.parseInt(editSalaryMin, 10) : null;
      payload.salaryMax = editSalaryMax.trim() ? Number.parseInt(editSalaryMax, 10) : null;
      if (editStatus) payload.status = editStatus;

      const res = await apiRequest<{ job: EmployerJobDto }>(
        `/api/v1/employer/jobs/${editingJob.id}`,
        {
          method: "PATCH",
          token,
          body: payload,
        },
      );
      setJobs((prev) => prev.map((j) => (j.id === editingJob.id ? res.job : j)));
      setEditingJob(null);
      setFeedback({
        type: "success",
        text: `Job "${res.job.title}" updated (${res.job.status}).`,
      });
    } catch (err) {
      setEditJobError(err instanceof ApiClientError ? err.message : "Could not update job.");
    } finally {
      setSavingEditJob(false);
    }
  }

  async function handleCloseJob(jobId: string) {
    if (!token) return;
    try {
      const res = await apiRequest<{ job: EmployerJobDto }>(`/api/v1/employer/jobs/${jobId}`, {
        method: "PATCH",
        token,
        body: { status: "CLOSED" },
      });
      setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not close job.",
      });
    }
  }

  async function handleUpdateApplicationStatus(
    appId: string,
    status: "SUBMITTED" | "SHORTLISTED" | "INTERVIEW" | "OFFERED" | "REJECTED",
  ) {
    if (!token) return;
    setFeedback(null);
    try {
      const employerNotes = notesByApp[appId]?.trim();
      const res = await apiRequest<{ application: EmployerApplicationDto }>(
        `/api/v1/employer/applications/${appId}`,
        {
          method: "PATCH",
          token,
          body: {
            status,
            ...(employerNotes ? { employerNotes } : {}),
          },
        },
      );
      setApplicants((prev) => prev.map((a) => (a.id === appId ? res.application : a)));
      setFeedback({
        type: "success",
        text: `Applicant status updated to ${status}. Notification email dispatched.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not update applicant status.",
      });
    }
  }

  async function handleDownloadApplicantCv(cvId: string) {
    if (!token) return;
    try {
      const { blob, filename } = await downloadProtectedFile(
        `/api/v1/candidate/cv/${cvId}`,
        token,
        "applicant-cv.pdf",
      );
      triggerBrowserDownload(blob, filename);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not download applicant CV.",
      });
    }
  }

  async function handleOnboardToHris(appId: string) {
    if (!token) return;
    try {
      const res = await apiRequest<{ onboarding: OnboardToHrisResponse }>(
        `/api/v1/employer/applications/${appId}/onboard-hris`,
        {
          method: "POST",
          token,
          body: { currency: "NGN" },
        },
      );
      setApplicants((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status: "OFFERED" } : a)),
      );
      setFeedback({
        type: "success",
        text: `${res.onboarding.employeeName} pushed to Frappe HR (${res.onboarding.status}: ${res.onboarding.frappeReference}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not onboard applicant to Frappe HR.",
      });
    }
  }

  async function handleBulkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setSubmittingBulk(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        mode: bulkMode,
        rolesCount: Number.parseInt(rolesCount, 10),
        targetIndustries: [bulkIndustry],
        locations: [bulkLocation],
        timeline: timeline.trim(),
        brief: bulkBrief.trim(),
      };
      if (budgetRange.trim()) payload.budgetRange = budgetRange.trim();

      const res = await apiRequest<{ request: EnquiryBookingDto }>(
        "/api/v1/employer/bulk-recruitment",
        {
          method: "POST",
          token,
          body: payload,
        },
      );
      rememberBulkBooking(res.request);
      setBulkBookingId(res.request.id);
      setBulkBrief("");
      setFeedback({
        type: "success",
        text: `Bulk recruitment request logged (ID: ${res.request.id}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Bulk request failed.",
      });
    } finally {
      setSubmittingBulk(false);
    }
  }

  async function handleSubscriptionCheckout(tier: "SME_GROWTH" | "ENTERPRISE_PRO") {
    if (!token || !profile) return;
    setProcessingPay(true);
    setFeedback(null);
    try {
      const res = await apiRequest<PaymentCheckoutResponse>("/api/v1/payments/checkout", {
        method: "POST",
        token,
        body: {
          entityType: "EMPLOYER_SUBSCRIPTION",
          entityId: profile.id,
          provider,
          currency: "NGN",
          subscriptionTier: tier,
        },
      });
      setCheckoutRes(res);
      setVerifyRef(res.reference);
      setFeedback({
        type: "success",
        text: `Subscription checkout initialized for ${tier} (Ref: ${res.reference}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Subscription checkout failed.",
      });
    } finally {
      setProcessingPay(false);
    }
  }

  async function handleBulkCheckout(bookingId: string) {
    if (!token || !bookingId.trim()) return;
    setProcessingPay(true);
    setFeedback(null);
    try {
      const res = await apiRequest<PaymentCheckoutResponse>("/api/v1/payments/checkout", {
        method: "POST",
        token,
        body: {
          entityType: "BULK_RECRUITMENT",
          entityId: bookingId.trim(),
          provider,
          currency: "NGN",
        },
      });
      setCheckoutRes(res);
      setVerifyRef(res.reference);
      setFeedback({
        type: "success",
        text: `Bulk recruitment checkout initialized (Ref: ${res.reference}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Bulk checkout failed.",
      });
    } finally {
      setProcessingPay(false);
    }
  }

  async function handleVerifyPayment() {
    if (!token || !verifyRef.trim()) return;
    setProcessingPay(true);
    setFeedback(null);
    try {
      const res = await apiRequest<PaymentVerifyResponse>(
        `/api/v1/payments/verify/${encodeURIComponent(verifyRef.trim())}`,
        { token },
      );
      setVerifyRes(res);
      await loadEmployerData();
      setFeedback({
        type: res.status === "PAID" ? "success" : "error",
        text: `Payment ${res.reference}: ${res.status}.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Verification failed.",
      });
    } finally {
      setProcessingPay(false);
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-sm text-slate">
        Loading Employer Portal...
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Employer Portal Sign-In Required</CardTitle>
            <CardDescription>
              Log in or register an Employer account to complete CAC KYB verification, post jobs,
              and shortlist Nigerian talent.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/login">
              <Button variant="primary">Employer Log In</Button>
            </Link>
            <Link href="/register">
              <Button variant="accent">Register Employer</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (user.role !== "EMPLOYER") {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Alert variant="info" title="Employer Role Required">
          You are signed in as <strong>{user.role}</strong>.{" "}
          <Link href="/candidate" className="font-semibold underline">
            Go to Candidate Portal →
          </Link>
        </Alert>
      </div>
    );
  }

  const tabs: Array<{ id: EmployerTab; label: string }> = [
    { id: "profile", label: "Company Profile" },
    { id: "verification", label: "KYB Verification" },
    { id: "jobs", label: `Jobs (${jobs.length})` },
    { id: "applicants", label: "Applicant Inbox" },
    { id: "bulk", label: "Bulk Recruitment" },
    { id: "billing", label: "Billing & Plan" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="navy">Employer Portal</Badge>
            {profile ? <StatusPill status={profile.verificationStatus} /> : null}
            {profile ? (
              <Badge variant="outline">{formatEnumLabel(profile.subscriptionTier)}</Badge>
            ) : null}
          </div>
          <h1 className="mt-2 text-2xl font-bold text-navy sm:text-3xl">
            {profile?.companyName ?? user.fullName}
          </h1>
          <p className="text-sm text-slate">
            Find the right people and build stronger teams across Job Advertising, Employer Profiles,
            Applicant Management, Talent Sourcing, Selection Support, Executive Search, Bulk
            Recruitment, and Employer Branding on {BRAND_CONFIG.productName}.
          </p>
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

      {loadingData ? <p className="text-sm text-slate">Syncing employer workspace...</p> : null}

      {tab === "profile" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-navy" />
              Company Profile
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Company Name"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
                <Select
                  label="Primary Industry"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Select
                  label="Company Size"
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value as CompanySize)}
                  options={COMPANY_SIZES.map((s) => ({ value: s, label: formatEnumLabel(s) }))}
                />
                <Select
                  label="Headquarters / State"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
                />
                <Input
                  label="Website (optional)"
                  type="url"
                  placeholder="https://company.ng"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Contact Email (optional)"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
                <Input
                  label="Contact Phone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="employer-description"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Company Overview
                </label>
                <textarea
                  id="employer-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>
              <Button type="submit" variant="primary" isLoading={savingProfile}>
                Save Company Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {tab === "verification" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-crimson" />
              Employer KYB Verification (CAC / TIN)
            </CardTitle>
            <CardDescription>
              Verification protects Nigerian job seekers. Verified employers can submit vacancies
              for publication.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {profile ? (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface-muted p-3 text-sm">
                <span>Current Status:</span>
                <StatusPill status={profile.verificationStatus} />
                {profile.verificationNotes ? (
                  <span className="text-xs text-slate">Note: {profile.verificationNotes}</span>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSubmitKyb(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="CAC Registration Number"
                  required
                  minLength={4}
                  placeholder="RC-1234567"
                  value={cacNumber}
                  onChange={(e) => setCacNumber(e.target.value)}
                />
                <Input
                  label="TIN Number (optional)"
                  placeholder="12345678-0001"
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Authorized Contact Person"
                  required
                  value={contactPersonName}
                  onChange={(e) => setContactPersonName(e.target.value)}
                />
                <Input
                  label="Contact Phone"
                  required
                  placeholder="+2348091234567"
                  value={kybPhone}
                  onChange={(e) => setKybPhone(e.target.value)}
                />
              </div>
              <Input
                label="CAC Certificate / Document Reference (optional)"
                placeholder="CAC-CERT-2026-001"
                value={registrationDocRef}
                onChange={(e) => setRegistrationDocRef(e.target.value)}
              />
              <Input
                label="Additional Verification Notes (optional)"
                value={kybNotes}
                onChange={(e) => setKybNotes(e.target.value)}
              />
              <Button type="submit" variant="accent" isLoading={submittingKyb}>
                Submit KYB Verification
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {tab === "jobs" ? (
        <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-navy" />
                Post a New Vacancy
              </CardTitle>
              <CardDescription>
                Requires VERIFIED employer status; posted jobs enter moderation before going live.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {profile && profile.verificationStatus !== "VERIFIED" ? (
                <Alert variant="warning" title="Verification Required" className="mb-4">
                  Your verification status is <strong>{profile.verificationStatus}</strong>.{" "}
                  <button
                    type="button"
                    onClick={() => setTab("verification")}
                    className="font-semibold underline"
                  >
                    Submit CAC KYB details →
                  </button>
                </Alert>
              ) : null}

              <form onSubmit={(e) => void handlePostJob(e)} className="space-y-3">
                <Input
                  label="Job Title"
                  required
                  minLength={3}
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Industry"
                    value={jobIndustry}
                    onChange={(e) => setJobIndustry(e.target.value)}
                    options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                  />
                  <Select
                    label="Location"
                    value={jobLocation}
                    onChange={(e) => setJobLocation(e.target.value)}
                    options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Select
                    label="Experience"
                    value={jobExp}
                    onChange={(e) => setJobExp(e.target.value as ExperienceLevel)}
                    options={EXPERIENCE_LEVELS.map((lvl) => ({
                      value: lvl,
                      label: EXPERIENCE_LEVEL_LABELS[lvl],
                    }))}
                  />
                  <Select
                    label="Employment Type"
                    value={jobType}
                    onChange={(e) => setJobType(e.target.value as EmploymentType)}
                    options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: formatEnumLabel(t) }))}
                  />
                  <Select
                    label="Work Mode"
                    value={jobWorkMode}
                    onChange={(e) => setJobWorkMode(e.target.value as WorkMode)}
                    options={WORK_MODES.map((w) => ({ value: w, label: formatEnumLabel(w) }))}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Input
                    label="Min Salary"
                    type="number"
                    min={0}
                    value={jobSalaryMin}
                    onChange={(e) => setJobSalaryMin(e.target.value)}
                  />
                  <Input
                    label="Max Salary"
                    type="number"
                    min={0}
                    value={jobSalaryMax}
                    onChange={(e) => setJobSalaryMax(e.target.value)}
                  />
                  <Select
                    label="Currency"
                    value={jobCurrency}
                    onChange={(e) => setJobCurrency(e.target.value as Currency)}
                    options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                  />
                  <Select
                    label="Period"
                    value={jobPeriod}
                    onChange={(e) => setJobPeriod(e.target.value as SalaryPeriod)}
                    options={SALARY_PERIODS.map((p) => ({ value: p, label: formatEnumLabel(p) }))}
                  />
                </div>
                <Input
                  label="Application Deadline (optional)"
                  type="date"
                  value={jobDeadline}
                  onChange={(e) => setJobDeadline(e.target.value)}
                />
                <div>
                  <label
                    htmlFor="job-desc"
                    className="mb-1.5 block text-sm font-medium text-ink"
                  >
                    Job Description (min 20 chars)
                  </label>
                  <textarea
                    id="job-desc"
                    required
                    minLength={20}
                    rows={3}
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                  />
                </div>
                <div>
                  <label
                    htmlFor="job-req"
                    className="mb-1.5 block text-sm font-medium text-ink"
                  >
                    Requirements (min 10 chars)
                  </label>
                  <textarea
                    id="job-req"
                    required
                    minLength={10}
                    rows={3}
                    value={jobRequirements}
                    onChange={(e) => setJobRequirements(e.target.value)}
                    className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                  />
                </div>
                <Button type="submit" variant="accent" isLoading={postingJob}>
                  Submit Vacancy
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your Job Listings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {jobs.length === 0 ? (
                <p className="text-sm text-slate">No jobs posted yet.</p>
              ) : (
                jobs.map((job) => (
                  <div
                    key={job.id}
                    className="space-y-2 rounded-md border border-border p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-navy">{job.title}</span>
                      <StatusPill status={job.status} />
                    </div>
                    <p className="text-xs text-slate">
                      {job.location} · {formatEnumLabel(job.workMode)} · Created{" "}
                      {formatDate(job.createdAt)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditJobModal(job)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedJobId(job.id);
                          setTab("applicants");
                        }}
                      >
                        View Applicants
                      </Button>
                      {job.status !== "CLOSED" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleCloseJob(job.id)}
                        >
                          Close Job
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "applicants" ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-navy" />
                  Applicant Inbox & Shortlisting
                </CardTitle>
                <CardDescription>
                  Review candidate CVs, leave interview notes, and trigger automated status emails.
                </CardDescription>
              </div>
              <div className="w-72">
                <Select
                  label="Select Job Posting"
                  placeholder="Choose job"
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                  options={jobs.map((j) => ({ value: j.id, label: j.title }))}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {loadingApplicants ? <p className="text-sm text-slate">Loading applicants...</p> : null}
            {!loadingApplicants && applicants.length === 0 ? (
              <p className="text-sm text-slate">No applications for this job yet.</p>
            ) : (
              applicants.map((app) => (
                <div key={app.id} className="space-y-3 rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-navy">{app.candidateName}</p>
                      <p className="text-xs text-slate">
                        {app.candidateEmail} · Applied {formatDate(app.appliedAt)}
                        {app.expectedSalaryMinor !== null
                          ? ` · Expected ${formatCurrencyMinor(app.expectedSalaryMinor, app.currency)}`
                          : ""}
                      </p>
                    </div>
                    <StatusPill status={app.status} />
                  </div>

                  {app.coverNote ? (
                    <p className="rounded bg-surface-muted p-2.5 text-xs text-ink">
                      {app.coverNote}
                    </p>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                    <Input
                      label="Shortlist / Interview Notes"
                      placeholder="Add feedback or interview date..."
                      value={notesByApp[app.id] ?? app.employerNotes ?? ""}
                      onChange={(e) =>
                        setNotesByApp((prev) => ({ ...prev, [app.id]: e.target.value }))
                      }
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {app.cvFileId ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDownloadApplicantCv(app.cvFileId!)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          CV
                        </Button>
                      ) : null}
                      {(["SHORTLISTED", "INTERVIEW", "OFFERED", "REJECTED"] as const).map(
                        (nextStatus) => (
                          <Button
                            key={nextStatus}
                            variant={nextStatus === "REJECTED" ? "danger" : "primary"}
                            size="sm"
                            onClick={() => void handleUpdateApplicationStatus(app.id, nextStatus)}
                          >
                            {formatEnumLabel(nextStatus)}
                          </Button>
                        ),
                      )}
                      {app.status !== "REJECTED" && app.status !== "WITHDRAWN" ? (
                        <Button
                          variant="accent"
                          size="sm"
                          onClick={() => void handleOnboardToHris(app.id)}
                        >
                          Push to Frappe HR
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "bulk" ? (
        <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-crimson" />
                Bulk & Project Recruitment Request
              </CardTitle>
              <CardDescription>
                Request multi-role factory, graduate, tech, or regional recruitment support.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleBulkSubmit(e)} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Campaign Mode"
                    value={bulkMode}
                    onChange={(e) => setBulkMode(e.target.value as "BULK" | "PROJECT")}
                    options={[
                      { value: "BULK", label: "Bulk Hiring (Multiple Headcount)" },
                      { value: "PROJECT", label: "Project-Based Recruitment" },
                    ]}
                  />
                  <Input
                    label="Number of Roles (min 2)"
                    type="number"
                    min={2}
                    max={5000}
                    required
                    value={rolesCount}
                    onChange={(e) => setRolesCount(e.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Target Industry"
                    value={bulkIndustry}
                    onChange={(e) => setBulkIndustry(e.target.value)}
                    options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
                  />
                  <Select
                    label="Primary Location"
                    value={bulkLocation}
                    onChange={(e) => setBulkLocation(e.target.value)}
                    options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Target Timeline"
                    required
                    value={timeline}
                    onChange={(e) => setTimeline(e.target.value)}
                  />
                  <Input
                    label="Budget Range (optional)"
                    placeholder="e.g. ₦1.5M – ₦3M"
                    value={budgetRange}
                    onChange={(e) => setBudgetRange(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="bulk-brief" className="mb-1.5 block text-sm font-medium text-ink">
                    Project Brief (min 10 chars)
                  </label>
                  <textarea
                    id="bulk-brief"
                    required
                    minLength={10}
                    rows={4}
                    value={bulkBrief}
                    onChange={(e) => setBulkBrief(e.target.value)}
                    placeholder="Describe role profiles, Nigerian site locations, and screening milestones..."
                    className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                  />
                </div>
                <Button type="submit" variant="primary" isLoading={submittingBulk}>
                  Submit Bulk Recruitment Request
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Submitted Bookings & Quoted Checkout</CardTitle>
              <CardDescription>
                Once an admin quotes a bulk booking, initiate payment using its Booking ID.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {cachedBulkBookings.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-navy">{b.subject}</p>
                    <p className="font-mono text-slate">{b.id}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setBulkBookingId(b.id)}>
                    Select ID
                  </Button>
                </div>
              ))}

              <div className="space-y-2 border-t border-border pt-3">
                <Input
                  label="Quoted Bulk Booking ID"
                  placeholder="Paste booking UUID"
                  value={bulkBookingId}
                  onChange={(e) => setBulkBookingId(e.target.value)}
                />
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={!bulkBookingId.trim()}
                  isLoading={processingPay}
                  onClick={() => void handleBulkCheckout(bulkBookingId)}
                >
                  Pay Quoted Bulk Booking
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "billing" ? (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-navy" />
                    Subscription & Upgrades
                  </CardTitle>
                  <CardDescription>
                    Current tier:{" "}
                    <strong>{billing?.subscriptionTier ?? profile?.subscriptionTier ?? "SME_FREE"}</strong>{" "}
                    ({billing?.subscriptionStatus ?? profile?.subscriptionStatus ?? "ACTIVE"})
                  </CardDescription>
                </div>
                <div className="w-44">
                  <Select
                    label="Gateway"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as PaymentProvider)}
                    options={[
                      { value: "sandbox", label: "Sandbox (Local)" },
                      { value: "paystack", label: "Paystack" },
                      { value: "flutterwave", label: "Flutterwave" },
                    ]}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border p-4">
                  <p className="font-bold text-navy">SME Growth</p>
                  <p className="text-lg font-bold text-crimson">₦45,000 / month</p>
                  <p className="mt-1 text-xs text-slate">
                    Up to 10 active listings + priority placement.
                  </p>
                  <Button
                    variant="primary"
                    size="sm"
                    className="mt-3"
                    isLoading={processingPay}
                    onClick={() => void handleSubscriptionCheckout("SME_GROWTH")}
                  >
                    Upgrade to SME Growth
                  </Button>
                </div>

                <div className="rounded-lg border border-border p-4">
                  <p className="font-bold text-navy">Enterprise Pro</p>
                  <p className="text-lg font-bold text-crimson">₦180,000 / month</p>
                  <p className="mt-1 text-xs text-slate">
                    Unlimited postings + bulk recruitment support.
                  </p>
                  <Button
                    variant="accent"
                    size="sm"
                    className="mt-3"
                    isLoading={processingPay}
                    onClick={() => void handleSubscriptionCheckout("ENTERPRISE_PRO")}
                  >
                    Upgrade to Enterprise Pro
                  </Button>
                </div>
              </div>

              {checkoutRes ? (
                <div className="space-y-1 rounded-md border border-border bg-surface-muted p-3 text-xs">
                  <p>
                    <strong>Checkout Ref:</strong>{" "}
                    <span className="font-mono">{checkoutRes.reference}</span>
                  </p>
                  {toSafeHttpUrl(checkoutRes.authorizationUrl) ? (
                    <a
                      href={toSafeHttpUrl(checkoutRes.authorizationUrl)!}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-crimson underline"
                    >
                      Open Payment URL <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Verify Payment Reference"
                    value={verifyRef}
                    onChange={(e) => setVerifyRef(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!verifyRef.trim()}
                  isLoading={processingPay}
                  onClick={() => void handleVerifyPayment()}
                >
                  Verify Payment
                </Button>
              </div>

              {verifyRes?.invoice ? (
                <Alert variant="success" title="Payment Verified">
                  <Link href={`/invoices/${verifyRes.invoice.id}`} className="underline font-semibold">
                    Open Invoice {verifyRes.invoice.invoiceNumber} →
                  </Link>
                </Alert>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Invoices & Transactions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {(billing?.invoices ?? []).length === 0 ? (
                <p className="text-xs text-slate">No invoices recorded yet.</p>
              ) : (
                billing!.invoices.map((inv) => (
                  <Link
                    key={inv.id}
                    href={`/invoices/${inv.id}`}
                    className="flex items-center justify-between rounded-md border border-border p-3 text-xs hover:bg-surface-muted"
                  >
                    <div>
                      <p className="font-semibold text-navy">{inv.invoiceNumber}</p>
                      <p className="text-slate">{formatDate(inv.issuedAt)}</p>
                    </div>
                    <span className="font-semibold text-ink">
                      {formatCurrencyMinor(inv.totalMinor, inv.currency)}
                    </span>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Modal
        open={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title={editingJob ? `Edit Job: ${editingJob.title}` : "Edit Job"}
        description="Update vacancy details, application deadline, or listing status."
        className="max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={(e) => void handleUpdateJob(e)} className="space-y-3">
          {editJobError ? (
            <Alert variant="error" onDismiss={() => setEditJobError(null)}>
              {editJobError}
            </Alert>
          ) : null}

          <Input
            label="Edit Job Title"
            required
            minLength={3}
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Edit Industry"
              value={editIndustry}
              onChange={(e) => setEditIndustry(e.target.value)}
              options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
            />
            <Select
              label="Edit Location"
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
              options={LOCATION_NAMES.map((l) => ({ value: l, label: l }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Edit Experience"
              value={editExp}
              onChange={(e) => setEditExp(e.target.value as ExperienceLevel)}
              options={EXPERIENCE_LEVELS.map((lvl) => ({
                value: lvl,
                label: EXPERIENCE_LEVEL_LABELS[lvl],
              }))}
            />
            <Select
              label="Edit Employment Type"
              value={editType}
              onChange={(e) => setEditType(e.target.value as EmploymentType)}
              options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: formatEnumLabel(t) }))}
            />
            <Select
              label="Edit Work Mode"
              value={editWorkMode}
              onChange={(e) => setEditWorkMode(e.target.value as WorkMode)}
              options={WORK_MODES.map((w) => ({ value: w, label: formatEnumLabel(w) }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Input
              label="Edit Min Salary"
              type="number"
              min={0}
              value={editSalaryMin}
              onChange={(e) => setEditSalaryMin(e.target.value)}
            />
            <Input
              label="Edit Max Salary"
              type="number"
              min={0}
              value={editSalaryMax}
              onChange={(e) => setEditSalaryMax(e.target.value)}
            />
            <Select
              label="Edit Currency"
              value={editCurrency}
              onChange={(e) => setEditCurrency(e.target.value as Currency)}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Edit Period"
              value={editPeriod}
              onChange={(e) => setEditPeriod(e.target.value as SalaryPeriod)}
              options={SALARY_PERIODS.map((p) => ({ value: p, label: formatEnumLabel(p) }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Edit Application Deadline (optional)"
              type="date"
              value={editDeadline}
              onChange={(e) => setEditDeadline(e.target.value)}
            />
            <Select
              label="Listing Status"
              placeholder={
                editingJob &&
                editingJob.status !== "DRAFT" &&
                editingJob.status !== "PENDING_APPROVAL" &&
                editingJob.status !== "CLOSED"
                  ? `Keep Current (${formatEnumLabel(editingJob.status)})`
                  : undefined
              }
              value={editStatus}
              onChange={(e) =>
                setEditStatus(e.target.value as "" | "DRAFT" | "PENDING_APPROVAL" | "CLOSED")
              }
              options={[
                { value: "DRAFT", label: "Draft" },
                { value: "PENDING_APPROVAL", label: "Pending Approval" },
                { value: "CLOSED", label: "Closed" },
              ]}
            />
          </div>

          <div>
            <label
              htmlFor="edit-job-desc"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Edit Job Description (min 20 chars)
            </label>
            <textarea
              id="edit-job-desc"
              required
              minLength={20}
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            />
          </div>

          <div>
            <label
              htmlFor="edit-job-req"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Edit Requirements (min 10 chars)
            </label>
            <textarea
              id="edit-job-req"
              required
              minLength={10}
              rows={3}
              value={editRequirements}
              onChange={(e) => setEditRequirements(e.target.value)}
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingJob(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={savingEditJob}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
