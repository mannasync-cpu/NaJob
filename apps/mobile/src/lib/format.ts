import { CURRENCY_META, type Currency, type SalaryPeriod } from "@xjobs/config";

export function formatMajorCurrency(amount: number, currency: Currency = "NGN"): string {
  const meta = CURRENCY_META[currency];
  return `${meta.symbol}${amount.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export function formatMinorCurrency(amountMinor: number, currency: Currency = "NGN"): string {
  const meta = CURRENCY_META[currency];
  const major = amountMinor / meta.minorUnitFactor;
  const hasFraction = amountMinor % meta.minorUnitFactor !== 0;
  return `${meta.symbol}${major.toLocaleString("en-NG", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSalaryRange(
  salaryMin: number | null,
  salaryMax: number | null,
  currency: Currency,
  period: SalaryPeriod,
): string {
  const periodLabel = period === "MONTHLY" ? "/mo" : "/yr";
  if (salaryMin !== null && salaryMax !== null) {
    return `${formatMajorCurrency(salaryMin, currency)} – ${formatMajorCurrency(salaryMax, currency)} ${periodLabel}`;
  }
  if (salaryMin !== null) {
    return `From ${formatMajorCurrency(salaryMin, currency)} ${periodLabel}`;
  }
  if (salaryMax !== null) {
    return `Up to ${formatMajorCurrency(salaryMax, currency)} ${periodLabel}`;
  }
  return "Competitive salary";
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatEnumLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toSafeHttpUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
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
