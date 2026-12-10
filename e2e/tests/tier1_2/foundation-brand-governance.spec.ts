import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { env, resolveE2ePath, resolveWorkspacePath } from '../../src/config/env';
import {
  BVODAC_PALETTE,
  scanTextForBrandViolations,
  verifyPaletteCoverage,
  verifyTypographyTokens,
} from '../../src/helpers/color-brand';
import {
  collectMarkdownCorpus,
  extractMarkdownHeadings,
  findPackageDir,
  readJsonSafe,
  readTextSafe,
  walkWorkspaceFiles,
  type PackageManifest,
} from '../../src/helpers/workspace-discovery';
import {
  discoverTests,
  scanE2eOpaqueBoxViolations,
} from '../../src/helpers/test-discovery';
import { NIGERIAN_STATES } from '../../src/fixtures/nigerian-data';

const require = createRequire(import.meta.url);

function getWorkspaceRoot(): string {
  return env.workspaceRoot;
}

function getAllDocsText(): { docs: ReturnType<typeof collectMarkdownCorpus>; combined: string } {
  const docs = collectMarkdownCorpus(getWorkspaceRoot(), ['docs']);
  return {
    docs,
    combined: docs.map((d) => `\n<!-- ${d.relativePath} -->\n${d.content}`).join('\n'),
  };
}

function getStrategyDocsText(): { docs: ReturnType<typeof collectMarkdownCorpus>; combined: string } {
  const allDocs = collectMarkdownCorpus(getWorkspaceRoot(), ['docs']);
  const filtered = allDocs.filter((d) =>
    /(?:strategy|oss|evaluation|naming|architecture|build)/i.test(d.relativePath) ||
    /(?:build strategy|open-source|backup.*name|xjobs)/i.test(d.content),
  );
  const docs = filtered.length > 0 ? filtered : allDocs;
  return {
    docs,
    combined: docs.map((d) => d.content).join('\n\n'),
  };
}

function extractBackupShortlistSection(combined: string): RegExpExecArray | null {
  return (
    /#{3,4}[^\n]*(?:backup|alternative)[^\n]*shortlist[^\n]*\n([\s\S]{80,4000}?)(?=\n#{1,3}\s|$)/i.exec(
      combined,
    ) ??
    /#{2,4}[^\n]*(?:naming|backup|alternative|shortlist)[^\n]*\n([\s\S]{100,4000}?)(?=\n#{1,2}\s|$)/i.exec(
      combined,
    )
  );
}

