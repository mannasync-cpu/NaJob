import { BRAND_CONFIG } from "@xjobs/config";
import type { PublicContentDto } from "@xjobs/contracts";
import Link from "next/link";
import { FaqAccordion } from "@/components/faq-accordion";
import { serverFetchJson } from "@/lib/api-client";
import { FALLBACK_PUBLIC_CONTENT } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

export default async function FaqPage() {
  const content =
    (await serverFetchJson<PublicContentDto>("/api/v1/content/public")) ?? FALLBACK_PUBLIC_CONTENT;

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-navy">Frequently Asked Questions</h1>
        <p className="text-sm text-slate">
          Answers on {BRAND_CONFIG.productName} candidate applications, employer KYB verification,
          payments, and NDPA 2023 compliance.
        </p>
      </div>

      <FaqAccordion items={content.faq} />

      <div className="rounded-lg border border-border bg-surface-muted p-5 text-sm text-ink">
        Still have a question?{" "}
        <Link href="/contact" className="font-semibold text-crimson hover:underline">
          Contact the {BRAND_CONFIG.legalEntity} support team →
        </Link>
      </div>
    </div>
  );
}
