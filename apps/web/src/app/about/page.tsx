import { BRAND_CONFIG } from "@xjobs/config";
import type { PublicContentDto } from "@xjobs/contracts";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import Link from "next/link";
import { serverFetchJson } from "@/lib/api-client";
import { FALLBACK_PUBLIC_CONTENT } from "@/lib/public-fallback";

export const dynamic = "force-dynamic";

const CORE_VALUES = [
  {
    name: "Integrity",
    detail: "Building trust through ethical practices, transparency, and accountability.",
  },
  {
    name: "Excellence",
    detail: "Striving for quality and professionalism in our services and relationships.",
  },
  {
    name: "Innovation",
    detail: "Embracing technology and creative solutions to address evolving workforce needs.",
  },
  {
    name: "Opportunity",
    detail: "Promoting access to employment, learning, and professional advancement.",
  },
  {
    name: "Empowerment",
    detail: "Equipping individuals and organizations with resources to achieve their potential.",
  },
  {
    name: "Collaboration",
    detail: "Building meaningful partnerships that create shared value.",
  },
];

export default async function AboutPage() {
  const content =
    (await serverFetchJson<PublicContentDto>("/api/v1/content/public")) ?? FALLBACK_PUBLIC_CONTENT;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="space-y-3">
        <Badge variant="navy">{BRAND_CONFIG.attribution}</Badge>
        <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
          Building Opportunities. Developing Potential.
        </p>
        <h1 className="text-3xl font-bold text-navy">{content.aboutBvodac.headline}</h1>
        <p className="text-base text-ink">{content.aboutBvodac.summary}</p>
        <p className="text-sm text-slate">
          Built around three core priorities: <strong>access to opportunity</strong>,{" "}
          <strong>professional development</strong>, and{" "}
          <strong>effective human capital management</strong>.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Our Vision</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate">
            To become a trusted and innovative African platform for employment, talent development,
            and human capital solutions, connecting people and organizations with opportunities for
            sustainable growth.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Our Mission</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate">{content.aboutBvodac.mission}</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Our Core Values</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CORE_VALUES.map((val) => (
            <div key={val.name} className="rounded-lg border border-border bg-surface-muted p-4">
              <p className="font-bold text-navy">{val.name}</p>
              <p className="mt-1 text-xs text-slate">{val.detail}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Our Promise</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate">
            To connect talent with opportunity while supporting the continuous development of
            individuals, businesses, and communities.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ownership &amp; Governance</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate">
            {content.aboutBvodac.ownershipStatement}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-surface-muted p-6">
        <Link
          href="/jobs"
          className="rounded-md bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy-hover"
        >
          Browse Jobs
        </Link>
        <Link
          href="/partnerships"
          className="rounded-md border border-navy px-4 py-2 text-sm font-medium text-navy hover:bg-navy-tint"
        >
          Explore Partnerships
        </Link>
        <Link
          href="/contact"
          className="rounded-md bg-crimson px-4 py-2 text-sm font-medium text-white hover:bg-crimson-hover"
        >
          Contact {BRAND_CONFIG.legalEntity}
        </Link>
      </div>
    </div>
  );
}
