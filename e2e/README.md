# Xjobs Opaque-Box E2E Test Harness

Standalone, zero-coupling end-to-end verification suite for **Xjobs (An Initiative of BVODAC Ltd)**.

This directory is intentionally isolated from the monorepo workspace (`pnpm-workspace.yaml` excludes `e2e/`). It performs **opaque-box** testing strictly against:
- Live HTTP API, Web SSR, Admin Console, and Mobile Web Preview endpoints
- Workspace deliverables discovered dynamically under `XJOBS_WORKSPACE_ROOT` (with zero compile-time imports of `@xjobs/*`, `packages/*`, or `apps/*`)

## 1. Isolated Installation

Always install and run dependencies inside `e2e/` with `--ignore-workspace` (or `npm --prefix`) so root workspace files are never touched and pnpm 11 does not walk up to the root `pnpm-workspace.yaml`:

```powershell
pnpm --dir e2e install --ignore-workspace --config.strict-dep-builds=false
```

Fallback with npm:

```powershell
npm --prefix e2e install
```

No native C++ (`node-gyp`) packages or Playwright browser downloads are required (`esbuild` ships prebuilt binaries via optionalDependencies). On Windows, `playwright.config.ts` automatically resolves locally installed Microsoft Edge (`msedge.exe`) or Google Chrome (`chrome.exe`).

## 2. Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `XJOBS_API_URL` | `http://localhost:4000` | Backend Fastify API base URL |
| `XJOBS_WEB_URL` | `http://localhost:3000` | Responsive Web App base URL |
| `XJOBS_ADMIN_URL` | `http://localhost:3001` | Role-Based Admin Console base URL |
| `XJOBS_MOBILE_URL` | `http://localhost:5173` | Mobile web preview base URL |
| `XJOBS_WORKSPACE_ROOT` | `..` (parent of `e2e/`) | Target monorepo workspace root |
| `XJOBS_PAYSTACK_WEBHOOK_SECRET` | `test_paystack_webhook_secret` | Paystack HMAC-SHA512 webhook test secret |
| `XJOBS_FLW_VERIF_HASH` | `test_flutterwave_verif_hash` | Flutterwave `verif-hash` test secret |
| `XJOBS_SANDBOX_WEBHOOK_SECRET` | `test_sandbox_webhook_secret` | Sandbox payment webhook HMAC secret |
| `XJOBS_EMAIL_SINK_DIR` | `<workspace>/.tmp-email-sink` | Optional local transactional email sink directory |
| `XJOBS_BROWSER_EXECUTABLE` | Auto-detected Edge / Chrome | Override Chromium executable path |
| `XJOBS_REQUEST_TIMEOUT_MS` | `15000` | HTTP request timeout in milliseconds |

## 3. Commands

```powershell
# TypeScript typecheck
pnpm --dir e2e --ignore-workspace run typecheck

# Offline harness self-tests (no live servers required)
pnpm --dir e2e --ignore-workspace run test:self

# List tests & counts via TypeScript AST discovery
pnpm --dir e2e --ignore-workspace run list
node e2e/scripts/run-e2e.mjs --dry-run

# Tiered test execution (requires built workspace / live services as applicable)
pnpm --dir e2e --ignore-workspace run test:tier1_2
pnpm --dir e2e --ignore-workspace run test:tier3
pnpm --dir e2e --ignore-workspace run test:tier4
pnpm --dir e2e --ignore-workspace run test:browser
pnpm --dir e2e --ignore-workspace run test:all
```

CLI options for `e2e/scripts/run-e2e.mjs`:
- `--tier=self|tier1_2|tier3|tier4|browser|all`
- `--list`: Print discovered tests and per-tier/feature counts without running tests
- `--dry-run`: Print discovery counts and planned commands without mutating files or running tests
- `--json`: Output JSON discovery/run summary

## 4. Windows Path & OneDrive Safety

- `run-e2e.mjs` resolves Node CLI entrypoints (`tsc`, `vitest.mjs`, `@playwright/test/cli.js`) via `createRequire` and spawns `process.execPath` with `shell: false`, avoiding Windows `.cmd` `EINVAL` errors and parentheses parsing issues in paths such as `Desktop(1)`.
- Volatile test outputs (`reports/`, `test-results/`, `playwright-report/`, `.vitest/`) are excluded via `e2e/.gitignore`.
