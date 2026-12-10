import { BRAND_CONFIG } from "@xjobs/config";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Input, Select } from "@xjobs/ui";
import { ShieldAlert } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api-client";
import type { MobileRoute } from "../lib/routes";

export interface AuthScreenProps {
  onNavigate: (route: MobileRoute) => void;
  initialMode?: "login" | "register";
}

export function AuthScreen({ onNavigate, initialMode = "login" }: AuthScreenProps) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">(initialMode);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setMfaNotice(null);
  }, [initialMode]);

  // Login state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [mfaNotice, setMfaNotice] = useState<string | null>(null);

  // Register state
  const [role, setRole] = useState<"CANDIDATE" | "EMPLOYER">("CANDIDATE");
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [talentNetworkConsent, setTalentNetworkConsent] = useState(false);
  const [jobAlertsConsent, setJobAlertsConsent] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMfaNotice(null);
    try {
      const outcome = await login({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (outcome.kind === "PRIVILEGED_MFA_REQUIRED") {
        setMfaNotice(
          `Privileged ${outcome.user.role} accounts require TOTP MFA verification in the ${BRAND_CONFIG.productName} Admin Console (${BRAND_CONFIG.domains.admin}).`,
        );
        return;
      }
      onNavigate(outcome.user.role === "EMPLOYER" ? "employer-overview" : "jobs");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (!privacyConsent) {
      setError("Explicit acceptance of the NDPA Privacy Notice is required to register.");
      return;
    }
    if (role === "EMPLOYER" && companyName.trim().length < 2) {
      setError("Company name is required for employer registration.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const user = await register({
        email: regEmail.trim(),
        password: regPassword,
        fullName: fullName.trim(),
        phone: phone.trim() || undefined,
        role,
        companyName: role === "EMPLOYER" ? companyName.trim() : undefined,
        consents: {
          privacyNotice: true,
          talentNetwork: talentNetworkConsent,
          jobAlerts: jobAlertsConsent,
        },
      });
      onNavigate(user.role === "EMPLOYER" ? "employer-overview" : "candidate-profile");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
            setMfaNotice(null);
          }}
          className={`rounded-md py-2 text-sm font-semibold ${
            mode === "login"
              ? "bg-[#14274E] text-[#FFFFFF]"
              : "text-[#64748B] hover:text-[#14274E]"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("register");
            setError(null);
            setMfaNotice(null);
          }}
          className={`rounded-md py-2 text-sm font-semibold ${
            mode === "register"
              ? "bg-[#14274E] text-[#FFFFFF]"
              : "text-[#64748B] hover:text-[#14274E]"
          }`}
        >
          Create Account
        </button>
      </div>

      {error ? (
        <Alert variant="error" title="Authentication Error">
          {error}
        </Alert>
      ) : null}

      {mfaNotice ? (
        <Alert variant="warning" title="Admin Console MFA Required">
          <div className="flex items-start gap-2">
            <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{mfaNotice}</span>
          </div>
        </Alert>
      ) : null}

      {mode === "login" ? (
        <Card>
          <CardHeader>
            <CardTitle>Sign in to {BRAND_CONFIG.productName}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
              <Input
                label="Email Address"
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="adaeze@example.ng"
              />
              <Input
                label="Password"
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
              />
              <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
                Sign In
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Create {BRAND_CONFIG.productName} Account</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3">
              <Select
                label="Account Type"
                value={role}
                onChange={(e) => setRole(e.target.value as "CANDIDATE" | "EMPLOYER")}
                options={[
                  { value: "CANDIDATE", label: "Candidate / Job Seeker" },
                  { value: "EMPLOYER", label: "Employer / Hiring Organisation" },
                ]}
              />

              <Input
                label="Full Name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Adaeze Nwachukwu"
              />

              {role === "EMPLOYER" ? (
                <Input
                  label="Company Name"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Victoria Island FinTech Ltd"
                />
              ) : null}

              <Input
                label="Email Address"
                type="email"
                required
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="name@example.ng"
              />
              <Input
                label="Phone Number (Optional)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+2348021112233"
              />
              <Input
                label="Password"
                type="password"
                required
                minLength={8}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                hint="Minimum 8 characters"
              />

              <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs">
                <p className="font-semibold text-[#14274E]">
                  NDPA 2023 Consent Preferences (Unbundled)
                </p>

                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={privacyConsent}
                    onChange={(e) => setPrivacyConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>
                    I have read and explicitly accept the{" "}
                    <button
                      type="button"
                      onClick={() => onNavigate("ndpa-privacy")}
                      className="font-semibold text-[#D52D3A] underline"
                    >
                      NDPA Privacy Notice
                    </button>{" "}
                    (Required).
                  </span>
                </label>

                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={talentNetworkConsent}
                    onChange={(e) => setTalentNetworkConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>
                    Optional: List my professional profile in the {BRAND_CONFIG.productName} Talent
                    Network directory.
                  </span>
                </label>

                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={jobAlertsConsent}
                    onChange={(e) => setJobAlertsConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14274E]"
                  />
                  <span>Optional: Send me personalised job alert emails.</span>
                </label>
              </div>

              <Button type="submit" variant="accent" className="w-full" isLoading={busy}>
                Create Account
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
