import { BRAND_CONFIG } from "@xjobs/config";
import type { CareerServiceDto, PublicContentDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { serverFetchJson } from "@/lib/api-client";
import { formatCurrencyMinor } from "@/lib/format";
import { FALLBACK_PUBLIC_CONTENT } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.productName} Pricing — ${BRAND_CONFIG.logoTagline}`,
  },
};

export default async function PricingPage() {
  const [contentRes, careerRes] = await Promise.all([
    serverFetchJson<PublicContentDto>("/api/v1/content/public"),
    serverFetchJson<{ items: CareerServiceDto[] }>("/api/v1/career-services"),
  ]);

  const content = contentRes ?? FALLBACK_PUBLIC_CONTENT;
  const services = careerRes?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-12 px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl space-y-3">
        <Badge variant="navy">Transparent Naira Pricing</Badge>
        <h1 className="text-3xl font-bold text-navy">
          Employer Plans & Career Services on {BRAND_CONFIG.productName}
        </h1>
        <p className="text-sm text-slate">
          Designed for Nigerian SMEs, large enterprises, and individual professionals—with sequential{" "}
          {BRAND_CONFIG.legalEntity} invoices issued on verified payments.
        </p>
      </div>

      <section aria-labelledby="employer-tiers-heading" className="space-y-6">
        <h2 id="employer-tiers-heading" className="text-2xl font-bold text-navy">
          Employer Subscription Plans
        </h2>
        <div className="grid gap-6 md:grid-cols-3">
          {content.pricing.map((plan) => (
            <Card key={plan.tier} className="flex flex-col justify-between">
              <CardHeader>
                <Badge variant={plan.tier.includes("Enterprise") ? "crimson" : "navy"} className="w-fit">
                  {plan.segment}
                </Badge>
                <CardTitle className="pt-2 text-xl">{plan.tier}</CardTitle>
                <p className="text-2xl font-bold text-navy">{plan.priceLabel}</p>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-ink">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-crimson" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter>
                <Link
                  href="/employer"
                  className="inline-flex w-full items-center justify-center rounded-md bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy-hover"
                >
                  Manage Plan in Employer Portal
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="career-pricing-heading" className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="career-pricing-heading" className="text-2xl font-bold text-navy">
              Career Services Pricing
            </h2>
            <p className="text-sm text-slate">
              Fixed-fee career services with clear turnaround times and delivery tracking.
            </p>
          </div>
          <Link href="/careers" className="text-sm font-semibold text-crimson hover:underline">
            Order Career Service →
          </Link>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-surface-muted text-xs uppercase text-slate">
              <tr>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Turnaround</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {services.length > 0 ? (
                services.map((service) => (
                  <tr key={service.id}>
                    <td className="px-4 py-3 font-medium text-navy">{service.title}</td>
                    <td className="px-4 py-3 text-slate">{service.turnaroundDays} business days</td>
                    <td className="px-4 py-3 font-semibold text-ink">
                      {formatCurrencyMinor(service.priceMinor, service.currency)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href="/careers" className="font-semibold text-crimson hover:underline">
                        Order
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate">
                    Visit <Link href="/careers" className="underline text-navy">Career Services</Link>{" "}
                    for live catalogue pricing.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
