import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BRAND_CONFIG, BVODAC_PALETTE } from "../../packages/config/src/brand.js";
import {
  isExcludedGeneratedPath,
  isGreenOrTealHsl,
  isGreenOrTealOklch,
  runBrandAudit,
  scanFileForBrandViolations,
} from "../check-brand.js";
import {
  syncCapacitorConfigContent,
  syncColorsXmlContent,
  syncHtmlTitleContent,
  syncInfoPlistContent,
  syncManifestContent,
  syncStringsXmlContent,
} from "../sync-brand.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("scripts/sync-brand pure transforms", () => {
  it("propagates centralized product name and BVODAC colors to web/admin/mobile descriptors", () => {
    const manifest = syncManifestContent(
      JSON.stringify({ name: "OldName", short_name: "Old", theme_color: "#000000" }),
    );
    const parsedManifest = JSON.parse(manifest) as Record<string, unknown>;
    expect(parsedManifest.name).toBe(BRAND_CONFIG.productName);
    expect(parsedManifest.short_name).toBe(BRAND_CONFIG.productName);
    expect(parsedManifest.theme_color).toBe(BVODAC_PALETTE.navy);
    expect(parsedManifest.background_color).toBe(BVODAC_PALETTE.white);

    const html = syncHtmlTitleContent("<head><title>OldApp — Admin Console</title></head>");
    expect(html).toContain(`<title>${BRAND_CONFIG.productName} — Admin Console</title>`);

    const cap = syncCapacitorConfigContent(
      `const config = { appId: "com.old.app", appName: "OldName" };`,
    );
    expect(cap).toContain(`appId: "${BRAND_CONFIG.mobile.appId}"`);
    expect(cap).toContain(`appName: "${BRAND_CONFIG.productName}"`);

    const stringsXml = syncStringsXmlContent(
      `<resources><string name="app_name">Old</string><string name="title_activity_main">Old</string></resources>`,
    );
    expect(stringsXml).toContain(`<string name="app_name">${BRAND_CONFIG.productName}</string>`);
    expect(stringsXml).toContain(
      `<string name="title_activity_main">${BRAND_CONFIG.productName}</string>`,
    );

    const colorsXml = syncColorsXmlContent(
      `<resources><color name="colorPrimary">#000</color><color name="colorPrimaryDark">#000</color><color name="colorAccent">#000</color></resources>`,
    );
    expect(colorsXml).toContain(`<color name="colorPrimary">${BVODAC_PALETTE.navy}</color>`);
    expect(colorsXml).toContain(`<color name="colorAccent">${BVODAC_PALETTE.crimson}</color>`);

    const plist = syncInfoPlistContent(
      `<dict><key>CFBundleDisplayName</key><string>Old</string><key>CFBundleName</key><string>Old</string></dict>`,
    );
    expect(plist).toContain(`<key>CFBundleDisplayName</key><string>${BRAND_CONFIG.productName}</string>`);
    expect(plist).toContain(`<key>CFBundleName</key><string>${BRAND_CONFIG.productName}</string>`);
  });
});

