import { BRAND_CONFIG, FEATURE_FLAGS } from "@xjobs/config";
import type { AcademyProgramDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { Award, BookOpen, Clock, Laptop } from "lucide-react";
import type { Metadata } from "next";
import { AcademyCertificateTool } from "@/components/academy-certificate-tool";
import { FutureActivationForms } from "@/components/future-activation-forms";
import { serverFetchJson } from "@/lib/api-client";
import { formatCurrencyMinor, formatEnumLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.logoName} Academy — Workforce Upskilling & Certificates`,
  },
};

const ACADEMY_TRAINING_AREAS = [
  "Leadership & Management Development",
  "Human Resource Management",
  "Project & Programme Management",
  "Business Development & Entrepreneurship",
  "Customer Service & Client Relationship Management",
  "Digital Skills & Workplace Technology",
  "Employability & Career Readiness",
  "Administrative & Office Management",
  "Corporate Training & Capacity Building",
];

const DELIVERY_MODES_SUMMARY = [
  "Virtual instructor-led classes",
  "Physical workshops and seminars",
  "Self-paced online courses (Frappe LMS)",
  "Corporate and institutional training",
  "Webinars and masterclasses",
  "Professional development programmes",
];

export default async function AcademyPage() {
  const res = await serverFetchJson<{ items: AcademyProgramDto[] }>("/api/v1/academy/programs");
  const programs = res?.items ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
      <div className="max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="navy">{BRAND_CONFIG.productName} Academy</Badge>
          <Badge variant="crimson">
            {FEATURE_FLAGS.academyLmsFullMode ? "Full LMS Active" : "Cohort, LMS & Certificate Portal"}
          </Badge>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
          Learn. Develop. Excel. — Develop Skills That Open Doors
        </p>
        <h1 className="text-3xl font-bold text-navy">
          Workforce Training, Upskilling &amp; Certification Framing
        </h1>
        <p className="text-sm text-slate">
          Practical Nigerian employability, leadership, HR, project management, digital skills, and
          corporate capacity tracks delivered online, in-person, or self-paced via Frappe LMS.
          Graduates receive a <strong>Certificate of Participation / Completion</strong> issued by{" "}
          {BRAND_CONFIG.legalEntity}; external regulatory or professional accreditation is offered
          only through formally authorized partner arrangements.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href="#academy-catalogue"
            className="rounded-md bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover"
          >
            Explore Courses
          </a>
          <a
            href="#academy-enquiry"
            className="rounded-md bg-crimson px-3.5 py-2 text-xs font-semibold text-white hover:bg-crimson-hover"
          >
            Join a Training / Request Corporate Training
          </a>
        </div>
      </div>

      {/* 9 Training Areas & 6 Delivery Modes */}
      <section className="grid gap-6 md:grid-cols-2">
        <Card className="bg-surface-muted">
          <CardHeader>
            <CardTitle className="text-lg">9 Core Training Areas</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {ACADEMY_TRAINING_AREAS.map((area) => (
              <Badge key={area} variant="navy">
                {area}
              </Badge>
            ))}
          </CardContent>
        </Card>
        <Card className="bg-surface-muted">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Laptop className="h-4 w-4 text-crimson" />
              How You Can Learn (6 Flexible Modes)
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-xs text-ink">
            {DELIVERY_MODES_SUMMARY.map((mode) => (
              <div key={mode} className="rounded border border-border bg-white px-3 py-2 font-medium">
                {mode}
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <div id="academy-catalogue">
        {programs.length === 0 ? (
          <Card className="bg-surface-muted">
            <CardHeader>
              <CardTitle className="text-lg">Upcoming Cohorts &amp; Corporate Training</CardTitle>
              <CardDescription>
                Live {BRAND_CONFIG.productName} Academy schedules are currently refreshing. You can
                still submit an enquiry or cohort booking request below for all 9 training tracks.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-ink">
              All participants receive a {BRAND_CONFIG.legalEntity} Certificate of Participation /
              Completion; external accreditation is offered exclusively through authorized partner
              arrangements.
            </CardContent>
          </Card>
        ) : (
          <section className="grid gap-6 md:grid-cols-2">
            {programs.map((program) => (
              <Card key={program.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="outline">{program.trainingArea}</Badge>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate">
                      <Clock className="h-3.5 w-3.5 text-navy" />
                      {program.durationWeeks} weeks
                    </span>
                  </div>
                  <CardTitle className="pt-2 text-xl">{program.title}</CardTitle>
                  <CardDescription>{program.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex flex-wrap gap-1.5">
                    {program.deliveryModes.map((mode) => (
                      <Badge key={mode} variant="neutral">
                        {formatEnumLabel(mode)}
                      </Badge>
                    ))}
                  </div>
                  <p className="flex items-start gap-2 text-xs text-navy">
                    <Award className="mt-0.5 h-4 w-4 shrink-0 text-crimson" />
                    <span>
                      <strong>Credential:</strong> {program.certificateType} —{" "}
                      {program.accreditationNote}
                    </span>
                  </p>
                  <p className="flex items-center gap-2 font-bold text-navy">
                    <BookOpen className="h-4 w-4 text-navy" />
                    {program.priceMinor !== null
                      ? formatCurrencyMinor(program.priceMinor, program.currency)
                      : "Custom Corporate Cohort Pricing"}
                  </p>
                </CardContent>
              </Card>
            ))}
          </section>
        )}
      </div>

      <AcademyCertificateTool
        programs={programs.map((p) => ({ id: p.id, title: p.title }))}
      />

      <div id="academy-enquiry">
        <FutureActivationForms
          domain="academy"
          entityField="programId"
          entityLabel="Select Training Program"
          options={programs.map((p) => ({
            id: p.id,
            title: p.title,
            deliveryModes: p.deliveryModes,
          }))}
        />
      </div>
    </div>
  );
}
