"use client";

import { BRAND_CONFIG } from "@xjobs/config";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "./auth-provider";
import { Button, cn } from "./ui/client-ui";

const PRIMARY_NAV = [
  { href: "/jobs", label: "Jobs" },
  { href: "/careers", label: "Career Services" },
  { href: "/talent", label: "Talent & Community" },
  { href: "/academy", label: "Academy" },
  { href: "/hr-solutions", label: "HR Solutions" },
  { href: "/partnerships", label: "Partnerships" },
  { href: "/pricing", label: "Pricing" },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  const portalHref =
    user?.role === "EMPLOYER"
      ? "/employer"
      : user?.role === "CANDIDATE"
        ? "/candidate"
        : "/login";

  const portalLabel =
    user?.role === "EMPLOYER"
      ? "Employer Portal"
      : user?.role === "CANDIDATE"
        ? "Candidate Portal"
        : "Dashboard";

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  async function handleLogout() {
    await logout();
    setMobileOpen(false);
    router.push("/");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-white/90 backdrop-blur-md shadow-[0_1px_0_rgba(20,39,78,0.06)]">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="group flex items-center gap-2.5 rounded-lg text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-navy to-royal text-xs font-extrabold tracking-tight text-white shadow-sm transition-transform duration-150 group-hover:scale-[1.03]">
              {BRAND_CONFIG.shortCode}
            </span>
            <span className="flex flex-col leading-tight">
              <span className="font-[family-name:var(--font-heading)] text-lg font-bold tracking-tight text-navy">
                {BRAND_CONFIG.productName}
              </span>
              <span className="hidden text-[11px] font-medium text-slate sm:block">
                {BRAND_CONFIG.attribution}
              </span>
              <span className="hidden text-[10px] font-semibold uppercase tracking-wide text-crimson sm:block">
                {BRAND_CONFIG.logoTagline}
              </span>
            </span>
          </Link>
        </div>

        <nav aria-label="Primary Navigation" className="hidden items-center gap-1 lg:flex">
          {PRIMARY_NAV.map((item) => {
            const active =
              pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy",
                  active
                    ? "bg-navy-tint font-semibold text-navy"
                    : "text-ink hover:bg-surface-muted hover:text-navy",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {isAuthenticated && user ? (
            <>
              <Link href={portalHref}>
                <Button variant="outline" size="sm">
                  {portalLabel}
                </Button>
              </Link>
              <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
                Sign Out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Log In
                </Button>
              </Link>
              <Link href="/register">
                <Button variant="accent" size="sm">
                  Get Started
                </Button>
              </Link>
            </>
          )}
        </div>

        <button
          ref={toggleBtnRef}
          type="button"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-border p-2 text-navy transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy lg:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="border-t border-border bg-white px-4 py-4 shadow-lg lg:hidden">
          <nav aria-label="Mobile Navigation" className="flex flex-col gap-1">
            {PRIMARY_NAV.map((item) => {
              const active =
                pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "min-h-11 flex items-center rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-navy-tint font-semibold text-navy"
                      : "text-ink hover:bg-surface-muted hover:text-navy",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
            {isAuthenticated && user ? (
              <>
                <Link href={portalHref} onClick={() => setMobileOpen(false)}>
                  <Button variant="primary" className="w-full">
                    {portalLabel}
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => void handleLogout()}
                >
                  Sign Out ({user.fullName})
                </Button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setMobileOpen(false)}>
                  <Button variant="outline" className="w-full">
                    Log In
                  </Button>
                </Link>
                <Link href="/register" onClick={() => setMobileOpen(false)}>
                  <Button variant="accent" className="w-full">
                    Create Free Account
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