describe("scripts/check-brand color & centralization enforcement", () => {
  it("allows all BVODAC palette & semantic colors without false positives", () => {
    const safeSample = `
      .btn { background-color: #14274E; color: #FFFFFF; border-color: #E2E8F0; }
      .alert-err { background-color: #FEE2E2; color: #D52D3A; }
      .alert-warn { background-color: #FEF3C7; color: #B45309; }
      .surface { background-color: #F3F5F8; color: #252B36; }
    `;
    const violations = scanFileForBrandViolations("apps/web/src/styles/app.css", safeSample);
    expect(violations).toHaveLength(0);
  });

  it("rejects green and teal across hex, rgb, hsl, oklch, Tailwind classes, and named colors", () => {
    expect(isGreenOrTealHsl(120, 100, 50)).toBe(true);
    expect(isGreenOrTealHsl(180, 100, 25)).toBe(true);
    expect(isGreenOrTealHsl(220, 59, 19)).toBe(false);
    expect(isGreenOrTealOklch(0.15, 150)).toBe(true);

    const badCss = `
      .a { color: #00FF00; }
      .b { color: rgb(0, 128, 128); }
      .c { color: hsl(160, 60%, 45%); }
      .d { color: oklch(0.7 0.15 150); }
      .e { color: teal; }
    `;
    const cssViolations = scanFileForBrandViolations("apps/web/src/bad.css", badCss);
    expect(cssViolations.length).toBeGreaterThanOrEqual(5);
    expect(cssViolations.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    const badTsx = `
      export function BadHeader() {
        return (
          <header className="bg-teal-500 text-green-600">
            <span>{"Xjobs"}</span>
          </header>
        );
      }
    `;
    const tsxViolations = scanFileForBrandViolations("apps/web/src/Header.tsx", badTsx);
    expect(tsxViolations.some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("bg-teal-500"))).toBe(true);
    expect(tsxViolations.some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("text-green-600"))).toBe(true);
    expect(tsxViolations.some((v) => v.rule === "CENTRALIZED_BRAND_NAME")).toBe(true);
  });

  it("catches multi-word Xjobs literals in JSX, templates, strings, HTML, and SVG without false positives on comments/identifiers", () => {
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", "<h1>Welcome to Xjobs</h1>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", "const msg = `Welcome to Xjobs, ${user}`;").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", 'const t = "Xjobs Nigeria";').some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", '<img alt="Xjobs logo" />').some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/index.html", "<title>Xjobs — Jobs</title>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/public/logo.svg", "<svg><text>Xjobs</text></svg>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", "<h1>Welcome to NaJob HR</h1>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", "<span>NJ Pay</span>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);

    // Safe usages: comments, TS identifiers, @xjobs scope, URLs
    const safeTsx = `
      // Welcome to Xjobs comment
      /* Xjobs block comment */
      import { BRAND_CONFIG } from "@xjobs/config";
      import type { XjobsDatabase } from "@xjobs/db";
      export type XjobsDb = XjobsDatabase;
      const webUrl = "https://xjobs.ng";
      const industry = "Green Energy";
      export function SafeHero() {
        return (
          <>
            {/* Welcome to Xjobs JSX comment */}
            <h1>{BRAND_CONFIG.productName}</h1>
            <a href="https://xjobs.ng">Portal</a>
          </>
        );
      }
    `;
    expect(scanFileForBrandViolations("apps/web/src/SafeHero.tsx", safeTsx)).toEqual([]);
  });

  it("catches compound CSS named green/teal declarations, SVG/manifest assets, Tailwind sub-utilities, and CSS Color 4 units", () => {
    expect(
      scanFileForBrandViolations("apps/web/src/a.css", ".a { border: 1px solid teal; }").some(
        (v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("teal"),
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/a.css",
        ".a { background: linear-gradient(to right, teal, #14274E); }",
      ).some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("teal")),
    ).toBe(true);
    expect(
      scanFileForBrandViolations("apps/web/src/a.css", ".a { box-shadow: 0 0 4px green; }").some(
        (v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("green"),
      ),
    ).toBe(true);

    // Comments in CSS must not false-positive
    expect(
      scanFileForBrandViolations(
        "apps/web/src/a.css",
        "/* border: 1px solid teal; */\n.a { border: 1px solid #14274E; }",
      ),
    ).toEqual([]);

    // SVG & .webmanifest scanning (synced manifest allows Xjobs name, still rejects green/teal)
    const svgViolations = scanFileForBrandViolations(
      "apps/web/public/logo.svg",
      '<svg><rect fill="#008080" /><path fill="mediumseagreen" stroke="aqua" /><stop stop-color="teal" /></svg>',
    );
    expect(svgViolations.length).toBeGreaterThanOrEqual(4);
    expect(svgViolations.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    const manifestViolations = scanFileForBrandViolations(
      "apps/web/public/manifest.webmanifest",
      '{"name":"Xjobs","theme_color":"#008080"}',
    );
    expect(manifestViolations).toHaveLength(1);
    expect(manifestViolations[0]?.rule).toBe("NO_GREEN_TEAL");

    // Expanded Tailwind sub-utilities
    const twViolations = scanFileForBrandViolations(
      "apps/web/src/Card.tsx",
      `<div className="border-t-emerald-500 border-x-green-500 ring-offset-green-500 caret-teal-500 accent-teal-500 decoration-lime-500 stop-green-500 outline-cyan-400" />`,
    );
    expect(twViolations).toHaveLength(8);
    expect(twViolations.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    // CSS Color 4 units: rgb %, hsl turn/rad/grad, oklch % chroma
    const color4Violations = scanFileForBrandViolations(
      "apps/web/src/color4.css",
      `
        .a { color: rgb(0% 50% 50%); }
        .b { color: hsl(0.45turn 60% 45%); }
        .c { color: hsl(2.8rad 60% 45%); }
        .d { color: hsl(180grad 60% 45%); }
        .e { color: oklch(70% 15% 150); }
      `,
    );
    expect(color4Violations).toHaveLength(5);
    expect(color4Violations.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);
  });

  it("handles JSX closing tags, braced self-closing tags, apostrophes, and regex literals in TSX without blind spots or false positives", () => {
    // Challenger 2 #1: </div><a href="/jobs"> + accept="image/*" must NOT blank rest of file
    const pageViolations = scanFileForBrandViolations(
      "apps/web/src/Page.tsx",
      `export function Page() {
  return (
    <main>
      <div>Header</div><a href="/jobs">Jobs</a>
      <input type="file" accept="image/*" />
      <button className="bg-teal-500">Welcome to Xjobs</button>
    </main>
  );
}`,
    );
    expect(pageViolations.some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("bg-teal-500"))).toBe(true);
    expect(pageViolations.some((v) => v.rule === "CENTRALIZED_BRAND_NAME")).toBe(true);

    // Challenger 2 #2: <Icon size={16} /><Link href="/jobs"> + data-glob="assets/*"
    const headerViolations = scanFileForBrandViolations(
      "apps/web/src/Header.tsx",
      `export function Header() {
  return (
    <div>
      <Icon size={16} /><Link href="/jobs">Jobs</Link>
      <span data-glob="assets/*" />
      <p className="bg-teal-500">Welcome to Xjobs</p>
    </div>
  );
}`,
    );
    expect(headerViolations.some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("bg-teal-500"))).toBe(true);
    expect(headerViolations.some((v) => v.rule === "CENTRALIZED_BRAND_NAME")).toBe(true);

    // Challenger 2 #3: braced self-close + <img src="/a.png" /> + "/*"
    const appViolations = scanFileForBrandViolations(
      "apps/web/src/App.tsx",
      `const A = () => <Box a={1} /><img src="/a.png" />;
const x = "/*";
const bad = "Welcome to Xjobs";`,
    );
    expect(appViolations.some((v) => v.rule === "CENTRALIZED_BRAND_NAME")).toBe(true);

    // Challenger 2 #3.2 & #3.3: declaration-skip heuristic bypasses
    expect(
      scanFileForBrandViolations("apps/web/src/App.tsx", "<p>The type Xjobs is great</p>").some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/App.tsx",
        `export const msg = "Get Xjobs from 'BVODAC'";`,
      ).some((v) => v.rule === "CENTRALIZED_BRAND_NAME"),
    ).toBe(true);

    // Escaped string literal + ternary style/attribute named colors + regex literal with /*
    expect(
      scanFileForBrandViolations("apps/web/src/Escaped.ts", 'const s = "Hello\\nXjobs";').some(
        (v) => v.rule === "CENTRALIZED_BRAND_NAME",
      ),
    ).toBe(true);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/Ternary.tsx",
        `<div style={{ color: isErr ? "#D52D3A" : "teal" }} />`,
      ).some((v) => v.rule === "NO_GREEN_TEAL" && v.detail.includes("teal")),
    ).toBe(true);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/Regex.tsx",
        `const re = /foo\\/*bar/; const label = "Xjobs";`,
      ).some((v) => v.rule === "CENTRALIZED_BRAND_NAME"),
    ).toBe(true);

    // Reviewer 2 Finding 1 & 2: closing JSX tags + apostrophes before comments must NOT false-positive
    expect(
      scanFileForBrandViolations(
        "apps/web/src/A.tsx",
        "export const A = () => <h1>Hi</h1>; // Welcome to Xjobs\n",
      ),
    ).toEqual([]);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/A.tsx",
        "export const A = () => (<h1>Hi</h1> // Welcome to Xjobs\n);",
      ),
    ).toEqual([]);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/A.tsx",
        "export const A = () => (<div><h1>Hi</h1>{/* Welcome to Xjobs */}</div>);",
      ),
    ).toEqual([]);
    expect(
      scanFileForBrandViolations(
        "apps/web/src/A.tsx",
        `export const A = () => (
  <div>
    <p>Don't panic — Employer's & It's safe</p>
    {/* Welcome to Xjobs — avoid teal #008080 */}
    <p>Don't break same-line</p>{/* Welcome to Xjobs */}
  </div>
);`,
      ),
    ).toEqual([]);

    // Inline JSX style="content: 'green'" must not false-positive
    expect(
      scanFileForBrandViolations(
        "apps/web/src/SafeStyle.tsx",
        `<div style="content: 'green'; font-family: 'Green Sans', Inter;" />`,
      ),
    ).toEqual([]);
  });

  it("catches Tailwind arbitrary functional (_) and arbitrary named colors without false-positiving on url() or safe colors", () => {
    const arbitraryViolations = scanFileForBrandViolations(
      "apps/web/src/Arbitrary.tsx",
      `<div
  className="bg-[rgb(0_128_128)] text-[hsl(160_60%_45%)] bg-[oklch(0.7_0.15_150)] bg-[teal] border-[color:teal] text-[mediumseagreen] bg-[#008080] text-[rgba(0,128,128,0.5)] shadow-[0_0_4px_teal] hover:bg-[color:teal]/50 !bg-[green] [color:teal]"
/>`,
    );
    expect(arbitraryViolations).toHaveLength(12);
    expect(arbitraryViolations.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    // Important modifier on standard Tailwind green/teal utility
    expect(
      scanFileForBrandViolations("apps/web/src/Imp.tsx", `<div className="!bg-teal-500" />`),
    ).toHaveLength(1);

    // Also works in plain HTML without EMBEDDED_CSS_DECL_RE
    const htmlArbitrary = scanFileForBrandViolations(
      "apps/web/src/index.html",
      `<div class="bg-[teal] border-[color:teal] [color:mediumseagreen] bg-[rgb(0_128_128)]"></div>`,
    );
    expect(htmlArbitrary).toHaveLength(4);
    expect(htmlArbitrary.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    // Safe arbitrary utilities must produce 0 violations
    expect(
      scanFileForBrandViolations(
        "apps/web/src/SafeArbitrary.tsx",
        `<div className="bg-[#14274E] text-[rgb(20_39_78)] bg-[url(/images/green_bg.png)] text-[14px] bg-[var(--brand-navy)]" />`,
      ),
    ).toEqual([]);
  });

  it("enforces case-insensitive CSS declarations and strips CSS comments inside HTML/SVG <style> blocks", () => {
    const upperCss = scanFileForBrandViolations(
      "apps/web/src/upper.css",
      `.a { COLOR: teal; BORDER: 1px solid TEAL; BACKGROUND-COLOR: mediumseagreen; CONTENT: "teal"; FONT-FAMILY: "Green Sans", Inter; }`,
    );
    expect(upperCss).toHaveLength(3);
    expect(upperCss.every((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);

    expect(
      scanFileForBrandViolations(
        "apps/web/src/safe.html",
        `<style>/* color: teal; color: #008080; background: rgb(0, 128, 128); Xjobs */ .a { color: #14274E; }</style>`,
      ),
    ).toEqual([]);

    expect(
      scanFileForBrandViolations(
        "apps/web/public/safe.svg",
        `<svg><style>/* fill: mediumseagreen; stroke: #008080; */</style><rect fill="#14274E" /></svg>`,
      ),
    ).toEqual([]);

    const mixedHtml = scanFileForBrandViolations(
      "apps/web/src/mixed.html",
      `<style>/* color: teal; */ .a { COLOR: mediumseagreen; }</style>`,
    );
    expect(mixedHtml).toHaveLength(1);
    expect(mixedHtml[0]?.rule).toBe("NO_GREEN_TEAL");
  });

  it("catches hyphenated/underscored Xjobs literals and non-code assets while sparing @xjobs, lowercase slugs, domains, emails, and bundle IDs", () => {
    for (const [file, content] of [
      ["apps/web/src/App.tsx", 'const a = "Xjobs-NG";'],
      ["apps/web/src/App.tsx", 'const b = "Xjobs-Nigeria";'],
      ["apps/web/src/App.tsx", 'const c = "Xjobs-Portal";'],
      ["apps/web/src/App.tsx", 'const d = "Xjobs_Portal";'],
      ["apps/web/src/index.html", "<title>Xjobs — Jobs</title>"],
      ["apps/web/public/logo.svg", "<svg><text>Xjobs</text></svg>"],
      ["apps/web/public/other.webmanifest", '{"name":"Xjobs"}'],
    ] as const) {
      const res = scanFileForBrandViolations(file, content);
      expect(res, `${file}: ${content}`).toHaveLength(1);
      expect(res[0]?.rule).toBe("CENTRALIZED_BRAND_NAME");
    }

    const safeBrandContexts = `
      import { BRAND_CONFIG } from "@xjobs/config";
      import type { XjobsDatabase } from "@xjobs/db";
      type XjobsDb = XjobsDatabase;
      const slug = "xjobs-monorepo";
      const domain = "https://xjobs.ng";
      const email = "no-reply@xjobs.bvodac.com";
      const bundleId = "com.bvodac.xjobs";
      export const label = BRAND_CONFIG.productName;
    `;
    expect(scanFileForBrandViolations("apps/web/src/SafeBrand.ts", safeBrandContexts)).toEqual([]);
  });

  it("excludes Capacitor cap-sync generated public bundles while still scanning real public/, mobile src, strings.xml, and Info.plist", () => {
    expect(isExcludedGeneratedPath("apps/mobile/android/app/src/main/assets/public")).toBe(true);
    expect(isExcludedGeneratedPath("apps/mobile/android/app/src/main/assets/public/index.html")).toBe(true);
    expect(isExcludedGeneratedPath("apps/mobile/ios/App/App/public")).toBe(true);
    expect(isExcludedGeneratedPath("apps/mobile/ios/App/App/public/assets/index.js")).toBe(true);
    expect(isExcludedGeneratedPath("apps/mobile/public")).toBe(false);
    expect(isExcludedGeneratedPath("apps/web/public/logo.svg")).toBe(false);

    const tmpRoot = mkdtempSync(resolve(dirname(fileURLToPath(import.meta.url)), ".tmp-brand-"));
    try {
      const write = (rel: string, content: string) => {
        const abs = resolve(tmpRoot, rel);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, "utf8");
      };

      write(
        "packages/config/src/brand.ts",
        `export const TOKENS = ["#14274E", "#D52D3A", "#FFFFFF", "#F3F5F8", "#64748B", "#252B36", "Poppins", "Inter"];`,
      );
      write(
        "packages/ui/src/styles/tokens.css",
        `:root { --a: #14274E; --b: #D52D3A; --c: #FFFFFF; --d: #F3F5F8; --e: #64748B; --f: #252B36; }`,
      );
      write(
        "packages/ui/src/styles/theme.css",
        `@theme { --color-*: initial; --color-navy: #14274E; --color-crimson: #D52D3A; }`,
      );
      write(
        "packages/ui/src/styles/fonts.css",
        `@import "@fontsource/poppins/400.css";\n@import "@fontsource/inter/400.css";`,
      );

      // Generated Capacitor bundle directories must be skipped
      write(
        "apps/mobile/android/app/src/main/assets/public/index.html",
        `<title>Xjobs</title><div class="bg-teal-500"></div>`,
      );
      write(
        "apps/mobile/android/app/src/main/assets/public/assets/main.js",
        `console.log("Xjobs", "#008080");`,
      );
      write(
        "apps/mobile/ios/App/App/public/index.html",
        `<title>Xjobs</title><div class="bg-green-500"></div>`,
      );
      write(
        "apps/mobile/android/app/src/main/assets/capacitor.config.json",
        `{"appName":"Xjobs","appId":"com.bvodac.xjobs"}`,
      );

      // Real public/ assets and mobile source/native descriptors must still be scanned
      write("apps/mobile/public/bad.svg", `<svg><rect fill="teal" /></svg>`);
      write("apps/mobile/src/App.tsx", `export const Bad = () => <div className="bg-teal-500">Xjobs</div>;`);
      write(
        "apps/mobile/android/app/src/main/res/values/strings.xml",
        `<resources><string name="app_name">Xjobs</string><color name="bad">#008080</color></resources>`,
      );
      write(
        "apps/mobile/ios/App/App/Info.plist",
        `<plist><dict><key>CFBundleDisplayName</key><string>Xjobs</string></dict></plist>`,
      );

      const audit = runBrandAudit(tmpRoot);
      const filesWithViolations = new Set(audit.violations.map((v) => v.file));

      expect(filesWithViolations.has("apps/mobile/android/app/src/main/assets/public/index.html")).toBe(false);
      expect(filesWithViolations.has("apps/mobile/android/app/src/main/assets/public/assets/main.js")).toBe(false);
      expect(filesWithViolations.has("apps/mobile/ios/App/App/public/index.html")).toBe(false);

      expect(filesWithViolations.has("apps/mobile/public/bad.svg")).toBe(true);
      expect(filesWithViolations.has("apps/mobile/src/App.tsx")).toBe(true);
      expect(filesWithViolations.has("apps/mobile/android/app/src/main/res/values/strings.xml")).toBe(true);
      expect(filesWithViolations.has("apps/mobile/ios/App/App/Info.plist")).toBe(false);

      // Verify Info.plist itself would still be flagged if it had green/teal
      const badPlist = scanFileForBrandViolations(
        "apps/mobile/ios/App/App/Info.plist",
        `<plist><string>#008080</string></plist>`,
      );
      expect(badPlist.some((v) => v.rule === "NO_GREEN_TEAL")).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("passes brand audit across the entire current repository", () => {
    const audit = runBrandAudit(REPO_ROOT);
    expect(audit.filesScanned).toBeGreaterThan(10);
    expect(audit.violations).toEqual([]);
  });
});
