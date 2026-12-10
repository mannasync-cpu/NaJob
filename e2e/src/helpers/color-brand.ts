export const BVODAC_PALETTE = {
  navy: '#14274E',
  crimson: '#D52D3A',
  white: '#FFFFFF',
  surfaceMuted: '#F3F5F8',
  slate: '#64748B',
  ink: '#252B36',
} as const;

export const BVODAC_HEX_LIST = [
  BVODAC_PALETTE.navy,
  BVODAC_PALETTE.crimson,
  BVODAC_PALETTE.white,
  BVODAC_PALETTE.surfaceMuted,
  BVODAC_PALETTE.slate,
  BVODAC_PALETTE.ink,
] as const;

export const TYPOGRAPHY = {
  heading: 'Poppins',
  body: 'Inter',
} as const;

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface HslColor {
  h: number;
  s: number;
  l: number;
}

export const FORBIDDEN_NAMED_COLORS = new Set<string>([
  'green',
  'teal',
  'lime',
  'aqua',
  'cyan',
  'emerald',
  'mint',
  'mintcream',
  'seagreen',
  'springgreen',
  'olive',
  'olivedrab',
  'chartreuse',
  'forestgreen',
  'limegreen',
  'palegreen',
  'darkcyan',
  'lightseagreen',
  'turquoise',
  'aquamarine',
  'mediumaquamarine',
  'darkgreen',
  'darkolivegreen',
  'darkseagreen',
  'lawngreen',
  'greenyellow',
  'mediumspringgreen',
  'mediumseagreen',
  'yellowgreen',
  'darkturquoise',
  'mediumturquoise',
  'paleturquoise',
  'lightcyan',
]);

