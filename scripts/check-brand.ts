import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export interface BrandViolation {
  file: string;
  line: number;
  rule: "NO_GREEN_TEAL" | "PALETTE_TYPOGRAPHY" | "CENTRALIZED_BRAND_NAME";
  detail: string;
}

const JS_TS_EXTENSIONS = new Set([
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
]);

const SCAN_EXTENSIONS = new Set([
  ".css",
  ".scss",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".html",
  ".xml",
  ".plist",
  ".svg",
  ".webmanifest",
]);

const CODE_AND_MANIFEST_EXTENSIONS = new Set([
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".html",
  ".xml",
  ".plist",
  ".svg",
  ".webmanifest",
]);

const CSS_EXTENSIONS = new Set([".css", ".scss"]);

const EXCLUDED_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  ".next",
  "coverage",
  "e2e",
  ".gradle",
  "build",
  "Pods",
  "playwright-report",
  "test-results",
  ".pglite-data",
]);

// Generated Capacitor compiled-bundle output directories copied by `cap sync`.
// Excluded by exact repo-relative path prefix so real `public/` source/assets remain scanned.
const EXCLUDED_PATH_PREFIXES = [
  "apps/mobile/android/app/src/main/assets/public",
  "apps/mobile/ios/App/App/public",
];

export function isExcludedGeneratedPath(relPosixPath: string): boolean {
  return EXCLUDED_PATH_PREFIXES.some(
    (prefix) => relPosixPath === prefix || relPosixPath.startsWith(`${prefix}/`),
  );
}

const ALLOWED_BRAND_LITERAL_PREFIXES = ["packages/config/"];
const ALLOWED_BRAND_LITERAL_EXACT = new Set([
  "apps/web/public/manifest.webmanifest",
  "apps/admin/public/manifest.webmanifest",
  "apps/admin/index.html",
  "apps/mobile/index.html",
  "apps/mobile/capacitor.config.ts",
  "apps/mobile/android/app/src/main/res/values/strings.xml",
  "apps/mobile/ios/App/App/Info.plist",
]);

const GREEN_TEAL_NAMED_COLORS = [
  "green",
  "darkgreen",
  "forestgreen",
  "limegreen",
  "mediumseagreen",
  "seagreen",
  "springgreen",
  "mediumspringgreen",
  "palegreen",
  "lightgreen",
  "darkseagreen",
  "yellowgreen",
  "greenyellow",
  "lawngreen",
  "chartreuse",
  "lime",
  "teal",
  "darkcyan",
  "lightseagreen",
  "mediumaquamarine",
  "aquamarine",
  "turquoise",
  "mediumturquoise",
  "darkturquoise",
  "paleturquoise",
  "cyan",
  "aqua",
  "olive",
  "olivedrab",
  "darkolivegreen",
  "mintcream",
  "honeydew",
].join("|");

const NAMED_COLOR_WORD_RE = new RegExp(`\\b(${GREEN_TEAL_NAMED_COLORS})\\b`, "gi");

const CSS_DECLARATION_RE =
  /(?:^|[{\s;])(--?[a-zA-Z0-9_-]+|[a-zA-Z-]+)\s*:\s*([^;{}]+)/gi;

const SVG_HTML_COLOR_ATTR_RE =
  /\b(?:fill|stroke|stop-color|stopColor|flood-color|floodColor|lighting-color|lightingColor|color|bgcolor)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`]*)["'`]\s*\})/gi;

const INLINE_STYLE_ATTR_RE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

const JSX_COLOR_ATTR_SET = new Set([
  "fill",
  "stroke",
  "stop-color",
  "stopcolor",
  "flood-color",
  "floodcolor",
  "lighting-color",
  "lightingcolor",
  "color",
  "bgcolor",
]);