function extractBackupShortlistRows(section: string): { rawLine: string; name: string }[] {
  const rows: { rawLine: string; name: string }[] = [];
  for (const line of section.split(/\r?\n/)) {
    if (/^\s*\|\s*[-:]+/.test(line)) continue;
    const bullet =
      /^\s*(?:[-*]|\d+\.)\s+\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*(?:[-–—:|(]|$)/.exec(
        line,
      );
    const numberedTable =
      /^\s*\|\s*\d+\s*\|\s*\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*\|/.exec(line);
    const namedTable =
      /^\s*\|\s*\*{0,2}([A-Za-z][A-Za-z0-9\s-]{2,30}?)\*{0,2}\s*\|/.exec(line);
    const raw = bullet?.[1] ?? numberedTable?.[1] ?? namedTable?.[1];
    if (!raw) continue;
    const clean = raw.trim();
    if (
      /^(?:name|candidate|candidate name|option|rationale|notes|primary|strategic positioning|best use case)$/i.test(
        clean,
      )
    ) {
      continue;
    }
    rows.push({ rawLine: line, name: clean });
  }
  return rows;
}

function extractBackupShortlistRationale(row: { rawLine: string; name: string }): string {
  const line = row.rawLine.trim();
  if (line.startsWith('|')) {
    const cells = line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.replace(/[*_`]+/g, '').trim());
    const nameIdx = cells.findIndex((c) => c.toLowerCase() === row.name.toLowerCase());
    const afterName = nameIdx >= 0 ? cells.slice(nameIdx + 1) : cells.slice(1);
    return afterName
      .join(' ')
      .replace(/[-–—.:;!?|*_`]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const escapedName = row.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return line
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, '')
    .replace(new RegExp(`^[*_\`\\s]*${escapedName}[*_\`\\s]*`, 'i'), '')
    .replace(/[-–—.:;!?|*_`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readPackageSources(pkgDir: string): { file: string; relativePath: string; content: string }[] {
  const files = walkWorkspaceFiles(pkgDir, {
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.scss', '.sql', '.json', '.html', '.xml', '.plist'],
  });
  return files.map((file) => ({
    file,
    relativePath: path.relative(getWorkspaceRoot(), file).replace(/\\/g, '/'),
    content: readTextSafe(file) ?? '',
  }));
}

function stripCommentsAndStringsForBrandCheck(source: string): string {
  return source.replace(
    /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`|(?<![:'"`\\])\/\/.*$/gm,
    (match) => {
      if (match.startsWith('/*') || match.startsWith('<!--') || match.startsWith('//')) {
        return match.replace(/[^\r\n]/g, ' ');
      }
      return match;
    },
  );
}

describe('Foundation, Brand & Governance (Tier 1 & Tier 2)', () => {
  // =========================================================================
  // F1 — Nigerian-Market SME & Enterprise Build Strategy (5 Tier 1 + 5 Tier 2)
  // =========================================================================
  describe('F1: Nigerian-Market SME & Enterprise Build Strategy', () => {
    it('[Tier 1][F1] Strategy deliverable exists in docs/ and covers both Nigerian SMEs and large enterprises', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bSMEs?\b|small\s*(?:and|\/|&)\s*medium\s+enterprises?/i);
      expect(combined).toMatch(/\blarge\s+(?:enterprises?|industries|employers?)\b/i);
    });

    it('[Tier 1][F1] Strategy addresses Nigerian localization (NGN pricing, 36 states + FCT Abuja, diaspora/international)', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bNGN\b|₦|\bNaira\b/i);
      expect(combined).toMatch(/36\s*states|FCT|Abuja/i);
      expect(combined).toMatch(/international|diaspora|remote/i);
    });

    it('[Tier 1][F1] Strategy specifies low-bandwidth resilience for Nigerian mobile networks', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/low[- ]bandwidth|3G|2G|lightweight|SSR|self[- ]hosted\s+fonts?|@fontsource|compression|caching/i);
    });

    it('[Tier 1][F1] Strategy covers Nigerian payment rails, KYB/CAC verification, and NDPA 2023 compliance', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/Paystack/i);
      expect(combined).toMatch(/Flutterwave/i);
      expect(combined).toMatch(/\bKYB\b|\bCAC\b|Corporate Affairs Commission/i);
      expect(combined).toMatch(/\bNDPA\b|Nigeria Data Protection/i);
    });

    it('[Tier 1][F1] Strategy evaluates hosting, architecture, and FX/NGN-USD cost options', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/hosting|cloud|VPS|deployment|region|latency/i);
      expect(combined).toMatch(/cost|FX|USD|NGN|pricing|scalability/i);
    });

    it('[Tier 2][F1] Strategy document is substantive (>= 2500 chars, multi-section headings) with zero stub markers', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined.length).toBeGreaterThanOrEqual(2_500);
      const headings = extractMarkdownHeadings(combined);
      expect(headings.length).toBeGreaterThanOrEqual(4);
      expect(combined).not.toMatch(/\b(?:TBD|FIXME|XXX|Lorem\s+ipsum)\b/i);
      expect(combined).not.toMatch(/\bTODO\s*:/i);
    });

    it('[Tier 2][F1] Strategy does not omit either customer segment (both SME tiers and enterprise bulk recruitment modeled)', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/SME/i);
      expect(combined).toMatch(/bulk\s+recruitment|project[- ]based\s+recruitment|enterprise/i);
    });

    it('[Tier 2][F1] Strategy does not assume USD-only billing and models NGN Naira pricing', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bNGN\b|₦|\bNaira\b/i);

      const negationClausePattern =
        /(?:\b(?:avoid(?:s|ing|ed)?|not|no|never|without|reject(?:s|ing|ed)?|prevent(?:s|ing|ed)?|instead\s+of|rather\s+than|eliminat(?:e|es|ing|ed)|replac(?:e|es|ing|ed)|unlike|away\s+from|cannot\s+be|must\s+not\s+be|should\s+not\s+be|do(?:es)?\s+not\s+(?:use|assume|require|mandate|rely\s+on))\b|\bnon[- ]|\banti[- ])/i;

      const affirmativeUsdOnlyMatches: string[] = [];
      for (const rx of [
        /\bUSD[- ]only\b/gi,
        /\bonly\s+(?:accepts?|supports?|bills?\s+in|prices?\s+in)\s+USD\b/gi,
        /\baccepts?\s+USD\s+only\b/gi,
      ]) {
        for (const match of combined.matchAll(rx)) {
          const idx = match.index ?? 0;
          const windowStart = Math.max(0, idx - 80);
          const rawPrefix = combined.slice(windowStart, idx);
          const lastDelim = Math.max(
            rawPrefix.lastIndexOf('.'),
            rawPrefix.lastIndexOf('!'),
            rawPrefix.lastIndexOf('?'),
            rawPrefix.lastIndexOf(';'),
            rawPrefix.lastIndexOf(','),
            rawPrefix.lastIndexOf('\n'),
          );
          const clausePrefix = (lastDelim >= 0 ? rawPrefix.slice(lastDelim + 1) : rawPrefix).replace(
            /[*_`]+/g,
            '',
          );
          if (!negationClausePattern.test(clausePrefix)) {
            affirmativeUsdOnlyMatches.push(`${clausePrefix}${match[0]}`.trim());
          }
        }
      }
      expect(affirmativeUsdOnlyMatches).toEqual([]);
    });

    it('[Tier 2][F1] Strategy addresses degraded connectivity and webhook retry/idempotency rather than always-on assumptions', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/idempoten|retry|webhook|intermittent|offline|degraded|timeout/i);
    });

    it('[Tier 2][F1] Strategy preserves BVODAC IP ownership without delegating core platform to closed third-party SaaS', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/BVODAC/i);
      expect(combined).toMatch(/ownership|self[- ]hosted|open[- ]source|lock[- ]in/i);
    });
  });

  // =========================================================================
  // F2 — Open-Source Evaluation & Zero Vendor Lock-In (5 Tier 1 + 5 Tier 2)
  // =========================================================================
  describe('F2: Open-Source Evaluation & Zero Vendor Lock-In', () => {
    it('[Tier 1][F2] Evaluation covers >= 2 open-source job-board foundations with retrieve/customize analysis', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const jobBoardOssCandidates = [
        /WP\s*Job\s*Manager/i,
        /PeelJobs/i,
        /Jobberbase/i,
        /JobBoard/i,
        /Next\.?js/i,
        /Laravel/i,
        /Django/i,
        /Fastify/i,
        /Medusa|Directus|Strapi/i,
      ];
      const matched = jobBoardOssCandidates.filter((rx) => rx.test(combined));
      expect(matched.length).toBeGreaterThanOrEqual(2);
    });

    it('[Tier 1][F2] Evaluation covers >= 2 open-source LMS foundations for Academy', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const lmsCandidates = [
        /Moodle/i,
        /Open\s*edX/i,
        /Canvas\s*LMS|\bCanvas\b/i,
        /Frappe\s*LMS/i,
        /Chamilo/i,
        /Sakai/i,
      ];
      const matched = lmsCandidates.filter((rx) => rx.test(combined));
      expect(matched.length).toBeGreaterThanOrEqual(2);
    });

    it('[Tier 1][F2] Evaluation covers >= 2 mobile cross-platform open-source foundations', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const mobileCandidates = [
        /Capacitor/i,
        /React\s*Native/i,
        /Expo/i,
        /Flutter/i,
        /Ionic/i,
      ];
      const matched = mobileCandidates.filter((rx) => rx.test(combined));
      expect(matched.length).toBeGreaterThanOrEqual(2);
    });

    it('[Tier 1][F2] Evaluation compares candidates across cost, scalability, and maintainability trade-offs', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/cost/i);
      expect(combined).toMatch(/scalability/i);
      expect(combined).toMatch(/maintainability/i);
    });

    it('[Tier 1][F2] Evaluation enforces zero unapproved vendor lock-in via portable open standards', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/vendor\s+lock[- ]in|lock[- ]in/i);
      expect(combined).toMatch(/PostgreSQL|Postgres/i);
      expect(combined).toMatch(/SMTP/i);
    });

    it('[Tier 2][F2] Evaluation includes structured multi-candidate comparison (tables or pros/cons trade-offs)', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const hasMarkdownTable = /\|[^\n]+\|\s*\n\|\s*:?-{3,}/m.test(combined);
      const hasTradeoffHeadings = /pros|cons|trade[- ]?offs?|comparison|verdict/i.test(combined);
      expect(hasMarkdownTable || hasTradeoffHeadings).toBe(true);
    });

    it('[Tier 2][F2] Evaluation explicitly rejects proprietary core SaaS/DB/auth lock-in', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/no\s+(?:unapproved\s+)?vendor\s+lock[- ]in|avoid(?:ing)?\s+.*lock[- ]in|rejected|pluggable\s+adapter/i);
    });

    it('[Tier 2][F2] Evaluation justifies deferring heavy full-LMS deployment for future Academy activation', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/Academy/i);
      expect(combined).toMatch(/future|activation|defer|phase|modular|lightweight/i);
    });

    it('[Tier 2][F2] Evaluation documents open-source license awareness (MIT/Apache/GPL/AGPL) to protect BVODAC IP', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bMIT\b|\bApache\b|\bGPL\b|\bAGPL\b|\blicense/i);
    });

    it('[Tier 2][F2] Documented chosen stack aligns with actual root package.json and workspace manifests', () => {
      const { combined } = getStrategyDocsText();
      const rootPkg = readJsonSafe<PackageManifest>(resolveWorkspacePath('package.json'));
      expect(rootPkg).not.toBeNull();
      expect(combined).toMatch(/TypeScript/i);
      expect(combined).toMatch(/Next\.?js/i);
      expect(combined).toMatch(/Fastify/i);
      expect(combined).toMatch(/Drizzle/i);
      expect(combined).toMatch(/Capacitor/i);
    });
  });

  // =========================================================================
  // F3 — Product Naming (`Xjobs`) & Complementary/Backup Shortlist (5 + 5)
  // =========================================================================
  describe('F3: Product Naming & Backup Shortlist', () => {
    it('[Tier 1][F3] Primary product name Xjobs is explicitly designated in naming/strategy deliverable', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bXjobs\b/);
      expect(combined).toMatch(/primary|product\s+name|selected\s+name|brand\s+name/i);
    });

    it('[Tier 1][F3] Naming deliverable attributes Xjobs to legal entity BVODAC Ltd', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/BVODAC\s+Ltd/i);
      expect(combined).toMatch(/initiative\s+of\s+BVODAC|powered\s+by\s+BVODAC/i);
    });

    it('[Tier 1][F3] Deliverable provides a shortlist of >= 3 distinct backup/complementary product name ideas', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const namingSectionMatch = extractBackupShortlistSection(combined);
      expect(namingSectionMatch).not.toBeNull();
      const rows = extractBackupShortlistRows(namingSectionMatch![1]!).filter(
        (r) => !/^xjobs$/i.test(r.name),
      );
      expect(rows.length).toBeGreaterThanOrEqual(3);
    });

    it('[Tier 1][F3] Naming section documents single centralized configuration adjustability rationale', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/centralized|single\s+(?:source|config|configuration)|@xjobs\/config|BRAND_CONFIG/i);
    });

    it('[Tier 1][F3] Backup name candidates include market/positioning rationale rather than bare names', () => {
      const { docs, combined } = getStrategyDocsText();
      expect(docs.length).toBeGreaterThan(0);
      const namingSectionMatch = extractBackupShortlistSection(combined);
      expect(namingSectionMatch).not.toBeNull();
      const substantiveRows = extractBackupShortlistRows(namingSectionMatch![1]!).filter((r) => {
        if (/^xjobs$/i.test(r.name)) return false;
        const rationale = extractBackupShortlistRationale(r);
        return rationale.length > 20 && /[A-Za-z]{2,}/.test(rationale);
      });
      expect(substantiveRows.length).toBeGreaterThanOrEqual(3);
    });

    it('[Tier 2][F3] Backup shortlist is concise (3-12 candidates), unique, and does not repeat Xjobs as a backup', () => {
      const { combined } = getStrategyDocsText();
      const namingSectionMatch = extractBackupShortlistSection(combined);
      expect(namingSectionMatch).not.toBeNull();
      const rows = extractBackupShortlistRows(namingSectionMatch![1]!);
      expect(rows.some((r) => /^xjobs$/i.test(r.name))).toBe(false);
      const candidateNames = rows
        .filter((r) => !/^xjobs$/i.test(r.name))
        .map((r) => r.name.toLowerCase());
      expect(candidateNames.length).toBeGreaterThanOrEqual(3);
      expect(candidateNames.length).toBeLessThanOrEqual(12);
      expect(new Set(candidateNames).size).toBe(candidateNames.length);
    });

    it('[Tier 2][F3] Primary brand casing is consistently Xjobs without conflicting XJobs/X-Jobs drift in docs', () => {
      const { docs, combined } = getAllDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/\bXjobs\b/);
      expect(combined).not.toMatch(/\bX-Jobs\b/);
      expect(combined).not.toMatch(/\bXJobs\b/);
    });

    it('[Tier 2][F3] Backup shortlist names are not configured as active productName in central config', () => {
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(configDir).not.toBeNull();
      const configSources = readPackageSources(configDir!).map((s) => s.content).join('\n');
      expect(configSources).toMatch(/productName\s*:\s*['"]Xjobs['"]/);
    });

    it('[Tier 2][F3] Backup shortlist avoids global job-board trademark clones (LinkedIn/Indeed/Glassdoor/Monster Nigeria)', () => {
      const { combined } = getStrategyDocsText();
      expect(combined).not.toMatch(/\b(?:LinkedIn|Indeed|Glassdoor|Monster)\s+Nigeria\b/i);
    });

    it('[Tier 2][F3] Naming deliverable and central @xjobs/config agree on Xjobs and BVODAC Ltd', () => {
      const { combined } = getStrategyDocsText();
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(configDir).not.toBeNull();
      const configText = readPackageSources(configDir!).map((s) => s.content).join('\n');
      expect(combined).toMatch(/\bXjobs\b/);
      expect(combined).toMatch(/BVODAC\s+Ltd/i);
      expect(configText).toMatch(/['"]Xjobs['"]/);
      expect(configText).toMatch(/['"]BVODAC\s+Ltd['"]/);
    });
  });

  // =========================================================================
  // F4 — Single Centralized Brand Configuration (5 Tier 1 + 5 Tier 2)
  // =========================================================================
  describe('F4: Single Centralized Brand Configuration', () => {
    it('[Tier 1][F4] Central @xjobs/config defines BRAND_CONFIG with Xjobs, BVODAC Ltd, attribution, and domains', () => {
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(configDir).not.toBeNull();
      const sources = readPackageSources(configDir!).map((s) => s.content).join('\n');
      expect(sources).toMatch(/BRAND_CONFIG/);
      expect(sources).toMatch(/productName\s*:\s*['"]Xjobs['"]/);
      expect(sources).toMatch(/legalEntity\s*:\s*['"]BVODAC\s+Ltd['"]/);
      expect(sources).toMatch(/An initiative of BVODAC Ltd/i);
      expect(sources).toMatch(/domains\s*:/);
    });

    it('[Tier 1][F4] Web, Admin, and API apps declare dependency on @xjobs/config', () => {
      const targets = [
        { pkg: '@xjobs/web', fallback: 'apps/web' },
        { pkg: '@xjobs/admin', fallback: 'apps/admin' },
        { pkg: '@xjobs/api', fallback: 'apps/api' },
      ];
      for (const target of targets) {
        const dir = findPackageDir(getWorkspaceRoot(), target.pkg, target.fallback);
        expect(dir, `Missing package directory for ${target.fallback}`).not.toBeNull();
        const manifest = readJsonSafe<PackageManifest>(path.join(dir!, 'package.json'));
        expect(manifest).not.toBeNull();
        const allDeps = { ...manifest!.dependencies, ...manifest!.devDependencies };
        expect(allDeps['@xjobs/config']).toBeDefined();
      }
    });

    it('[Tier 1][F4] Email package depends on @xjobs/config and templates reference centralized productName', () => {
      const emailDir = findPackageDir(getWorkspaceRoot(), '@xjobs/email', 'packages/email');
      expect(emailDir).not.toBeNull();
      const manifest = readJsonSafe<PackageManifest>(path.join(emailDir!, 'package.json'));
      expect(manifest).not.toBeNull();
      const allDeps = { ...manifest!.dependencies, ...manifest!.devDependencies };
      expect(allDeps['@xjobs/config']).toBeDefined();

      const emailText = readPackageSources(emailDir!)
        .filter((s) => !s.relativePath.endsWith('package.json'))
        .map((s) => s.content)
        .join('\n');
      expect(emailText).toMatch(/@xjobs\/config/);
      expect(emailText).toMatch(/BRAND_CONFIG|productName/);
    });

    it('[Tier 1][F4] Mobile Capacitor config, Android strings.xml, and iOS Info.plist configure Xjobs as app name', () => {
      const mobileDir = findPackageDir(getWorkspaceRoot(), '@xjobs/mobile', 'apps/mobile');
      expect(mobileDir).not.toBeNull();

      const mobileFiles = walkWorkspaceFiles(mobileDir!, {
        extensions: ['.ts', '.js', '.json', '.xml', '.plist'],
      });
      const capConfig = mobileFiles.find((f) => /capacitor\.config\.(ts|js|json)$/i.test(f));
      const stringsXml = mobileFiles.find((f) => /strings\.xml$/i.test(f));
      const infoPlist = mobileFiles.find((f) => /Info\.plist$/i.test(f));

      expect(capConfig, 'capacitor.config.* not found in apps/mobile').toBeDefined();
      expect(stringsXml, 'Android strings.xml not found in apps/mobile').toBeDefined();
      expect(infoPlist, 'iOS Info.plist not found in apps/mobile').toBeDefined();

      expect(readTextSafe(capConfig!) ?? '').toMatch(/Xjobs/);
      expect(readTextSafe(stringsXml!) ?? '').toMatch(/<string\s+name="app_name">Xjobs<\/string>/);
      expect(readTextSafe(infoPlist!) ?? '').toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Xjobs<\/string>/);
    });

    it('[Tier 1][F4] Brand sync script exists and propagates central config to downstream targets', () => {
      const rootPkg = readJsonSafe<PackageManifest>(resolveWorkspacePath('package.json'));
      const syncScriptPath = resolveWorkspacePath('scripts', 'sync-brand.ts');
      expect(fs.existsSync(syncScriptPath)).toBe(true);
      const syncContent = readTextSafe(syncScriptPath) ?? '';
      expect(syncContent).toMatch(/BRAND_CONFIG|@xjobs\/config/);
      expect(rootPkg?.scripts?.['brand:sync'] || syncContent).toBeTruthy();
    });

    it('[Tier 2][F4] Zero hardcoded Xjobs UI/template literal drift in apps/* or packages/email outside central config', () => {
      const targets = [
        resolveWorkspacePath('apps', 'web', 'src'),
        resolveWorkspacePath('apps', 'admin', 'src'),
        resolveWorkspacePath('apps', 'api', 'src'),
        resolveWorkspacePath('apps', 'mobile', 'src'),
        resolveWorkspacePath('packages', 'email', 'src'),
      ];
      const existingTargets = targets.filter((t) => fs.existsSync(t));
      expect(existingTargets.length).toBeGreaterThanOrEqual(4);

      const driftFindings: string[] = [];
      for (const dir of existingTargets) {
        const files = walkWorkspaceFiles(dir, { extensions: ['.ts', '.tsx', '.html'] });
        for (const file of files) {
          if (/\.(?:test|spec)\.(?:ts|tsx)$/i.test(file)) continue;
          const content = readTextSafe(file) ?? '';
          if (/@generated|generated\s+by\s+sync-brand/i.test(content)) continue;
          const stripped = stripCommentsAndStringsForBrandCheck(content);
          const withoutImports = stripped
            .split(/\r?\n/)
            .map((line) => (/^\s*(?:import|export\s+.*\sfrom)\b/.test(line) ? '' : line))
            .join('\n');

          const stripAllowedXjobsTokens = (snippet: string): string =>
            snippet
              .replace(/@xjobs\/[a-z-]+/gi, '')
              .replace(/XJOBS_[A-Z0-9_]+/g, '')
              .replace(/xjobs\.[a-z.]+/gi, '');

          const lineAtOffset = (offset: number): number =>
            withoutImports.slice(0, offset).split(/\r?\n/).length;

          const seenLines = new Set<number>();
          const pushFinding = (offset: number, rawSnippet: string) => {
            const innerIdx = rawSnippet.search(/\bXjobs\b/);
            const exactOffset = offset + (innerIdx >= 0 ? innerIdx : 0);
            const lineNum = lineAtOffset(exactOffset);
            if (seenLines.has(lineNum)) return;
            seenLines.add(lineNum);
            const compact = rawSnippet.replace(/\s+/g, ' ').trim();
            driftFindings.push(
              `${path.relative(getWorkspaceRoot(), file)}:${lineNum}: ${compact}`,
            );
          };

          // Flag literal UI/email/title strings (including multi-line template literals) containing Xjobs
          const stringLiteralPatterns = [
            /(['"])(?:\\.|(?!\1)[^\r\n])*\bXjobs\b(?:\\.|(?!\1)[^\r\n])*\1/g,
            /`(?:\\.|[^`\\])*\bXjobs\b(?:\\.|[^`\\])*`/g,
          ];
          for (const rx of stringLiteralPatterns) {
            for (const match of withoutImports.matchAll(rx)) {
              const raw = match[0];
              if (/\bXjobs\b/.test(stripAllowedXjobsTokens(raw))) {
                pushFinding(match.index ?? 0, raw);
              }
            }
          }

          // Flag hardcoded Xjobs inside single-line or multi-line JSX/HTML text nodes
          if (/\.(?:tsx|jsx|html)$/i.test(file)) {
            for (const match of withoutImports.matchAll(/>([^<]*\bXjobs\b[^<]*)</g)) {
              const innerText = match[1] ?? '';
              if (/\bXjobs\b/.test(stripAllowedXjobsTokens(innerText))) {
                pushFinding((match.index ?? 0) + 1, innerText);
              }
            }
          }
        }
      }

      expect(driftFindings).toEqual([]);
    });

    it('[Tier 2][F4] Zero boilerplate/placeholder app names remain in manifests, HTML, XML, or Plist files', () => {
      const mobileDir = findPackageDir(getWorkspaceRoot(), '@xjobs/mobile', 'apps/mobile');
      const webDir = findPackageDir(getWorkspaceRoot(), '@xjobs/web', 'apps/web');
      const adminDir = findPackageDir(getWorkspaceRoot(), '@xjobs/admin', 'apps/admin');
      expect(mobileDir).not.toBeNull();
      expect(webDir).not.toBeNull();
      expect(adminDir).not.toBeNull();

      const filesToCheck = [
        ...walkWorkspaceFiles(mobileDir!, { extensions: ['.html', '.xml', '.plist', '.json'] }),
        ...walkWorkspaceFiles(webDir!, { extensions: ['.html', '.tsx'] }),
        ...walkWorkspaceFiles(adminDir!, { extensions: ['.html', '.tsx'] }),
      ].filter((f) => !f.endsWith('tsconfig.json') && !f.endsWith('package-lock.json'));

      const forbiddenPlaceholders = /\b(?:MyApp|Capacitor App|Create Next App|Vite App|Vite \+ React)\b/i;
      const hits: string[] = [];
      for (const file of filesToCheck) {
        const txt = readTextSafe(file) ?? '';
        if (forbiddenPlaceholders.test(txt)) {
          hits.push(path.relative(getWorkspaceRoot(), file));
        }
      }
      expect(hits).toEqual([]);
    });

    it('[Tier 2][F4] Zero duplicate BRAND_CONFIG declarations exist outside @xjobs/config', () => {
      const searchRoots = [
        resolveWorkspacePath('packages'),
        resolveWorkspacePath('apps'),
      ].filter((d) => fs.existsSync(d));
      expect(searchRoots.length).toBeGreaterThan(0);

      const duplicates: string[] = [];
      for (const root of searchRoots) {
        const files = walkWorkspaceFiles(root, { extensions: ['.ts', '.tsx', '.js'] });
        for (const file of files) {
          const rel = path.relative(getWorkspaceRoot(), file).replace(/\\/g, '/');
          if (rel.startsWith('packages/config/')) continue;
          const content = readTextSafe(file) ?? '';
          if (/\b(?:export\s+)?(?:const|let|var)\s+BRAND_CONFIG\s*=/.test(content)) {
            duplicates.push(rel);
          }
        }
      }
      expect(duplicates).toEqual([]);
    });

    it('[Tier 2][F4] Central config schema enforces non-empty productName and domain/URL validation', () => {
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(configDir).not.toBeNull();
      const sources = readPackageSources(configDir!).map((s) => s.content).join('\n');
      expect(sources).toMatch(/\.min\(1|nonempty|trim\(\)|url\(/i);
    });

    it('[Tier 2][F4] Workspace brand-check script executes cleanly with exit code 0', () => {
      const checkScript = resolveWorkspacePath('scripts', 'check-brand.ts');
      expect(fs.existsSync(checkScript)).toBe(true);
      const tsxCli = path.join(path.dirname(require.resolve('tsx/package.json')), 'dist', 'cli.mjs');
      const result = spawnSync(process.execPath, [tsxCli, checkScript], {
        cwd: getWorkspaceRoot(),
        encoding: 'utf8',
        shell: false,
      });
      expect(result.status, `brand check failed: ${result.stderr || result.stdout}`).toBe(0);
    });
  });

  // =========================================================================
  // F5 — BVODAC Visual Tokens & Typography (5 Tier 1 + 5 Tier 2)
  // =========================================================================
  describe('F5: BVODAC Visual Tokens & Typography', () => {
    it('[Tier 1][F5] Shared UI and config define all 6 exact BVODAC hex tokens', () => {
      const uiDir = findPackageDir(getWorkspaceRoot(), '@xjobs/ui', 'packages/ui');
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(uiDir).not.toBeNull();
      expect(configDir).not.toBeNull();

      const combined = [
        ...readPackageSources(uiDir!).map((s) => s.content),
        ...readPackageSources(configDir!).map((s) => s.content),
      ].join('\n');

      const coverage = verifyPaletteCoverage(combined);
      expect(coverage.missing).toEqual([]);
      expect(combined.toUpperCase()).toContain(BVODAC_PALETTE.navy);
      expect(combined.toUpperCase()).toContain(BVODAC_PALETTE.crimson);
    });

    it('[Tier 1][F5] Shared UI configures Poppins for headings and Inter for body/UI', () => {
      const uiDir = findPackageDir(getWorkspaceRoot(), '@xjobs/ui', 'packages/ui');
      expect(uiDir).not.toBeNull();
      const uiText = readPackageSources(uiDir!).map((s) => s.content).join('\n');
      const typo = verifyTypographyTokens(uiText);
      expect(typo.valid).toBe(true);
    });

    it('[Tier 1][F5] Self-hosted @fontsource/poppins and @fontsource/inter are declared in workspace dependencies', () => {
      const dirsToCheck = [
        findPackageDir(getWorkspaceRoot(), '@xjobs/ui', 'packages/ui'),
        findPackageDir(getWorkspaceRoot(), '@xjobs/web', 'apps/web'),
        findPackageDir(getWorkspaceRoot(), '@xjobs/admin', 'apps/admin'),
        findPackageDir(getWorkspaceRoot(), '@xjobs/mobile', 'apps/mobile'),
      ].filter((d): d is string => d !== null);

      expect(dirsToCheck.length).toBeGreaterThan(0);
      let hasPoppins = false;
      let hasInter = false;
      for (const dir of dirsToCheck) {
        const pkg = readJsonSafe<PackageManifest>(path.join(dir, 'package.json'));
        const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
        if (deps['@fontsource/poppins'] || deps['@fontsource-variable/poppins']) hasPoppins = true;
        if (deps['@fontsource/inter'] || deps['@fontsource-variable/inter']) hasInter = true;
      }
      expect(hasPoppins).toBe(true);
      expect(hasInter).toBe(true);
    });

    it('[Tier 1][F5] Web, Admin, and Mobile apps wire @xjobs/ui preset or BVODAC CSS tokens', () => {
      const targets = [
        { pkg: '@xjobs/web', fallback: 'apps/web' },
        { pkg: '@xjobs/admin', fallback: 'apps/admin' },
        { pkg: '@xjobs/mobile', fallback: 'apps/mobile' },
      ];
      for (const t of targets) {
        const dir = findPackageDir(getWorkspaceRoot(), t.pkg, t.fallback);
        expect(dir).not.toBeNull();
        const pkg = readJsonSafe<PackageManifest>(path.join(dir!, 'package.json'));
        const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
        const text = readPackageSources(dir!).map((s) => s.content).join('\n');
        expect(Boolean(deps['@xjobs/ui']) || /@xjobs\/ui|#14274E/i.test(text)).toBe(true);
      }
    });

    it('[Tier 1][F5] Android resource XML uses BVODAC tokens (#14274E / #D52D3A / #FFFFFF)', () => {
      const mobileDir = findPackageDir(getWorkspaceRoot(), '@xjobs/mobile', 'apps/mobile');
      expect(mobileDir).not.toBeNull();
      const xmlFiles = walkWorkspaceFiles(path.join(mobileDir!, 'android'), {
        extensions: ['.xml'],
      }).filter((f) => /values/i.test(f));
      expect(xmlFiles.length).toBeGreaterThan(0);
      const xmlText = xmlFiles.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(xmlText.toUpperCase()).toContain('#14274E');
      expect(xmlText.toUpperCase()).toMatch(/#D52D3A|#FFFFFF/);
    });

    it('[Tier 2][F5] Zero green or teal hex colors across all workspace style/UI/native files', () => {
      const dirs = [resolveWorkspacePath('packages'), resolveWorkspacePath('apps')].filter((d) =>
        fs.existsSync(d),
      );
      expect(dirs.length).toBeGreaterThan(0);

      const hexViolations = dirs.flatMap((dir) =>
        walkWorkspaceFiles(dir, {
          extensions: ['.ts', '.tsx', '.css', '.scss', '.html', '.xml', '.plist'],
        })
          .filter((f) => !/\.(?:test|spec)\./i.test(f))
          .flatMap((file) =>
            scanTextForBrandViolations(
              readTextSafe(file) ?? '',
              path.relative(getWorkspaceRoot(), file).replace(/\\/g, '/'),
            ).filter((v) => v.kind === 'hex-color'),
          ),
      );

      expect(hexViolations).toEqual([]);
    });

    it('[Tier 2][F5] Zero green, teal, lime, aqua, or cyan rgb()/hsl() or CSS named colors across workspace UI files', () => {
      const dirs = [resolveWorkspacePath('packages'), resolveWorkspacePath('apps')].filter((d) =>
        fs.existsSync(d),
      );
      expect(dirs.length).toBeGreaterThan(0);

      const violations = dirs.flatMap((dir) =>
        walkWorkspaceFiles(dir, {
          extensions: ['.ts', '.tsx', '.css', '.scss', '.html', '.xml'],
        })
          .filter((f) => !/\.(?:test|spec)\./i.test(f))
          .flatMap((file) =>
            scanTextForBrandViolations(
              readTextSafe(file) ?? '',
              path.relative(getWorkspaceRoot(), file).replace(/\\/g, '/'),
            ).filter((v) => v.kind === 'functional-color' || v.kind === 'named-color'),
          ),
      );

      expect(violations).toEqual([]);
    });

    it('[Tier 2][F5] Zero Tailwind green/emerald/teal/cyan/lime utility classes across workspace UI files', () => {
      const dirs = [resolveWorkspacePath('packages'), resolveWorkspacePath('apps')].filter((d) =>
        fs.existsSync(d),
      );
      expect(dirs.length).toBeGreaterThan(0);

      const twViolations = dirs.flatMap((dir) =>
        walkWorkspaceFiles(dir, {
          extensions: ['.ts', '.tsx', '.jsx', '.css', '.html'],
        })
          .filter((f) => !/\.(?:test|spec)\./i.test(f))
          .flatMap((file) =>
            scanTextForBrandViolations(
              readTextSafe(file) ?? '',
              path.relative(getWorkspaceRoot(), file).replace(/\\/g, '/'),
            ).filter((v) => v.kind === 'tailwind-class'),
          ),
      );

      expect(twViolations).toEqual([]);
    });

    it('[Tier 2][F5] Brand-check script blocks green/teal/emerald/cyan/lime without false-positiving on BVODAC Navy/Slate', () => {
      const checkScriptPath = resolveWorkspacePath('scripts', 'check-brand.ts');
      expect(fs.existsSync(checkScriptPath)).toBe(true);
      const scriptText = readTextSafe(checkScriptPath) ?? '';
      expect(scriptText).toMatch(/green|teal|emerald/i);
      expect(scanTextForBrandViolations(`${BVODAC_PALETTE.navy} ${BVODAC_PALETTE.slate}`)).toEqual([]);
      expect(scanTextForBrandViolations('#10B981 bg-teal-500').length).toBeGreaterThanOrEqual(2);
    });

    it('[Tier 2][F5] No unapproved font overrides replace Poppins or Inter in app root styles', () => {
      const dirs = [
        resolveWorkspacePath('packages', 'ui'),
        resolveWorkspacePath('apps', 'web'),
        resolveWorkspacePath('apps', 'admin'),
        resolveWorkspacePath('apps', 'mobile', 'src'),
      ].filter((d) => fs.existsSync(d));
      expect(dirs.length).toBeGreaterThan(0);

      const unapprovedFontPattern = /font-family\s*:\s*['"]?(?:Roboto|Open Sans|Lato|Montserrat|Comic Sans|Times New Roman)/i;
      const hits: string[] = [];
      for (const dir of dirs) {
        const files = walkWorkspaceFiles(dir, { extensions: ['.css', '.scss', '.ts', '.tsx'] });
        for (const file of files) {
          const content = readTextSafe(file) ?? '';
          if (unapprovedFontPattern.test(content)) {
            hits.push(path.relative(getWorkspaceRoot(), file));
          }
        }
      }
      expect(hits).toEqual([]);
    });
  });

  // =========================================================================
  // F6 — Database Schema, Drizzle SQL Migrations & PGlite Readiness (5 + 5)
  // =========================================================================
  describe('F6: Database Schema, Migrations & PGlite Harness', () => {
    it('[Tier 1][F6] @xjobs/db declares drizzle-orm, @electric-sql/pglite, and pg dependencies', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const manifest = readJsonSafe<PackageManifest>(path.join(dbDir!, 'package.json'));
      expect(manifest).not.toBeNull();
      const deps = { ...manifest!.dependencies, ...manifest!.devDependencies };
      expect(deps['drizzle-orm']).toBeDefined();
      expect(deps['@electric-sql/pglite']).toBeDefined();
      expect(deps['pg']).toBeDefined();
    });

    it('[Tier 1][F6] Real PostgreSQL SQL migrations exist in packages/db/drizzle/*.sql with CREATE TABLE DDL', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), { extensions: ['.sql'] });
      expect(sqlFiles.length).toBeGreaterThan(0);
      const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(sqlText).toMatch(/CREATE\s+TABLE/i);
    });

    it('[Tier 1][F6] All 26 required Xjobs domain tables exist across schema and SQL migrations', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), { extensions: ['.sql'] });
      const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n').toLowerCase();

      const requiredTables = [
        'users',
        'mfa_secrets',
        'user_consents',
        'ndpa_deletion_logs',
        'candidate_profiles',
        'cv_files',
        'saved_jobs',
        'job_alerts',
        'employers',
        'jobs',
        'applications',
        'career_services',
        'career_orders',
        'talent_profiles',
        'community_posts',
        'community_comments',
        'academy_programs',
        'hr_packages',
        'partnership_tiers',
        'enquiries_bookings',
        'payment_transactions',
        'payment_webhook_events',
        'invoices',
        'refund_logs',
        'audit_logs',
        'email_outbox',
      ];

      const missing = requiredTables.filter(
        (tbl) => !new RegExp(`create\\s+table(?:\\s+if\\s+not\\s+exists)?\\s+(?:"public"\\.)?"?${tbl}"?\\b`, 'i').test(sqlText),
      );
      expect(missing).toEqual([]);
      expect(sqlText).toMatch(/"session_version"\s+integer/i);
      expect(sqlText).toMatch(/"cac_number"[\s\S]{0,400}"verification_status"/i);
    });

    it('[Tier 1][F6] @xjobs/db exposes dual-mode createDb (pglite + postgres), migrate, and seed entrypoint', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const pkg = readJsonSafe<PackageManifest>(path.join(dbDir!, 'package.json'));
      const sources = readPackageSources(dbDir!).map((s) => s.content).join('\n');
      expect(sources).toMatch(/\bcreateDb\b/);
      expect(sources).toMatch(/pglite/i);
      expect(sources).toMatch(/postgres/i);
      expect(sources).toMatch(/\bmigrate\b/);
      expect(Boolean(pkg?.scripts?.['db:seed'] || /\bseed\b/i.test(sources))).toBe(true);
    });

    it('[Tier 1][F6] Seed module populates core Nigerian catalog (employers, jobs, 6 career services, academy, HR, partnerships)', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sources = readPackageSources(dbDir!).map((s) => s.content).join('\n');
      expect(sources).toMatch(/Lagos|Abuja/i);
      expect(sources).toMatch(/CV/i);
      expect(sources).toMatch(/ATS/i);
      expect(sources).toMatch(/LinkedIn/i);
      expect(sources).toMatch(/Interview/i);
      expect(sources).toMatch(/Academy|academyPrograms|academy_programs/i);
      expect(sources).toMatch(/partnership/i);
    });

    it('[Tier 2][F6] SQL migrations enforce unique and foreign-key constraints on users, webhooks, and invoices', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), { extensions: ['.sql'] });
      expect(sqlFiles.length).toBeGreaterThan(0);
      const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(sqlText).toMatch(/\bUNIQUE\b/i);
      expect(sqlText).toMatch(/\bREFERENCES\b/i);
    });

    it('[Tier 2][F6] users table stores password_hash and never a plaintext password column', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), { extensions: ['.sql'] });
      const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n');
      const usersMatch = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+"?users"?\s*\(([\s\S]*?)\);/i.exec(sqlText);
      expect(usersMatch).not.toBeNull();
      const usersDdl = usersMatch![1]!;
      expect(usersDdl).toMatch(/password_hash/i);
      expect(usersDdl).not.toMatch(/^\s*"?password"?\s+/im);
    });

    it('[Tier 2][F6] SQL migrations contain zero unguarded DROP DATABASE or TRUNCATE statements', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sqlFiles = walkWorkspaceFiles(path.join(dbDir!, 'drizzle'), { extensions: ['.sql'] });
      expect(sqlFiles.length).toBeGreaterThan(0);
      const sqlText = sqlFiles.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(sqlText).not.toMatch(/\bDROP\s+DATABASE\b/i);
      expect(sqlText).not.toMatch(/\bTRUNCATE\s+TABLE\b/i);
    });

    it('[Tier 2][F6] Drizzle migration journal (_journal.json) is valid JSON and maps every entry to an existing .sql file', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const drizzleDir = path.join(dbDir!, 'drizzle');
      const journalPath = path.join(drizzleDir, 'meta', '_journal.json');
      const journal = readJsonSafe<{ entries?: Array<{ tag?: string }> }>(journalPath);
      expect(journal).not.toBeNull();
      expect(Array.isArray(journal!.entries)).toBe(true);
      expect(journal!.entries!.length).toBeGreaterThan(0);
      for (const entry of journal!.entries!) {
        expect(entry.tag).toBeTruthy();
        const sqlPath = path.join(drizzleDir, `${entry.tag}.sql`);
        expect(fs.existsSync(sqlPath), `Missing migration SQL for journal tag ${entry.tag}`).toBe(true);
      }
    });

    it('[Tier 2][F6] DB config and seed files contain zero hardcoded live production PostgreSQL URLs or secrets', () => {
      const dbDir = findPackageDir(getWorkspaceRoot(), '@xjobs/db', 'packages/db');
      expect(dbDir).not.toBeNull();
      const sources = readPackageSources(dbDir!).map((s) => s.content).join('\n');
      expect(sources).not.toMatch(/postgres(?:ql)?:\/\/[^:\s'"]+:(?!postgres\b|xjobs\b|test\b)[^@\s'"]{8,}@(?!localhost|127\.0\.0\.1)/i);
      expect(sources).not.toMatch(/sk_live_|pk_live_|FLWSECK-|AKIA[0-9A-Z]{16}/);
    });
  });

  // =========================================================================
  // F7 — Shared Zod Contracts & RBAC Separation Matrix (5 Tier 1 + 5 Tier 2)
  // =========================================================================
  describe('F7: Shared Zod Contracts & RBAC Separation Matrix', () => {
    it('[Tier 1][F7] @xjobs/contracts uses zod and defines contracts across API domains', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const manifest = readJsonSafe<PackageManifest>(path.join(contractsDir!, 'package.json'));
      const deps = { ...manifest?.dependencies, ...manifest?.devDependencies };
      expect(deps['zod']).toBeDefined();

      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      expect(text).toMatch(/\bz\./);
      expect(text).toMatch(/auth|register/i);
      expect(text).toMatch(/job/i);
      expect(text).toMatch(/career/i);
      expect(text).toMatch(/employer/i);
      expect(text).toMatch(/payment|webhook/i);
      expect(text).toMatch(/ndpa|consent/i);
    });

    it('[Tier 1][F7] RBAC matrix defines all 7 required roles', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');

      const roles = [
        'CANDIDATE',
        'EMPLOYER',
        'MODERATOR',
        'SUPPORT',
        'FINANCE_ADMIN',
        'DEVELOPER_OPS',
        'SUPER_ADMIN',
      ];
      for (const role of roles) {
        expect(text).toContain(role);
      }
    });

    it('[Tier 1][F7] RBAC matrix marks all 5 privileged roles as MFA-required', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      const mfaBlock = /PRIVILEGED_MFA_ROLES[\s\S]{0,400}?\[([\s\S]*?)\]/m.exec(text);
      expect(mfaBlock).not.toBeNull();
      const block = mfaBlock![1]!;
      for (const role of ['MODERATOR', 'SUPPORT', 'FINANCE_ADMIN', 'DEVELOPER_OPS', 'SUPER_ADMIN']) {
        expect(block).toContain(role);
      }
    });

    it('[Tier 1][F7] RBAC matrix restricts finance and refund mutations to FINANCE_ADMIN and SUPER_ADMIN', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      const financeBlock = /FINANCE_(?:MUTATION_)?ROLES[\s\S]{0,300}?\[([\s\S]*?)\]/m.exec(text);
      expect(financeBlock).not.toBeNull();
      const block = financeBlock![1]!;
      expect(block).toContain('FINANCE_ADMIN');
      expect(block).toContain('SUPER_ADMIN');
    });

    it('[Tier 1][F7] Location contracts include all 36 Nigerian states + FCT Abuja (37) plus Remote/International', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      const configDir = findPackageDir(getWorkspaceRoot(), '@xjobs/config', 'packages/config');
      expect(contractsDir || configDir).not.toBeNull();
      const combined = [
        ...(contractsDir ? readPackageSources(contractsDir).map((s) => s.content) : []),
        ...(configDir ? readPackageSources(configDir).map((s) => s.content) : []),
      ].join('\n');

      for (const state of NIGERIAN_STATES) {
        const needle = state === 'FCT Abuja' ? /Abuja|FCT/i : new RegExp(state.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        expect(combined, `Missing Nigerian state ${state}`).toMatch(needle);
      }
      expect(combined).toMatch(/Remote/i);
      expect(combined).toMatch(/International/i);
    });

    it('[Tier 2][F7] Strict RBAC separation: DEVELOPER_OPS is excluded from finance and refund mutation permissions', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      const financeBlock = /FINANCE_(?:MUTATION_)?ROLES[\s\S]{0,300}?\[([\s\S]*?)\]/m.exec(text);
      expect(financeBlock).not.toBeNull();
      expect(financeBlock![1]).not.toContain('DEVELOPER_OPS');
      expect(text).toMatch(/DEVELOPER_OPS[\s\S]{0,400}/);
    });

    it('[Tier 2][F7] CANDIDATE and EMPLOYER are excluded from privileged MFA admin roles', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      const mfaBlock = /PRIVILEGED_MFA_ROLES[\s\S]{0,400}?\[([\s\S]*?)\]/m.exec(text);
      expect(mfaBlock).not.toBeNull();
      expect(mfaBlock![1]).not.toContain('CANDIDATE');
      expect(mfaBlock![1]).not.toContain('EMPLOYER');
    });

    it('[Tier 2][F7] Zod schemas enforce explicit boundary constraints (password length, CV size, salary, pagination)', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      expect(text).toMatch(/\.min\(\s*(?:8|10|12)\b/);
      expect(text).toMatch(/\.nonnegative\(\)|\.min\(\s*0\s*\)/);
      expect(text).toMatch(/\.max\(\s*(?:50|100|5\s*\*\s*1024\s*\*\s*1024|5242880)\b/);
    });

    it('[Tier 2][F7] Security-sensitive contracts contain zero z.any() escape hatches', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!)
        .filter((s) => !/\.(?:test|spec)\./i.test(s.relativePath))
        .map((s) => s.content)
        .join('\n');
      expect(text).not.toMatch(/\bz\.any\s*\(/);
    });

    it('[Tier 2][F7] Registration contract enforces explicit privacyNotice consent (not optional or default(true))', () => {
      const contractsDir = findPackageDir(getWorkspaceRoot(), '@xjobs/contracts', 'packages/contracts');
      expect(contractsDir).not.toBeNull();
      const text = readPackageSources(contractsDir!).map((s) => s.content).join('\n');
      expect(text).toMatch(/privacyNotice/);
      expect(text).toMatch(/privacyNotice\s*:\s*(?:z\.literal\(\s*true\s*(?:,|\))|z\.boolean\(\)\s*\.refine\()/);
      expect(text).not.toMatch(/privacyNotice\s*:\s*z\.boolean\(\)\.(?:optional|default\(\s*true\s*\))/);
    });
  });

  // =========================================================================
  // F24 — Ownership Governance, Backup/Restore & Handover Docs (6 + 6)
  // =========================================================================
  describe('F24: Ownership Governance, Backup/Restore, Handover Docs & CI', () => {
    it('[Tier 1][F24] DB schema/migrations doc and API docs (OpenAPI 3.1 / /api/v1 reference) exist in docs/', () => {
      const { docs, combined } = getAllDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/migration|schema|drizzle/i);
      expect(combined).toMatch(/OpenAPI|\/api\/v1/i);
    });

    it('[Tier 1][F24] Dependency inventory doc exists listing packages, versions, and licenses', () => {
      const { docs, combined } = getAllDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/dependency|dependencies/i);
      expect(combined).toMatch(/license/i);
      expect(combined).toMatch(/drizzle-orm|fastify|next|zod/i);
    });

    it('[Tier 1][F24] .env.example exists at root covering API, DB, JWT, payments, SMTP, and staging/prod config', () => {
      const envExample = readTextSafe(resolveWorkspacePath('.env.example'));
      expect(envExample).not.toBeNull();
      expect(envExample!).toMatch(/DATABASE_URL/i);
      expect(envExample!).toMatch(/JWT|AUTH_SECRET/i);
      expect(envExample!).toMatch(/PAYSTACK/i);
      expect(envExample!).toMatch(/FLUTTERWAVE|FLW/i);
      expect(envExample!).toMatch(/SMTP/i);
      expect(envExample!).toMatch(/NODE_ENV|APP_ENV|STAGING|PRODUCTION/i);
    });

    it('[Tier 1][F24] Encrypted backup & restore scripts and recovery test/guide exist', () => {
      const infraFiles = [
        ...walkWorkspaceFiles(resolveWorkspacePath('infra'), { extensions: ['.sh', '.ps1', '.md', '.yml', '.yaml', '.ts', '.mjs'] }),
        ...walkWorkspaceFiles(resolveWorkspacePath('scripts'), { extensions: ['.sh', '.ps1', '.ts', '.mjs'] }),
      ];
      const backupScript = infraFiles.find((f) => /backup/i.test(path.basename(f)));
      const restoreScript = infraFiles.find((f) => /restore/i.test(path.basename(f)));
      expect(backupScript).toBeDefined();
      expect(restoreScript).toBeDefined();

      const { combined } = getAllDocsText();
      expect(combined).toMatch(/backup|restore|recovery/i);
    });

    it('[Tier 1][F24] BVODAC ownership governance, admin manual, security checklist, and NDPA 2023 SOP docs exist', () => {
      const { docs, combined } = getAllDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/BVODAC/i);
      expect(combined).toMatch(/ownership|governance/i);
      expect(combined).toMatch(/admin\s+manual|admin\s+console|moderation/i);
      expect(combined).toMatch(/security\s+checklist|RBAC|MFA/i);
      expect(combined).toMatch(/NDPA|erasure|retention|consent/i);
    });

    it('[Tier 1][F24] GitHub Actions workflows include macos-latest iOS SPM build and web/API/Android checks', () => {
      const wfDir = resolveWorkspacePath('.github', 'workflows');
      const workflows = walkWorkspaceFiles(wfDir, { extensions: ['.yml', '.yaml'] });
      expect(workflows.length).toBeGreaterThan(0);
      const combined = workflows.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(combined).toMatch(/macos-latest/i);
      expect(combined).toMatch(/xcodebuild|Package\.swift|ios/i);
      expect(combined).toMatch(/android|gradle/i);
    });

    it('[Tier 2][F24] Zero live secrets across .env.example, docs/, infra/, scripts/, and .github/', () => {
      const scanPaths = [
        resolveWorkspacePath('.env.example'),
        resolveWorkspacePath('docs'),
        resolveWorkspacePath('infra'),
        resolveWorkspacePath('scripts'),
        resolveWorkspacePath('.github'),
      ];
      const liveSecretPattern =
        /\b(?:sk_live_[A-Za-z0-9]{12,}|pk_live_[A-Za-z0-9]{12,}|FLWSECK-[A-Za-z0-9]{12,}|FLWPUBK-[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;

      const hits: string[] = [];
      for (const target of scanPaths) {
        for (const file of walkWorkspaceFiles(target)) {
          const text = readTextSafe(file) ?? '';
          if (liveSecretPattern.test(text)) {
            hits.push(path.relative(getWorkspaceRoot(), file));
          }
        }
      }
      expect(hits).toEqual([]);
    });

    it('[Tier 2][F24] .gitignore excludes .env, node_modules, build artifacts, and local DB/CV storage', () => {
      const gitignore = readTextSafe(resolveWorkspacePath('.gitignore'));
      expect(gitignore).not.toBeNull();
      expect(gitignore!).toMatch(/^\s*\.env\b/m);
      expect(gitignore!).toMatch(/node_modules/m);
      expect(gitignore!).toMatch(/!\.env\.example/m);
    });

    it('[Tier 2][F24] .env.example and deployment docs enforce staging vs production key/DB isolation', () => {
      const envExample = readTextSafe(resolveWorkspacePath('.env.example')) ?? '';
      const { combined } = getAllDocsText();
      expect(`${envExample}\n${combined}`).toMatch(/staging/i);
      expect(`${envExample}\n${combined}`).toMatch(/production/i);
      expect(envExample).not.toMatch(/sk_live_/);
    });

    it('[Tier 2][F24] Backup script enforces encryption and restore script enforces explicit confirmation/safety guard', () => {
      const infraFiles = [
        ...walkWorkspaceFiles(resolveWorkspacePath('infra'), { extensions: ['.sh', '.ps1', '.ts', '.mjs'] }),
        ...walkWorkspaceFiles(resolveWorkspacePath('scripts'), { extensions: ['.sh', '.ps1', '.ts', '.mjs'] }),
      ];
      const backupScript = infraFiles.find((f) => /backup/i.test(path.basename(f)));
      const restoreScript = infraFiles.find((f) => /restore/i.test(path.basename(f)));
      expect(backupScript).toBeDefined();
      expect(restoreScript).toBeDefined();

      const backupText = readTextSafe(backupScript!) ?? '';
      const restoreText = readTextSafe(restoreScript!) ?? '';
      expect(backupText).toMatch(/gpg|openssl|age|aes-256|encrypt/i);
      expect(restoreText).toMatch(/confirm|--yes|CONFIRM_RESTORE|abort|read\s+-p/i);
    });

    it('[Tier 2][F24] Ownership governance doc explicitly forbids personal developer/vendor ownership of repo, domain, cloud, or gateways', () => {
      const { docs, combined } = getAllDocsText();
      expect(docs.length).toBeGreaterThan(0);
      expect(combined).toMatch(/BVODAC/i);
      expect(combined).toMatch(/personal|developer|vendor/i);
      expect(combined).toMatch(/repository|domain|cloud|payment\s+gateway/i);
    });

    it('[Tier 2][F24] macOS CI workflow builds iOS via SPM without legacy CocoaPods and never echoes secrets', () => {
      const wfDir = resolveWorkspacePath('.github', 'workflows');
      const workflows = walkWorkspaceFiles(wfDir, { extensions: ['.yml', '.yaml'] });
      expect(workflows.length).toBeGreaterThan(0);
      const combined = workflows.map((f) => readTextSafe(f) ?? '').join('\n');
      expect(combined).toMatch(/Package\.swift|xcodebuild|swift/i);
      expect(combined).not.toMatch(/\bpod\s+install\b/i);
      expect(combined).not.toMatch(/echo\s+.*\$\{\{\s*secrets\./i);
    });
  });

  // =========================================================================
  // F25-meta — E2E Suite Completeness & Runner Readiness (5 + 5)
  // =========================================================================
  describe('F25-meta: E2E Suite Completeness & Runner Readiness', () => {
    it('[Tier 1][F25] Isolated e2e/package.json exists outside root pnpm-workspace.yaml with required scripts', () => {
      const e2ePkg = readJsonSafe<PackageManifest>(resolveE2ePath('package.json'));
      const workspaceYaml = readTextSafe(resolveWorkspacePath('pnpm-workspace.yaml')) ?? '';
      expect(e2ePkg).not.toBeNull();
      expect(workspaceYaml).not.toMatch(/["']?e2e["']?/);

      for (const scriptName of [
        'typecheck',
        'test:self',
        'test:tier1_2',
        'test:tier3',
        'test:tier4',
        'test:browser',
        'test:all',
        'list',
      ]) {
        expect(e2ePkg!.scripts?.[scriptName]).toBeTruthy();
      }
    });

    it('[Tier 1][F25] All required helper and fixture modules exist in e2e/src/ and are non-empty', () => {
      const requiredRelPaths = [
        'src/config/env.ts',
        'src/helpers/api-client.ts',
        'src/helpers/totp.ts',
        'src/helpers/webhooks.ts',
        'src/helpers/files.ts',
        'src/helpers/color-brand.ts',
        'src/helpers/browser.ts',
        'src/helpers/workspace-discovery.ts',
        'src/helpers/test-discovery.ts',
        'src/fixtures/nigerian-data.ts',
      ];
      for (const rel of requiredRelPaths) {
        const abs = resolveE2ePath(rel);
        expect(fs.existsSync(abs), `Missing ${rel}`).toBe(true);
        expect(fs.statSync(abs).size).toBeGreaterThan(100);
      }
    });

    it('[Tier 1][F25] run-e2e.mjs --dry-run and --list exit 0 and emit accurate tier/feature counts', () => {
      const runner = resolveE2ePath('scripts', 'run-e2e.mjs');
      const dryRes = spawnSync(process.execPath, [runner, '--dry-run', '--json'], {
        cwd: env.e2eRoot,
        encoding: 'utf8',
        shell: false,
      });
      expect(dryRes.status).toBe(0);
      const parsed = JSON.parse(dryRes.stdout) as {
        mode: string;
        discovery: { totalTests: number };
      };
      expect(parsed.mode).toBe('dry-run');
      expect(parsed.discovery.totalTests).toBeGreaterThan(0);

      const listRes = spawnSync(process.execPath, [runner, '--list'], {
        cwd: env.e2eRoot,
        encoding: 'utf8',
        shell: false,
      });
      expect(listRes.status).toBe(0);
      expect(listRes.stdout).toContain('Total tests:');
    });

    it('[Tier 1][F25] e2e/vitest.config.ts and e2e/playwright.config.ts exist and configure all test suites', () => {
      const vitestCfg = readTextSafe(resolveE2ePath('vitest.config.ts'));
      const pwCfg = readTextSafe(resolveE2ePath('playwright.config.ts'));
      expect(vitestCfg).not.toBeNull();
      expect(pwCfg).not.toBeNull();
      expect(vitestCfg!).toContain('tests/tier1_2');
      expect(vitestCfg!).toContain('tests/browser');
      expect(pwCfg!).toContain('tests/browser');
    });

    it('[Tier 1][F25] Complete E2E suite covers F1-F25 with >=125 Tier 1, >=125 Tier 2, >=25 Tier 3, >=14 Tier 4 (>=289 total)', () => {
      const summary = discoverTests(env.e2eRoot, 'all');
      expect(summary.countsBySubTier['1']).toBeGreaterThanOrEqual(125);
      expect(summary.countsBySubTier['2']).toBeGreaterThanOrEqual(125);
      expect(summary.countsBySubTier['3']).toBeGreaterThanOrEqual(25);
      expect(summary.countsBySubTier['4']).toBeGreaterThanOrEqual(14);
      const gateTotal =
        summary.countsBySubTier['1'] +
        summary.countsBySubTier['2'] +
        summary.countsBySubTier['3'] +
        summary.countsBySubTier['4'];
      expect(gateTotal).toBeGreaterThanOrEqual(289);

      for (let f = 1; f <= 25; f += 1) {
        const bucket = summary.countsByFeatureAndSubTier[`F${f}`];
        expect(bucket, `Missing test coverage for F${f}`).toBeDefined();
        expect(bucket!.tier1).toBeGreaterThanOrEqual(5);
        expect(bucket!.tier2).toBeGreaterThanOrEqual(5);
      }
    });

    it('[Tier 2][F25] Strict opaque-box boundary: zero e2e/ files import from packages/*, @xjobs/*, or apps/*', () => {
      const violations = scanE2eOpaqueBoxViolations(env.e2eRoot);
      expect(violations).toEqual([]);
    });

    it('[Tier 2][F25] Zero .skip, .todo, or .only test modifiers exist anywhere under e2e/tests/', () => {
      const summary = discoverTests(env.e2eRoot, 'all');
      expect(summary.modifierViolations).toEqual([]);
    });

    it('[Tier 2][F25] All e2e/tests/tier1_2/*.spec.ts tests conform to [Tier 1|2][F<n>] naming', () => {
      const summary = discoverTests(env.e2eRoot, 'tier1_2');
      expect(summary.tests.length).toBeGreaterThan(0);
      const invalid = summary.tests.filter(
        (t) =>
          !/^\[Tier\s+[12]\]\[F\d{1,2}\]/i.test(t.title) ||
          t.featureTags.length === 0,
      );
      expect(invalid).toEqual([]);
    });

    it('[Tier 2][F25] run-e2e.mjs --tier=invalid_tier exits with non-zero status and clear error', () => {
      const runner = resolveE2ePath('scripts', 'run-e2e.mjs');
      const res = spawnSync(process.execPath, [runner, '--tier=invalid_tier'], {
        cwd: env.e2eRoot,
        encoding: 'utf8',
        shell: false,
      });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toMatch(/Invalid --tier/i);
    });

    it('[Tier 2][F25] run-e2e.mjs --dry-run creates zero files inside packages/, apps/, or docs/', () => {
      const watchDirs = ['packages', 'apps', 'docs']
        .map((d) => resolveWorkspacePath(d))
        .filter((d) => fs.existsSync(d));

      const before = watchDirs.flatMap((d) => walkWorkspaceFiles(d));
      const runner = resolveE2ePath('scripts', 'run-e2e.mjs');
      const res = spawnSync(process.execPath, [runner, '--dry-run'], {
        cwd: env.e2eRoot,
        encoding: 'utf8',
        shell: false,
      });
      expect(res.status).toBe(0);
      const after = watchDirs.flatMap((d) => walkWorkspaceFiles(d));
      expect(after).toEqual(before);
    });
  });
});
