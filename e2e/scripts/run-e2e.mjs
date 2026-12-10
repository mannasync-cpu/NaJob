#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);

const currentDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));
const e2eDir = path.resolve(currentDir, '..');

const VALID_TIERS = new Set(['self', 'tier1_2', 'tier3', 'tier4', 'browser', 'all']);
const VALID_MODIFIERS = new Set(['skip', 'todo', 'only', 'concurrent', 'sequential']);

function printHelp() {
  console.log(`Xjobs Opaque-Box E2E Test Runner

Usage:
  node scripts/run-e2e.mjs [options]

Options:
  --tier=<tier>   Select tier: self | tier1_2 | tier3 | tier4 | browser | all (default: all)
  --list          Discover and list test files, titles, and feature/tier counts (no execution)
  --dry-run       Show test discovery summary and planned commands without running or writing files
  --json          Emit JSON output (and write reports/e2e-summary.json on test runs)
  -h, --help      Show this help message
`);
}

function parseArgs(argv) {
  let tier = 'all';
  let list = false;
  let dryRun = false;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--list') {
      list = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg.startsWith('--tier=')) {
      const value = arg.slice('--tier='.length).trim();
      if (!VALID_TIERS.has(value)) {
        throw new Error(
          `Invalid --tier value '${value}'. Allowed: ${Array.from(VALID_TIERS).join(', ')}`,
        );
      }
      tier = value;
    } else if (arg === '--tier') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --tier flag');
      }
      if (!VALID_TIERS.has(next)) {
        throw new Error(
          `Invalid --tier value '${next}'. Allowed: ${Array.from(VALID_TIERS).join(', ')}`,
        );
      }
      tier = next;
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: '${arg}'`);
    }
  }

  return { tier, list, dryRun, json, help };
}

function walkTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist') {
        results.push(...walkTestFiles(full));
      }
    } else if (entry.isFile() && /\.(test|spec)\.(ts|tsx)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function inferRunnerTier(relativePath) {
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.startsWith('tests/self/')) return 'self';
  if (norm.startsWith('tests/tier1_2/')) return 'tier1_2';
  if (norm.startsWith('tests/tier3/')) return 'tier3';
  if (norm.startsWith('tests/tier4/')) return 'tier4';
  if (norm.startsWith('tests/browser/')) return 'browser';
  return 'tier1_2';
}

function inferSubTier(title, runnerTier) {
  if (/\[Self\]/i.test(title) || runnerTier === 'self') return 'self';
  if (/\[Tier\s*1\]/i.test(title)) return '1';
  if (/\[Tier\s*2\]/i.test(title)) return '2';
  if (/\[Tier\s*3\]/i.test(title)) return '3';
  if (/\[Tier\s*4\]/i.test(title)) return '4';
  if (runnerTier === 'tier3') return '3';
  if (runnerTier === 'tier4') return '4';
  return 'unknown';
}

function extractFeatureTags(title) {
  const tags = new Set();
  for (const match of title.matchAll(/\[(F\d{1,2})\b[^\]]*\]/gi)) {
    if (match[1]) tags.add(match[1].toUpperCase());
  }
  return Array.from(tags);
}

function unwrapCallee(expr) {
  if (ts.isIdentifier(expr) && (expr.text === 'it' || expr.text === 'test')) {
    return { isTestCall: true, modifier: 'normal' };
  }
  if (ts.isPropertyAccessExpression(expr)) {
    const base = expr.expression;
    const prop = expr.name.text;
    if (
      ts.isIdentifier(base) &&
      (base.text === 'it' || base.text === 'test') &&
      VALID_MODIFIERS.has(prop)
    ) {
      return { isTestCall: true, modifier: prop };
    }
  }
  return { isTestCall: false, modifier: 'normal' };
}

function discoverTestsAst(tierFilter) {
  const testsRoot = path.join(e2eDir, 'tests');
  const allFiles = walkTestFiles(testsRoot);
  const files = [];
  const tests = [];

  for (const file of allFiles) {
    const rel = path.relative(e2eDir, file).replace(/\\/g, '/');
    const runnerTier = inferRunnerTier(rel);
    if (tierFilter !== 'all' && runnerTier !== tierFilter) continue;

    files.push(rel);
    const sourceText = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.ES2023, true, ts.ScriptKind.TS);

    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const { isTestCall, modifier } = unwrapCallee(node.expression);
        if (isTestCall) {
          const arg0 = node.arguments[0];
          if (arg0 && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
            const title = arg0.text;
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            tests.push({
              relativePath: rel,
              line: line + 1,
              runnerTier,
              subTier: inferSubTier(title, runnerTier),
              modifier,
              title,
              featureTags: extractFeatureTags(title),
            });
          }
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sf);
  }

  const countsByRunnerTier = { self: 0, tier1_2: 0, tier3: 0, tier4: 0, browser: 0 };
  const countsBySubTier = { self: 0, '1': 0, '2': 0, '3': 0, '4': 0, unknown: 0 };
  const countsByFeature = {};
  const countsByFeatureAndSubTier = {};
  const modifierViolations = [];

  for (const tc of tests) {
    countsByRunnerTier[tc.runnerTier] += 1;
    countsBySubTier[tc.subTier] += 1;
    if (tc.modifier === 'skip' || tc.modifier === 'todo' || tc.modifier === 'only') {
      modifierViolations.push(tc);
    }
    for (const tag of tc.featureTags) {
      countsByFeature[tag] = (countsByFeature[tag] || 0) + 1;
      if (!countsByFeatureAndSubTier[tag]) {
        countsByFeatureAndSubTier[tag] = { tier1: 0, tier2: 0, tier3: 0, tier4: 0, self: 0 };
      }
      const bucket = countsByFeatureAndSubTier[tag];
      if (tc.subTier === '1') bucket.tier1 += 1;
      else if (tc.subTier === '2') bucket.tier2 += 1;
      else if (tc.subTier === '3') bucket.tier3 += 1;
      else if (tc.subTier === '4') bucket.tier4 += 1;
      else if (tc.subTier === 'self') bucket.self += 1;
    }
  }

  return {
    e2eDir,
    tierFilter,
    totalTests: tests.length,
    files,
    tests,
    countsByRunnerTier,
    countsBySubTier,
    countsByFeature,
    countsByFeatureAndSubTier,
    modifierViolations,
  };
}

function resolveBinaries() {
  const tsPkg = path.dirname(require.resolve('typescript/package.json'));
  const vitestPkg = path.dirname(require.resolve('vitest/package.json'));
  const pwPkg = path.dirname(require.resolve('@playwright/test/package.json'));

  return {
    tsc: path.join(tsPkg, 'bin', 'tsc'),
    vitest: path.join(vitestPkg, 'vitest.mjs'),
    playwright: path.join(pwPkg, 'cli.js'),
  };
}

function buildPlan(tier, bins) {
  const steps = [];

  if (tier === 'all') {
    steps.push({
      name: 'typecheck',
      bin: bins.tsc,
      args: ['--noEmit'],
    });
  }

  const vitestTiers =
    tier === 'all'
      ? ['self', 'tier1_2', 'tier3', 'tier4']
      : tier === 'browser'
        ? []
        : [tier];

  for (const vt of vitestTiers) {
    steps.push({
      name: vt,
      bin: bins.vitest,
      args: ['run', '--config', 'vitest.config.ts', `tests/${vt}`],
    });
  }

  if (tier === 'all' || tier === 'browser') {
    steps.push({
      name: 'browser',
      bin: bins.playwright,
      args: ['test', '--config', 'playwright.config.ts'],
    });
  }

  return steps;
}

function runNodeScript(binPath, args) {
  return new Promise((resolve) => {
    const startMs = Date.now();
    const child = spawn(process.execPath, [binPath, ...args], {
      cwd: e2eDir,
      stdio: 'inherit',
      shell: false,
      env: process.env,
    });

    child.on('error', (err) => {
      resolve({
        exitCode: 1,
        durationMs: Date.now() - startMs,
        error: err.message,
      });
    });

    child.on('close', (code) => {
      resolve({
        exitCode: typeof code === 'number' ? code : 1,
        durationMs: Date.now() - startMs,
      });
    });
  });
}

function printDiscoverySummary(summary, includeTitles) {
  console.log(`Xjobs E2E Discovery (tier=${summary.tierFilter})`);
  console.log(`Files: ${summary.files.length} | Total tests: ${summary.totalTests}`);
  console.log(
    `By runner tier: self=${summary.countsByRunnerTier.self}, tier1_2=${summary.countsByRunnerTier.tier1_2}, tier3=${summary.countsByRunnerTier.tier3}, tier4=${summary.countsByRunnerTier.tier4}, browser=${summary.countsByRunnerTier.browser}`,
  );
  console.log(
    `By sub-tier: Tier 1=${summary.countsBySubTier['1']}, Tier 2=${summary.countsBySubTier['2']}, Tier 3=${summary.countsBySubTier['3']}, Tier 4=${summary.countsBySubTier['4']}, Self=${summary.countsBySubTier.self}`,
  );

  const featureKeys = Object.keys(summary.countsByFeature).sort((a, b) => {
    return Number(a.slice(1)) - Number(b.slice(1));
  });
  if (featureKeys.length > 0) {
    const featureStr = featureKeys
      .map((k) => {
        const b = summary.countsByFeatureAndSubTier[k];
        return `${k}=${summary.countsByFeature[k]} (T1:${b.tier1}/T2:${b.tier2}/T3:${b.tier3}/T4:${b.tier4}/Self:${b.self})`;
      })
      .join(', ');
    console.log(`By feature: ${featureStr}`);
  }

  if (summary.modifierViolations.length > 0) {
    console.warn(
      `WARNING: Found ${summary.modifierViolations.length} forbidden test modifiers (.skip/.todo/.only).`,
    );
  }

  if (includeTitles) {
    const grouped = new Map();
    for (const tc of summary.tests) {
      if (!grouped.has(tc.relativePath)) grouped.set(tc.relativePath, []);
      grouped.get(tc.relativePath).push(tc);
    }
    for (const [file, items] of grouped.entries()) {
      console.log(`\n  ${file} (${items.length}):`);
      for (const item of items) {
        console.log(`    [L${item.line}] ${item.title}`);
      }
    }
  }
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (parsed.help) {
    printHelp();
    process.exit(0);
  }

  const discovery = discoverTestsAst(parsed.tier);
  const bins = resolveBinaries();
  const plan = buildPlan(parsed.tier, bins);

  if (parsed.list) {
    if (parsed.json) {
      console.log(JSON.stringify(discovery, null, 2));
    } else {
      printDiscoverySummary(discovery, true);
    }
    process.exit(0);
  }

  if (parsed.dryRun) {
    const dryPayload = {
      mode: 'dry-run',
      tier: parsed.tier,
      discovery,
      plannedCommands: plan.map((s) => ({
        step: s.name,
        executable: process.execPath,
        args: [path.relative(e2eDir, s.bin).replace(/\\/g, '/'), ...s.args],
      })),
    };

    if (parsed.json) {
      console.log(JSON.stringify(dryPayload, null, 2));
    } else {
      printDiscoverySummary(discovery, false);
      console.log('\nPlanned commands (dry-run):');
      for (const cmd of dryPayload.plannedCommands) {
        console.log(`  [${cmd.step}] node ${cmd.args.join(' ')}`);
      }
    }
    process.exit(0);
  }

  const results = [];
  let allPassed = true;

  for (const step of plan) {
    console.log(`\n=== Running E2E step: ${step.name} ===`);
    const outcome = await runNodeScript(step.bin, step.args);
    results.push({
      step: step.name,
      exitCode: outcome.exitCode,
      durationMs: outcome.durationMs,
      passed: outcome.exitCode === 0,
    });
    if (outcome.exitCode !== 0) {
      allPassed = false;
    }
  }

  const summaryReport = {
    timestamp: new Date().toISOString(),
    tier: parsed.tier,
    passed: allPassed,
    discovery: {
      totalTests: discovery.totalTests,
      countsByRunnerTier: discovery.countsByRunnerTier,
      countsBySubTier: discovery.countsBySubTier,
      countsByFeature: discovery.countsByFeature,
    },
    steps: results,
  };

  if (parsed.json) {
    const reportsDir = path.join(e2eDir, 'reports');
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, 'e2e-summary.json'),
      JSON.stringify(summaryReport, null, 2),
      'utf8',
    );
    console.log(JSON.stringify(summaryReport, null, 2));
  } else {
    console.log('\n=== E2E Run Summary ===');
    for (const r of results) {
      console.log(
        `  ${r.step.padEnd(10)} ${r.passed ? 'PASS' : 'FAIL'} (${r.durationMs}ms, exit=${r.exitCode})`,
      );
    }
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
