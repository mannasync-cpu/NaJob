import { BRAND_CONFIG } from "@xjobs/config";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t-4 border-crimson bg-navy text-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-crimson text-xs font-extrabold tracking-tight text-white shadow-sm">
                {BRAND_CONFIG.shortCode}
              </span>
              <span className="font-[family-name:var(--font-heading)] text-lg font-bold">
                {BRAND_CONFIG.productName}
              </span>
            </div>
            <p className="text-sm text-white/85">{BRAND_CONFIG.tagline}</p>
            <p className="text-xs text-white/75">{BRAND_CONFIG.launchCopy.welcomeLine}</p>
            <p className="text-xs font-medium text-white/75">{BRAND_CONFIG.attribution}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Object.values(BRAND_CONFIG.stacks).map((stack) => (
                <Link
                  key={stack.code}
                  href={stack.href}
                  className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {stack.code}
                </Link>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white/90">
              Marketplace & Portals
            </h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li>
                <Link href="/jobs" className="hover:text-white hover:underline">
                  Browse Jobs
                </Link>
              </li>
              <li>
                <Link href="/careers" className="hover:text-white hover:underline">
                  Career Services
                </Link>
              </li>
              <li>
                <Link href="/candidate" className="hover:text-white hover:underline">
                  Candidate Portal
                </Link>
              </li>
              <li>
                <Link href="/employer" className="hover:text-white hover:underline">
                  Employer Portal
                </Link>
              </li>
              <li>
                <Link href="/talent" className="hover:text-white hover:underline">
                  Talent Network & Community
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white/90">
              Workforce Ecosystem
            </h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li>
                <Link href="/academy" className="hover:text-white hover:underline">
                  Academy & Training
                </Link>
              </li>
              <li>
                <Link href="/hr-solutions" className="hover:text-white hover:underline">
                  HR Solutions (SME & Enterprise)
                </Link>
              </li>
              <li>
                <Link href="/partnerships" className="hover:text-white hover:underline">
                  Partnerships
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-white hover:underline">
                  Pricing Plans
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white/90">
              Governance & Support
            </h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li>
                <Link href="/about" className="hover:text-white hover:underline">
                  About {BRAND_CONFIG.legalEntity}
                </Link>
              </li>
              <li>
                <Link href="/faq" className="hover:text-white hover:underline">
                  Frequently Asked Questions
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-white hover:underline">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-white hover:underline">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-white hover:underline">
                  NDPA 2023 Privacy Notice
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-white/15 pt-6 text-xs text-white/75 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {BRAND_CONFIG.legalEntity}. {BRAND_CONFIG.attribution}.
          </p>
          <p>
            Support:{" "}
            <a href={`mailto:${BRAND_CONFIG.supportEmail}`} className="underline">
              {BRAND_CONFIG.supportEmail}
            </a>{" "}
            · Privacy:{" "}
            <a href={`mailto:${BRAND_CONFIG.privacyEmail}`} className="underline">
              {BRAND_CONFIG.privacyEmail}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
