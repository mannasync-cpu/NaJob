"use client";

import { BRAND_CONFIG } from "@xjobs/config";
import type { LoginResponse } from "@xjobs/contracts";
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
} from "@/components/ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { getAdminConsoleUrl } from "@/lib/env";

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaNotice, setMfaNotice] = useState<{ role: string; email: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMfaNotice(null);
    setSubmitting(true);

    try {
      const result = await apiRequest<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: { email: email.trim(), password },
        skipUnauthorizedHandler: true,
      });

      if (result.mfaRequired) {
        setMfaNotice({ role: result.user.role, email: result.user.email });
        return;
      }

      setSession(result.accessToken, result.user);
      if (result.user.role === "EMPLOYER") {
        router.push("/employer");
      } else {
        router.push("/candidate");
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to sign in. Check your email and password.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Sign in to {BRAND_CONFIG.productName}</CardTitle>
          <CardDescription>
            Access your Candidate or Employer workspace ({BRAND_CONFIG.attribution}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <Alert variant="error" title="Sign in failed">
              {error}
            </Alert>
          ) : null}

          {mfaNotice ? (
            <Alert variant="warning" title="Privileged Admin Account — MFA Required">
              <p>
                The account <span className="font-semibold">{mfaNotice.email}</span> ({mfaNotice.role}
                ) requires TOTP MFA verification on the dedicated Admin Console.
              </p>
              <a
                href={getAdminConsoleUrl()}
                className="mt-2 inline-block font-semibold text-navy underline"
              >
                Continue to Admin Console ({getAdminConsoleUrl()}) →
              </a>
            </Alert>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <Input
              label="Email Address"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label="Password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button type="submit" variant="primary" className="w-full" isLoading={submitting}>
              Log In
            </Button>
          </form>

          <p className="text-center text-sm text-slate">
            New to {BRAND_CONFIG.productName}?{" "}
            <Link href="/register" className="font-semibold text-crimson hover:underline">
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
