import { CURRENCY_META, type Currency, type SalaryPeriod } from "@xjobs/config";

export function formatCurrencyMinor(amountMinor: number, currency: Currency = "NGN"): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.NGN;
  const major = amountMinor / meta.minorUnitFactor;
  const formatted = new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: major % 1 === 0 ? 0 : 2,
  }).format(major);
  return `${meta.symbol}${formatted}`;
}

export function formatSalaryMajor(amountMajor: number, currency: Currency = "NGN"): string {
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.NGN;
  const formatted = new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: 0,
  }).format(amountMajor);
  return `${meta.symbol}${formatted}`;
}

export function formatSalaryRange(
  salaryMin: number | null,
  salaryMax: number | null,
  currency: Currency = "NGN",
  period: SalaryPeriod = "MONTHLY",
): string {
  const periodLabel = period === "ANNUAL" ? "/ yr" : "/ mo";
  if (salaryMin !== null && salaryMax !== null) {
    if (salaryMin === salaryMax) {
      return `${formatSalaryMajor(salaryMin, currency)} ${periodLabel}`;
    }
    return `${formatSalaryMajor(salaryMin, currency)} – ${formatSalaryMajor(salaryMax, currency)} ${periodLabel}`;
  }
  if (salaryMin !== null) {
    return `From ${formatSalaryMajor(salaryMin, currency)} ${periodLabel}`;
  }
  if (salaryMax !== null) {
    return `Up to ${formatSalaryMajor(salaryMax, currency)} ${periodLabel}`;
  }
  return "Competitive compensation";
}

export function formatEnumLabel(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((part) =>
      part === "nysc"
        ? "NYSC"
        : part === "sme"
          ? "SME"
          : part === "ats"
            ? "ATS"
            : part === "cv"
              ? "CV"
              : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}

export function toSafeHttpUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("/")) {
    if (/^\/[\\/]/.test(trimmed)) return null;
    try {
      const resolved = new URL(trimmed, "https://xjobs.invalid");
      return resolved.origin === "https://xjobs.invalid" ? trimmed : null;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}
