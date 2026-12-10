import { type CompanySize, COMPANY_SIZES, INDUSTRIES, NIGERIAN_LOCATIONS } from "@xjobs/config";
import type { EmployerProfileDto } from "@xjobs/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { Building2, ShieldCheck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatEnumLabel } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isEmployerProfileDto } from "../lib/storage";

export interface EmployerDashboardScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function EmployerDashboardScreen({ onNavigate }: EmployerDashboardScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [profile, setProfile] = useState<EmployerProfileDto | null>(() => {
    if (!user) return null;
    return (
      cacheGet<EmployerProfileDto>(`employer.profile.${user.id}`, isEmployerProfileDto)?.data ??
      null
    );
  });

  // Profile fields
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState<string>(INDUSTRIES[0]);
  const [companySize, setCompanySize] = useState<CompanySize>("SME_1_10");
  const [location, setLocation] = useState("Lagos");
  const [website, setWebsite] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [description, setDescription] = useState("");

  // KYB fields
  const [cacNumber, setCacNumber] = useState("");
  const [tinNumber, setTinNumber] = useState("");
  const [registrationDocRef, setRegistrationDocRef] = useState("");
  const [contactPersonName, setContactPersonName] = useState("");
  const [kybPhone, setKybPhone] = useState("");
  const [kybNotes, setKybNotes] = useState("");

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hydrate = (p: EmployerProfileDto) => {
    setProfile(p);
    setCompanyName(p.companyName);
    setIndustry(p.industry);
    setCompanySize(p.companySize);
    setLocation(p.location);
    setWebsite(p.website ?? "");
    setContactPhone(p.contactPhone ?? "");
    setDescription(p.description ?? "");
    setCacNumber(p.cacNumber ?? "");
    setTinNumber(p.tinNumber ?? "");
    setContactPersonName(p.contactPersonName ?? user?.fullName ?? "");
    setKybPhone(p.contactPhone ?? user?.phone ?? "");
  };

  const loadProfile = useCallback(async () => {
    if (!user || user.role !== "EMPLOYER") return;
    setError(null);
    try {
      const res = await apiClient.getEmployerProfile();
      hydrate(res.profile);
      cacheSet(`employer.profile.${user.id}`, res.profile);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<EmployerProfileDto>(
          `employer.profile.${user.id}`,
          isEmployerProfileDto,
        );
        if (cached) hydrate(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load employer profile.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, retryTick]);

  if (!user || user.role !== "EMPLOYER") {
    return (
      <EmptyState
        icon={<Building2 className="h-6 w-6" />}
        title="Employer Sign-In Required"
        description="Sign in with an Employer account to manage company profile and KYB verification."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.updateEmployerProfile({
        companyName: companyName.trim(),
        industry,
        companySize,
        location,
        website: website.trim(),
        contactPhone: contactPhone.trim() || undefined,
        description: description.trim() || undefined,
      });
      hydrate(res.profile);
      cacheSet(`employer.profile.${user.id}`, res.profile);
      setMessage("Company profile updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save company profile.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitKyb = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.submitEmployerVerification({
        cacNumber: cacNumber.trim(),
        tinNumber: tinNumber.trim() || undefined,
        registrationDocRef: registrationDocRef.trim() || undefined,
        contactPersonName: contactPersonName.trim(),
        contactPhone: kybPhone.trim(),
        notes: kybNotes.trim() || undefined,
      });
      hydrate(res.employer);
      cacheSet(`employer.profile.${user.id}`, res.employer);
      setMessage("KYB verification submitted for admin review.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "KYB submission failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-heading text-lg font-bold text-[#14274E]">Employer Overview</h1>
          <p className="text-xs text-[#64748B]">
            {profile?.companyName ?? "Company Profile"} • {profile?.subscriptionTier ?? "SME_FREE"}
          </p>
        </div>
        {profile ? <StatusPill status={profile.verificationStatus} /> : null}
      </div>

      {profile && profile.verificationStatus !== "VERIFIED" ? (
        <Alert
          variant={profile.verificationStatus === "REJECTED" ? "error" : "warning"}
          title={`KYB Status: ${profile.verificationStatus}`}
        >
          {profile.verificationStatus === "PENDING"
            ? "Your CAC/TIN verification is under review. Job posting unlocks once approved."
            : profile.verificationStatus === "REJECTED"
              ? `Verification rejected: ${profile.verificationNotes ?? "Please update and resubmit your KYB details."}`
              : "Submit your Nigerian CAC / business verification below to unlock job posting."}
        </Alert>
      ) : profile?.verificationStatus === "VERIFIED" ? (
        <Alert variant="success" title="KYB Verified Employer">
          Your organisation is verified and authorized to publish jobs and shortlist applicants.
        </Alert>
      ) : null}

      {message ? (
        <Alert variant="success" title="Updated">
          {message}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="primary" size="sm" onClick={() => onNavigate("employer-jobs")}>
          Manage Jobs
        </Button>
        <Button variant="outline" size="sm" onClick={() => onNavigate("employer-billing")}>
          Bulk Hiring &amp; Billing
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3">
            <Input
              label="Company Name"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Industry"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
              />
              <Select
                label="Company Size"
                value={companySize}
                onChange={(e) => setCompanySize(e.target.value as CompanySize)}
                options={COMPANY_SIZES.map((s) => ({ value: s, label: formatEnumLabel(s) }))}
              />
            </div>
            <Select
              label="Headquarters / Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              options={NIGERIAN_LOCATIONS.map((loc) => ({ value: loc.name, label: loc.name }))}
            />
            <Input
              label="Website (Optional)"
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://company.ng"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-[#14274E]">Account Email</span>
                <p className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] px-3 py-2 text-sm text-[#64748B]">
                  {user.email}
                </p>
              </div>
              <Input
                label="Contact Phone"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+2348030001122"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[#14274E]">Company Description</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
              Save Company Profile
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck aria-hidden="true" className="h-5 w-5 text-[#D52D3A]" />
            KYB Verification Submission
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmitKyb(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="CAC / RC Number"
                required
                value={cacNumber}
                onChange={(e) => setCacNumber(e.target.value)}
                placeholder="RC-1842901"
              />
              <Input
                label="TIN Number (Optional)"
                value={tinNumber}
                onChange={(e) => setTinNumber(e.target.value)}
                placeholder="TIN-20491029-0001"
              />
            </div>
            <Input
              label="Registration Document Ref (Optional)"
              value={registrationDocRef}
              onChange={(e) => setRegistrationDocRef(e.target.value)}
              placeholder="CAC-STATUS-REPORT-2026"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Contact Person"
                required
                value={contactPersonName}
                onChange={(e) => setContactPersonName(e.target.value)}
              />
              <Input
                label="Verification Phone"
                required
                value={kybPhone}
                onChange={(e) => setKybPhone(e.target.value)}
              />
            </div>
            <Input
              label="Notes for Compliance Team"
              value={kybNotes}
              onChange={(e) => setKybNotes(e.target.value)}
              placeholder="Additional CAC/industry license details"
            />
            <Button type="submit" variant="accent" className="w-full" isLoading={busy}>
              Submit KYB Verification
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
