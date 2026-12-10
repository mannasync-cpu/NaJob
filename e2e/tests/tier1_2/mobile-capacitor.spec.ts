import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import {
  scanTextForBrandViolations,
  verifyTypographyTokens,
} from '../../src/helpers/color-brand';
import {
  findPackageDir,
  readJsonSafe,
  readTextSafe,
  walkWorkspaceFiles,
  type PackageManifest,
} from '../../src/helpers/workspace-discovery';

function failIfMissing(absPath: string, description: string): string {
  expect(fs.existsSync(absPath), `Missing ${description}: ${absPath}`).toBe(true);
  return absPath;
}

function resolveMobileDir(): string {
  const discovered = findPackageDir(env.workspaceRoot, '@xjobs/mobile', 'apps/mobile');
  const target = discovered ?? path.join(env.workspaceRoot, 'apps', 'mobile');
  return failIfMissing(target, 'apps/mobile directory');
}

function findCapacitorConfig(mobileDir: string): string {
  const candidates = [
    'capacitor.config.ts',
    'capacitor.config.js',
    'capacitor.config.mjs',
    'capacitor.config.json',
  ].map((name) => path.join(mobileDir, name));

  const found = candidates.find((p) => fs.existsSync(p));
  expect(found, `Missing capacitor.config.* in ${mobileDir}`).toBeDefined();
  return found!;
}