const CSS_COLOR_PROP_NAMES_LIST = [
  "color",
  "background",
  "backgroundColor",
  "background-color",
  "backgroundImage",
  "background-image",
  "border",
  "borderColor",
  "border-color",
  "borderTop",
  "borderTopColor",
  "border-top",
  "border-top-color",
  "borderRight",
  "borderRightColor",
  "border-right",
  "border-right-color",
  "borderBottom",
  "borderBottomColor",
  "border-bottom",
  "border-bottom-color",
  "borderLeft",
  "borderLeftColor",
  "border-left",
  "border-left-color",
  "borderInline",
  "borderBlock",
  "outline",
  "outlineColor",
  "outline-color",
  "boxShadow",
  "box-shadow",
  "textShadow",
  "text-shadow",
  "fill",
  "stroke",
  "stopColor",
  "stop-color",
  "floodColor",
  "flood-color",
  "lightingColor",
  "lighting-color",
  "accentColor",
  "accent-color",
  "caretColor",
  "caret-color",
  "textDecorationColor",
  "text-decoration-color",
  "theme_color",
  "background_color",
];

const CSS_COLOR_PROP_NAME_SET = new Set(
  CSS_COLOR_PROP_NAMES_LIST.map((name) => name.toLowerCase()),
);

const CSS_COLOR_PROP_NAMES = CSS_COLOR_PROP_NAMES_LIST.join("|");

const OBJECT_COLOR_PROPERTY_RE = new RegExp(
  `(?:["'])?(?:${CSS_COLOR_PROP_NAMES})(?:["'])?\\s*:\\s*["'\`]([^"'\`]+)["'\`]`,
  "gi",
);

const EMBEDDED_CSS_DECL_RE = new RegExp(
  `(?<!\\[)\\b(?:${CSS_COLOR_PROP_NAMES}|--[a-zA-Z0-9_-]+)\\s*:\\s*([^;"'\`}\\n]+)`,
  "gi",
);

const TAILWIND_COLOR_UTILITY_PREFIX =
  "(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|inset-ring|shadow|inset-shadow|fill|stroke|stop|from|via|to|accent|caret|decoration|outline|divide|placeholder)";

const TAILWIND_GREEN_TEAL_RE = new RegExp(
  `(?:^|[\\s"'\`:/!])${TAILWIND_COLOR_UTILITY_PREFIX}-(?:green|emerald|teal|cyan|lime)(?:-\\d+|\\b)`,
  "g",
);

const TAILWIND_ARBITRARY_COLOR_RE = new RegExp(
  `(?:^|[\\s"'\`:/!])(?:${TAILWIND_COLOR_UTILITY_PREFIX}-\\[|\\[(?:${CSS_COLOR_PROP_NAMES}|--[a-zA-Z0-9_-]+):)([^\\[\\]\\s"'\`]+)\\]`,
  "gi",
);

