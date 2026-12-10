import { BRAND_CONFIG } from "@xjobs/config";
import type {
  CareerServiceDto,
  PaginatedJobsResponse,
  PublicContentDto,
} from "@xjobs/contracts";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import {
  ArrowRight,
  Award,
  BriefcaseBusiness,
  Building2,
  FileText,
  GraduationCap,
  Handshake,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { HomeSearchForm } from "@/components/home-search-form";
import { JobCard } from "@/components/job-card";
import { serverFetchJson } from "@/lib/api-client";
import { formatCurrencyMinor } from "@/lib/format";
import { FALLBACK_PUBLIC_CONTENT } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [jobsRes, publicContent, careerRes] = await Promise.all([
    serverFetchJson<PaginatedJobsResponse>("/api/v1/jobs?limit=6"),
    serverFetchJson<PublicContentDto>("/api/v1/content/public"),
    serverFetchJson<{ items: CareerServiceDto[] }>("/api/v1/career-services"),
  ]);

  const featuredJobs = jobsRes?.items ?? [];
  const content = publicContent ?? FALLBACK_PUBLIC_CONTENT;
  const services = (careerRes?.items ?? []).slice(0, 3);

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border bg-gradient-to-br from-navy-hover via-navy to-royal text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "radial-gradient(circle at 85% 15%, rgba(213, 45, 58, 0.45), transparent 42%), radial-gradient(rgba(255, 255, 255, 0.22) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 24px 24px",
          }}
        />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="max-w-3xl space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="crimson">{BRAND_CONFIG.attribution}</Badge>
              <Badge variant="outline" className="border-white/30 bg-white/10 text-white">
                {BRAND_CONFIG.logoTagline}
              </Badge>
            </div>
            <p className="text-xs font-semibold uppercase tracking-widest text-white/85">
              {BRAND_CONFIG.launchCopy.heroHook}
            </p>
            <h1 className="text-3xl font-bold leading-[1.1] tracking-tight text-white sm:text-4xl lg:text-5xl">
              {BRAND_CONFIG.productName}: {BRAND_CONFIG.tagline}
            </h1>
            <p className="text-base leading-relaxed text-white/90 sm:text-lg">
              {BRAND_CONFIG.launchCopy.welcomeLine} Built for Nigerian job seekers, fast-growing
              SMEs, and large industrial enterprises—combining verified hiring, career services,
              core HRIS, biometric attendance, earned wage access, and automated Nigerian payroll.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/jobs"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-crimson px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-crimson-hover hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>Find Jobs</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link
                href="/employer"
                className="inline-flex min-h-11 items-center rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-navy shadow-sm transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Hire Talent
              </Link>
              <Link
                href="/academy"
                className="inline-flex min-h-11 items-center rounded-lg border border-white/40 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Explore Courses
              </Link>
              <Link
                href="/careers"
                className="inline-flex min-h-11 items-center rounded-lg border border-white/40 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Advance Your Career
              </Link>
            </div>
          </div>

          <div className="mt-8 text-ink">
            <HomeSearchForm />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 text-xs text-white/90">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
              <ShieldCheck aria-hidden="true" className="h-4 w-4 text-crimson" />
              CAC-verified employers
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
              <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-white/80" />
              All 36 States, Abuja (FCT) &amp; International/Remote
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
              NDPA 2023 compliant privacy controls
            </span>
          </div>
        </div>
      </section>

      {/* Unified NJ Product Suite */}
      <section className="cv-auto border-b border-border bg-surface-muted py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-7 max-w-3xl space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
              Unified {BRAND_CONFIG.shortCode} Suite · {BRAND_CONFIG.logoTagline}
            </p>
            <h2 className="text-2xl font-bold text-navy">
              Every Nigerian Work Stack Under {BRAND_CONFIG.productName}
            </h2>
            <p className="text-sm text-slate">{BRAND_CONFIG.launchCopy.originNote}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.values(BRAND_CONFIG.stacks).map((stack, index) => (
              <Card key={stack.code} interactive className="group bg-white">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={index % 2 === 0 ? "navy" : "crimson"}>{stack.code}</Badge>
                    {"altCode" in stack ? (
                      <span className="text-[11px] font-medium text-slate">{stack.altCode}</span>
                    ) : null}
                  </div>
                  <CardTitle className="pt-2 text-base">{stack.byTitle}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-xs leading-relaxed text-slate">{stack.summary}</p>
                  <Link
                    href={stack.href}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-crimson hover:underline"
                  >
                    <span>Explore {stack.code}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    />
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Jobs */}
      <section className="cv-auto mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-navy">Featured Opportunities</h2>
            <p className="text-sm text-slate">
              Approved roles across FinTech, Oil &amp; Gas, FMCG, Logistics, NYSC, and Remote teams.
            </p>
          </div>
          <Link
            href="/jobs"
            className="inline-flex items-center gap-1 text-sm font-semibold text-crimson hover:underline"
          >
            Browse all open jobs <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>

        {featuredJobs.length > 0 ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {featuredJobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        ) : (
          <Card>
            <CardContent className="py-8 text-center text-sm text-slate">
              Live job listings are loading or awaiting API connection. Visit the{" "}
              <Link href="/jobs" className="font-semibold text-navy underline">
                Jobs Board
              </Link>{" "}
              to search approved vacancies.
            </CardContent>
          </Card>
        )}
      </section>

      {/* SME & Enterprise Value Propositions */}
      <section className="cv-auto border-y border-border bg-surface-muted py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 max-w-2xl">
            <h2 className="text-2xl font-bold text-navy">
              Built for Nigerian SMEs, Large Industries &amp; Career Professionals
            </h2>
            <p className="mt-1 text-sm text-slate">
              Fast low-bandwidth pages, transparent Naira pricing, and verified hiring pipelines.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <Card interactive>
              <CardHeader>
                <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-crimson-tint text-crimson">
                  <BriefcaseBusiness aria-hidden="true" className="h-6 w-6" />
                </span>
                <CardTitle>For Candidates &amp; Graduates</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-slate">
                <p>
                  Upload PDF or DOCX CVs securely, track every application stage, configure instant job
                  alerts, and manage NDPA privacy consents anytime.
                </p>
                <Link href="/register" className="inline-block font-semibold text-navy hover:underline">
                  Create Candidate Account →
                </Link>
              </CardContent>
            </Card>

            <Card interactive>
              <CardHeader>
                <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-navy-tint text-navy">
                  <Building2 aria-hidden="true" className="h-6 w-6" />
                </span>
                <CardTitle>For SMEs &amp; Large Industries</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-slate">
                <p>
                  Complete CAC KYB verification, shortlist applicants with structured notes, or launch
                  bulk and project-based recruitment campaigns across Nigeria.
                </p>
                <Link href="/employer" className="inline-block font-semibold text-navy hover:underline">
                  Open Employer Portal →
                </Link>
              </CardContent>
            </Card>

            <Card interactive>
              <CardHeader>
                <span className="mb-2 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-crimson-tint text-crimson">
                  <Users aria-hidden="true" className="h-6 w-6" />
                </span>
                <CardTitle>Opt-In Talent &amp; Community</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-slate">
                <p>
                  Join the consent-gated Talent Directory and engage with {BRAND_CONFIG.legalEntity}{" "}
                  career guidance and hiring trend discussions.
                </p>
                <Link href="/talent" className="inline-block font-semibold text-navy hover:underline">
                  Explore Talent &amp; Community →
                </Link>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Career Services Teaser */}
      <section className="cv-auto mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-navy">Career Services Desk</h2>
            <p className="text-sm text-slate">
              ATS-ready CVs, cover letters, LinkedIn optimisation, interview coaching, and career counselling.
            </p>
          </div>
          <Link
            href="/careers"
            className="inline-flex items-center gap-1 text-sm font-semibold text-crimson hover:underline"
          >
            View all 6 services <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {services.length > 0 ? (
            services.map((service) => (
              <Card key={service.id} interactive>
                <CardHeader>
                  <span className="mb-1 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy-tint text-navy">
                    <FileText aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <CardTitle className="text-lg">{service.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-slate">{service.description}</p>
                  <div className="flex items-center justify-between pt-2">
                    <span className="font-bold tabular-nums text-navy">
                      {formatCurrencyMinor(service.priceMinor, service.currency)}
                    </span>
                    <Link href="/careers" className="font-semibold text-crimson hover:underline">
                      Order now →
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <Card className="md:col-span-3">
              <CardContent className="flex flex-wrap items-center justify-between gap-4 py-6 text-sm">
                <span>
                  Six specialized Career Services starting from ₦12,000 with Paystack, Flutterwave, and
                  verified invoices.
                </span>
                <Link href="/careers" className="font-semibold text-crimson hover:underline">
                  Explore Career Services →
                </Link>
              </CardContent>
            </Card>
          )}
        </div>
      </section>

      {/* Future-Activation Ecosystem Teaser */}
      <section className="cv-auto border-t border-border bg-surface-muted py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-navy">Workforce, Training &amp; Partnerships</h2>
              <p className="text-sm text-slate">{content.aboutBvodac.ownershipStatement}</p>
            </div>
            <Link href="/pricing" className="text-sm font-semibold text-navy hover:underline">
              View SME &amp; Enterprise Pricing →
            </Link>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <Card interactive>
              <CardHeader>
                <span className="mb-1 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy-tint text-navy">
                  <GraduationCap aria-hidden="true" className="h-5 w-5" />
                </span>
                <CardTitle>Academy</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-slate">
                <p>
                  Practical employability, HSE, and digital workforce tracks offering Certificates of
                  Participation/Completion and authorized partner accreditations.
                </p>
                <Link href="/academy" className="font-semibold text-crimson hover:underline">
                  Explore Academy →
                </Link>
              </CardContent>
            </Card>

            <Card interactive>
              <CardHeader>
                <span className="mb-1 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-crimson-tint text-crimson">
                  <Award aria-hidden="true" className="h-5 w-5" />
                </span>
                <CardTitle>HR Solutions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-slate">
                <p>
                  Nigerian Labour Act-aligned HR setup, staff handbooks, onboarding workflows,
                  performance management, and enterprise workforce planning.
                </p>
                <Link href="/hr-solutions" className="font-semibold text-crimson hover:underline">
                  Explore HR Solutions →
                </Link>
              </CardContent>
            </Card>

            <Card interactive>
              <CardHeader>
                <span className="mb-1 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy-tint text-navy">
                  <Handshake aria-hidden="true" className="h-5 w-5" />
                </span>
                <CardTitle>Partnerships</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-slate">
                <p>
                  Collaborate with {BRAND_CONFIG.legalEntity} across NYSC/university pipelines,
                  accreditation bodies, industry associations, and technology integrations.
                </p>
                <Link href="/partnerships" className="font-semibold text-crimson hover:underline">
                  Partner with Us →
                </Link>
              </CardContent>
            </Card>
          </div>
          <div className="mt-8 rounded-2xl border border-navy/15 bg-white p-6 shadow-[0_4px_16px_rgba(20,39,78,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <Badge variant="crimson">{BRAND_CONFIG.communityHashtag}</Badge>
                <h3 className="text-lg font-bold text-navy">
                  I Am Ambitious. I Am Prepared. I Am Ready. I Am {BRAND_CONFIG.logoName} Talent.
                </h3>
                <p className="text-sm text-slate">
                  Every career has a story and every opportunity has a beginning. Join our Talent
                  Network and professional community.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/talent"
                  className="inline-flex min-h-10 items-center rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-hover"
                >
                  Join the Community
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-10 items-center rounded-lg bg-crimson px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-crimson-hover"
                >
                  Start Your Journey
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