describe('F23: Mobile App — Capacitor 7, Android Gradle & iOS SPM Native Projects', () => {
  it('[Tier 1][F23] apps/mobile declares Capacitor 7 dependencies and valid capacitor.config.* targeting Xjobs and dist', () => {
    const mobileDir = resolveMobileDir();
    const pkgPath = failIfMissing(path.join(mobileDir, 'package.json'), 'apps/mobile/package.json');
    const pkg = readJsonSafe<PackageManifest>(pkgPath);
    expect(pkg).not.toBeNull();

    const allDeps = {
      ...pkg!.dependencies,
      ...pkg!.devDependencies,
    };

    for (const capPkg of [
      '@capacitor/core',
      '@capacitor/cli',
      '@capacitor/android',
      '@capacitor/ios',
    ]) {
      const version = allDeps[capPkg];
      expect(version, `Missing dependency ${capPkg} in apps/mobile/package.json`).toBeDefined();
      expect(version!).toMatch(/(?:\^|~|>=)?\s*7(?:\.|\b)/);
    }

    const capConfigPath = findCapacitorConfig(mobileDir);
    const capText = readTextSafe(capConfigPath) ?? '';
    expect(capText).toMatch(/appName\s*[:=]\s*(?:['"`]Xjobs['"`]|BRAND_CONFIG\.productName)/);
    expect(capText).toMatch(/appId\s*[:=]\s*['"`][a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}['"`]/i);
    expect(capText).toMatch(/webDir\s*[:=]\s*['"`]dist['"`]/);
  });

  it('[Tier 1][F23] Real Android Gradle project exists with SDK 36, Java 21 configuration, AndroidManifest.xml, and Capacitor assets', () => {
    const mobileDir = resolveMobileDir();
    const androidDir = failIfMissing(path.join(mobileDir, 'android'), 'apps/mobile/android');

    const rootBuildGradle = failIfMissing(
      path.join(androidDir, 'build.gradle'),
      'android/build.gradle',
    );
    failIfMissing(path.join(androidDir, 'settings.gradle'), 'android/settings.gradle');
    const appBuildGradle = failIfMissing(
      path.join(androidDir, 'app', 'build.gradle'),
      'android/app/build.gradle',
    );
    const gradleProps = failIfMissing(
      path.join(androidDir, 'gradle.properties'),
      'android/gradle.properties',
    );
    failIfMissing(path.join(androidDir, 'gradlew'), 'android/gradlew');

    const manifestPath = failIfMissing(
      path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
      'AndroidManifest.xml',
    );
    const stringsPath = failIfMissing(
      path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'Android strings.xml',
    );
    const syncedCapConfigPath = failIfMissing(
      path.join(androidDir, 'app', 'src', 'main', 'assets', 'capacitor.config.json'),
      'Android synced assets/capacitor.config.json',
    );

    const variablesGradlePath = path.join(androidDir, 'variables.gradle');
    const capacitorBuildGradlePath = path.join(androidDir, 'app', 'capacitor.build.gradle');
    const gradleCombined = [
      readTextSafe(rootBuildGradle) ?? '',
      readTextSafe(appBuildGradle) ?? '',
      readTextSafe(gradleProps) ?? '',
      fs.existsSync(variablesGradlePath) ? (readTextSafe(variablesGradlePath) ?? '') : '',
      fs.existsSync(capacitorBuildGradlePath) ? (readTextSafe(capacitorBuildGradlePath) ?? '') : '',
    ].join('\n');

    expect(gradleCombined).toMatch(/(?:compileSdk|compileSdkVersion)\s*(?:=|\s)\s*36\b/);
    expect(gradleCombined).toMatch(/(?:targetSdk|targetSdkVersion)\s*(?:=|\s)\s*36\b/);
    expect(gradleCombined).toMatch(/VERSION_21|JavaLanguageVersion\.of\(21\)|jvmTarget\s*=\s*['"]21['"]/);

    const manifestText = readTextSafe(manifestPath) ?? '';
    expect(manifestText).toContain('android.permission.INTERNET');
    expect(manifestText).toContain('@string/app_name');

    const stringsText = readTextSafe(stringsPath) ?? '';
    expect(stringsText).toMatch(/<string\s+name="app_name">Xjobs<\/string>/);

    const syncedCap = readJsonSafe<{ appName?: string }>(syncedCapConfigPath);
    expect(syncedCap?.appName).toBe('Xjobs');
  });

  it('[Tier 1][F23] Real iOS Swift Package Manager project exists with Package.swift, App.xcodeproj, Info.plist, and Capacitor sync config', () => {
    const mobileDir = resolveMobileDir();
    const iosDir = failIfMissing(path.join(mobileDir, 'ios'), 'apps/mobile/ios');

    const pbxproj = failIfMissing(
      path.join(iosDir, 'App', 'App.xcodeproj', 'project.pbxproj'),
      'iOS App.xcodeproj/project.pbxproj',
    );
    const infoPlist = failIfMissing(
      path.join(iosDir, 'App', 'App', 'Info.plist'),
      'iOS App/App/Info.plist',
    );
    const syncedCapConfig = failIfMissing(
      path.join(iosDir, 'App', 'App', 'capacitor.config.json'),
      'iOS synced App/App/capacitor.config.json',
    );

    const iosSwiftPackages = walkWorkspaceFiles(iosDir, {
      excludeDirs: ['node_modules', '.git', '.build', 'DerivedData'],
    }).filter((f) => path.basename(f) === 'Package.swift');

    expect(iosSwiftPackages.length, 'Expected Package.swift inside apps/mobile/ios').toBeGreaterThan(
      0,
    );
    const packageSwiftCombined = iosSwiftPackages.map((f) => readTextSafe(f) ?? '').join('\n');
    expect(packageSwiftCombined).toMatch(/capacitor-swift-pm/i);

    const pbxText = readTextSafe(pbxproj) ?? '';
    expect(pbxText.length).toBeGreaterThan(100);

    const plistText = readTextSafe(infoPlist) ?? '';
    expect(plistText).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Xjobs<\/string>/);

    const syncedCap = readJsonSafe<{ appName?: string }>(syncedCapConfig);
    expect(syncedCap?.appName).toBe('Xjobs');
  });

  it('[Tier 1][F23] Built mobile bundle (apps/mobile/dist) and synced native web assets exist with Xjobs branding and BVODAC CSS tokens', () => {
    const mobileDir = resolveMobileDir();
    const distDir = failIfMissing(path.join(mobileDir, 'dist'), 'apps/mobile/dist');
    const distIndex = failIfMissing(path.join(distDir, 'index.html'), 'apps/mobile/dist/index.html');
    const androidPublicIndex = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src', 'main', 'assets', 'public', 'index.html'),
      'Android synced public/index.html',
    );
    const iosPublicIndex = failIfMissing(
      path.join(mobileDir, 'ios', 'App', 'App', 'public', 'index.html'),
      'iOS synced public/index.html',
    );

    expect(readTextSafe(distIndex) ?? '').toMatch(/Xjobs/);
    expect(readTextSafe(androidPublicIndex) ?? '').toMatch(/Xjobs/);
    expect(readTextSafe(iosPublicIndex) ?? '').toMatch(/Xjobs/);

    const distStyleAndHtml = walkWorkspaceFiles(distDir, {
      extensions: ['.css', '.html'],
      excludeDirs: ['node_modules', '.git'],
    });
    expect(distStyleAndHtml.length).toBeGreaterThan(0);

    const combinedCssHtml = distStyleAndHtml.map((f) => readTextSafe(f) ?? '').join('\n');
    expect(combinedCssHtml.toUpperCase()).toContain('#14274E');
    expect(combinedCssHtml.toUpperCase()).toContain('#D52D3A');
    const typo = verifyTypographyTokens(combinedCssHtml);
    expect(typo.valid).toBe(true);

    const brandViolations = distStyleAndHtml.flatMap((file) =>
      scanTextForBrandViolations(
        readTextSafe(file) ?? '',
        path.relative(env.workspaceRoot, file).replace(/\\/g, '/'),
      ),
    );
    expect(brandViolations).toEqual([]);
  });

  it('[Tier 2][F23] iOS project strictly enforces Swift Package Manager with zero legacy CocoaPods Podfile or pod install scripts', () => {
    const mobileDir = resolveMobileDir();
    const iosDir = failIfMissing(path.join(mobileDir, 'ios'), 'apps/mobile/ios');

    const iosAllFiles = walkWorkspaceFiles(iosDir, {
      excludeDirs: ['node_modules', '.git'],
    });
    const podFiles = iosAllFiles.filter((f) => /^Podfile(?:\.lock)?$/i.test(path.basename(f)));
    expect(podFiles).toEqual([]);

    const pkg = readJsonSafe<PackageManifest>(
      failIfMissing(path.join(mobileDir, 'package.json'), 'apps/mobile/package.json'),
    );
    const scriptsJoined = Object.values(pkg?.scripts ?? {}).join('\n');
    expect(scriptsJoined).not.toMatch(/\bpod\s+install\b/i);
  });

  it('[Tier 2][F23] Capacitor config, AndroidManifest.xml, and Info.plist contain zero placeholder IDs/names or hardcoded debuggable flags', () => {
    const mobileDir = resolveMobileDir();
    const capConfigPath = findCapacitorConfig(mobileDir);
    const manifestPath = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'AndroidManifest.xml',
    );
    const infoPlistPath = failIfMissing(
      path.join(mobileDir, 'ios', 'App', 'App', 'Info.plist'),
      'Info.plist',
    );

    const capText = readTextSafe(capConfigPath) ?? '';
    const manifestText = readTextSafe(manifestPath) ?? '';
    const plistText = readTextSafe(infoPlistPath) ?? '';

    const combined = `${capText}\n${manifestText}\n${plistText}`;
    expect(combined).not.toMatch(
      /\b(?:com\.example|io\.ionic\.starter|com\.getcapacitor\.myapp|MyApp|Capacitor App)\b/i,
    );
    expect(manifestText).not.toMatch(/android:debuggable\s*=\s*["']true["']/i);
    expect(plistText).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Xjobs<\/string>/);
  });

  it('[Tier 2][F23] Mobile src, Android, and iOS files contain zero forbidden green/teal colors, unapproved fonts, or live secrets', () => {
    const mobileDir = resolveMobileDir();
    const srcDir = failIfMissing(path.join(mobileDir, 'src'), 'apps/mobile/src');
    const androidSrcDir = failIfMissing(
      path.join(mobileDir, 'android', 'app', 'src'),
      'apps/mobile/android/app/src',
    );
    const iosAppDir = failIfMissing(
      path.join(mobileDir, 'ios', 'App', 'App'),
      'apps/mobile/ios/App/App',
    );

    const files = [
      ...walkWorkspaceFiles(srcDir, {
        extensions: ['.ts', '.tsx', '.css', '.scss', '.html'],
      }),
      ...walkWorkspaceFiles(androidSrcDir, {
        extensions: ['.xml', '.kt', '.java'],
        excludeDirs: ['public', 'node_modules', '.git'],
      }),
      ...walkWorkspaceFiles(iosAppDir, {
        extensions: ['.swift', '.plist', '.storyboard'],
        excludeDirs: ['public', 'node_modules', '.git'],
      }),
    ].filter((f) => !/\.(?:test|spec)\./i.test(f));

    expect(files.length).toBeGreaterThan(0);

    const brandViolations = files.flatMap((file) =>
      scanTextForBrandViolations(
        readTextSafe(file) ?? '',
        path.relative(env.workspaceRoot, file).replace(/\\/g, '/'),
      ),
    );
    expect(brandViolations).toEqual([]);

    const secretFindings: string[] = [];
    const fontOverrides: string[] = [];
    for (const file of files) {
      const content = readTextSafe(file) ?? '';
      const rel = path.relative(env.workspaceRoot, file).replace(/\\/g, '/');
      if (/\b(?:sk_live_|pk_live_|FLWSECK-|BEGIN\s+RSA\s+PRIVATE\s+KEY)\b/.test(content)) {
        secretFindings.push(rel);
      }
      if (/font-family\s*:\s*[^;]*(?:Roboto|Open Sans|Lato|Montserrat)/i.test(content)) {
        fontOverrides.push(rel);
      }
    }
    expect(secretFindings).toEqual([]);
    expect(fontOverrides).toEqual([]);
  });

  it('[Tier 2][F23] Mobile API base URL is configurable and native Capacitor config does not hardcode localhost server.url', () => {
    const mobileDir = resolveMobileDir();
    const srcDir = failIfMissing(path.join(mobileDir, 'src'), 'apps/mobile/src');
    const capConfigPath = findCapacitorConfig(mobileDir);

    const srcFiles = walkWorkspaceFiles(srcDir, {
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
    }).filter((f) => !/\.(?:test|spec)\./i.test(f));
    const srcCombined = srcFiles.map((f) => readTextSafe(f) ?? '').join('\n');
    expect(srcCombined).toMatch(/VITE_API_URL|XJOBS_API_URL/);

    const capText = readTextSafe(capConfigPath) ?? '';
    expect(capText).not.toMatch(
      /server\s*:\s*\{[^}]*url\s*:\s*['"`]https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?['"`]/is,
    );
  });
});
