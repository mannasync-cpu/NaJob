import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env';

export function resolveWorkspaceRoot(): string {
  return env.workspaceRoot;
}

export interface WalkOptions {
  extensions?: string[];
  excludeDirs?: string[];
  maxDepth?: number;
}

const DEFAULT_EXCLUDE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.next',
  'coverage',
  '.gradle',
  'build',
  '.turbo',
  '.vitest',
  'test-results',
  'playwright-report',
]);

export function walkWorkspaceFiles(
  rootDir: string,
  options: WalkOptions = {},
): string[] {
  if (!fs.existsSync(rootDir)) {
    return [];
  }

  const stat = fs.statSync(rootDir);
  if (!stat.isDirectory()) {
    return [rootDir];
  }

  const excludeSet = options.excludeDirs
    ? new Set(options.excludeDirs)
    : DEFAULT_EXCLUDE_DIRS;
  const extSet = options.extensions
    ? new Set(options.extensions.map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)))
    : null;
  const maxDepth = options.maxDepth ?? 20;

  const results: string[] = [];

  function visit(currentDir: string, depth: number): void {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!excludeSet.has(entry.name)) {
          visit(fullPath, depth + 1);
        }
      } else if (entry.isFile()) {
        if (!extSet) {
          results.push(fullPath);
        } else {
          const ext = path.extname(entry.name).toLowerCase();
          if (extSet.has(ext)) {
            results.push(fullPath);
          }
        }
      }
    }
  }

  visit(rootDir, 0);
  return results;
}

export function readJsonSafe<T = Record<string, unknown>>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readTextSafe(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

export interface PackageManifest {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  scripts?: Record<string, string>;
  exports?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export function findPackageDir(
  workspaceRoot: string,
  packageName: string,
  fallbackRelativeDir?: string,
): string | null {
  const searchRoots = [
    path.join(workspaceRoot, 'packages'),
    path.join(workspaceRoot, 'apps'),
  ];

  for (const parent of searchRoots) {
    if (!fs.existsSync(parent)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(parent, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidateDir = path.join(parent, entry.name);
      const pkg = readJsonSafe<PackageManifest>(path.join(candidateDir, 'package.json'));
      if (pkg?.name === packageName) {
        return candidateDir;
      }
    }
  }

  if (fallbackRelativeDir) {
    const fallback = path.join(workspaceRoot, fallbackRelativeDir);
    if (fs.existsSync(fallback)) {
      return fallback;
    }
  }

  return null;
}

export interface CorpusDocument {
  path: string;
  relativePath: string;
  content: string;
}

export function collectMarkdownCorpus(
  workspaceRoot: string,
  subDirs: string[] = ['docs'],
): CorpusDocument[] {
  const docs: CorpusDocument[] = [];
  const seen = new Set<string>();

  for (const subDir of subDirs) {
    const absDir = path.join(workspaceRoot, subDir);
    const files = walkWorkspaceFiles(absDir, { extensions: ['.md', '.mdx'] });
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      const content = readTextSafe(file);
      if (content !== null) {
        docs.push({
          path: file,
          relativePath: path.relative(workspaceRoot, file).replace(/\\/g, '/'),
          content,
        });
      }
    }
  }

  const rootReadme = path.join(workspaceRoot, 'README.md');
  if (fs.existsSync(rootReadme) && !seen.has(rootReadme)) {
    const content = readTextSafe(rootReadme);
    if (content !== null) {
      docs.push({
        path: rootReadme,
        relativePath: 'README.md',
        content,
      });
    }
  }

  return docs;
}

export function extractMarkdownHeadings(markdown: string): string[] {
  const headings: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*$/.exec(line);
    if (match?.[1]) {
      headings.push(match[1].replace(/#+\s*$/, '').trim());
    }
  }
  return headings;
}
