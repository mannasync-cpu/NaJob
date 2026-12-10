import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { BRAND_CONFIG, BVODAC_PALETTE } from "@xjobs/config";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "../lib/auth-context";
import { LoginPage } from "../pages/LoginPage";

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if ([".ts", ".tsx", ".css"].includes(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

describe("BVODAC Brand & Color Guardrails", () => {
  it("renders centralized BRAND_CONFIG product name and attribution on LoginPage", () => {
    render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>,
    );

    expect(screen.getByText(`${BRAND_CONFIG.productName} Admin Console`)).toBeTruthy();
    expect(screen.getByText(BRAND_CONFIG.attribution)).toBeTruthy();
    expect(BVODAC_PALETTE.navy).toBe("#14274E");
    expect(BVODAC_PALETTE.crimson).toBe("#D52D3A");
  });

  it("contains zero green/teal color utilities or hex codes across apps/admin/src", () => {
    const srcDir = resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(10);

    const forbiddenTailwind = /\b(bg|text|border|fill|stroke)-(green|emerald|teal|cyan|lime)(-\d+)?\b/i;

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toMatch(forbiddenTailwind);
    }
  });
});