const NAMED_COLOR_RGB: Record<string, RgbaColor> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  navy: { r: 0, g: 0, b: 128, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  crimson: { r: 220, g: 20, b: 60, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
  slategray: { r: 112, g: 128, b: 144, a: 1 },
  slategrey: { r: 112, g: 128, b: 144, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  teal: { r: 0, g: 128, b: 128, a: 1 },
  lime: { r: 0, g: 255, b: 0, a: 1 },
  aqua: { r: 0, g: 255, b: 255, a: 1 },
  cyan: { r: 0, g: 255, b: 255, a: 1 },
  emerald: { r: 16, g: 185, b: 129, a: 1 },
  mint: { r: 62, g: 180, b: 137, a: 1 },
  mintcream: { r: 245, g: 255, b: 250, a: 1 },
  seagreen: { r: 46, g: 139, b: 87, a: 1 },
  springgreen: { r: 0, g: 255, b: 127, a: 1 },
  olive: { r: 128, g: 128, b: 0, a: 1 },
  olivedrab: { r: 107, g: 142, b: 35, a: 1 },
  chartreuse: { r: 127, g: 255, b: 0, a: 1 },
  forestgreen: { r: 34, g: 139, b: 34, a: 1 },
  limegreen: { r: 50, g: 205, b: 50, a: 1 },
  palegreen: { r: 152, g: 251, b: 152, a: 1 },
  darkcyan: { r: 0, g: 139, b: 139, a: 1 },
  lightseagreen: { r: 32, g: 178, b: 170, a: 1 },
  turquoise: { r: 64, g: 224, b: 208, a: 1 },
  aquamarine: { r: 127, g: 255, b: 212, a: 1 },
  mediumaquamarine: { r: 102, g: 205, b: 170, a: 1 },
  darkgreen: { r: 0, g: 100, b: 0, a: 1 },
  darkolivegreen: { r: 85, g: 107, b: 47, a: 1 },
  darkseagreen: { r: 143, g: 188, b: 143, a: 1 },
  lawngreen: { r: 124, g: 252, b: 0, a: 1 },
  greenyellow: { r: 173, g: 255, b: 47, a: 1 },
  mediumspringgreen: { r: 0, g: 250, b: 154, a: 1 },
  mediumseagreen: { r: 60, g: 179, b: 113, a: 1 },
  yellowgreen: { r: 154, g: 205, b: 50, a: 1 },
  darkturquoise: { r: 0, g: 206, b: 209, a: 1 },
  mediumturquoise: { r: 72, g: 209, b: 204, a: 1 },
  paleturquoise: { r: 175, g: 238, b: 238, a: 1 },
  lightcyan: { r: 224, g: 255, b: 255, a: 1 },
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseChannelValue(raw: string, maxVal: number): number | null {
  const token = raw.trim();
  if (token.endsWith('%')) {
    const pct = Number(token.slice(0, -1));
    if (!Number.isFinite(pct)) return null;
    return (pct / 100) * maxVal;
  }
  const num = Number(token);
  return Number.isFinite(num) ? num : null;
}

function parseAlpha(raw: string | undefined): number | null {
  if (raw === undefined) return 1;
  const val = parseChannelValue(raw, 1);
  if (val === null) return null;
  return Math.max(0, Math.min(1, val));
}

function parseHueDegrees(raw: string): number | null {
  const token = raw.trim().toLowerCase();
  if (!token) return null;

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|turn|rad|grad)?$/i.exec(token);
  if (!match) return null;

  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;

  const unit = match[2]?.toLowerCase() ?? 'deg';
  switch (unit) {
    case 'deg':
      return value;
    case 'turn':
      return value * 360;
    case 'rad':
      return (value * 180) / Math.PI;
    case 'grad':
      return value * 0.9;
    default:
      return null;
  }
}

function hslToRgb(hDeg: number, sPct: number, lPct: number): { r: number; g: number; b: number } {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = Math.max(0, Math.min(100, sPct)) / 100;
  const l = Math.max(0, Math.min(100, lPct)) / 100;

  if (s === 0) {
    const v = clampByte(l * 255);
    return { r: v, g: v, b: v };
  }

  const hue2rgb = (p: number, q: number, tInput: number): number => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return {
    r: clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hue2rgb(p, q, h) * 255),
    b: clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

export function rgbToHsl(r: number, g: number, b: number): HslColor {
  const rn = Math.max(0, Math.min(255, r)) / 255;
  const gn = Math.max(0, Math.min(255, g)) / 255;
  const bn = Math.max(0, Math.min(255, b)) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn:
        h = ((gn - bn) / delta) % 6;
        break;
      case gn:
        h = (bn - rn) / delta + 2;
        break;
      default:
        h = (rn - gn) / delta + 4;
        break;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  return {
    h: Number(h.toFixed(2)),
    s: Number((s * 100).toFixed(2)),
    l: Number((l * 100).toFixed(2)),
  };
}

export function parseColorToRgba(input: string): RgbaColor | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  if (trimmed in NAMED_COLOR_RGB) {
    return { ...NAMED_COLOR_RGB[trimmed]! };
  }

  // Hex formats: #RGB, #RGBA, #RRGGBB, #RRGGBBAA
  const hexMatch = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed);
  if (hexMatch) {
    const hex = hexMatch[1]!;
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  // rgb(...) or rgba(...)
  const rgbMatch = /^rgba?\(\s*([^)]+)\s*\)$/.exec(trimmed);
  if (rgbMatch) {
    const inner = rgbMatch[1]!.replace(/_/g, ' ').trim();
    let channels: string[];
    let alphaPart: string | undefined;

    if (inner.includes(',')) {
      const parts = inner.split(',').map((p) => p.trim());
      if (parts.length < 3 || parts.length > 4) return null;
      channels = parts.slice(0, 3);
      alphaPart = parts[3];
    } else {
      const [mainPart, slashAlpha] = inner.split('/').map((p) => p.trim());
      if (!mainPart) return null;
      channels = mainPart.split(/\s+/);
      if (channels.length !== 3) return null;
      alphaPart = slashAlpha;
    }

    const r = parseChannelValue(channels[0]!, 255);
    const g = parseChannelValue(channels[1]!, 255);
    const b = parseChannelValue(channels[2]!, 255);
    const a = parseAlpha(alphaPart);
    if (r === null || g === null || b === null || a === null) return null;
    return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a };
  }

  // hsl(...) or hsla(...)
  const hslMatch = /^hsla?\(\s*([^)]+)\s*\)$/.exec(trimmed);
  if (hslMatch) {
    const inner = hslMatch[1]!.replace(/_/g, ' ').trim();
    let channels: string[];
    let alphaPart: string | undefined;

    if (inner.includes(',')) {
      const parts = inner.split(',').map((p) => p.trim());
      if (parts.length < 3 || parts.length > 4) return null;
      channels = parts.slice(0, 3);
      alphaPart = parts[3];
    } else {
      const [mainPart, slashAlpha] = inner.split('/').map((p) => p.trim());
      if (!mainPart) return null;
      channels = mainPart.split(/\s+/);
      if (channels.length !== 3) return null;
      alphaPart = slashAlpha;
    }

    const h = parseHueDegrees(channels[0]!);
    const s = parseChannelValue(channels[1]!, 100);
    const l = parseChannelValue(channels[2]!, 100);
    const a = parseAlpha(alphaPart);
    if (h === null || s === null || l === null || a === null) return null;

    const rgb = hslToRgb(h, s, l);
    return { ...rgb, a };
  }

  return null;
}

