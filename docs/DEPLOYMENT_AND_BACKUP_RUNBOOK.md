# Xjobs Deployment, Environment & Backup/Restore Runbook

**Platform:** Xjobs (*An initiative of BVODAC Ltd*)  
**Toolchain:** Node.js `>= 24.0.0`, `pnpm@11.9.0`, PostgreSQL 16+, Capacitor `7.6.11` (`com.bvodac.xjobs`)

---

## 1. Complete 49-Key Environment Variable Reference

Every key below maps 1:1 to `packages/config/src/env.ts` (`envSchema`) and `.env.example` (verified by `packages/config/src/__tests__/config.test.ts`).

| # | Key | Default | Scope | Staging / Production Rules & Notes |
|---|---|---|---|---|
| 1 | `NODE_ENV` | `development` | Runtime | `staging` or `production` activates strict secret & Postgres validation |
| 2 | `APP_ENV` | `local` | Runtime | Must be `local` in dev/test; cannot be `local` in staging/prod (`staging` / `production`) |
| 3 | `PORT` | `4000` | Runtime (API) | API listen port (`1..65535`) |
| 4 | `DB_MODE` | `pglite` | Runtime (API/DB) | **Required:** `postgres` in staging & production |
| 5 | `PGLITE_DATA_DIR` | `.pglite-data` | Runtime (Local) | Directory for local PGlite database (unused when `DB_MODE=postgres`) |
| 6 | `DATABASE_URL` | `""` | Runtime (API/DB) | **Required** in staging/prod; must start with `postgres` (use `?sslmode=require`) |
| 7 | `WEB_URL` | `http://localhost:3000` | Runtime | Public web URL (`https://staging.xjobs.ng` / `https://xjobs.ng`) |
| 8 | `API_URL` | `http://localhost:4000` | Runtime (API/SSR Web) | Server-side API URL (`https://staging-api.xjobs.ng` / `https://api.xjobs.ng`) |
| 9 | `ADMIN_URL` | `http://localhost:3001` | Runtime | Admin Console URL (`https://staging-admin.xjobs.ng` / `https://admin.xjobs.ng`) |
| 10 | `MOBILE_WEB_URL` | `http://localhost:5173` | Runtime | Mobile web origin (`https://staging-app.xjobs.ng` / `https://app.xjobs.ng`) |
| 11 | `CORS_ORIGINS` | `http://localhost:3000,http://localhost:3001,http://localhost:5173,capacitor://localhost,http://localhost` | Runtime (API) | Comma-separated origin allowlist. **Keep `capacitor://localhost` (iOS) and `http://localhost` (Android) for mobile shells** alongside deployed web/admin/app HTTPS origins |
| 12 | `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | **Build-time** (`@xjobs/web`) | Baked into Next.js client bundle during `next build` |
| 13 | `VITE_API_URL` | `http://localhost:4000` | **Build-time** (`@xjobs/admin`, `@xjobs/mobile`) | Baked into Vite bundles during `vite build` / `cap sync` |
| 14 | `JWT_SECRET` | `""` | Runtime (API) | **Required >= 32 chars** non-placeholder in staging/prod |
| 15 | `JWT_REFRESH_SECRET` | `""` | Runtime (API) | **Required >= 32 chars** non-placeholder by `envSchema` in staging/prod (must be populated even when using single access JWTs) |
| 16 | `JWT_EXPIRES_IN` | `1d` | Runtime (API) | Access JWT lifetime (e.g., `1d`, `12h`) |
| 17 | `MFA_ENCRYPTION_KEY` | `""` | Runtime (API) | **Required >= 32 chars** non-placeholder in staging/prod (`SHA-256` derived AES-256-GCM key for `mfa_secrets`) |
| 18 | `PAYMENT_PROVIDER` | `sandbox` | Runtime (API) | `sandbox \| paystack \| flutterwave`. **`sandbox` blocked in `NODE_ENV=production`** |
| 19 | `PAYSTACK_SECRET_KEY` | `""` | Runtime (API) | Required in prod if `PAYMENT_PROVIDER=paystack` (`sk_test_*` staging, `sk_live_*` prod) |
| 20 | `PAYSTACK_PUBLIC_KEY` | `""` | Runtime / Client | Paystack public key (`pk_test_*` / `pk_live_*`) |
| 21 | `PAYSTACK_WEBHOOK_SECRET` | `""` | Runtime (API) | Required in prod if `PAYMENT_PROVIDER=paystack` |
| 22 | `FLUTTERWAVE_SECRET_KEY` | `""` | Runtime (API) | Required in prod if `PAYMENT_PROVIDER=flutterwave` (`FLWSECK-...`) |
| 23 | `FLUTTERWAVE_PUBLIC_KEY` | `""` | Runtime / Client | Flutterwave public key (`FLWPUBK-...`) |
| 24 | `FLUTTERWAVE_WEBHOOK_HASH` | `""` | Runtime (API) | Required in prod if `PAYMENT_PROVIDER=flutterwave` |
| 25 | `SANDBOX_WEBHOOK_SECRET` | `sandbox-webhook-dev-secret` | Runtime (Local/Test) | Sandbox webhook HMAC secret |
| 26 | `EMAIL_PROVIDER` | `sandbox` | Runtime (API) | `sandbox \| smtp` |
| 27 | `SMTP_HOST` | `""` | Runtime (API) | Required in prod if `EMAIL_PROVIDER=smtp` |
| 28 | `SMTP_PORT` | `587` | Runtime (API) | Positive integer SMTP port |
| 29 | `SMTP_SECURE` | `false` | Runtime (API) | Boolean (`true` for implicit TLS / port 465 or `STARTTLS`) |
| 30 | `SMTP_USER` | `""` | Runtime (API) | Required in prod if `EMAIL_PROVIDER=smtp` |
| 31 | `SMTP_PASS` | `""` | Runtime (API) | Required in prod if `EMAIL_PROVIDER=smtp` |
| 32 | `SMTP_FROM` | `no-reply@xjobs.bvodac.com` | Runtime (API) | Sender email address |
| 33 | `STORAGE_MODE` | `local` | Runtime (API) | `local \| s3`. When `s3` in staging/prod, uses SigV4 object storage (supports GCS S3 Interop at `https://storage.googleapis.com` & Cloudflare R2) |
| 34 | `UPLOAD_DIR` | `./storage/uploads` | Runtime (API) | Local disk fallback directory when `STORAGE_MODE=local` |
| 35 | `MAX_CV_SIZE_BYTES` | `5242880` | Runtime (API) | Max CV size (`5 MiB`) |
| 36 | `S3_ENDPOINT` | `""` | Runtime | GCS S3 Interop (`https://storage.googleapis.com`) or Cloudflare R2 endpoint |
| 37 | `S3_REGION` | `auto` | Runtime | S3 signing region (`auto` works for both GCS and R2) |
| 38 | `S3_BUCKET` | `""` | Runtime | Required if `STORAGE_MODE=s3` in staging/prod (`xjobs-staging-uploads` / `xjobs-prod-uploads`) |
| 39 | `S3_ACCESS_KEY_ID` | `""` | Runtime | Required if `STORAGE_MODE=s3` in staging/prod (GCS HMAC Access Key or R2 Key ID) |
| 40 | `S3_SECRET_ACCESS_KEY` | `""` | Runtime | Required if `STORAGE_MODE=s3` in staging/prod (GCS HMAC Secret or R2 Secret) |
| 41 | `FRAPPE_HR_URL` | `""` | Runtime (API) | Base URL for managed Frappe HR tenant (e.g., `https://hr.xjobs.ng`) |
| 42 | `FRAPPE_HR_API_KEY` | `""` | Runtime (API) | Frappe HR API token key for Hire-to-Onboard bridge |
| 43 | `FRAPPE_HR_API_SECRET` | `""` | Runtime (API) | Frappe HR API token secret |
| 44 | `FRAPPE_LMS_URL` | `""` | Runtime (API) | Base URL for Frappe LMS portal (`https://academy.xjobs.ng`) |
| 45 | `GEMINI_API_KEY` | `""` | Runtime (API) | Optional Gemini API key for live AI enrichment on ATS CV scoring (deterministic baseline runs without key) |
| 46 | `NDPA_PRIVACY_VERSION` | `1.0.0` | Runtime (API) | Version published at `GET /api/v1/ndpa/privacy-notice` |
| 47 | `TRUST_PROXY` | `false` | Runtime (API) | Trust `X-Forwarded-For` proxy headers only when deployed behind a trusted reverse proxy |
| 48 | `RATE_LIMIT_MAX` | `120` | Runtime (API) | Global requests per window per IP |
| 49 | `RATE_LIMIT_WINDOW_MS` | `60000` | Runtime (API) | Rate-limit window in milliseconds |

