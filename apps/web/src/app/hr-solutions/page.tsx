import { BRAND_CONFIG, FEATURE_FLAGS } from "@xjobs/config";
import type { HrPackageDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { CheckCircle2, Layers, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FutureActivationForms } from "@/components/future-activation-forms";
import { serverFetchJson } from "@/lib/api-client";
import { formatCurrencyMinor } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.stacks.pay.byTitle} & ${BRAND_CONFIG.stacks.core.byTitle} — HRIS, Payroll, EWA & Attendance`,
  },
};

const FRAPPE_NG_CAPABILITIES = [
  {
    id: "nj-core",
    stackCode: BRAND_CONFIG.stacks.core.code,
    title: BRAND_CONFIG.stacks.core.byTitle,
    detail: BRAND_CONFIG.stacks.core.summary,
  },
  {
    id: "nj-pay",
    stackCode: BRAND_CONFIG.stacks.pay.code,
    title: BRAND_CONFIG.stacks.pay.byTitle,
    detail:
      "Minimum-wage exemption (<= NGN 70k/mo), NTA 2025 6-band progressive PAYE (0% to 25%), Rent Relief (20% up to NGN 500k), PenCom (8% EE / 10% ER) + Group Life (3x), NHF (2.5%), NHIA, NSITF (1%), ITF (1%), and bank/Remita schedules.",
  },
  {
    id: "nj-flex",
    stackCode: BRAND_CONFIG.stacks.flex.code,
    title: BRAND_CONFIG.stacks.flex.byTitle,
    detail:
      "Earned Wage Access (salary advances), staff loans, benefits administration, and mobile employee self-service payslips.",
  },
  {
    id: "nj-time",
    stackCode: BRAND_CONFIG.stacks.time.code,
    title: BRAND_CONFIG.stacks.time.byTitle,
    detail:
      "Biometric ZKTeco & GPS/geofenced clock-ins, shift rosters, Nigerian 2026 holiday calendar, and frontline/hybrid attendance tracking.",
  },
  {
    id: "nj-pulse",
    stackCode: BRAND_CONFIG.stacks.pulse.code,
    title: BRAND_CONFIG.stacks.pulse.byTitle,
    detail:
      `360-degree KPI/OKR performance appraisals, employee engagement, and ${BRAND_CONFIG.stacks.hire.code}-to-onboard sync.`,
  },
];

export default async function HrSolutionsPage() {
  const res = await serverFetchJson<{ items: HrPackageDto[] }>("/api/v1/hr-solutions/packages");
  const packages = res?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="navy">{BRAND_CONFIG.stacks.core.byTitle}</Badge>
          <Badge variant="crimson">{BRAND_CONFIG.stacks.pay.byTitle}</Badge>
          <Badge variant="outline">
            {FEATURE_FLAGS.hrSolutionsSelfServeBilling
              ? "Self-Serve Active"
              : "Advisory & Managed Frappe HRIS"}
          </Badge>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
          {BRAND_CONFIG.launchCopy.heroHook}
        </p>
        <h1 className="text-3xl font-bold text-navy">
          HR Setup, Policies, Handbooks, Workforce Planning &amp; Automated Nigerian Payroll
        </h1>
        <p className="text-sm text-slate">
          {BRAND_CONFIG.launchCopy.welcomeLine} Practical Nigerian HR foundations by{" "}
          {BRAND_CONFIG.legalEntity}: HR department setup, policies and employee handbooks,
          recruitment process development, onboarding, performance management, employee relations,
          and managed Frappe HRIS &amp; payroll.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href="#hr-packages"
            className="rounded-md bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover"
          >
            Explore HR Services
          </a>
          <a
            href="#hr-enquiry"
            className="rounded-md bg-crimson px-3.5 py-2 text-xs font-semibold text-white hover:bg-crimson-hover"
          >
            Request HR Consultation
          </a>
          <Link
            href="/contact"
            className="rounded-md border border-navy px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint"
          >
            Contact Our Team
          </Link>
        </div>
      </div>

      {/* Managed Frappe HR Nigeria Stack Showcase */}
      <Card className="border-navy/25 bg-surface-muted">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <ShieldCheck className="h-5 w-5 text-crimson" />
            {BRAND_CONFIG.productName} Workforce &amp; Nigerian Payroll Stack (Zero Per-Seat Licensing)
          </CardTitle>
          <CardDescription>
            Full open-source enterprise HR stack localized for Nigerian SMEs and large industries.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FRAPPE_NG_CAPABILITIES.map((cap) => (
            <div
              key={cap.id}
              id={cap.id}
              className="scroll-mt-24 rounded-lg border border-border bg-white p-4"
            >
              <Badge variant="navy" className="mb-2">
                {cap.stackCode}
              </Badge>
              <h3 className="text-sm font-bold text-navy">{cap.title}</h3>
              <p className="mt-1.5 text-xs text-slate">{cap.detail}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div id="hr-packages">
        {packages.length === 0 ? (
          <Card className="bg-surface-muted">
            <CardHeader>
              <CardTitle className="text-lg">SME &amp; Enterprise HR Advisory Scope</CardTitle>
              <CardDescription>
                Package catalogue details are currently refreshing. Use the enquiry or advisory
                booking form below to request tailored support for HR setup, policies, employee
                handbooks, onboarding, performance management, or Frappe HR payroll deployment.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-ink">
              Delivered by {BRAND_CONFIG.legalEntity} HR specialists across Nigeria for growing SMEs
              and large multi-site enterprises.
            </CardContent>
          </Card>
        ) : (
          <section className="grid gap-6 md:grid-cols-2">
            {packages.map((pkg) => (
              <Card key={pkg.id}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={pkg.targetSegment === "ENTERPRISE" ? "crimson" : "navy"}>
                      {pkg.targetSegment}
                    </Badge>
                    <Layers className="h-4 w-4 text-navy" />
                  </div>
                  <CardTitle className="pt-2 text-xl">{pkg.title}</CardTitle>
                  <CardDescription>{pkg.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <ul className="space-y-1.5 text-xs text-ink">
                    {pkg.scopePillars.map((pillar) => (
                      <li key={pillar} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crimson" />
                        <span>{pillar}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="pt-2 font-bold text-navy">
                    {pkg.startingPriceMinor !== null
                      ? `From ${formatCurrencyMinor(pkg.startingPriceMinor, pkg.currency)}`
                      : "Custom Enterprise Retainer"}
                  </p>
                </CardContent>
              </Card>
            ))}
          </section>
        )}
      </div>

      <div id="hr-enquiry">
        <FutureActivationForms
          domain="hr-solutions"
          entityField="packageId"
          entityLabel="Select HR Solutions Package"
          options={packages.map((pkg) => ({ id: pkg.id, title: pkg.title }))}
        />
      </div>
    </div>
  );
}
