import { BRAND_CONFIG } from "@xjobs/config";
import { Badge, Button, StatusPill } from "@xjobs/ui";
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  ChevronRight,
  CreditCard,
  FileEdit,
  FileText,
  LogOut,
  Menu,
  MessageSquare,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth-context";
import { formatRoleLabel } from "../lib/format";
import { type AdminNavId, type AdminNavItem, getPermittedNavItems } from "../lib/rbac";

const NAV_ICONS: Record<AdminNavId, typeof Activity> = {
  overview: Activity,
  employers: Building2,
  jobs: Briefcase,
  community: ShieldCheck,
  "career-orders": FileText,
  enquiries: MessageSquare,
  content: FileEdit,
  users: Users,
  finance: CreditCard,
  analytics: BarChart3,
};

const SECTION_ORDER: readonly AdminNavItem["section"][] = [
  "Core",
  "Approvals & Moderation",
  "Operations & Content",
  "Finance & Executive",
];

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return BRAND_CONFIG.shortCode;
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

export function AdminLayout() {
  const { user, mfaVerified, permissions, logout } = useAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement | null>(null);
  const mobileCloseRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileCloseRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
        mobileToggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  if (!user) return null;

  const permittedItems = getPermittedNavItems(user.role, permissions);
  const activeNavItem =
    permittedItems.find((item) =>
      item.path === "/" ? location.pathname === "/" : location.pathname.startsWith(item.path),
    ) ?? permittedItems[0];

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Admin Navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
      {SECTION_ORDER.map((section) => {
        const sectionItems = permittedItems.filter((item) => item.section === section);
        if (sectionItems.length === 0) return null;

        return (
          <div key={section} className="space-y-1.5">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#FFFFFF]/60">
              {section}
            </p>
            <ul className="space-y-1">
              {sectionItems.map((item) => {
                const Icon = NAV_ICONS[item.id];
                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      end={item.path === "/"}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        [
                          "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF]",
                          isActive
                            ? "border-l-2 border-[#FFFFFF] bg-[#D52D3A] text-[#FFFFFF] shadow-sm"
                            : "text-[#FFFFFF]/85 hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]",
                        ].join(" ")
                      }
                    >
                      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#F3F5F8] text-[#252B36]">
      <a
        href="#admin-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#14274E] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#FFFFFF] focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[#D52D3A]"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden w-68 shrink-0 flex-col bg-gradient-to-b from-[#14274E] to-[#0F1E3D] text-[#FFFFFF] lg:flex">
        <div className="border-b border-[#FFFFFF]/15 px-5 py-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#D52D3A] text-xs font-extrabold tracking-tight text-[#FFFFFF] shadow-sm"
              >
                {BRAND_CONFIG.shortCode}
              </span>
              <div>
                <p className="font-heading text-lg font-bold tracking-tight text-[#FFFFFF]">
                  {BRAND_CONFIG.productName}
                </p>
                <p className="text-[11px] font-medium text-[#FFFFFF]/75">
                  {BRAND_CONFIG.logoTagline} · Admin Console
                </p>
              </div>
            </div>
            <Badge variant="crimson" className="border-[#D52D3A] bg-[#D52D3A] text-[#FFFFFF]">
              RBAC
            </Badge>
          </div>
          <p className="mt-2.5 text-[11px] text-[#FFFFFF]/70">{BRAND_CONFIG.attribution}</p>
          <p className="mt-1 text-[10px] text-[#FFFFFF]/60">
            {BRAND_CONFIG.stacks.core.code} · {BRAND_CONFIG.stacks.pay.code} ·{" "}
            {BRAND_CONFIG.stacks.hire.code} · {BRAND_CONFIG.stacks.pulse.code} ·{" "}
            {BRAND_CONFIG.stacks.flex.code} · {BRAND_CONFIG.stacks.time.code}
          </p>
        </div>

        {renderNavLinks()}

        <div className="border-t border-[#FFFFFF]/15 p-4 text-xs text-[#FFFFFF]/75">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFFFFF]/15 text-[11px] font-bold text-[#FFFFFF]"
            >
              {getInitials(user.fullName)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-medium text-[#FFFFFF]">{user.fullName}</p>
              <p className="truncate text-[#FFFFFF]/70">{user.email}</p>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="border-[#FFFFFF]/30 bg-[#0F1E3D] text-[#FFFFFF]">
              {formatRoleLabel(user.role)}
            </Badge>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#14274E]/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation drawer"
            className="relative z-10 flex w-72 max-w-full flex-col overscroll-contain bg-gradient-to-b from-[#14274E] to-[#0F1E3D] text-[#FFFFFF] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#FFFFFF]/15 px-5 py-4">
              <div>
                <p className="font-heading text-lg font-bold text-[#FFFFFF]">
                  {BRAND_CONFIG.productName}
                </p>
                <p className="text-xs text-[#FFFFFF]/75">Admin Console</p>
              </div>
              <button
                ref={mobileCloseRef}
                type="button"
                aria-label="Close navigation menu"
                onClick={() => {
                  setMobileMenuOpen(false);
                  mobileToggleRef.current?.focus();
                }}
                className="min-h-10 min-w-10 cursor-pointer rounded-lg p-1.5 text-[#FFFFFF]/80 hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF]"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      ) : null}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 px-4 py-3 backdrop-blur-md shadow-[0_1px_0_rgba(20,39,78,0.05)] sm:px-6">
          <div className="flex items-center gap-3">
            <button
              ref={mobileToggleRef}
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="min-h-10 min-w-10 cursor-pointer rounded-lg border border-[#E2E8F0] p-2 text-[#14274E] hover:bg-[#F3F5F8] lg:hidden"
            >
              <Menu aria-hidden="true" className="h-5 w-5" />
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-sm font-semibold text-[#14274E] lg:hidden">
                {BRAND_CONFIG.productName} Admin
              </span>
              {activeNavItem ? (
                <span className="hidden items-center gap-1 text-xs font-medium text-[#64748B] lg:inline-flex">
                  <span>{activeNavItem.section}</span>
                  <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                  <span className="font-semibold text-[#14274E]">{activeNavItem.label}</span>
                </span>
              ) : null}
              <Badge variant="navy">{formatRoleLabel(user.role)}</Badge>
              <StatusPill
                status={mfaVerified ? "VERIFIED" : "PENDING"}
                label={mfaVerified ? "MFA Verified" : "MFA Pending"}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-[#64748B] sm:inline">{user.email}</span>
            <Button
              variant="outline"
              size="sm"
              isLoading={signingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut aria-hidden="true" className="h-4 w-4" />
              <span>Sign Out</span>
            </Button>
          </div>
        </header>

        <main
          id="admin-main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