export interface ColorClassification {
  forbidden: boolean;
  reason?: string;
  hsl?: HslColor;
  rgba?: RgbaColor;
}

export function isForbiddenGreenOrTealColor(colorInput: string): ColorClassification {
  const normalized = colorInput.trim().toLowerCase();
  if (!normalized || normalized === 'transparent' || normalized === 'none') {
    return { forbidden: false };
  }

  if (FORBIDDEN_NAMED_COLORS.has(normalized)) {
    const rgba = parseColorToRgba(normalized) ?? undefined;
    const hsl = rgba ? rgbToHsl(rgba.r, rgba.g, rgba.b) : undefined;
    return {
      forbidden: true,
      reason: `Forbidden CSS named green/teal color '${normalized}'`,
      rgba,
      hsl,
    };
  }

  const rgba = parseColorToRgba(normalized);
  if (!rgba) {
    return { forbidden: false };
  }

  if (rgba.a === 0) {
    return { forbidden: false, rgba };
  }

  const hsl = rgbToHsl(rgba.r, rgba.g, rgba.b);
  // Reject green, lime, chartreuse, mint, emerald, teal, aqua, and Tailwind cyan (75..197 deg)
  if (hsl.s > 12 && hsl.h >= 75 && hsl.h <= 197 && hsl.l > 4 && hsl.l < 96) {
    return {
      forbidden: true,
      reason: `Forbidden green/teal/cyan hue detected (h=${hsl.h}, s=${hsl.s}%, l=${hsl.l}%)`,
      hsl,
      rgba,
    };
  }

  // Reject olive / dark yellow-green (#808000 is h=60, s=100%, l=25.1%) while keeping warm amber/gold (h < 58) allowed
  if (hsl.s > 40 && hsl.h >= 58 && hsl.h < 75 && hsl.l <= 45) {
    return {
      forbidden: true,
      reason: `Forbidden olive/yellow-green hue detected (h=${hsl.h}, s=${hsl.s}%, l=${hsl.l}%)`,
      hsl,
      rgba,
    };
  }

  return { forbidden: false, hsl, rgba };
}

export const classifyColorToken = isForbiddenGreenOrTealColor;

export interface BrandViolation {
  file: string;
  kind: 'tailwind-class' | 'hex-color' | 'functional-color' | 'named-color';
  token: string;
  reason: string;
}

const TAILWIND_FORBIDDEN_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide(?:-[xy])?|placeholder|accent|caret|decoration|shadow)-(?:green|teal|emerald|cyan|lime|mint|aqua)(?:-\d{2,3})?(?:\/(?:\d+|\[[^\]]+\]))?(?![\w-])/gi;

const TAILWIND_ARBITRARY_COLOR_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide(?:-[xy])?|placeholder|accent|caret|decoration|shadow)-\[([^\]]+)\](?:\/(?:\d+|\[[^\]]+\]))?(?![\w-])/gi;

const HEX_TOKEN_REGEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;

const FUNC_COLOR_REGEX = /\b(?:rgba?|hsla?)\([^)]+\)/gi;

