"use client";

import { BRAND_CONFIG } from "@xjobs/config";
import type { RegisterResponse } from "@xjobs/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth-provider";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  cn,
} from "@/components/ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";

export default function RegisterPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [role, setRole] = useState<"CANDIDATE" | "EMPLOYER">("CANDIDATE");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [privacyNotice, setPrivacyNotice] = useState(false);
  const [talentNetwork, setTalentNetwork] = useState(false);
  const [jobAlerts, setJobAlerts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!privacyNotice) {
      setError("You must explicitly accept the NDPA 2023 Privacy Notice to register.");
      return;
    }

    if (role === "EMPLOYER" && companyName.trim().length < 2) {
      setError("Company name is required for employer registration.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        email: email.trim(),
        password,
        fullName: fullName.trim(),
        role,
        consents: {
          privacyNotice: true,
          talentNetwork: role === "CANDIDATE" ? talentNetwork : false,
          jobAlerts: role === "CANDIDATE" ? jobAlerts : false,
        },
      };
      if (phone.trim()) payload.phone = phone.trim();
      if (role === "EMPLOYER") payload.companyName = companyName.trim();

      const res = await apiRequest<RegisterResponse>("/api/v1/auth/register", {
        method: "POST",
        body: payload,
      });

      setSession(res.accessToken, res.user);
      router.push(role === "EMPLOYER" ? "/employer" : "/candidate");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Registration failed. Please review your details.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">
            Create your {BRAND_CONFIG.productName} Account
          </CardTitle>
          <CardDescription>
            Join as a Candidate or Nigerian Employer ({BRAND_CONFIG.attribution}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface-muted p-1">
            <button
              type="button"
              onClick={() => setRole("CANDIDATE")}
              className={cn(
                "rounded-md py-2 text-sm font-semibold transition-colors",
                role === "CANDIDATE" ? "bg-navy text-white" : "text-ink hover:text-navy",
              )}
            >
              I am a Candidate
            </button>
            <button
              type="button"
              onClick={() => setRole("EMPLOYER")}
              className={cn(
                "rounded-md py-2 text-sm font-semibold transition-colors",
                role === "EMPLOYER" ? "bg-navy text-white" : "text-ink hover:text-navy",
              )}
            >
              I am an Employer
            </button>
          </div>

          {error ? (
            <Alert variant="error" title="Registration error">
              {error}
            </Alert>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <Input
              label="Full Name"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            {role === "EMPLOYER" ? (
              <Input
                label="Company / Organisation Name"
                required
                minLength={2}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
              />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Email Address"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                label="Phone Number (optional)"
                placeholder="+2348091234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <Input
              label="Password"
              type="password"
              required
              minLength={8}
              hint="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            <fieldset className="space-y-3 rounded-lg border border-border bg-surface-muted p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-navy">
                NDPA 2023 Explicit Unbundled Consents
              </legend>

              <label className="flex items-start gap-2.5 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={privacyNotice}
                  onChange={(e) => setPrivacyNotice(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-navy"
                />
                <span>
                  <strong className="text-crimson">* Required:</strong> I have read and accept the{" "}
                  <Link href="/privacy" className="font-semibold text-navy underline">
                    NDPA 2023 Privacy Notice
                  </Link>{" "}
                  for processing my account data with {BRAND_CONFIG.legalEntity}.
                </span>
              </label>

              {role === "CANDIDATE" ? (
                <>
                  <label className="flex items-start gap-2.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={talentNetwork}
                      onChange={(e) => setTalentNetwork(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-navy"
                    />
                    <span>
                      Optional: Opt in to the {BRAND_CONFIG.productName} Talent Network so verified
                      employers can discover my public talent profile.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={jobAlerts}
                      onChange={(e) => setJobAlerts(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-navy"
                    />
                    <span>
                      Optional: Receive job alert notifications matching my Nigerian state and
                      industry preferences.
                    </span>
                  </label>
                </>
              ) : null}
            </fieldset>

            <Button type="submit" variant="accent" className="w-full" isLoading={submitting}>
              Create {role === "EMPLOYER" ? "Employer" : "Candidate"} Account
            </Button>
          </form>

          <p className="text-center text-sm text-slate">
            Already registered?{" "}
            <Link href="/login" className="font-semibold text-navy hover:underline">
              Log in here
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
