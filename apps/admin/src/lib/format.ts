import { CURRENCY_META, type Currency } from "@xjobs/config";

export function formatMinorCurrency(amountMinor: number, currency: string = "NGN"): string {
  const meta =
    currency in CURRENCY_META
      ? CURRENCY_META[currency as Currency]
      : { symbol: `${currency} `, name: currency, minorUnitFactor: 100 };

  const major = amountMinor / meta.minorUnitFactor;
  const formatted = new Intl.NumberFormat("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);

  return `${meta.symbol}${formatted}`;
}

export function majorToMinor(majorInput: string | number): number | null {
  const parsed = typeof majorInput === "number" ? majorInput : Number(majorInput.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  const minor = Math.round(parsed * 100);
  return minor > 0 ? minor : null;
}

export function minorToMajorString(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
  }).format(date);
}

export function formatRoleLabel(role: string): string {
  return role.replace(/_/g, " ");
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