const COLOR_PROPERTY_NAMES =
  '(?:--[a-zA-Z0-9_-]+|color|background|background-color|backgroundColor|background-image|backgroundImage|border|border-color|borderColor|border-top|borderTop|border-right|borderRight|border-bottom|borderBottom|border-left|borderLeft|border-top-color|borderTopColor|border-right-color|borderRightColor|border-bottom-color|borderBottomColor|border-left-color|borderLeftColor|border-block|borderBlock|border-inline|borderInline|border-block-color|borderBlockColor|border-inline-color|borderInlineColor|outline|outline-color|outlineColor|box-shadow|boxShadow|text-shadow|textShadow|text-decoration|textDecoration|text-decoration-color|textDecorationColor|column-rule|columnRule|column-rule-color|columnRuleColor|fill|stroke|stop-color|stopColor|flood-color|floodColor|lighting-color|lightingColor|accent-color|accentColor|caret-color|caretColor|scrollbar-color|scrollbarColor)';

const QUOTED_PROP_COLOR_VALUE_REGEX = new RegExp(
  `(?:^|[\\s,{;(])(['"]?)(${COLOR_PROPERTY_NAMES})\\1\\s*[:=]\\s*(?:(['"])((?:\\\\.|(?!\\3)[^\\r\\n])*)\\3|\`((?:\\\\.|[^\`\\\\])*)\`)`,
  'gi',
);

const UNQUOTED_CSS_COLOR_VALUE_REGEX = new RegExp(
  `(?:^|[\\s;{}])(${COLOR_PROPERTY_NAMES})\\s*:(?!\\s*['"\`])\\s*([^;{}]+)`,
  'gi',
);

function extractForbiddenNamedColors(valueText: string): string[] {
  const hits: string[] = [];
  for (const wordMatch of valueText.matchAll(/(?<![\w-])([a-zA-Z]+)(?![\w-])/g)) {
    const word = wordMatch[1];
    if (word && FORBIDDEN_NAMED_COLORS.has(word.toLowerCase())) {
      hits.push(word);
    }
  }
  return hits;
}

function isStylesheetFileLabel(fileLabel: string): boolean {
  return /\.(?:css|scss|sass|less)$/i.test(fileLabel.trim());
}

