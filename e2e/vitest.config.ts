import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/self/**/*.test.ts',
      'tests/tier1_2/**/*.spec.ts',
      'tests/tier3/**/*.spec.ts',
      'tests/tier4/**/*.spec.ts',
    ],
    exclude: ['tests/browser/**', 'node_modules/**', 'dist/**'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    reporters: ['default'],
  },
});