---

## 2. Staging & Production Deployment Procedure

### 2.1 Pre-Deployment Checks
```bash
pnpm install --frozen-lockfile
pnpm brand:sync:check
pnpm brand:check
pnpm typecheck
```

### 2.2 Workspace Build (With Deployed API Origins)
Set build-time variables **before** building frontend bundles:
```bash
export NEXT_PUBLIC_API_URL="https://api.xjobs.ng"   # or https://staging-api.xjobs.ng
export VITE_API_URL="https://api.xjobs.ng"          # or https://staging-api.xjobs.ng
pnpm -r build
```

### 2.3 Database Migration & Seeding
```bash
# Always run migrations against PostgreSQL before starting new API instances
DB_MODE=postgres DATABASE_URL="$DATABASE_URL" pnpm db:migrate

# Staging only: seed initial catalogs & test fixtures (blocked in NODE_ENV=production)
NODE_ENV=staging APP_ENV=staging DB_MODE=postgres DATABASE_URL="$DATABASE_URL" pnpm db:seed
```
> **Production Catalog Initialization:** `seedDatabase()` refuses `NODE_ENV=production` by default. For initial empty production launch, load `career_services`, `academy_programs`, `hr_packages`, `partnership_tiers`, and bootstrap the initial `SUPER_ADMIN` via a controlled one-off administrative script or `seedDatabase(db, { allowInProduction: true })` followed by immediate MFA enrollment and password rotation.

