import {
  CURRENCIES,
  CV_ALLOWED_MIME_TYPES,
  CV_UPLOAD_MAX_BYTES,
  type Currency,
  NIGERIAN_LOCATIONS,
} from "@xjobs/config";
import type { CandidateProfileDto, CvFileDto } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from "@xjobs/ui";
import { Download, FileUp, User } from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatFileSize, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import {
  addUserCv,
  cacheGet,
  cacheSet,
  getUserCvs,
  isCandidateProfileDto,
} from "../lib/storage";

export interface CandidateProfileScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function CandidateProfileScreen({ onNavigate }: CandidateProfileScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [headline, setHeadline] = useState("");
  const [currentRole, setCurrentRole] = useState("");
  const [location, setLocation] = useState("Lagos");
  const [yearsExperience, setYearsExperience] = useState("0");
  const [skillsText, setSkillsText] = useState("");
  const [preferredIndustriesText, setPreferredIndustriesText] = useState("");
  const [expectedSalaryMin, setExpectedSalaryMin] = useState("");
  const [expectedSalaryCurrency, setExpectedSalaryCurrency] = useState<Currency>("NGN");
  const [phone, setPhone] = useState("");
  const [summary, setSummary] = useState("");

  const [cvs, setCvs] = useState<CvFileDto[]>(() => (user ? getUserCvs(user.id) : []));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== "CANDIDATE") return;
    setCvs(getUserCvs(user.id));

    const hydrateFromProfile = (p: CandidateProfileDto) => {
      setHeadline(p.headline ?? "");
      setCurrentRole(p.currentRole ?? "");
      setLocation(p.location ?? "Lagos");
      setYearsExperience(String(p.yearsExperience ?? 0));
      setSkillsText(p.skills.join(", "));
      setPreferredIndustriesText(p.preferredIndustries.join(", "));
      setExpectedSalaryMin(p.expectedSalaryMin !== null ? String(p.expectedSalaryMin) : "");
      setExpectedSalaryCurrency(p.expectedSalaryCurrency);
      setPhone(p.phone ?? "");
      setSummary(p.summary ?? "");
    };

    apiClient
      .getCandidateProfile()
      .then((res) => {
        hydrateFromProfile(res.profile);
        cacheSet(`candidate.profile.${user.id}`, res.profile);
        markOnlineSync();
      })
      .catch((err) => {
        if (err instanceof ApiError && err.isNetworkError) {
          const cached = cacheGet<CandidateProfileDto>(
            `candidate.profile.${user.id}`,
            isCandidateProfileDto,
          );
          if (cached) hydrateFromProfile(cached.data);
          markOfflineFallback(cached?.cachedAt ?? null);
        } else {
          setError(err instanceof ApiError ? err.message : "Failed to load profile.");
        }
      });
  }, [user, retryTick, markOnlineSync, markOfflineFallback]);

  if (!user || user.role !== "CANDIDATE") {
    return (
      <EmptyState
        icon={<User className="h-6 w-6" />}
        title="Candidate Sign-In Required"
        description="Sign in as a Candidate to edit your profile and upload your CV."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const preferredIndustries = preferredIndustriesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedSalary = expectedSalaryMin.trim()
        ? Number.parseInt(expectedSalaryMin, 10)
        : undefined;
      const parsedYears = Number.parseInt(yearsExperience, 10);

      const res = await apiClient.updateCandidateProfile({
        headline: headline.trim() || undefined,
        currentRole: currentRole.trim() || undefined,
        location: location || undefined,
        yearsExperience: Number.isFinite(parsedYears) ? parsedYears : 0,
        skills,
        preferredIndustries,
        expectedSalaryMin: Number.isFinite(parsedSalary) ? parsedSalary : undefined,
        expectedSalaryCurrency,
        phone: phone.trim() || undefined,
        summary: summary.trim() || undefined,
      });
      cacheSet(`candidate.profile.${user.id}`, res.profile);
      setMessage("Candidate profile saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleCvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setMessage(null);

    const lowerName = file.name.toLowerCase();
    const validExt = lowerName.endsWith(".pdf") || lowerName.endsWith(".docx");
    const validMime =
      !file.type || (CV_ALLOWED_MIME_TYPES as readonly string[]).includes(file.type);
    if (!validExt || !validMime) {
      setError("Only .pdf or .docx CV documents are allowed.");
      return;
    }
    if (file.size > CV_UPLOAD_MAX_BYTES) {
      setError("CV file size must not exceed 5 MB.");
      return;
    }

    setUploading(true);
    try {
      const res = await apiClient.uploadCv(file);
      const next = addUserCv(user.id, res.cv);
      setCvs(next);
      setMessage(`Uploaded ${res.cv.originalFilename} as primary CV.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "CV upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadCv = async (cv: CvFileDto) => {
    setError(null);
    try {
      const { blob, filename } = await apiClient.downloadCv(cv.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || cv.originalFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to download CV.");
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-lg font-bold text-[#14274E]">Candidate Profile &amp; CV</h1>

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

      <Card>
        <CardHeader>
          <CardTitle>CV / Resume Upload</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-[#14274E]/30 bg-[#F3F5F8] p-4 text-center hover:border-[#14274E]">
            <FileUp aria-hidden="true" className="h-6 w-6 text-[#D52D3A]" />
            <span className="text-sm font-medium text-[#14274E]">
              {uploading ? "Uploading CV..." : "Tap to upload PDF or DOCX (max 5 MB)"}
            </span>
            <input
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={uploading}
              onChange={(e) => void handleCvFileChange(e)}
              className="sr-only"
              aria-label="Upload CV file"
            />
          </label>

          {cvs.length > 0 ? (
            <div className="space-y-2">
              {cvs.map((cv) => (
                <div
                  key={cv.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#E2E8F0] p-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#14274E]">
                      {cv.originalFilename}
                    </p>
                    <p className="text-[#64748B]">
                      {formatFileSize(cv.sizeBytes)} • {formatShortDate(cv.uploadedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {cv.isPrimary ? <Badge variant="navy">Primary</Badge> : null}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDownloadCv(cv)}
                      aria-label={`Download ${cv.originalFilename}`}
                    >
                      <Download aria-hidden="true" className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#64748B]">No CV uploaded in this session yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Professional Details</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3">
            <Input
              label="Headline"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Senior Backend Engineer (TypeScript & FinTech)"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Current Role"
                value={currentRole}
                onChange={(e) => setCurrentRole(e.target.value)}
              />
              <Input
                label="Years Experience"
                type="number"
                min={0}
                max={60}
                value={yearsExperience}
                onChange={(e) => setYearsExperience(e.target.value)}
              />
            </div>
            <Select
              label="Preferred Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              options={NIGERIAN_LOCATIONS.map((loc) => ({
                value: loc.name,
                label: loc.name,
              }))}
            />
            <Input
              label="Skills (comma-separated)"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="TypeScript, PostgreSQL, Risk Compliance"
            />
            <Input
              label="Preferred Industries (comma-separated)"
              value={preferredIndustriesText}
              onChange={(e) => setPreferredIndustriesText(e.target.value)}
              placeholder="Technology & Software, Banking, Finance & FinTech"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Expected Min Salary"
                type="number"
                min={0}
                value={expectedSalaryMin}
                onChange={(e) => setExpectedSalaryMin(e.target.value)}
              />
              <Select
                label="Currency"
                value={expectedSalaryCurrency}
                onChange={(e) => setExpectedSalaryCurrency(e.target.value as Currency)}
                options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
            <Input
              label="Phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+2348021112233"
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[#14274E]">Professional Summary</label>
              <textarea
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" isLoading={saving}>
              Save Profile
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
