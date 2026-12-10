import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { walkWorkspaceFiles } from './workspace-discovery';

export type RunnerTier = 'self' | 'tier1_2' | 'tier3' | 'tier4' | 'browser';
export type TestModifier = 'normal' | 'skip' | 'todo' | 'only' | 'concurrent' | 'sequential';
export type SubTier = 'self' | '1' | '2' | '3' | '4' | 'unknown';

export interface DiscoveredTestCase {
  file: string;
  relativePath: string;
  line: number;
  runnerTier: RunnerTier;
  subTier: SubTier;
  modifier: TestModifier;
  title: string;
  featureTags: string[];
}

export interface TestDiscoverySummary {
  e2eRoot: string;
  totalTests: number;
  files: string[];
  tests: DiscoveredTestCase[];
  countsByRunnerTier: Record<RunnerTier, number>;
  countsBySubTier: Record<SubTier, number>;
  countsByFeature: Record<string, number>;
  countsByFeatureAndSubTier: Record<string, { tier1: number; tier2: number; tier3: number; tier4: number; self: number }>;
  modifierViolations: DiscoveredTestCase[];
}

const VALID_MODIFIERS = new Set<string>([
  'skip',
  'todo',
  'only',
  'concurrent',
  'sequential',
]);

function inferRunnerTier(relativePath: string): RunnerTier {
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.startsWith('tests/self/')) return 'self';
  if (norm.startsWith('tests/tier1_2/')) return 'tier1_2';
  if (norm.startsWith('tests/tier3/')) return 'tier3';
  if (norm.startsWith('tests/tier4/')) return 'tier4';
  if (norm.startsWith('tests/browser/')) return 'browser';
  return 'tier1_2';
}

function inferSubTier(title: string, runnerTier: RunnerTier): SubTier {
  if (/\[Self\]/i.test(title) || runnerTier === 'self') return 'self';
  if (/\[Tier\s*1\]/i.test(title)) return '1';
  if (/\[Tier\s*2\]/i.test(title)) return '2';
  if (/\[Tier\s*3\]/i.test(title)) return '3';
  if (/\[Tier\s*4\]/i.test(title)) return '4';
  if (runnerTier === 'tier3') return '3';
  if (runnerTier === 'tier4') return '4';
  return 'unknown';
}

function extractFeatureTags(title: string): string[] {
  const tags = new Set<string>();
  for (const match of title.matchAll(/\[(F\d{1,2})\b[^\]]*\]/gi)) {
    if (match[1]) {
      tags.add(match[1].toUpperCase());
    }
  }
  return Array.from(tags);
}

function unwrapCallCallee(expr: ts.Expression): { isTestCall: boolean; modifier: TestModifier } {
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
      return { isTestCall: true, modifier: prop as TestModifier };
    }
  }

  return { isTestCall: false, modifier: 'normal' };
}

function extractStringArg(node: ts.Expression | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

export function discoverTests(
  e2eRoot: string,
  tierFilter?: RunnerTier | 'all',
): TestDiscoverySummary {
  const testsRoot = path.join(e2eRoot, 'tests');
  const allTestFiles = walkWorkspaceFiles(testsRoot, {
    extensions: ['.ts', '.tsx'],
  }).filter((f) => /\.(test|spec)\.(ts|tsx)$/i.test(f));

  const tests: DiscoveredTestCase[] = [];
  const matchedFiles: string[] = [];

  for (const file of allTestFiles) {
    const rel = path.relative(e2eRoot, file).replace(/\\/g, '/');
    const runnerTier = inferRunnerTier(rel);
    if (tierFilter && tierFilter !== 'all' && runnerTier !== tierFilter) {
      continue;
    }

    matchedFiles.push(rel);
    const sourceText = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.ES2023,
      true,
      ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const { isTestCall, modifier } = unwrapCallCallee(node.expression);
        if (isTestCall) {
          const title = extractStringArg(node.arguments[0]);
          if (title !== null) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
            const subTier = inferSubTier(title, runnerTier);
            const featureTags = extractFeatureTags(title);
            tests.push({
              file,
              relativePath: rel,
              line: line + 1,
              runnerTier,
              subTier,
              modifier,
              title,
              featureTags,
            });
          }
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }

  const countsByRunnerTier: Record<RunnerTier, number> = {
    self: 0,
    tier1_2: 0,
    tier3: 0,
    tier4: 0,
    browser: 0,
  };

  const countsBySubTier: Record<SubTier, number> = {
    self: 0,
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    unknown: 0,
  };

  const countsByFeature: Record<string, number> = {};
  const countsByFeatureAndSubTier: TestDiscoverySummary['countsByFeatureAndSubTier'] = {};
  const modifierViolations: DiscoveredTestCase[] = [];

  for (const tc of tests) {
    countsByRunnerTier[tc.runnerTier] += 1;
    countsBySubTier[tc.subTier] += 1;

    if (tc.modifier === 'skip' || tc.modifier === 'todo' || tc.modifier === 'only') {
      modifierViolations.push(tc);
    }

    for (const tag of tc.featureTags) {
      countsByFeature[tag] = (countsByFeature[tag] || 0) + 1;
      if (!countsByFeatureAndSubTier[tag]) {
        countsByFeatureAndSubTier[tag] = {
          tier1: 0,
          tier2: 0,
          tier3: 0,
          tier4: 0,
          self: 0,
        };
      }
      const bucket = countsByFeatureAndSubTier[tag]!;
      if (tc.subTier === '1') bucket.tier1 += 1;
      else if (tc.subTier === '2') bucket.tier2 += 1;
      else if (tc.subTier === '3') bucket.tier3 += 1;
      else if (tc.subTier === '4') bucket.tier4 += 1;
      else if (tc.subTier === 'self') bucket.self += 1;
    }
  }

  return {
    e2eRoot,
    totalTests: tests.length,
    files: matchedFiles,
    tests,
    countsByRunnerTier,
    countsBySubTier,
    countsByFeature,
    countsByFeatureAndSubTier,
    modifierViolations,
  };
}

export interface OpaqueBoxImportViolation {
  file: string;
  specifier: string;
  line: number;
}

const FORBIDDEN_IMPORT_PATTERN = /^(?:@xjobs\/|(?:\.\.\/)+(?:packages|apps)\b)/i;

export function scanE2eOpaqueBoxViolations(e2eRoot: string): OpaqueBoxImportViolation[] {
  const codeFiles = walkWorkspaceFiles(e2eRoot, {
    extensions: ['.ts', '.tsx', '.mjs', '.js'],
  });
  const violations: OpaqueBoxImportViolation[] = [];

  for (const file of codeFiles) {
    const rel = path.relative(e2eRoot, file).replace(/\\/g, '/');
    const sourceText = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.ES2023,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    const checkSpecifier = (specifier: string, node: ts.Node) => {
      if (FORBIDDEN_IMPORT_PATTERN.test(specifier.trim())) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: rel,
          specifier,
          line: line + 1,
        });
      }
    };

    const visit = (node: ts.Node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        checkSpecifier(node.moduleSpecifier.text, node);
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        checkSpecifier(node.arguments[0].text, node);
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        checkSpecifier(node.arguments[0].text, node);
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }

  return violations;
}
