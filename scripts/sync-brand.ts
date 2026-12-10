import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRAND_CONFIG,
  BVODAC_PALETTE,
  type BrandConfig,
  type BvodacPalette,
  SEMANTIC_COLORS,
  type SemanticColors,
} from "../packages/config/src/brand.js";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function syncManifestContent(
  rawJson: string,
  brandConfig: BrandConfig = BRAND_CONFIG,
  palette: BvodacPalette = BVODAC_PALETTE,
): string {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  const updated: Record<string, unknown> = {
    ...parsed,
    name: brandConfig.productName,
    short_name: brandConfig.productName,
    description: `${brandConfig.productName} — ${brandConfig.attribution}`,
    theme_color: palette.navy,
    background_color: palette.white,
  };
  return `${JSON.stringify(updated, null, 2)}\n`;
}

export function syncHtmlTitleContent(
  rawHtml: string,
  brandConfig: BrandConfig = BRAND_CONFIG,
): string {
  return rawHtml.replace(/<title>([\s\S]*?)<\/title>/i, (_match, inner: string) => {
    const trimmed = inner.trim();
    const sepIndex = trimmed.indexOf("—");
    if (sepIndex !== -1) {
      const suffix = trimmed.slice(sepIndex + 1).trim();
      return `<title>${brandConfig.productName} — ${suffix}</title>`;
    }
    return `<title>${brandConfig.productName}</title>`;
  });
}

export function syncCapacitorConfigContent(
  rawTs: string,
  brandConfig: BrandConfig = BRAND_CONFIG,
): string {
  return rawTs
    .replace(/appId:\s*["'][^"']*["']/, `appId: ${JSON.stringify(brandConfig.mobile.appId)}`)
    .replace(/appName:\s*["'][^"']*["']/, `appName: ${JSON.stringify(brandConfig.productName)}`);
}

export function syncStringsXmlContent(
  rawXml: string,
  brandConfig: BrandConfig = BRAND_CONFIG,
): string {
  const safeName = escapeXml(brandConfig.productName);
  return rawXml
    .replace(
      /(<string\s+name="app_name">)([\s\S]*?)(<\/string>)/,
      `$1${safeName}$3`,
    )
    .replace(
      /(<string\s+name="title_activity_main">)([\s\S]*?)(<\/string>)/,
      `$1${safeName}$3`,
    );
}

export function syncColorsXmlContent(
  rawXml: string,
  palette: BvodacPalette = BVODAC_PALETTE,
  semantic: SemanticColors = SEMANTIC_COLORS,
): string {
  return rawXml
    .replace(
      /(<color\s+name="colorPrimary">)([\s\S]*?)(<\/color>)/,
      `$1${palette.navy}$3`,
    )
    .replace(
      /(<color\s+name="colorPrimaryDark">)([\s\S]*?)(<\/color>)/,
      `$1${semantic.primaryHover}$3`,
    )
    .replace(
      /(<color\s+name="colorAccent">)([\s\S]*?)(<\/color>)/,
      `$1${palette.crimson}$3`,
    );
}

export function syncInfoPlistContent(
  rawPlist: string,
  brandConfig: BrandConfig = BRAND_CONFIG,
): string {
  const safeName = escapeXml(brandConfig.productName);
  return rawPlist
    .replace(
      /(<key>CFBundleDisplayName<\/key>\s*<string>)([\s\S]*?)(<\/string>)/,
      `$1${safeName}$3`,
    )
    .replace(
      /(<key>CFBundleName<\/key>\s*<string>)([\s\S]*?)(<\/string>)/,
      `$1${safeName}$3`,
    );
}

interface SyncTarget {
  relPath: string;
  transform: (content: string) => string;
}

export function getSyncTargets(
  brandConfig: BrandConfig = BRAND_CONFIG,
  palette: BvodacPalette = BVODAC_PALETTE,
  semantic: SemanticColors = SEMANTIC_COLORS,
): SyncTarget[] {
  return [
    {
      relPath: "apps/web/public/manifest.webmanifest",
      transform: (c) => syncManifestContent(c, brandConfig, palette),
    },
    {
      relPath: "apps/admin/public/manifest.webmanifest",
      transform: (c) => syncManifestContent(c, brandConfig, palette),
    },
    {
      relPath: "apps/admin/index.html",
      transform: (c) => syncHtmlTitleContent(c, brandConfig),
    },
    {
      relPath: "apps/mobile/index.html",
      transform: (c) => syncHtmlTitleContent(c, brandConfig),
    },
    {
      relPath: "apps/mobile/capacitor.config.ts",
      transform: (c) => syncCapacitorConfigContent(c, brandConfig),
    },
    {
      relPath: "apps/mobile/android/app/src/main/res/values/strings.xml",
      transform: (c) => syncStringsXmlContent(c, brandConfig),
    },
    {
      relPath: "apps/mobile/android/app/src/main/res/values/colors.xml",
      transform: (c) => syncColorsXmlContent(c, palette, semantic),
    },
    {
      relPath: "apps/mobile/ios/App/App/Info.plist",
      transform: (c) => syncInfoPlistContent(c, brandConfig),
    },
  ];
}

export function runSyncBrand(repoRoot: string, checkOnly = false): {
  outOfSync: string[];
  updated: string[];
  skipped: string[];
  unchanged: string[];
} {
  const targets = getSyncTargets();
  const outOfSync: string[] = [];
  const updated: string[] = [];
  const skipped: string[] = [];
  const unchanged: string[] = [];

  for (const target of targets) {
    const absPath = resolve(repoRoot, target.relPath);
    if (!existsSync(absPath)) {
      skipped.push(target.relPath);
      console.log(`[skip] ${target.relPath} (target not yet present)`);
      continue;
    }

    const current = readFileSync(absPath, "utf8");
    const next = target.transform(current);
    if (current === next) {
      unchanged.push(target.relPath);
      console.log(`[ok]   ${target.relPath}`);
      continue;
    }

    if (checkOnly) {
      outOfSync.push(target.relPath);
      console.error(`[drift] ${target.relPath} is out of sync with @xjobs/config`);
    } else {
      writeFileSync(absPath, next, "utf8");
      updated.push(target.relPath);
      console.log(`[sync] ${target.relPath}`);
    }
  }

  return { outOfSync, updated, skipped, unchanged };
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const checkOnly = process.argv.includes("--check");
  const result = runSyncBrand(repoRoot, checkOnly);
  if (checkOnly && result.outOfSync.length > 0) {
    console.error(
      `[brand:sync] ${result.outOfSync.length} target(s) out of sync: ${result.outOfSync.join(", ")}`,
    );
    process.exit(1);
  }
  console.log(
    `[brand:sync] Done for ${BRAND_CONFIG.productName} (${relative(repoRoot, repoRoot) || "."}): updated=${result.updated.length}, ok=${result.unchanged.length}, skipped=${result.skipped.length}`,
  );
}
