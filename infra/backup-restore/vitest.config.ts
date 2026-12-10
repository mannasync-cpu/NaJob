import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const backupDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(backupDir, "../..");

export default defineConfig({
  test: {
    root: repoRoot,
    include: ["infra/backup-restore/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
