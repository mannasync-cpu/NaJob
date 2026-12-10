import { BRAND_CONFIG } from "@xjobs/config";
import type { MfaSetupResponse } from "@xjobs/contracts";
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
} from "@xjobs/ui";
import { Check, Copy, KeyRound, RefreshCw, ShieldCheck } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { QrCodeSvg } from "../components/QrCodeSvg";
import { useAuth } from "../lib/auth-context";
import { formatRoleLabel } from "../lib/format";

export function MfaGatePage() {
  const { status, pendingUser, setupMfa, verifyMfa, cancelMfaChallenge } = useAuth();
  const isSetupMode = status === "mfa_setup_required";

  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedBackups, setCopiedBackups] = useState(false);

  const initiatedSetupRef = useRef(false);

  const loadSetup = useCallback(async () => {
    setSetupLoading(true);
    setSetupError(null);
    try {
      const response = await setupMfa();
      setSetupData(response);
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Failed to initialize TOTP MFA setup.");
    } finally {
      setSetupLoading(false);
    }
  }, [setupMfa]);

  useEffect(() => {
    if (!isSetupMode) {
      initiatedSetupRef.current = false;
      setSetupData(null);
      return;
    }
    if (initiatedSetupRef.current) return;
    initiatedSetupRef.current = true;
    void loadSetup();
  }, [isSetupMode, loadSetup]);

  const handleCopy = async (text: string, target: "secret" | "backups") => {
    try {
      await navigator.clipboard?.writeText(text);
      if (target === "secret") {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedBackups(true);
        setTimeout(() => setCopiedBackups(false), 2000);
      }
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault();
    setVerifyError(null);
    setVerifying(true);
    try {
      await verifyMfa(code);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "Invalid TOTP or backup code.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F5F8] px-4 py-10">
      <div className="w-full max-w-xl space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#14274E] text-[#FFFFFF] shadow-sm">
            <ShieldCheck aria-hidden="true" className="h-6 w-6" />
          </div>
          <h1 className="font-heading text-2xl font-bold text-[#14274E]">
            {BRAND_CONFIG.productName} — TOTP MFA Verification
          </h1>
          {pendingUser ? (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-[#64748B]">
              <span>{pendingUser.email}</span>
              <Badge variant="navy">{formatRoleLabel(pendingUser.role)}</Badge>
            </div>
          ) : null}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {isSetupMode ? "Enroll Authenticator App (First-Time Setup)" : "Enter Authenticator Code"}
            </CardTitle>
            <CardDescription>
              {isSetupMode
                ? "Scan the QR code below with your TOTP authenticator app, save your one-time backup codes, and enter the 6-digit code to activate your session."
                : "Enter the 6-digit TOTP code from your authenticator app or a single-use backup code."}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            {isSetupMode ? (
              <div className="space-y-4">
                {setupLoading ? (
                  <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-6 text-center text-sm text-[#64748B]">
                    Generating TOTP secret and backup codes...
                  </div>
                ) : null}

                {setupError ? (
                  <Alert variant="error" title="MFA Setup Error">
                    <div className="space-y-2">
                      <p>{setupError}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void loadSetup()}
                      >
                        <RefreshCw aria-hidden="true" className="h-4 w-4" />
                        <span>Retry Setup</span>
                      </Button>
                    </div>
                  </Alert>
                ) : null}

                {setupData ? (
                  <div className="space-y-5">
                    <div className="flex flex-col items-center gap-4 rounded-lg border border-[#E2E8F0] bg-[#F3F5F8] p-4 sm:flex-row sm:items-start">
                      <QrCodeSvg value={setupData.otpauthUrl} size={184} />
                      <div className="min-w-0 flex-1 space-y-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                            Manual Base32 Secret
                          </p>
                          <div className="mt-1 flex items-center gap-2">
                            <code
                              data-testid="mfa-manual-secret"
                              className="block flex-1 break-all rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#252B36]"
                            >
                              {setupData.secret}
                            </code>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleCopy(setupData.secret, "secret")}
                            >
                              {copiedSecret ? (
                                <Check aria-hidden="true" className="h-4 w-4" />
                              ) : (
                                <Copy aria-hidden="true" className="h-4 w-4" />
                              )}
                              <span>{copiedSecret ? "Copied" : "Copy"}</span>
                            </Button>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                              One-Time Backup Codes
                            </p>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                void handleCopy(setupData.backupCodes.join("\n"), "backups")
                              }
                            >
                              {copiedBackups ? (
                                <Check aria-hidden="true" className="h-3.5 w-3.5" />
                              ) : (
                                <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedBackups ? "Copied All" : "Copy All"}</span>
                            </Button>
                          </div>
                          <ul
                            data-testid="mfa-backup-codes"
                            className="mt-1.5 grid grid-cols-2 gap-1.5"
                          >
                            {setupData.backupCodes.map((backup) => (
                              <li
                                key={backup}
                                className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-1 text-center font-mono text-xs text-[#252B36]"
                              >
                                {backup}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>

                    <Alert variant="warning" title="Store Backup Codes Securely">
                      These one-time recovery codes are displayed once. Store them in an approved
                      password vault before verifying your first TOTP code.
                    </Alert>
                  </div>
                ) : null}
              </div>
            ) : null}

            {verifyError ? (
              <Alert variant="error" title="Verification Failed">
                {verifyError}
              </Alert>
            ) : null}

            <form onSubmit={(e) => void handleVerify(e)} className="space-y-4">
              <Input
                label="6-Digit TOTP or Backup Code"
                type="text"
                inputMode="text"
                autoComplete="one-time-code"
                required
                placeholder="123456 or XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                hint="Time-based codes rotate every 30 seconds (±30s tolerance)."
              />

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="submit"
                  variant="primary"
                  className="flex-1"
                  isLoading={verifying}
                  disabled={isSetupMode && !setupData}
                >
                  <KeyRound aria-hidden="true" className="h-4 w-4" />
                  <span>Verify &amp; Enter Console</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void cancelMfaChallenge()}
                >
                  Cancel Sign In
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
