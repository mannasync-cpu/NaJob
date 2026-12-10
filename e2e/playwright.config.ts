import { defineConfig } from '@playwright/test';
import { env } from './src/config/env';
import { resolveBrowserExecutable } from './src/helpers/browser';

const executablePath = resolveBrowserExecutable();

export default defineConfig({
  testDir: './tests/browser',
  testMatch: ['**/*.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL: env.webUrl,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: executablePath ? { executablePath } : {},
  },
});