const HEX_COLOR_RE = /#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGB_COLOR_RE =
  /\brgba?\([\s_]*([0-9.]+%?)[\s_]*[,\s_][\s_]*([0-9.]+%?)[\s_]*[,\s_][\s_]*([0-9.]+%?)/gi;
const HSL_COLOR_RE =
  /\bhsla?\([\s_]*(-?[0-9.]+)(deg|turn|rad|grad)?[\s_]*[,\s_][\s_]*([0-9.]+)%?[\s_]*[,\s_][\s_]*([0-9.]+)%?/gi;
const OKLCH_COLOR_RE =
  /\boklch\([\s_]*([0-9.]+%?)[\s_]+([0-9.]+%?)[\s_]+(-?[0-9.]+)(deg|turn|rad|grad)?/gi;

export const BRAND_LITERAL_RE =
  /(?<![A-Za-z0-9_@/])(?:Xjobs|SpaceHR|NaJob(?:\s+HR)?|NJ\s+(?:Core|Pay|Hire|Pulse|Flex|Vault|Time))(?![A-Za-z0-9]|\.[A-Za-z])/g;

function parseRgbChannel(token: string): number {
  const num = Number.parseFloat(token);
  return token.endsWith("%") ? (num / 100) * 255 : num;
}

function parseCssAngleDegrees(value: number, unit?: string): number {
  switch (unit?.toLowerCase()) {
    case "turn":
      return value * 360;
    case "rad":
      return value * (180 / Math.PI);
    case "grad":
      return value * 0.9;
    default:
      return value;
  }
}

function parseOklchChroma(token: string): number {
  const num = Number.parseFloat(token);
  return token.endsWith("%") ? (num / 100) * 0.4 : num;
}

export function rgbToHsl(r255: number, g255: number, b255: number): [number, number, number] {
  const r = Math.max(0, Math.min(255, r255)) / 255;
  const g = Math.max(0, Math.min(255, g255)) / 255;
  const b = Math.max(0, Math.min(255, b255)) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, Math.round(l * 100)];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    default:
      h = (r - g) / d + 4;
      break;
  }
  h *= 60;

  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function isGreenOrTealHsl(h: number, s: number, l: number): boolean {
  const normalizedHue = ((h % 360) + 360) % 360;
  return s >= 12 && l >= 8 && l <= 95 && normalizedHue >= 75 && normalizedHue <= 192;
}

export function isGreenOrTealOklch(chroma: number, hue: number): boolean {
  const normalizedHue = ((hue % 360) + 360) % 360;
  return chroma >= 0.03 && normalizedHue >= 115 && normalizedHue <= 205;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(hex[0]! + hex[0]!, 16);
    const g = Number.parseInt(hex[1]! + hex[1]!, 16);
    const b = Number.parseInt(hex[2]! + hex[2]!, 16);
    return [r, g, b];
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function isAllowedBrandLiteralPath(relPosixPath: string): boolean {
  if (ALLOWED_BRAND_LITERAL_PREFIXES.some((prefix) => relPosixPath.startsWith(prefix))) {
    return true;
  }
  return ALLOWED_BRAND_LITERAL_EXACT.has(relPosixPath);
}

function isExemptFile(relPosixPath: string): boolean {
  return relPosixPath === "scripts/check-brand.ts" || relPosixPath.startsWith("scripts/__tests__/");
}

function lineNumberAtOffset(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < content.length; i += 1) {
    if (content[i] === "\n") line += 1;
  }
  return line;
}

function blankCommentsPreservingNewlines(segment: string): string {
  return segment.replace(/[^\r\n]/g, " ");
}

function stripCssComments(content: string, allowLineComments: boolean): string {
  const out: string[] = [];
  let i = 0;
  let quote: "'" | '"' | null = null;

  while (i < content.length) {
    const ch = content[i]!;
    const next = content[i + 1];

    if (quote) {
      out.push(ch);
      if (ch === "\\" && i + 1 < content.length) {
        out.push(content[i + 1]!);
        i += 2;
        continue;
      }
      if (ch === quote || ch === "\n") {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      out.push(ch);
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      const end = content.indexOf("*/", i + 2);
      const stop = end === -1 ? content.length : end + 2;
      out.push(blankCommentsPreservingNewlines(content.slice(i, stop)));
      i = stop;
      continue;
    }

    if (allowLineComments && ch === "/" && next === "/" && content[i - 1] !== ":") {
      let stop = content.indexOf("\n", i + 2);
      if (stop === -1) stop = content.length;
      out.push(blankCommentsPreservingNewlines(content.slice(i, stop)));
      i = stop;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

function getScriptKind(ext: string): ts.ScriptKind {
  switch (ext) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

function collectJsTsCommentRanges(sourceFile: ts.SourceFile): ts.CommentRange[] {
  const text = sourceFile.text;
  const seen = new Set<string>();
  const ranges: ts.CommentRange[] = [];

  const add = (list: ts.CommentRange[] | undefined) => {
    if (!list) return;
    for (const r of list) {
      const key = `${r.pos}:${r.end}`;
      if (!seen.has(key)) {
        seen.add(key);
        ranges.push(r);
      }
    }
  };

  const visit = (node: ts.Node) => {
    add(ts.getLeadingCommentRanges(text, node.pos));
    add(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(sourceFile)) {
      visit(child);
    }
  };

  visit(sourceFile);
  return ranges.sort((a, b) => a.pos - b.pos || a.end - b.end);
}

function blankCommentRanges(content: string, ranges: ts.CommentRange[]): string {
  if (ranges.length === 0) return content;
  const out: string[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.pos < cursor) continue;
    out.push(content.slice(cursor, r.pos));
    out.push(blankCommentsPreservingNewlines(content.slice(r.pos, r.end)));
    cursor = r.end;
  }
  out.push(content.slice(cursor));
  return out.join("");
}

type StringOrTemplateChunk =
  | ts.StringLiteral
  | ts.NoSubstitutionTemplateLiteral
  | ts.TemplateHead
  | ts.TemplateMiddle
  | ts.TemplateTail;

function isStringOrTemplateChunk(node: ts.Node): node is StringOrTemplateChunk {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  );
}

function isExemptBrandStringNode(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (
    (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
    parent.moduleSpecifier === node
  ) {
    return true;
  }
  if (ts.isExternalModuleReference(parent) && parent.expression === node) {
    return true;
  }
  if (
    ts.isCallExpression(parent) &&
    parent.arguments[0] === node &&
    (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(parent.expression) && parent.expression.text === "require"))
  ) {
    return true;
  }
  if (
    ts.isLiteralTypeNode(parent) &&
    parent.parent &&
    ts.isImportTypeNode(parent.parent) &&
    parent.parent.argument === parent
  ) {
    return true;
  }
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  if (ts.isImportSpecifier(parent) && parent.propertyName === node) {
    return true;
  }
  if (ts.isExportSpecifier(parent) && (parent.name === node || parent.propertyName === node)) {
    return true;
  }
  return false;
}

function collectStringChunksInside(root: ts.Node): StringOrTemplateChunk[] {
  const out: StringOrTemplateChunk[] = [];
  const visit = (n: ts.Node) => {
    if (isStringOrTemplateChunk(n)) {
      out.push(n);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
  return out;
}

function stripNonJsCommentsPreservingLines(content: string, ext: string): string {
  if (ext === ".html" || ext === ".xml" || ext === ".plist" || ext === ".svg") {
    const withoutHtmlComments = content.replace(/<!--[\s\S]*?-->/g, (m) =>
      blankCommentsPreservingNewlines(m),
    );
    if (ext === ".html" || ext === ".svg") {
      return withoutHtmlComments.replace(
        /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
        (_m, open: string, inner: string, close: string) =>
          `${open}${stripCssComments(inner, false)}${close}`,
      );
    }
    return withoutHtmlComments;
  }
  if (CSS_EXTENSIONS.has(ext)) {
    return stripCssComments(content, ext === ".scss");
  }
  return content;
}

function pushNamedColorViolations(
  violations: BrandViolation[],
  seenNamed: Set<string>,
  relPosixPath: string,
  fullContent: string,
  value: string,
  valueStartOffset: number,
): void {
  const sanitized = value.replace(/url\([^)]*\)/gi, (m) => blankCommentsPreservingNewlines(m));
  for (const match of sanitized.matchAll(NAMED_COLOR_WORD_RE)) {
    const colorName = match[1]!;
    const offset = valueStartOffset + (match.index ?? 0);
    const line = lineNumberAtOffset(fullContent, offset);
    const key = `${line}:${offset}:${colorName.toLowerCase()}`;
    if (seenNamed.has(key)) continue;
    seenNamed.add(key);
    violations.push({
      file: relPosixPath,
      line,
      rule: "NO_GREEN_TEAL",
      detail: `Forbidden green/teal named color '${colorName}'`,
    });
  }
}

function scanNamedColorsInCssBlock(
  violations: BrandViolation[],
  seenNamed: Set<string>,
  relPosixPath: string,
  fullContent: string,
  cssBlock: string,
  blockStartOffset: number,
): void {
  for (const decl of cssBlock.matchAll(CSS_DECLARATION_RE)) {
    const prop = decl[1]!.toLowerCase();
    if (prop === "content" || prop === "font-family" || prop === "grid-template-areas") {
      continue;
    }
    const rawValue = decl[2]!;
    const declOffset = blockStartOffset + (decl.index ?? 0);
    const colonOffsetInDecl = decl[0].indexOf(":");
    const afterColon = decl[0].slice(colonOffsetInDecl + 1);
    const leadingWs = afterColon.length - afterColon.trimStart().length;
    const valueOffset = declOffset + colonOffsetInDecl + 1 + leadingWs;
    pushNamedColorViolations(
      violations,
      seenNamed,
      relPosixPath,
      fullContent,
      rawValue,
      valueOffset,
    );
  }
}

export function scanFileForBrandViolations(
  relPosixPath: string,
  content: string,
): BrandViolation[] {
  if (isExemptFile(relPosixPath)) {
    return [];
  }

  const ext = extname(relPosixPath).toLowerCase();
  const isJsTs = JS_TS_EXTENSIONS.has(ext);
  const violations: BrandViolation[] = [];
  const sourceFile = isJsTs
    ? ts.createSourceFile(relPosixPath, content, ts.ScriptTarget.Latest, true, getScriptKind(ext))
    : null;
  const stripped = sourceFile
    ? blankCommentRanges(content, collectJsTsCommentRanges(sourceFile))
    : stripNonJsCommentsPreservingLines(content, ext);
  const lines = stripped.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const lineNum = i + 1;
    const lineText = lines[i]!;

    if (SCAN_EXTENSIONS.has(ext)) {
      for (const match of lineText.matchAll(HEX_COLOR_RE)) {
        const hexBody = match[1]!;
        const rgb = parseHexToRgb(hexBody);
        if (!rgb) continue;
        const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
        if (isGreenOrTealHsl(h, s, l)) {
          violations.push({
            file: relPosixPath,
            line: lineNum,
            rule: "NO_GREEN_TEAL",
            detail: `Forbidden green/teal hex color #${hexBody} (hsl(${h}, ${s}%, ${l}%))`,
          });
        }
      }

      for (const match of lineText.matchAll(RGB_COLOR_RE)) {
        const r = parseRgbChannel(match[1]!);
        const g = parseRgbChannel(match[2]!);
        const b = parseRgbChannel(match[3]!);
        const [h, s, l] = rgbToHsl(r, g, b);
        if (isGreenOrTealHsl(h, s, l)) {
          violations.push({
            file: relPosixPath,
            line: lineNum,
            rule: "NO_GREEN_TEAL",
            detail: `Forbidden green/teal rgb color ${match[0]} (hsl(${h}, ${s}%, ${l}%))`,
          });
        }
      }

      for (const match of lineText.matchAll(HSL_COLOR_RE)) {
        const h = parseCssAngleDegrees(Number.parseFloat(match[1]!), match[2]);
        const s = Number.parseFloat(match[3]!);
        const l = Number.parseFloat(match[4]!);
        if (isGreenOrTealHsl(h, s, l)) {
          violations.push({
            file: relPosixPath,
            line: lineNum,
            rule: "NO_GREEN_TEAL",
            detail: `Forbidden green/teal hsl color ${match[0]}`,
          });
        }
      }

      for (const match of lineText.matchAll(OKLCH_COLOR_RE)) {
        const chroma = parseOklchChroma(match[2]!);
        const hue = parseCssAngleDegrees(Number.parseFloat(match[3]!), match[4]);
        if (isGreenOrTealOklch(chroma, hue)) {
          violations.push({
            file: relPosixPath,
            line: lineNum,
            rule: "NO_GREEN_TEAL",
            detail: `Forbidden green/teal oklch color ${match[0]}`,
          });
        }
      }

      for (const match of lineText.matchAll(TAILWIND_GREEN_TEAL_RE)) {
        violations.push({
          file: relPosixPath,
          line: lineNum,
          rule: "NO_GREEN_TEAL",
          detail: `Forbidden green/teal Tailwind utility ${match[0].trim()}`,
        });
      }

      for (const match of lineText.matchAll(TAILWIND_ARBITRARY_COLOR_RE)) {
        const inner = (match[1] ?? "")
          .replace(/url\([^)]*\)/gi, " ")
          .replaceAll("_", " ");
        for (const named of inner.matchAll(NAMED_COLOR_WORD_RE)) {
          violations.push({
            file: relPosixPath,
            line: lineNum,
            rule: "NO_GREEN_TEAL",
            detail: `Forbidden green/teal Tailwind arbitrary color '${named[1]}' in ${match[0].trim()}`,
          });
        }
      }
    }

    if (!isJsTs && CODE_AND_MANIFEST_EXTENSIONS.has(ext) && !isAllowedBrandLiteralPath(relPosixPath)) {
      for (const match of lineText.matchAll(BRAND_LITERAL_RE)) {
        violations.push({
          file: relPosixPath,
          line: lineNum,
          rule: "CENTRALIZED_BRAND_NAME",
          detail: `Hardcoded product name literal ${match[0]} outside @xjobs/config`,
        });
      }
    }
  }

  if (SCAN_EXTENSIONS.has(ext)) {
    const seenNamed = new Set<string>();
    if (sourceFile) {
      const checkBrandLiterals = !isAllowedBrandLiteralPath(relPosixPath);
      const visitAst = (node: ts.Node) => {
        if (checkBrandLiterals) {
          if (ts.isJsxText(node) && !node.containsOnlyTriviaWhiteSpaces) {
            const nodeStart = node.getStart(sourceFile);
            const rawText = node.getText(sourceFile);
            for (const match of rawText.matchAll(BRAND_LITERAL_RE)) {
              const line =
                sourceFile.getLineAndCharacterOfPosition(nodeStart + (match.index ?? 0)).line + 1;
              violations.push({
                file: relPosixPath,
                line,
                rule: "CENTRALIZED_BRAND_NAME",
                detail: `Hardcoded product name literal ${match[0]} outside @xjobs/config`,
              });
            }
          } else if (isStringOrTemplateChunk(node) && !isExemptBrandStringNode(node)) {
            const textMatches = Array.from(node.text.matchAll(BRAND_LITERAL_RE));
            if (textMatches.length > 0) {
              const nodeStart = node.getStart(sourceFile);
              const rawMatches = Array.from(node.getText(sourceFile).matchAll(BRAND_LITERAL_RE));
              for (let idx = 0; idx < textMatches.length; idx += 1) {
                const match = textMatches[idx]!;
                const rawMatch = rawMatches[idx];
                const offset =
                  rawMatch?.index !== undefined ? nodeStart + rawMatch.index : nodeStart;
                const line = sourceFile.getLineAndCharacterOfPosition(offset).line + 1;
                violations.push({
                  file: relPosixPath,
                  line,
                  rule: "CENTRALIZED_BRAND_NAME",
                  detail: `Hardcoded product name literal ${match[0]} outside @xjobs/config`,
                });
              }
            }
          }
        }

        if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.initializer) {
          const attrName = node.name.text.toLowerCase();
          if (attrName === "style" && isStringOrTemplateChunk(node.initializer)) {
            scanNamedColorsInCssBlock(
              violations,
              seenNamed,
              relPosixPath,
              content,
              node.initializer.text,
              node.initializer.getStart(sourceFile) + 1,
            );
          } else if (JSX_COLOR_ATTR_SET.has(attrName)) {
            for (const chunk of collectStringChunksInside(node.initializer)) {
              pushNamedColorViolations(
                violations,
                seenNamed,
                relPosixPath,
                content,
                chunk.text,
                chunk.getStart(sourceFile) + 1,
              );
            }
          }
        } else if (ts.isPropertyAssignment(node)) {
          let propName: string | null = null;
          if (
            ts.isIdentifier(node.name) ||
            ts.isStringLiteral(node.name) ||
            ts.isNoSubstitutionTemplateLiteral(node.name)
          ) {
            propName = node.name.text;
          }
          if (
            propName !== null &&
            (CSS_COLOR_PROP_NAME_SET.has(propName.toLowerCase()) || propName.startsWith("--"))
          ) {
            for (const chunk of collectStringChunksInside(node.initializer)) {
              pushNamedColorViolations(
                violations,
                seenNamed,
                relPosixPath,
                content,
                chunk.text,
                chunk.getStart(sourceFile) + 1,
              );
            }
          }
        } else if (isStringOrTemplateChunk(node)) {
          const isInlineStyleAttrValue =
            node.parent !== undefined &&
            ts.isJsxAttribute(node.parent) &&
            ts.isIdentifier(node.parent.name) &&
            node.parent.name.text.toLowerCase() === "style" &&
            node.parent.initializer === node;
          if (!isInlineStyleAttrValue) {
            for (const embedded of node.text.matchAll(EMBEDDED_CSS_DECL_RE)) {
              const val = embedded[1] ?? "";
              const valOffset =
                node.getStart(sourceFile) +
                1 +
                (embedded.index ?? 0) +
                embedded[0].indexOf(val);
              pushNamedColorViolations(
                violations,
                seenNamed,
                relPosixPath,
                content,
                val,
                valOffset,
              );
            }
          }
        }

        ts.forEachChild(node, visitAst);
      };

      visitAst(sourceFile);
    } else if (CSS_EXTENSIONS.has(ext)) {
      scanNamedColorsInCssBlock(violations, seenNamed, relPosixPath, stripped, stripped, 0);
    } else {
      if (ext === ".html" || ext === ".svg") {
        for (const styleTag of stripped.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
          const inner = styleTag[1] ?? "";
          const innerOffset = (styleTag.index ?? 0) + styleTag[0].indexOf(inner);
          scanNamedColorsInCssBlock(
            violations,
            seenNamed,
            relPosixPath,
            stripped,
            inner,
            innerOffset,
          );
        }
      }

      for (const attr of stripped.matchAll(SVG_HTML_COLOR_ATTR_RE)) {
        const val = attr[1] ?? attr[2] ?? attr[3] ?? "";
        const valOffset = (attr.index ?? 0) + attr[0].lastIndexOf(val);
        pushNamedColorViolations(violations, seenNamed, relPosixPath, stripped, val, valOffset);
      }

      for (const styleAttr of stripped.matchAll(INLINE_STYLE_ATTR_RE)) {
        const styleVal = styleAttr[1] ?? styleAttr[2] ?? "";
        const styleOffset = (styleAttr.index ?? 0) + styleAttr[0].indexOf(styleVal);
        scanNamedColorsInCssBlock(
          violations,
          seenNamed,
          relPosixPath,
          stripped,
          styleVal,
          styleOffset,
        );
      }

      for (const objProp of stripped.matchAll(OBJECT_COLOR_PROPERTY_RE)) {
        const val = objProp[1] ?? "";
        const valOffset = (objProp.index ?? 0) + objProp[0].lastIndexOf(val);
        pushNamedColorViolations(violations, seenNamed, relPosixPath, stripped, val, valOffset);
      }
    }
  }

  return violations;
}

function collectFiles(dir: string, repoRoot: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (EXCLUDED_DIRS.has(entry)) continue;
    const full = resolve(dir, entry);
    const relPosix = relative(repoRoot, full).replaceAll("\\", "/");
    if (isExcludedGeneratedPath(relPosix)) continue;
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectFiles(full, repoRoot, out);
    } else if (SCAN_EXTENSIONS.has(extname(entry).toLowerCase())) {
      out.push(full);
    }
  }
}

export function verifyPaletteAndTypographyFiles(repoRoot: string): BrandViolation[] {
  const violations: BrandViolation[] = [];

  const brandTsPath = resolve(repoRoot, "packages/config/src/brand.ts");
  if (!existsSync(brandTsPath)) {
    violations.push({
      file: "packages/config/src/brand.ts",
      line: 1,
      rule: "PALETTE_TYPOGRAPHY",
      detail: "Missing packages/config/src/brand.ts",
    });
  } else {
    const content = readFileSync(brandTsPath, "utf8");
    const requiredTokens = [
      "#14274E",
      "#D52D3A",
      "#FFFFFF",
      "#F3F5F8",
      "#64748B",
      "#252B36",
      "Poppins",
      "Inter",
    ];
    for (const token of requiredTokens) {
      if (!content.includes(token)) {
        violations.push({
          file: "packages/config/src/brand.ts",
          line: 1,
          rule: "PALETTE_TYPOGRAPHY",
          detail: `Missing required BVODAC brand token '${token}'`,
        });
      }
    }
  }

  const tokensCssPath = resolve(repoRoot, "packages/ui/src/styles/tokens.css");
  const themeCssPath = resolve(repoRoot, "packages/ui/src/styles/theme.css");
  const fontsCssPath = resolve(repoRoot, "packages/ui/src/styles/fonts.css");

  for (const [rel, abs] of [
    ["packages/ui/src/styles/tokens.css", tokensCssPath],
    ["packages/ui/src/styles/theme.css", themeCssPath],
    ["packages/ui/src/styles/fonts.css", fontsCssPath],
  ] as const) {
    if (!existsSync(abs)) {
      violations.push({
        file: rel,
        line: 1,
        rule: "PALETTE_TYPOGRAPHY",
        detail: `Missing required UI stylesheet ${rel}`,
      });
    }
  }

  if (existsSync(tokensCssPath)) {
    const tokens = readFileSync(tokensCssPath, "utf8");
    for (const hex of ["#14274E", "#D52D3A", "#FFFFFF", "#F3F5F8", "#64748B", "#252B36"]) {
      if (!tokens.includes(hex)) {
        violations.push({
          file: "packages/ui/src/styles/tokens.css",
          line: 1,
          rule: "PALETTE_TYPOGRAPHY",
          detail: `tokens.css missing BVODAC color ${hex}`,
        });
      }
    }
  }

  if (existsSync(themeCssPath)) {
    const theme = readFileSync(themeCssPath, "utf8");
    if (!theme.includes("--color-*: initial;")) {
      violations.push({
        file: "packages/ui/src/styles/theme.css",
        line: 1,
        rule: "PALETTE_TYPOGRAPHY",
        detail: "theme.css must reset default Tailwind palette via '--color-*: initial;'",
      });
    }
    if (!theme.includes("#14274E") || !theme.includes("#D52D3A")) {
      violations.push({
        file: "packages/ui/src/styles/theme.css",
        line: 1,
        rule: "PALETTE_TYPOGRAPHY",
        detail: "theme.css missing #14274E or #D52D3A",
      });
    }
  }

  if (existsSync(fontsCssPath)) {
    const fonts = readFileSync(fontsCssPath, "utf8");
    if (!fonts.includes("@fontsource/poppins") || !fonts.includes("@fontsource/inter")) {
      violations.push({
        file: "packages/ui/src/styles/fonts.css",
        line: 1,
        rule: "PALETTE_TYPOGRAPHY",
        detail: "fonts.css must import @fontsource/poppins and @fontsource/inter",
      });
    }
  }

  return violations;
}

export function runBrandAudit(repoRoot: string): {
  filesScanned: number;
  violations: BrandViolation[];
} {
  const files: string[] = [];
  collectFiles(repoRoot, repoRoot, files);

  const violations: BrandViolation[] = [...verifyPaletteAndTypographyFiles(repoRoot)];

  for (const absPath of files) {
    const relPosix = relative(repoRoot, absPath).replaceAll("\\", "/");
    const content = readFileSync(absPath, "utf8");
    violations.push(...scanFileForBrandViolations(relPosix, content));
  }

  return {
    filesScanned: files.length,
    violations,
  };
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const { filesScanned, violations } = runBrandAudit(repoRoot);

  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`[brand:check] FAIL ${v.file}:${v.line} [${v.rule}] ${v.detail}`);
    }
    console.error(
      `[brand:check] Failed with ${violations.length} violation(s) across ${filesScanned} scanned files.`,
    );
    process.exit(1);
  }

  console.log(
    `[brand:check] PASS — ${filesScanned} files scanned: zero green/teal colors, BVODAC palette + Poppins/Inter verified, centralized product name enforced.`,
  );
}
