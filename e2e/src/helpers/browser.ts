import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { env } from '../config/env';
import { isForbiddenGreenOrTealColor } from './color-brand';

export interface ViewportSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

export const VIEWPORTS: Record<
  'desktop' | 'tablet' | 'mobile' | 'smallAndroid',
  ViewportSpec
> = {
  desktop: { name: 'desktop', width: 1440, height: 900 },
  tablet: { name: 'tablet', width: 768, height: 1024 },
  mobile: { name: 'mobile', width: 390, height: 844 },
  smallAndroid: { name: 'smallAndroid', width: 360, height: 800 },
};

export function resolveBrowserExecutable(): string | undefined {
  const candidates: string[] = [];

  if (env.browserExecutable) {
    candidates.push(env.browserExecutable);
  }

  if (process.platform === 'win32') {
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA || '';

    candidates.push(
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ...(localAppData
        ? [path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
        : []),
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(localAppData
        ? [path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')]
        : []),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
    );
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

export interface PageBrandAuditViolation {
  selector: string;
  property: string;
  value: string;
  reason: string;
}

export interface BrandAuditResult {
  passed: boolean;
  inspectedElements: number;
  headingCount: number;
  hasHorizontalOverflow: boolean;
  scrollWidth: number;
  innerWidth: number;
  bodyFontFamily: string;
  headingFontFamilies: string[];
  hasInterBodyFont: boolean;
  hasPoppinsHeadingFont: boolean;
  violations: PageBrandAuditViolation[];
}

export interface BrandAuditOptions {
  requireHeadings?: boolean;
}

interface RawDomAuditPayload {
  inspectedElements: number;
  headingCount: number;
  scrollWidth: number;
  innerWidth: number;
  bodyFontFamily: string;
  headingFontFamilies: string[];
  colorSamples: Array<{
    selector: string;
    property: string;
    value: string;
  }>;
}

export async function auditPageBvodacBranding(
  page: Page,
  opts: BrandAuditOptions = {},
): Promise<BrandAuditResult> {
  const domData = await page.evaluate((): RawDomAuditPayload => {
    const colorProps = [
      'color',
      'backgroundColor',
      'borderTopColor',
      'borderRightColor',
      'borderBottomColor',
      'borderLeftColor',
      'outlineColor',
      'fill',
      'stroke',
    ] as const;

    const elements = Array.from(document.querySelectorAll('*')).slice(0, 1_500);
    const colorSamples: RawDomAuditPayload['colorSamples'] = [];
    const headingFonts = new Set<string>();
    let headingCount = 0;

    for (const el of elements) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        continue;
      }

      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : '';
      const cls =
        typeof el.className === 'string' && el.className.trim()
          ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
          : '';
      const selector = `${tag}${id}${cls}`;

      if (/^h[1-6]$/.test(tag)) {
        headingCount += 1;
        headingFonts.add(style.fontFamily || '');
      }

      for (const prop of colorProps) {
        const val = style[prop];
        if (val && val !== 'none' && val !== 'transparent') {
          colorSamples.push({ selector, property: prop, value: val });
        }
      }
    }

    const bodyStyle = document.body ? window.getComputedStyle(document.body) : null;

    return {
      inspectedElements: elements.length,
      headingCount,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyFontFamily: bodyStyle?.fontFamily || '',
      headingFontFamilies: Array.from(headingFonts),
      colorSamples,
    };
  });

  const violations: PageBrandAuditViolation[] = [];
  for (const sample of domData.colorSamples) {
    const classification = isForbiddenGreenOrTealColor(sample.value);
    if (classification.forbidden) {
      violations.push({
        selector: sample.selector,
        property: sample.property,
        value: sample.value,
        reason: classification.reason || 'Forbidden green/teal color',
      });
    }
  }

  const hasHorizontalOverflow = domData.scrollWidth > domData.innerWidth + 1;
  const hasInterBodyFont = /\binter\b/i.test(domData.bodyFontFamily);
  const requireHeadings = opts.requireHeadings ?? true;
  const allHeadingsPoppins =
    domData.headingFontFamilies.length > 0 &&
    domData.headingFontFamilies.every((font) => /\bpoppins\b/i.test(font));
  const hasPoppinsHeadingFont = requireHeadings
    ? domData.headingCount > 0 && allHeadingsPoppins
    : domData.headingCount === 0 || allHeadingsPoppins;

  return {
    passed:
      violations.length === 0 &&
      !hasHorizontalOverflow &&
      hasInterBodyFont &&
      hasPoppinsHeadingFont,
    inspectedElements: domData.inspectedElements,
    headingCount: domData.headingCount,
    hasHorizontalOverflow,
    scrollWidth: domData.scrollWidth,
    innerWidth: domData.innerWidth,
    bodyFontFamily: domData.bodyFontFamily,
    headingFontFamilies: domData.headingFontFamilies,
    hasInterBodyFont,
    hasPoppinsHeadingFont,
    violations,
  };
}

export interface ErrorCollectors {
  consoleErrors: string[];
  pageErrors: string[];
  detach: () => void;
}

export function attachErrorCollectors(page: Page): ErrorCollectors {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  };

  const onPageError = (err: Error) => {
    pageErrors.push(err.stack || err.message || String(err));
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  return {
    consoleErrors,
    pageErrors,
    detach: () => {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    },
  };
}
