import { BRAND_CONFIG, FEATURE_FLAGS } from "@xjobs/config";
import type { PartnershipTierDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { CheckCircle2, Handshake } from "lucide-react";
import { FutureActivationForms } from "@/components/future-activation-forms";
import { serverFetchJson } from "@/lib/api-client";

export const dynamic = "force-dynamic";

export default async function PartnershipsPage() {
  const res = await serverFetchJson<{ items: PartnershipTierDto[] }>("/api/v1/partnerships/tiers");
  const tiers = res?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="navy">{BRAND_CONFIG.productName} Partnerships</Badge>
          <Badge variant="crimson">
            {FEATURE_FLAGS.partnershipsPortalV2
              ? "Partner Portal V2"
              : "Institutional & Ecosystem Intake"}
          </Badge>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
          Creating Opportunities Through Collaboration.
        </p>
        <h1 className="text-3xl font-bold text-navy">
          Partner with {BRAND_CONFIG.productName}
        </h1>
        <p className="text-sm text-slate">
          Structured collaboration tracks for Educational Institutions, Corporate Organizations,
          Training &amp; Professional Bodies, Government &amp; Development Institutions, and
          Nonprofit &amp; Community Organizations.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href="#partnership-intake"
            className="rounded-md bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover"
          >
            Become a Partner
          </a>
          <a
            href="#partnership-intake"
            className="rounded-md border border-navy px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint"
          >
            Submit Partnership Enquiry
          </a>
        </div>
      </div>

      {tiers.length === 0 ? (
        <Card className="bg-surface-muted">
          <CardHeader>
            <CardTitle className="text-lg">Institutional & Ecosystem Partnerships</CardTitle>
            <CardDescription>
              Partnership tier details are currently refreshing. Submit an enquiry or schedule a
              consultation below for Academic/NYSC placement collaborations, authorized
              accreditation tracks, industry associations, or technology integrations.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs text-ink">
            All strategic partnerships are governed directly by {BRAND_CONFIG.legalEntity}.
          </CardContent>
        </Card>
      ) : (
        <section className="grid gap-6 md:grid-cols-2">
          {tiers.map((tier) => (
            <Card key={tier.id}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline">{tier.partnerType}</Badge>
                  <Handshake className="h-4 w-4 text-crimson" />
                </div>
                <CardTitle className="pt-2 text-xl">{tier.title}</CardTitle>
                <CardDescription>{tier.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-xs text-ink">
                  {tier.benefits.map((benefit) => (
                    <li key={benefit} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      <div id="partnership-intake">
        <FutureActivationForms
          domain="partnerships"
          entityField="tierId"
          entityLabel="Select Partnership Tier"
          options={tiers.map((tier) => ({ id: tier.id, title: tier.title }))}
        />
      </div>
    </div>
  );
}