function isLikelyCssMultilineDeclaration(
  valueText: string,
  terminatedBySemicolon: boolean,
): boolean {
  if (!terminatedBySemicolon) return false;
  if (/\r?\n\s*[\w$'"-]+\??\s*:/.test(valueText)) return false;
  if (/=>|^\s*\|/m.test(valueText)) return false;
  if (/\b(?:interface|type|const|let|var|return|function|import|export)\b/.test(valueText)) {
    return false;
  }
  return true;
}

export function scanTextForBrandViolations(
  source: string,
  fileLabel = '<inline>',
): BrandViolation[] {
  const violations: BrandViolation[] = [];
  const isStylesheet = isStylesheetFileLabel(fileLabel);

  for (const match of source.matchAll(TAILWIND_FORBIDDEN_REGEX)) {
    const token = match[0];
    violations.push({
      file: fileLabel,
      kind: 'tailwind-class',
      token,
      reason: `Forbidden Tailwind green/teal/cyan utility class '${token}'`,
    });
  }

  for (const match of source.matchAll(TAILWIND_ARBITRARY_COLOR_REGEX)) {
    const token = match[0];
    const rawInner = match[1] ?? '';
    const normalizedInner = rawInner
      .replace(/_/g, ' ')
      .replace(/^\s*color\s*:\s*/i, '')
      .trim();
    if (!normalizedInner) continue;

    const directCheck = isForbiddenGreenOrTealColor(normalizedInner);
    if (directCheck.forbidden) {
      violations.push({
        file: fileLabel,
        kind: 'tailwind-class',
        token,
        reason: directCheck.reason || `Forbidden Tailwind arbitrary color class '${token}'`,
      });
      continue;
    }

    if (directCheck.rgba && directCheck.rgba.a === 0) {
      continue;
    }

    const withoutUrls = normalizedInner.replace(/\burl\([^)]*\)/gi, ' ');
    let reason: string | undefined;

    for (const hexMatch of withoutUrls.matchAll(HEX_TOKEN_REGEX)) {
      const check = isForbiddenGreenOrTealColor(hexMatch[0]);
      if (check.forbidden) {
        reason = check.reason || `Forbidden hex color '${hexMatch[0]}' in '${token}'`;
        break;
      }
    }
    if (!reason) {
      for (const funcMatch of withoutUrls.matchAll(FUNC_COLOR_REGEX)) {
        const check = isForbiddenGreenOrTealColor(funcMatch[0]);
        if (check.forbidden) {
          reason = check.reason || `Forbidden functional color '${funcMatch[0]}' in '${token}'`;
          break;
        }
      }
    }
    if (!reason) {
      const namedHits = extractForbiddenNamedColors(withoutUrls);
      if (namedHits.length > 0) {
        reason = `Forbidden CSS named color '${namedHits[0]}' in '${token}'`;
      }
    }

    if (reason) {
      violations.push({
        file: fileLabel,
        kind: 'tailwind-class',
        token,
        reason,
      });
    }
  }

  for (const match of source.matchAll(HEX_TOKEN_REGEX)) {
    const token = match[0];
    const check = isForbiddenGreenOrTealColor(token);
    if (check.forbidden) {
      violations.push({
        file: fileLabel,
        kind: 'hex-color',
        token,
        reason: check.reason || `Forbidden hex color '${token}'`,
      });
    }
  }

  for (const match of source.matchAll(FUNC_COLOR_REGEX)) {
    const token = match[0];
    const check = isForbiddenGreenOrTealColor(token);
    if (check.forbidden) {
      violations.push({
        file: fileLabel,
        kind: 'functional-color',
        token,
        reason: check.reason || `Forbidden functional color '${token}'`,
      });
    }
  }

  for (const match of source.matchAll(QUOTED_PROP_COLOR_VALUE_REGEX)) {
    const valueText = match[4] ?? match[5];
    if (!valueText) continue;
    for (const colorName of extractForbiddenNamedColors(valueText)) {
      violations.push({
        file: fileLabel,
        kind: 'named-color',
        token: match[0].trim(),
        reason: `Forbidden CSS named color '${colorName}'`,
      });
    }
  }

  for (const match of source.matchAll(UNQUOTED_CSS_COLOR_VALUE_REGEX)) {
    const rawValueText = match[2];
    if (!rawValueText) continue;

    let valueText = rawValueText;
    if (!isStylesheet && /[\r\n]/.test(rawValueText)) {
      const endOffset = (match.index ?? 0) + match[0].length;
      const terminatedBySemicolon = source[endOffset] === ';';
      if (!isLikelyCssMultilineDeclaration(rawValueText, terminatedBySemicolon)) {
        valueText = rawValueText.split(/\r?\n/, 1)[0] ?? '';
      }
    }

    if (!valueText.trim()) continue;
    for (const colorName of extractForbiddenNamedColors(valueText)) {
      violations.push({
        file: fileLabel,
        kind: 'named-color',
        token: match[0].trim(),
        reason: `Forbidden CSS named color '${colorName}'`,
      });
    }
  }

  return violations;
}

export function verifyPaletteCoverage(text: string): {
  complete: boolean;
  present: string[];
  missing: string[];
} {
  const upper = text.toUpperCase();
  const present: string[] = [];
  const missing: string[] = [];

  for (const hex of BVODAC_HEX_LIST) {
    if (upper.includes(hex.toUpperCase())) {
      present.push(hex);
    } else {
      missing.push(hex);
    }
  }

  return {
    complete: missing.length === 0,
    present,
    missing,
  };
}

export function verifyTypographyTokens(text: string): {
  valid: boolean;
  hasPoppins: boolean;
  hasInter: boolean;
} {
  const hasPoppins = /\bpoppins\b/i.test(text);
  const hasInter = /\binter\b/i.test(text);
  return {
    valid: hasPoppins && hasInter,
    hasPoppins,
    hasInter,
  };
}
