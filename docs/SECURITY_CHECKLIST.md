# Xjobs Security Checklist — Security Controls & Verification

**Platform:** Xjobs (*An initiative of BVODAC Ltd*)  
**Scope:** Backend API (`apps/api`), Admin Console (`apps/admin`), Web (`apps/web`), Mobile (`apps/mobile`), Payments (`packages/payments`), Email (`packages/email`), Backup/Restore (`infra/backup-restore`)

---

## 1. Cryptographic & Authentication Controls

| Control | Verified Implementation Details | Source Reference | Status |
|---|---|---|---|
| **Password Hashing** | Async `crypto.scrypt` with `N=16384`, `r=8`, `p=1`, `keylen=64`, per-user 16-byte random hex salt (`scrypt$<saltHex>$<derivedHex>`), verified via `crypto.timingSafeEqual`. Unknown emails execute `runDummyPasswordVerify` (`DUMMY_SALT`) to prevent timing-based account enumeration. | `apps/api/src/lib/crypto.ts:11-62` | Verified |
| **JWT Signing & Session Revocation** | HS256 JWT (`iat`, `exp`, `jti`, `sub`, `role`, `sv`, `mfaVerified`, `typ: "access" \| "mfa_challenge"`), verified with `timingSafeEqual`. Every authenticated request checks `users.session_version` (`sv`) and `users.status === "ACTIVE"` in PostgreSQL, plus in-memory `RevokedJtiStore` (auto-pruned at 1,000 entries). | `apps/api/src/lib/jwt.ts:64-197`, `apps/api/src/plugins/auth.ts:50-85` | Verified |
| **Multi-Instance JTI Caveat** | `RevokedJtiStore` is per-process in-memory. Horizontal multi-instance API deployments rely on DB-backed `users.session_version` bumps (performed on `/auth/logout`, admin `SUSPENDED` status, and role changes) and user-row deletion on `/account/delete` (`resolvePrincipalFromToken` returns `401`). Add a shared Redis JTI store if immediate single-token revocation without bumping `session_version` is required across replicas. | `apps/api/src/lib/jwt.ts:167-197`, `apps/api/src/routes/auth-ndpa.ts:344-366` | Documented Caveat |
| **Privileged TOTP MFA** | Mandatory for all 5 `PRIVILEGED_MFA_ROLES` (`MODERATOR`, `SUPPORT`, `FINANCE_ADMIN`, `DEVELOPER_OPS`, `SUPER_ADMIN`). 20-byte random Base32 secret; RFC 6238 SHA-1, 6 digits, 30s step, `±1` step drift tolerance (`timingSafeEqual`); encrypted at rest with `AES-256-GCM` (`iv12:tag:ciphertext`, key = `SHA-256(MFA_ENCRYPTION_KEY)`); 8 single-use `XXXX-XXXX` backup codes hashed individually with `scrypt` and atomically consumed. | `apps/api/src/lib/totp.ts:51-153`, `apps/api/src/lib/crypto.ts:68-97` | Verified |
| **Challenge Token Isolation** | `mfaChallengeToken` (`typ: "mfa_challenge"`, `600s` TTL) is rejected on all API endpoints except `/auth/logout`, `/auth/mfa/setup`, and `/auth/mfa/verify`, and its `jti` is revoked immediately after successful MFA verification. | `apps/api/src/plugins/auth.ts:56-62`, `apps/api/src/routes/auth-ndpa.ts:561-563` | Verified |

---

## 2. Authorization, Separation of Duties & Fail-Closed Configuration

| Control | Verified Implementation Details | Source Reference | Status |
|---|---|---|---|
| **Admin Route MFA + RBAC Hook** | All 15 `/api/v1/admin/*` routes enforce `createRequirePrivilegedMfaHook(ctx, permission)`, verifying active DB user, `isPrivilegedRole`, `mfaVerified === true`, and exact `ROLE_PERMISSIONS`. | `apps/api/src/plugins/auth.ts:137-155`, `apps/api/src/routes/admin.ts` | Verified |
| **Finance vs. DevOps Separation** | `FINANCE_ADMIN` cannot access `system:ops_*`, `admin:users_*`, or `analytics:owner_read`. `DEVELOPER_OPS` receives `403 FORBIDDEN` on `/admin/payments`, `/admin/refunds`, and `/admin/analytics`. Only `SUPER_ADMIN` can assign roles (`admin:users_role`) or view owner analytics (`analytics:owner_read`). | `packages/contracts/src/rbac.ts:71-125`, `apps/api/src/__tests__/admin-rbac-docs.test.ts` | Verified |
| **Fail-Closed Staging/Prod Env** | `NODE_ENV=staging\|production` enforces `DB_MODE=postgres`, `APP_ENV != "local"`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `MFA_ENCRYPTION_KEY` each `>= 32` chars and non-placeholder. Production blocks `PAYMENT_PROVIDER=sandbox`, requires gateway keys/webhook secrets, and requires authenticated SMTP (`requireAuth: true`) when `EMAIL_PROVIDER=smtp`. | `packages/config/src/env.ts:87-203`, `apps/api/src/lib/crypto.ts:104-129` | Verified |
| **Zero Hardcoded Live Secrets** | `.env.example` contains empty placeholders and synthetic `# STAGING` / `# PRODUCTION` templates only. No live Paystack, Flutterwave, SMTP, S3, or JWT secrets exist in repository source files. | `.env.example` | Verified |