### 2.4 Service Startup & Health Verification
1. Start API (`apps/api/dist/server.js`), Web (`apps/web`), and Admin (`apps/admin` static bundle served via TLS reverse proxy / CDN).
2. Terminate TLS 1.2/1.3 at Cloudflare / Nginx / Caddy reverse proxy and forward `X-Forwarded-For` / `X-Forwarded-Proto` (`TRUST_PROXY` defaults to `false` on Fastify so unverified `X-Forwarded-For` headers cannot spoof rate limits; set `TRUST_PROXY=true` when deployed behind a trusted TLS reverse proxy. HSTS `max-age=31536000; includeSubDomains` is emitted by `@fastify/helmet` when `NODE_ENV` is `staging` or `production`).
3. Verify health probe:
```bash
curl -fsS https://api.xjobs.ng/health
# Expected: {"status":"ok","productName":"Xjobs","dbOk":true,"timestamp":"..."}
```

---

## 3. Production Mobile Release Hardening (from Milestone M5.1)

Before publishing `com.bvodac.xjobs` to Google Play Store or Apple App Store:

1. **Remove Cleartext HTTP (`apps/mobile/capacitor.config.ts`)**:
   - M5.1 keeps `server: { cleartext: true }` for `http://localhost:4000` local/E2E testing. For production store builds, remove `server.cleartext` (or set `cleartext: false`) and build with `VITE_API_URL=https://api.xjobs.ng`.
2. **Disable Android Auto-Backup (`apps/mobile/android/app/src/main/AndroidManifest.xml`)**:
   - Change `android:allowBackup="true"` to `android:allowBackup="false"` to prevent unencrypted ADB/cloud extraction of cached auth/session state.
3. **Android Release Signing & ProGuard (`apps/mobile/android/app/build.gradle`)**:
   - Configure `signingConfigs.release` reading BVODAC's upload keystore path/passwords from environment variables (never committed to Git).
   - Increment `versionCode` and `versionName` in `apps/mobile/android/app/build.gradle`.
   - Enable `minifyEnabled true` and test ProGuard rules before uploading `.aab` (`./gradlew bundleRelease`).
4. **iOS Release Signing & `.ipa` Export (`apps/mobile/ios/App/`)**:
   - Run on macOS (`macos-latest` CI or BVODAC Mac):
     ```bash
     VITE_API_URL=https://api.xjobs.ng pnpm --filter @xjobs/mobile ios:sync
     ```
   - Configure BVODAC Apple Developer Team ID, distribution certificate (`.p12`), and App Store provisioning profile for `com.bvodac.xjobs`, then run `xcodebuild archive` + `xcodebuild -exportArchive` to produce the signed `.ipa`.

---

## 4. Encrypted Backup & Restore Runbook (`infra/backup-restore/`)

All backup tooling lives under `infra/backup-restore/` with zero external npm dependencies (`node:crypto` AES-256-GCM + `scrypt(N=16384,r=8,p=1)` + `gzip` + SHA-256 `.manifest.json`).

### 4.1 Production Backup Procedure (Daily Cron / Timer)
```bash
# 1. Create encrypted PostgreSQL dump + encrypted UPLOAD_DIR archive in memory (zero plaintext temp SQL files)
pnpm exec tsx infra/backup-restore/backup.ts \
  --engine pg_dump \
  --database-url "$DATABASE_URL" \
  --uploads-dir "$UPLOAD_DIR" \
  --output "/var/backups/xjobs/prod-$(date -u +%Y%m%dT%H%M%SZ).xjbak" \
  --key "$BACKUP_ENCRYPTION_KEY"

# 2. Replicate .xjbak, .manifest.json, .uploads.xjbak, and .uploads.xjbak.manifest.json off-host to BVODAC R2/S3 backup bucket
```

### 4.2 Production Restore Procedure
1. Download target `.xjbak` + `.manifest.json` (and `.uploads.xjbak` + manifest) from BVODAC R2/S3.
2. Verify cryptographic integrity before touching the database (decryption verifies header magic `XJBAK1\0\0`, `ciphertextSha256`, AES-256-GCM auth tag, and `plaintextSha256`):
```bash
pnpm exec tsx infra/backup-restore/restore.ts \
  --archive /var/backups/xjobs/prod-20261127T020000Z.xjbak \
  --database-url "$RESTORE_TARGET_DATABASE_URL" \
  --uploads-archive /var/backups/xjobs/prod-20261127T020000Z.uploads.xjbak \
  --uploads-dir "$UPLOAD_DIR" \
  --key "$BACKUP_ENCRYPTION_KEY"
```
3. Run `/health` and spot-check record counts (`users`, `jobs`, `payment_transactions`, `invoices`).

### 4.3 Automated Recovery Test Drill (Local & CI)
Execute anytime to verify 26-table snapshot encryption, 1-byte tamper rejection, wrong-key rejection, full table wipe, and 100% row/type/upload recovery:
```bash
pnpm exec vitest run --config infra/backup-restore/vitest.config.ts
```
