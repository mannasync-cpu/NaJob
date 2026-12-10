import { BRAND_CONFIG } from "@xjobs/config";
import type { PublicContentDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { serverFetchJson } from "@/lib/api-client";
import { FALLBACK_PUBLIC_CONTENT } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const content =
    (await serverFetchJson<PublicContentDto>("/api/v1/content/public")) ?? FALLBACK_PUBLIC_CONTENT;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Badge variant="neutral">Version {content.terms.version}</Badge>
        <h1 className="text-3xl font-bold text-navy">
          Terms of Service — {BRAND_CONFIG.productName}
        </h1>
        <p className="text-xs text-slate">
          Effective / Updated: {content.terms.updatedAt} · Controller: {BRAND_CONFIG.legalEntity}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Platform Usage & Governance Terms</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm leading-relaxed text-ink">
          <p>{content.terms.summary}</p>
          <p>
            1. <strong>Employer KYB Verification:</strong> Employers must submit authentic Corporate
            Affairs Commission (CAC) registration details before posting public vacancies on{" "}
            {BRAND_CONFIG.productName}.
          </p>
          <p>
            2. <strong>Candidate Conduct & Upload Security:</strong> Uploaded CVs must be authentic PDF
            or DOCX files within the 5 MB limit and belong to the submitting candidate.
          </p>
          <p>
            3. <strong>Payments, Invoices & Refunds:</strong> All Career Services, Employer
            Subscriptions, and Bulk Recruitment invoices are verified server-side and issued under{" "}
            {BRAND_CONFIG.legalEntity} billing rules.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
