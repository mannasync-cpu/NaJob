import { BRAND_CONFIG } from "@xjobs/config";
import type { CommunityPostDto, TalentProfilePublicDto } from "@xjobs/contracts";
import { Badge, Card, CardContent } from "@/components/ui/client-ui";
import type { Metadata } from "next";
import Link from "next/link";
import { TalentCommunityHub } from "@/components/talent-community-hub";
import { serverFetchJson } from "@/lib/api-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.stacks.pulse.byTitle} — Performance, Talent Network & Engagement`,
  },
};

const TALENT_ELIGIBILITY = [
  "Graduates & early-career professionals",
  "Experienced professionals",
  "Managers & executives",
  "Freelancers & consultants",
  "Remote workers",
  "Skilled technical professionals",
  "Career explorers",
];

export default async function TalentPage() {
  const [talentRes, postsRes] = await Promise.all([
    serverFetchJson<{ items: TalentProfilePublicDto[] }>("/api/v1/talent-network"),
    serverFetchJson<{ items: CommunityPostDto[] }>("/api/v1/community/posts"),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
            Be Seen. Be Connected. Be Ready.
          </p>
          <h1 className="text-3xl font-bold text-navy">
            {BRAND_CONFIG.productName} Talent Network &amp; Community
          </h1>
          <p className="text-sm text-slate">
            Not every opportunity begins with an advertised vacancy. Discover NDPA opt-in
            professionals across Nigeria and participate in {BRAND_CONFIG.legalEntity} career,
            industry, and hiring discussions.
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {TALENT_ELIGIBILITY.map((segment) => (
              <Badge key={segment} variant="outline">
                {segment}
              </Badge>
            ))}
          </div>
        </div>

        <Card className="border-navy bg-navy text-white">
          <CardContent className="space-y-3 p-5">
            <Badge variant="crimson">{BRAND_CONFIG.communityHashtag}</Badge>
            <h2 className="text-lg font-bold text-white">
              I Am Ambitious. I Am Prepared. I Am Ready. I Am {BRAND_CONFIG.logoName} Talent.
            </h2>
            <p className="text-xs text-white/85">
              Every career has a story. Every opportunity has a beginning. Create your profile to
              join Nigeria&apos;s growing talent community.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/register"
                className="rounded-md bg-crimson px-3 py-1.5 text-xs font-semibold text-white hover:bg-crimson-hover"
              >
                Join the Talent Network
              </Link>
              <Link
                href="/candidate"
                className="rounded-md border border-white/40 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
              >
                Create Your Profile
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      <TalentCommunityHub
        initialTalent={talentRes?.items ?? []}
        initialPosts={postsRes?.items ?? []}
      />
    </div>
  );
}
