import { BRAND_CONFIG } from "@xjobs/config";
import { Badge, Button, cn } from "@xjobs/ui";
import {
  Award,
  Bell,
  Bookmark,
  Briefcase,
  Building2,
  CreditCard,
  FileText,
  GraduationCap,
  Handshake,
  Home,
  Info,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Receipt,
  ShieldCheck,
  User,
  Users,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import type { MobileRoute } from "../lib/routes";
import { OfflineBanner } from "./OfflineBanner";

export interface MobileShellProps {
  currentRoute: MobileRoute;
  onNavigate: (route: MobileRoute) => void;
  children: ReactNode;
}

interface TabItem {
  id: string;
  label: string;
  route?: MobileRoute;
  icon: typeof Home;
  isMore?: boolean;
}

export function MobileShell({ currentRoute, onNavigate, children }: MobileShellProps) {
  const { user, logout } = useAuth();
  const { isOfflineFallback, lastCachedAt, triggerRetry } = useNetwork();
  const [moreOpen, setMoreOpen] = useState(false);
  const closeDrawerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeDrawerRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [moreOpen]);

  const isEmployer = user?.role === "EMPLOYER";
  const isCandidate = user?.role === "CANDIDATE";

  const tabs: TabItem[] = isEmployer
    ? [
        { id: "overview", label: "Overview", route: "employer-overview", icon: LayoutDashboard },
        { id: "emp-jobs", label: "Jobs", route: "employer-jobs", icon: Briefcase },
        { id: "applicants", label: "Applicants", route: "employer-applicants", icon: Users },
        { id: "billing", label: "Billing", route: "employer-billing", icon: CreditCard },
        { id: "more", label: "More", icon: Menu, isMore: true },
      ]
    : isCandidate
      ? [
          { id: "jobs", label: "Jobs", route: "jobs", icon: Briefcase },
          { id: "saved", label: "Saved", route: "saved-alerts", icon: Bookmark },
          { id: "apps", label: "Applied", route: "applications", icon: FileText },
          { id: "careers", label: "Careers", route: "careers", icon: Award },
          { id: "more", label: "More", icon: Menu, isMore: true },
        ]
      : [
          { id: "home", label: "Home", route: "home", icon: Home },
          { id: "jobs", label: "Jobs", route: "jobs", icon: Briefcase },
          { id: "careers", label: "Careers", route: "careers", icon: Award },
          { id: "community", label: "Community", route: "community", icon: MessageSquare },
          { id: "more", label: "More", icon: Menu, isMore: true },
        ];

  const handleGo = (route: MobileRoute) => {
    setMoreOpen(false);
    onNavigate(route);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F5F8] text-[#252B36]">
      <a
        href="#mobile-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#FFFFFF] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#14274E] focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#D52D3A]"
      >
        Skip to main content
      </a>

      <header className="safe-top sticky top-0 z-30 border-b border-[#0F1E3D] bg-gradient-to-r from-[#14274E] to-[#0F1E3D] px-4 pb-3 text-[#FFFFFF] shadow-sm">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleGo("home")}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF]"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D52D3A] text-xs font-extrabold tracking-tight text-[#FFFFFF]"
            >
              {BRAND_CONFIG.shortCode}
            </span>
            <span className="flex flex-col">
              <span className="font-heading text-base font-bold leading-tight tracking-tight">
                {BRAND_CONFIG.productName}
              </span>
              <span className="text-[11px] text-[#E8EDF5]">{BRAND_CONFIG.attribution}</span>
            </span>
          </button>

          <div className="flex items-center gap-2">
            {isOfflineFallback ? (
              <Badge variant="warning">Offline</Badge>
            ) : user ? (
              <Badge variant="navy" className="border-[#FFFFFF]/25 bg-[#0F1E3D] text-[#FFFFFF]">
                {user.role}
              </Badge>
            ) : null}

            {user ? (
              <button
                type="button"
                onClick={() =>
                  handleGo(isEmployer ? "employer-overview" : "candidate-profile")
                }
                aria-label="Account profile"
                className="inline-flex items-center gap-1 rounded-md border border-[#FFFFFF]/25 px-2.5 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#0F1E3D]"
              >
                <User aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="max-w-[84px] truncate">{user.fullName.split(" ")[0]}</span>
              </button>
            ) : (
              <Button
                variant="accent"
                size="sm"
                onClick={() => handleGo("auth")}
                className="px-2.5 py-1.5 text-xs"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                Sign In
              </Button>
            )}
          </div>
        </div>
      </header>

      <OfflineBanner
        visible={isOfflineFallback}
        cachedAt={lastCachedAt}
        onRetry={triggerRetry}
      />

      <main
        id="mobile-main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-lg flex-1 px-4 py-4 pb-26 focus:outline-none"
      >
        {children}
      </main>

      <nav
        aria-label="Primary mobile navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-[#FFFFFF]/95 px-2 pt-1.5 backdrop-blur-md shadow-[0_-4px_16px_rgba(20,39,78,0.08)]"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = tab.route ? currentRoute === tab.route : moreOpen;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.isMore) {
                    setMoreOpen((prev) => !prev);
                  } else if (tab.route) {
                    handleGo(tab.route);
                  }
                }}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[48px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-all duration-150 active:scale-95",
                  active
                    ? "bg-[#E8EDF5] font-semibold text-[#14274E]"
                    : "text-[#64748B] hover:bg-[#F3F5F8] hover:text-[#14274E]",
                )}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 h-0.5 w-6 rounded-full bg-[#D52D3A]"
                  />
                ) : null}
                <Icon
                  aria-hidden="true"
                  className={cn("h-5 w-5", active ? "text-[#D52D3A]" : "text-current")}
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {moreOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-[#14274E]/55 backdrop-blur-xs sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More navigation menu"
            className="safe-bottom max-h-[85vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-xl sm:rounded-2xl"
          >
            <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E2E8F0] sm:hidden" />
            <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <h2 className="font-heading text-base font-semibold text-[#14274E]">
                  {BRAND_CONFIG.productName} Menu
                </h2>
                <p className="text-xs text-[#64748B]">{BRAND_CONFIG.tagline}</p>
              </div>
              <button
                ref={closeDrawerRef}
                type="button"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
                className="min-h-10 min-w-10 cursor-pointer rounded-lg p-1.5 text-[#64748B] hover:bg-[#F3F5F8] hover:text-[#14274E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              {user ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Account ({user.role})
                  </p>
                  {isCandidate ? (
                    <>
                      <DrawerLink
                        icon={User}
                        label="Candidate Profile & CV Upload"
                        onClick={() => handleGo("candidate-profile")}
                      />
                      <DrawerLink
                        icon={Bell}
                        label="Saved Jobs & Job Alerts"
                        onClick={() => handleGo("saved-alerts")}
                      />
                      <DrawerLink
                        icon={FileText}
                        label="My Applications"
                        onClick={() => handleGo("applications")}
                      />
                    </>
                  ) : null}
                  {isEmployer ? (
                    <>
                      <DrawerLink
                        icon={Building2}
                        label="Company Profile & KYB Verification"
                        onClick={() => handleGo("employer-overview")}
                      />
                      <DrawerLink
                        icon={Briefcase}
                        label="Employer Jobs & Postings"
                        onClick={() => handleGo("employer-jobs")}
                      />
                      <DrawerLink
                        icon={Users}
                        label="Applicant Shortlisting"
                        onClick={() => handleGo("employer-applicants")}
                      />
                      <DrawerLink
                        icon={CreditCard}
                        label="Bulk Recruitment & Billing"
                        onClick={() => handleGo("employer-billing")}
                      />
                    </>
                  ) : null}
                  <DrawerLink
                    icon={Receipt}
                    label="Invoices & Receipts"
                    onClick={() => handleGo("invoices")}
                  />
                </div>
              ) : (
                <DrawerLink
                  icon={LogIn}
                  label="Sign In or Create Account"
                  onClick={() => handleGo("auth")}
                />
              )}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Marketplace &amp; Community
                </p>
                <DrawerLink icon={Home} label="Home" onClick={() => handleGo("home")} />
                <DrawerLink icon={Briefcase} label="Browse Jobs" onClick={() => handleGo("jobs")} />
                <DrawerLink
                  icon={Award}
                  label="Career Services"
                  onClick={() => handleGo("careers")}
                />
                <DrawerLink
                  icon={Users}
                  label="Talent Network"
                  onClick={() => handleGo("talent")}
                />
                <DrawerLink
                  icon={MessageSquare}
                  label="Community Engagement"
                  onClick={() => handleGo("community")}
                />
                {!isEmployer ? (
                  <DrawerLink
                    icon={Building2}
                    label="Employer Portal"
                    onClick={() => handleGo("employer-overview")}
                  />
                ) : null}
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Workforce Solutions
                </p>
                <DrawerLink
                  icon={GraduationCap}
                  label="Academy & Training"
                  onClick={() => handleGo("academy")}
                />
                <DrawerLink
                  icon={Building2}
                  label="HR Solutions"
                  onClick={() => handleGo("hr-solutions")}
                />
                <DrawerLink
                  icon={Handshake}
                  label="Partnerships"
                  onClick={() => handleGo("partnerships")}
                />
              </div>

              <div className="space-y-1.5 border-t border-[#E2E8F0] pt-3">
                <DrawerLink
                  icon={Info}
                  label="Pricing, FAQ, About & Contact"
                  onClick={() => handleGo("public-info")}
                />
                <DrawerLink
                  icon={ShieldCheck}
                  label="NDPA Privacy, Consents & Erasure"
                  onClick={() => handleGo("ndpa-privacy")}
                />
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void logout().then(() => onNavigate("home"));
                    }}
                    className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#D52D3A] hover:bg-[#FEE2E2]"
                  >
                    <LogOut aria-hidden="true" className="h-4 w-4" />
                    Sign Out
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DrawerLink({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Home;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-[#252B36] transition-colors hover:bg-[#F3F5F8] hover:text-[#14274E]"
    >
      <Icon aria-hidden="true" className="h-4 w-4 text-[#14274E]" />
      <span>{label}</span>
    </button>
  );
}
