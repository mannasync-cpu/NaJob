import {
  BRAND_CONFIG,
  BVODAC_PALETTE,
  CURRENCY_META,
  type Currency,
  SEMANTIC_COLORS,
  TYPOGRAPHY,
} from "@xjobs/config";

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

export function sanitizeHttpUrl(url: string | undefined): string | null {
  if (!url) {
    return null;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeSubject(subject: string): string {
  return subject
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatMoney(amountMinor: number, currency: Currency | string): string {
  if (!Number.isFinite(amountMinor)) {
    throw new RangeError("amountMinor must be a finite number");
  }

  const normalizedCurrency = currency.trim().toUpperCase();
  const meta = Object.prototype.hasOwnProperty.call(CURRENCY_META, normalizedCurrency)
    ? CURRENCY_META[normalizedCurrency as Currency]
    : undefined;

  const factor = meta?.minorUnitFactor ?? 100;
  const symbol = meta?.symbol ?? `${normalizedCurrency} `;
  const isNegative = amountMinor < 0;
  const absMajorAmount = Math.abs(amountMinor) / factor;

  const formattedNumber = new Intl.NumberFormat(BRAND_CONFIG.defaultLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absMajorAmount);

  return `${isNegative ? "-" : ""}${symbol}${formattedNumber}`;
}

export interface RenderBrandLayoutOptions {
  title: string;
  preheader: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  ctaVariant?: "primary" | "accent";
}

export function renderBrandLayout(options: RenderBrandLayoutOptions): string {
  const safeTitle = escapeHtml(options.title);
  const safePreheader = escapeHtml(options.preheader);
  const safeProductName = escapeHtml(BRAND_CONFIG.productName);
  const safeAttribution = escapeHtml(BRAND_CONFIG.attribution);
  const safeSupportEmail = escapeHtml(BRAND_CONFIG.supportEmail);
  const safePrivacyEmail = escapeHtml(BRAND_CONFIG.privacyEmail);
  const safeWebUrl = escapeHtml(BRAND_CONFIG.domains.web);
  const safeHeadingFontStack = TYPOGRAPHY.headingFontStack.replaceAll('"', "'");
  const safeBodyFontStack = TYPOGRAPHY.bodyFontStack.replaceAll('"', "'");

  const safeCtaUrl = sanitizeHttpUrl(options.ctaUrl);
  const safeCtaLabel = options.ctaLabel?.trim() ? escapeHtml(options.ctaLabel.trim()) : null;
  const ctaBackground =
    options.ctaVariant === "accent" ? BVODAC_PALETTE.crimson : BVODAC_PALETTE.navy;

  const ctaSection =
    safeCtaUrl && safeCtaLabel
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;">
          <tr>
            <td align="center" bgcolor="${ctaBackground}" style="border-radius:6px;">
              <a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-family:${safeBodyFontStack};font-size:14px;font-weight:600;color:${BVODAC_PALETTE.white};text-decoration:none;border-radius:6px;background-color:${ctaBackground};">${safeCtaLabel}</a>
            </td>
          </tr>
        </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} | ${safeProductName}</title>
</head>
<body style="margin:0;padding:0;background-color:${BVODAC_PALETTE.surfaceMuted};font-family:${safeBodyFontStack};color:${BVODAC_PALETTE.ink};-webkit-font-smoothing:antialiased;">
  <span style="display:none !important;visibility:hidden;mso-hide:all;font-size:1px;color:${BVODAC_PALETTE.surfaceMuted};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${safePreheader}</span>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${BVODAC_PALETTE.surfaceMuted};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${BVODAC_PALETTE.white};border:1px solid ${SEMANTIC_COLORS.border};border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:${BVODAC_PALETTE.navy};padding:22px 28px;">
              <div style="font-family:${safeHeadingFontStack};font-size:22px;font-weight:700;letter-spacing:-0.01em;color:${BVODAC_PALETTE.white};margin:0;">${safeProductName}</div>
              <div style="font-family:${safeBodyFontStack};font-size:12px;color:${BVODAC_PALETTE.surfaceMuted};margin-top:4px;">${safeAttribution}</div>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background-color:${BVODAC_PALETTE.crimson};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px;font-family:${safeBodyFontStack};font-size:15px;line-height:1.6;color:${BVODAC_PALETTE.ink};">
              <h1 style="margin:0 0 16px 0;font-family:${safeHeadingFontStack};font-size:20px;font-weight:600;line-height:1.3;color:${BVODAC_PALETTE.navy};">${safeTitle}</h1>
              ${options.bodyHtml}
              ${ctaSection}
            </td>
          </tr>
          <tr>
            <td style="background-color:${BVODAC_PALETTE.surfaceMuted};border-top:1px solid ${SEMANTIC_COLORS.border};padding:20px 28px;font-family:${safeBodyFontStack};font-size:12px;line-height:1.5;color:${BVODAC_PALETTE.slate};">
              <p style="margin:0 0 6px 0;font-weight:600;color:${BVODAC_PALETTE.ink};">${safeProductName} &mdash; ${safeAttribution}</p>
              <p style="margin:0 0 6px 0;">Support: <a href="mailto:${safeSupportEmail}" style="color:${BVODAC_PALETTE.navy};text-decoration:underline;">${safeSupportEmail}</a> &bull; Privacy (NDPA): <a href="mailto:${safePrivacyEmail}" style="color:${BVODAC_PALETTE.navy};text-decoration:underline;">${safePrivacyEmail}</a></p>
              <p style="margin:0;"><a href="${safeWebUrl}" target="_blank" rel="noopener noreferrer" style="color:${BVODAC_PALETTE.navy};text-decoration:underline;">${safeWebUrl}</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