---

## 3. Transport, Input Validation, Uploads & Anti-Abuse

| Control | Verified Implementation Details | Source Reference | Status |
|---|---|---|---|
| **Security Headers & HSTS** | `@fastify/helmet` enforces `Content-Security-Policy` (`default-src 'none'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `hidePoweredBy`, and HSTS (`maxAge: 31536000, includeSubDomains: true`) in `staging`/`production`. | `apps/api/src/plugins/security.ts:9-29` | Verified |
| **Strict CORS Allowlist** | `@fastify/cors` permits only origins listed in `CORS_ORIGINS` (including `capacitor://localhost` and `http://localhost` for mobile Capacitor shells). | `apps/api/src/plugins/security.ts:31-50` | Verified |
| **Rate Limiting** | `TRUST_PROXY` defaults to `false` (ignoring spoofed `X-Forwarded-For` headers unless explicitly enabled behind a trusted proxy). Global limit `RATE_LIMIT_MAX` (`120` in prod/staging) per `RATE_LIMIT_WINDOW_MS` (`60s`); strict `10` req/window limit on `POST /api/v1/auth/login` (`${ip}:login:${email}`) and `POST /api/v1/auth/mfa/verify` (`${ip}:mfa-verify:${userId}`) plus a per-IP auth ceiling (`authMax * 5`) blocking single-IP spraying. | `apps/api/src/app.ts`, `apps/api/src/plugins/security.ts`, `apps/api/src/routes/auth-ndpa.ts` | Verified |
| **Zod Input Validation** | Every route parses `params`, `query`, and `body` via `parseWithSchema` against `@xjobs/contracts` Zod schemas; global `bodyLimit: 2 MiB`. | `apps/api/src/app.ts:47`, `apps/api/src/lib/errors.ts` | Verified |
| **CV Upload Magic-Byte & Size Limits** | Multipart capped at `MAX_CV_SIZE_BYTES` (`5,242,880` bytes = 5 MiB), 1 file, 10 fields. Validates extension + MIME + binary magic bytes (`%PDF-` for `.pdf`; `PK\x03\x04` + `[Content_Types].xml` + `word/` for `.docx`). Generates UUID storage keys (`cvs/<uuid><ext>`) and verifies path containment via `resolveSafeStoragePath`. Downloads set `content-disposition: attachment` and `x-content-type-options: nosniff`. | `apps/api/src/lib/uploads.ts:8-139`, `apps/api/src/routes/jobs-candidate.ts:288-395` | Verified |
| **Email XSS & CRLF Injection Prevention** | `sanitizeHeaderText` / `sanitizeSubject` strip CR/LF/control chars; `assertValidRecipient` validates recipients; HTML templates apply `escapeHtml` and `sanitizeHttpUrl` (`http:`/`https:` only). | `packages/email/src/adapters/`, `packages/email/src/templates/layout.ts` | Verified |

---

## 4. Payments, Webhooks & Encrypted Backup Security

| Control | Verified Implementation Details | Source Reference | Status |
|---|---|---|---|
| **Raw-Buffer Webhook Auth** | `POST /api/v1/payments/webhooks/:provider` uses an encapsulated Fastify plugin overriding `application/json` and `application/octet-stream` parsers (`parseAs: "buffer"`) so exact raw bytes reach `verifyWebhookSignature`. Verifies Paystack (`x-paystack-signature` / timestamped `paystack-signature`) HMAC-SHA512, Flutterwave `verif-hash`, and Sandbox `x-sandbox-signature` via `crypto.timingSafeEqual`. | `apps/api/src/routes/payments.ts:220-305`, `packages/payments/` | Verified |
| **Webhook Idempotency & Settlement Locks** | `payment_webhook_events` enforces `UNIQUE (provider, event_id)` (`uq_webhook_provider_event`); duplicate events return `200 { duplicate: true }` and suppress duplicate receipt emails. Payment verification/settlement uses `FOR UPDATE` row locking and `pg_advisory_xact_lock` for sequential `INV-YYYY-XXXX` invoices. | `packages/db/src/schema/billing.ts:48-88`, `packages/payments/` | Verified |
| **Encrypted Backups & Tamper Detection** | `infra/backup-restore/` encrypts PostgreSQL snapshots and `UPLOAD_DIR` bundles using `gzip` + `AES-256-GCM` (`scrypt N=16384,r=8,p=1` + random 16-byte salt + random 12-byte IV + 16-byte GCM tag) with SHA-256 `.manifest.json`. Tested for 1-byte tamper and wrong-key rejection before DB mutation. | `infra/backup-restore/crypto-envelope.ts`, `infra/backup-restore/backup-restore.test.ts` | Verified |
| **Mobile Production Hardening** | Before Play Store / App Store release, disable `server.cleartext` in `apps/mobile/capacitor.config.ts` and set `android:allowBackup="false"` in `apps/mobile/android/app/src/main/AndroidManifest.xml` (see `docs/DEPLOYMENT_AND_BACKUP_RUNBOOK.md § 3`). | `apps/mobile/capacitor.config.ts`, `AndroidManifest.xml` | Pre-Store Gate |
