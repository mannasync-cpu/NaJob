import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptsDir, "..");

export default defineConfig({
  test: {
    root: repoRoot,
    include: ["scripts/__tests__/**/*.test.ts"],
  },
});
