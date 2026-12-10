import { BRAND_CONFIG } from "@xjobs/config";
import type { JobSummaryDto } from "@xjobs/contracts";
import { Badge, Button, Card, CardContent, Input, SkeletonCard } from "@xjobs/ui";
import {
  ArrowRight,
  Award,
  Briefcase,
  Building2,
  GraduationCap,
  Handshake,
  MessageSquare,
  Search,
  Users,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { JobCard } from "../components/JobCard";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isJobSummaryArray } from "../lib/storage";

export interface HomeScreenProps {
  onNavigate: (route: MobileRoute, params?: { jobId?: string; q?: string }) => void;
}

const MOBILE_QUICK_CHIPS = ["Lagos", "Abuja", "Remote", "FinTech", "NYSC"] as const;

export function HomeScreen({ onNavigate }: HomeScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [query, setQuery] = useState("");
  const [featuredJobs, setFeaturedJobs] = useState<JobSummaryDto[]>(() => {
    return cacheGet<JobSummaryDto[]>("home.jobs", isJobSummaryArray)?.data ?? [];
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .searchJobs({ limit: 4, page: 1 })
      .then((res) => {
        if (!active) return;
        setFeaturedJobs(res.items);
        cacheSet("home.jobs", res.items);
        markOnlineSync();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.isNetworkError) {
          const cached = cacheGet<JobSummaryDto[]>("home.jobs", isJobSummaryArray);
          if (cached) setFeaturedJobs(cached.data);
          markOfflineFallback(cached?.cachedAt ?? null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retryTick, markOnlineSync, markOfflineFallback]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    onNavigate("jobs", { q: query.trim() });
  };

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0F1E3D] via-[#14274E] to-[#1E3A8A] p-5 text-[#FFFFFF] shadow-[0_12px_28px_rgba(20,39,78,0.2)]">
        <Badge variant="crimson" className="mb-2.5">
          {BRAND_CONFIG.logoTagline} · {BRAND_CONFIG.attribution}
        </Badge>
        <h1 className="font-heading text-xl font-bold leading-snug">
          {BRAND_CONFIG.productName} — {BRAND_CONFIG.tagline}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#E8EDF5]">
          {BRAND_CONFIG.launchCopy.heroHook} Verified hiring, core HRIS, attendance, earned wage
          access, and Nigerian payroll.
        </p>

        <form onSubmit={handleSearch} className="mt-4 flex gap-2">
          <div className="flex-1">
            <Input
              label="Quick job search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Role, skill, or state (e.g. Lagos)..."
              className="bg-[#FFFFFF] text-[#252B36]"
            />
          </div>
          <div className="self-end">
            <Button type="submit" variant="accent" aria-label="Search jobs">
              <Search aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </form>

        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          {MOBILE_QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => onNavigate("jobs", { q: chip })}
              className="shrink-0 cursor-pointer rounded-full border border-[#FFFFFF]/25 bg-[#FFFFFF]/10 px-3 py-1 text-[11px] font-medium text-[#FFFFFF] transition-colors hover:bg-[#FFFFFF]/20"
            >
              {chip}
            </button>
          ))}
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => onNavigate("jobs")}>
            Browse All Jobs
          </Button>
          {user?.role === "EMPLOYER" ? (
            <Button variant="accent" size="sm" onClick={() => onNavigate("employer-jobs")}>
              Employer Portal
            </Button>
          ) : (
            <Button variant="accent" size="sm" onClick={() => onNavigate("careers")}>
              Career Services
            </Button>
          )}
          {!user ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate("auth")}
              className="border-[#FFFFFF] bg-transparent text-[#FFFFFF] hover:bg-[#0F1E3D]"
            >
              Sign In / Join
            </Button>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-base font-semibold text-[#14274E]">
            Featured Opportunities
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("jobs")}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#D52D3A] hover:underline"
          >
            See all <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </div>

        {loading && featuredJobs.length === 0 ? (
          <div role="status" aria-label="Loading featured opportunities" className="space-y-3">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : featuredJobs.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="No jobs loaded yet"
            description="Connect to the API or tap below to search open roles."
            actionLabel="Open Jobs Marketplace"
            onAction={() => onNavigate("jobs")}
          />
        ) : (
          <div className="space-y-3">
            {featuredJobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                onSelect={(id) => onNavigate("job-detail", { jobId: id })}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2.5">
        <h2 className="font-heading text-base font-semibold text-[#14274E]">
          Explore {BRAND_CONFIG.productName} Ecosystem
        </h2>
        <div className="grid grid-cols-2 gap-2.5">
          <QuickTile
            icon={Award}
            title="Career Services"
            subtitle={`${BRAND_CONFIG.stacks.hire.code} · ATS CVs & coaching`}
            onClick={() => onNavigate("careers")}
          />
          <QuickTile
            icon={Users}
            title="Talent Network"
            subtitle={`${BRAND_CONFIG.stacks.pulse.code} · Opt-in directory`}
            onClick={() => onNavigate("talent")}
          />
          <QuickTile
            icon={GraduationCap}
            title="Academy"
            subtitle={`${BRAND_CONFIG.logoName} · Workforce training`}
            onClick={() => onNavigate("academy")}
          />
          <QuickTile
            icon={Building2}
            title="HR Solutions"
            subtitle={`${BRAND_CONFIG.stacks.core.code}, ${BRAND_CONFIG.stacks.pay.code}, ${BRAND_CONFIG.stacks.flex.code} & ${BRAND_CONFIG.stacks.time.code}`}
            onClick={() => onNavigate("hr-solutions")}
          />
          <QuickTile
            icon={Handshake}
            title="Partnerships"
            subtitle={`${BRAND_CONFIG.logoName} · Strategic alliances`}
            onClick={() => onNavigate("partnerships")}
          />
          <QuickTile
            icon={MessageSquare}
            title="Community"
            subtitle={`${BRAND_CONFIG.stacks.pulse.code} · Insights & discussions`}
            onClick={() => onNavigate("community")}
          />
        </div>
      </section>

      <Card interactive>
        <CardContent className="flex items-center justify-between gap-3 p-4">
          <div className="text-xs text-[#64748B]">
            <p className="font-semibold text-[#14274E]">About {BRAND_CONFIG.legalEntity}</p>
            <p>Pricing, FAQ, Terms, Contact &amp; NDPA 2023 Privacy</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => onNavigate("public-info")}>
            Info &amp; Support
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function QuickTile({
  icon: Icon,
  title,
  subtitle,
  onClick,
}: {
  icon: typeof Award;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[88px] cursor-pointer flex-col items-start gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 text-left shadow-[0_1px_2px_rgba(20,39,78,0.06)] transition-all duration-150 hover:border-[#14274E]/35 hover:bg-[#F3F5F8] active:scale-[0.98]"
    >
      <span
        aria-hidden="true"
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#D52D3A]"
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="font-heading text-sm font-semibold text-[#14274E]">{title}</span>
      <span className="text-[11px] leading-snug text-[#64748B]">{subtitle}</span>
    </button>
  );
}
