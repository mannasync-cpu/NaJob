import { BRAND_CONFIG } from "@xjobs/config";
import type { PrivacyNoticeDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import Link from "next/link";
import { serverFetchJson } from "@/lib/api-client";
import { FALLBACK_PRIVACY_NOTICE } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const notice =
    (await serverFetchJson<PrivacyNoticeDto>("/api/v1/ndpa/privacy-notice")) ??
    FALLBACK_PRIVACY_NOTICE;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="space-y-3">
        <Badge variant="navy">NDPA 2023 Compliance · Version {notice.version}</Badge>
        <h1 className="text-3xl font-bold text-navy">
          Privacy Notice — {BRAND_CONFIG.productName}
        </h1>
        <p className="text-xs text-slate">
          Effective Date: {notice.effectiveDate} · Data Controller: {notice.controller} · Contact:{" "}
          <a href={`mailto:${notice.privacyEmail}`} className="underline text-navy">
            {notice.privacyEmail}
          </a>
        </p>
        <p className="text-sm leading-relaxed text-ink">{notice.summary}</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Lawful Bases for Processing</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-2 pl-5 text-sm text-ink">
              {notice.lawfulBases.map((basis) => (
                <li key={basis}>{basis}</li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your Data Subject Rights</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="list-disc space-y-2 pl-5 text-sm text-ink">
              {notice.subjectRights.map((right) => (
                <li key={right}>{right}</li>
              ))}
            </ul>
            <p className="pt-2 text-xs text-slate">
              Signed-in users can manage unbundled consents or trigger self-service account erasure
              directly in the{" "}
              <Link href="/candidate" className="font-semibold text-crimson underline">
                Candidate Portal Privacy & Deletion tab
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Data Retention Schedule</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-surface-muted text-xs uppercase text-slate">
              <tr>
                <th className="px-4 py-3">Data Category</th>
                <th className="px-4 py-3">Retention Period</th>
                <th className="px-4 py-3">Lawful Basis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notice.retentionSchedule.map((row) => (
                <tr key={row.category}>
                  <td className="px-4 py-3 font-medium text-navy">{row.category}</td>
                  <td className="px-4 py-3 text-ink">{row.period}</td>
                  <td className="px-4 py-3 text-slate">{row.basis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
