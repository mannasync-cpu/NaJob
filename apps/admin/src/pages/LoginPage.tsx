import { BRAND_CONFIG } from "@xjobs/config";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@xjobs/ui";
import { Eye, EyeOff, LockKeyhole, Shield } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useAuth } from "../lib/auth-context";

export function LoginPage() {
  const { login, authNotice, clearAuthNotice } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    clearAuthNotice();
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F5F8] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-[#14274E] to-[#1E3A8A] text-[#FFFFFF] shadow-md">
            <Shield aria-hidden="true" className="h-6 w-6" />
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="font-heading text-2xl font-bold text-[#14274E]">
              {BRAND_CONFIG.productName} Admin Console
            </h1>
            <Badge variant="crimson">MFA</Badge>
          </div>
          <p className="mt-1 text-xs font-medium text-[#64748B]">{BRAND_CONFIG.attribution}</p>
        </div>

        <Card className="overflow-hidden border-[#E2E8F0] shadow-[0_12px_28px_rgba(20,39,78,0.08)]">
          <div aria-hidden="true" className="h-1.5 w-full bg-gradient-to-r from-[#14274E] via-[#1E3A8A] to-[#D52D3A]" />
          <CardHeader>
            <CardTitle>Privileged Sign In</CardTitle>
            <CardDescription>
              Restricted to authorized {BRAND_CONFIG.legalEntity} administrators with TOTP MFA.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {authNotice ? (
              <Alert variant="warning" title="Session Notice" onDismiss={clearAuthNotice}>
                {authNotice}
              </Alert>
            ) : null}

            {error ? (
              <Alert variant="error" title="Sign In Denied">
                {error}
              </Alert>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <Input
                label="Administrative Email"
                type="email"
                autoComplete="email"
                required
                placeholder="admin@bvodac.internal"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />

              <div className="relative">
                <Input
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder="Enter your password"
                  className="pr-20"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-[30px] inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-[#64748B] hover:bg-[#F3F5F8] hover:text-[#14274E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
                >
                  {showPassword ? (
                    <>
                      <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>

              <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={submitting}>
                <LockKeyhole aria-hidden="true" className="h-4 w-4" />
                <span>Continue to MFA Verification</span>
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-[#64748B]">
          Protected by least-privilege RBAC &amp; mandatory TOTP multi-factor authentication.
        </p>
      </div>
    </div>
  );
}
