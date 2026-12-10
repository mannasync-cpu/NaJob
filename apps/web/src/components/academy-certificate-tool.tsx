"use client";

import { BRAND_CONFIG } from "@xjobs/config";
import type { AcademyCertificateDto } from "@xjobs/contracts";
import { Award, CheckCircle2, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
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
  Select,
} from "./ui/client-ui";

export function AcademyCertificateTool({
  programs,
}: {
  programs: Array<{ id: string; title: string }>;
}) {
  const [programId, setProgramId] = useState(programs[0]?.id ?? "");
  const [participantName, setParticipantName] = useState("");
  const [email, setEmail] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [certificate, setCertificate] = useState<AcademyCertificateDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!programId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ certificate: AcademyCertificateDto }>(
        "/api/v1/academy/certificates/issue",
        {
          method: "POST",
          body: {
            programId,
            participantName: participantName.trim(),
            email: email.trim(),
          },
        },
      );
      setCertificate(res.certificate);
      setLookupCode(res.certificate.certificateCode);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not issue certificate.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lookupCode.trim()) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest<{ certificate: AcademyCertificateDto }>(
        `/api/v1/academy/certificates/${encodeURIComponent(lookupCode.trim())}`,
      );
      setCertificate(res.certificate);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Certificate code not found.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <section className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="h-5 w-5 text-crimson" />
            Automated Completion &amp; Participation Certificates
          </CardTitle>
          <CardDescription>
            Generate and verify SHA-256 stamped {BRAND_CONFIG.legalEntity} credentials for eligible
            Academy programmes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <Alert variant="error">{error}</Alert> : null}

          <form onSubmit={(e) => void handleIssue(e)} className="space-y-3">
            <Select
              label="Eligible Programme"
              value={programId}
              onChange={(e) => setProgramId(e.target.value)}
              options={programs.map((p) => ({ value: p.id, label: p.title }))}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Participant Full Name"
                required
                minLength={2}
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
              />
              <Input
                label="Participant Email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" disabled={!programId} isLoading={submitting}>
              Issue Verifiable Certificate
            </Button>
          </form>

          <form onSubmit={(e) => void handleVerify(e)} className="flex items-end gap-2 border-t border-border pt-3">
            <div className="flex-1">
              <Input
                label="Verify Existing Certificate Code"
                placeholder={`${BRAND_CONFIG.certificatePrefix}-2026-XXXXXXXX`}
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" isLoading={verifying}>
              <Search className="h-4 w-4" />
              Verify
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-navy/25 bg-surface-muted">
        <CardHeader>
          <CardTitle className="text-lg">Certificate Preview &amp; Verification Record</CardTitle>
          <CardDescription>
            Official {BRAND_CONFIG.productName} Academy credential record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {certificate ? (
            <div className="space-y-3 rounded-lg border-2 border-navy bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="navy">{certificate.certificateType}</Badge>
                <span className="font-mono text-xs font-semibold text-crimson">
                  {certificate.certificateCode}
                </span>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate">Awarded To</p>
                <p className="text-xl font-bold text-navy">{certificate.participantName}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-slate">Programme Completed</p>
                <p className="font-semibold text-ink">{certificate.programTitle}</p>
                <p className="text-xs text-slate">{certificate.trainingArea}</p>
              </div>
              <p className="text-xs text-slate">{certificate.accreditationNote}</p>
              <div className="border-t border-border pt-2 text-xs text-slate">
                <p className="flex items-center gap-1 font-medium text-navy">
                  <CheckCircle2 className="h-3.5 w-3.5 text-crimson" />
                  Issued {formatDate(certificate.issuedAt)}
                </p>
                <p className="mt-1 truncate font-mono text-[11px]">
                  SHA-256: {certificate.verificationHash}
                </p>
              </div>
            </div>
          ) : (
            <p className="py-10 text-center text-xs text-slate">
              Issue a certificate or enter a certificate code to verify authenticity.
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
