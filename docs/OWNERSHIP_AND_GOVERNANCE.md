# Xjobs Ownership & Governance

**Legal Entity:** BVODAC Ltd  
**Product:** Xjobs (*An initiative of BVODAC Ltd*)  
**Bundle / App ID:** `com.bvodac.xjobs` (`xjobs://` scheme)  
**Compliance Baseline:** Nigeria Data Protection Act (NDPA) 2023, Least-Privilege RBAC, Mandatory Privileged TOTP MFA

---

## 1. BVODAC Ltd Entity Ownership & Operational Control

All technical, financial, intellectual-property, and distribution assets for Xjobs are owned directly by **BVODAC Ltd** corporate accounts. Personal contractor, agency, or individual developer accounts **must never** hold root ownership, billing control, or primary administrative authority over any production resource.

| Asset Domain | Corporate Owner & Account Standard | Operational Controls |
|---|---|---|
| **Source Repository & CI/CD** | BVODAC Ltd GitHub Organization | `main` and `release/*` branch protection enabled; required status checks (`workspace-ci`, `android-build`, `ios-build` from `.github/workflows/ci.yml`); minimum 1–2 `CODEOWNERS` reviews; force-push and branch deletion disabled; signed commits recommended. |
| **Domains & DNS** | BVODAC Ltd Registrar & Cloudflare/DNS Account | Production domains: `xjobs.ng` (web), `api.xjobs.ng` (API), `admin.xjobs.ng` (admin console), `app.xjobs.ng` (mobile web). Staging domains: `staging.xjobs.ng`, `staging-api.xjobs.ng`, `staging-admin.xjobs.ng`, `staging-app.xjobs.ng`. Mail authentication DNS (`SPF`, `DKIM`, `DMARC`) configured for `@xjobs.bvodac.com` (`support@`, `privacy@`, `no-reply@`). |
| **Cloud Hosting, DB & Storage** | BVODAC Ltd Cloud / VPS / R2 / S3 Account | Separate staging and production compute clusters, isolated managed PostgreSQL instances (`xjobs_staging` vs `xjobs_prod` with `sslmode=require`), and isolated object/upload buckets (`xjobs-staging-uploads`, `xjobs-prod-uploads`). Automated encrypted backups stored in a BVODAC-controlled bucket with restricted write-once/lifecycle policies. |
| **Nigerian Payment Gateways** | BVODAC Ltd Paystack & Flutterwave Merchant Accounts | Registered under BVODAC Ltd CAC incorporation and corporate settlement bank account. Staging uses `sk_test_...` / `pk_test_...` sandbox credentials; production uses `sk_live_...` / `pk_live_...` and `FLWSECK-...` / `FLWPUBK-...` injected strictly via secrets manager. |
| **Mobile App Store Accounts** | BVODAC Ltd Google Play Console & Apple Developer Program | Application ID / Bundle ID: `com.bvodac.xjobs` (`apps/mobile/capacitor.config.ts`, `apps/mobile/android/app/build.gradle`, `apps/mobile/ios/App/App.xcodeproj/project.pbxproj`). Android release keystores and Apple distribution `.p12` / `.mobileprovision` assets are stored exclusively in BVODAC's encrypted vault and CI secrets, never in Git. |
| **Secrets Management** | BVODAC Ltd Secrets Manager / GitHub Environments | Environment-scoped secrets (`staging` vs `production` approval gates). No live secrets in `.env.example`, source files, or client bundles. |

---

## 2. Staging vs. Production Environment Isolation

Environment parity and strict separation are enforced programmatically at startup by `packages/config/src/env.ts` (`envSchema.superRefine`) and reflected in `.env.example`:

| Control | Local (`development` / `test`) | Staging (`NODE_ENV=staging`) | Production (`NODE_ENV=production`) |
|---|---|---|---|
| **`APP_ENV` coupling** | Must be `local` | Must **not** be `local` (`staging`) | Must **not** be `local` (`production`) |
| **Database (`DB_MODE`)** | `pglite` (default `.pglite-data`) or `postgres` | **Required:** `DB_MODE=postgres` with `DATABASE_URL=postgres...` (`xjobs_staging`) | **Required:** `DB_MODE=postgres` with `DATABASE_URL=postgres...` (`xjobs_prod`) |
| **Cryptographic Secrets** | Optional (dev fallbacks in non-deployed mode) | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `MFA_ENCRYPTION_KEY` each `>= 32` chars and non-placeholder (`dev-only`, `replace`, `change_me`, `change-me`, `example` rejected) | Separate 32+ byte random hex keys distinct from staging; same strict validator |
| **Payment Provider** | `sandbox` (default) | `paystack` (`sk_test_*`) or `flutterwave` test keys or `sandbox` | **Blocked:** `PAYMENT_PROVIDER=sandbox` throws startup error; requires `paystack` or `flutterwave` live keys + webhook secrets |
| **Email Provider** | `sandbox` (`email_outbox` DB sink) | `smtp` (`smtp.staging-relay.internal`) or `sandbox` | `smtp` (`requireAuth: true`, requires `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`) |
| **Upload Storage** | `local` (`./storage/uploads`) | `STORAGE_MODE=s3` (`xjobs-staging-uploads`) + persistent `UPLOAD_DIR` volume | `STORAGE_MODE=s3` (`xjobs-prod-uploads`) + persistent `UPLOAD_DIR` volume |
| **Seeding Guard** | `seedOnStart: true` (`pnpm db:seed` allowed) | `seedOnStart: true` for staging fixture setup | `seedOnStart: false`; `seedDatabase()` throws in `NODE_ENV=production` unless explicit `allowInProduction: true` |
| **Security Headers** | Helmet + CORS (no HSTS) | Helmet + HSTS (`maxAge: 31536000, includeSubDomains: true`) | Helmet + HSTS (`maxAge: 31536000, includeSubDomains: true`) |

---

## 3. Seven-Role RBAC & Least-Privilege Separation Matrix

Source of truth: `packages/contracts/src/rbac.ts` (`ROLES`, `PERMISSIONS`, `ROLE_PERMISSIONS`), enforced on the backend by `apps/api/src/plugins/auth.ts` (`createRequirePrivilegedMfaHook`) and `apps/api/src/routes/admin.ts`, and on the frontend by `apps/admin/src/lib/rbac.ts` and `apps/admin/src/App.tsx`.

### 3.1 Role Overview & TOTP MFA Mandate

| Role | Category | TOTP MFA Required (`PRIVILEGED_MFA_ROLES`) | Admin Console Access | Primary Operational Scope |
|---|---|---|---|---|
| `CANDIDATE` | Public / Portal | No (optional) | **Denied** (`403`) | Search/apply for jobs, candidate profile, CV upload, saved jobs, alerts, career service orders, opt-in talent network, community posts, NDPA self-service |
| `EMPLOYER` | Public / Portal | No (optional) | **Denied** (`403`) | Company profile, KYB verification, post/manage jobs, shortlist applicants, bulk recruitment requests, employer billing & career orders |
| `MODERATOR` | Privileged Admin | **Mandatory** | Yes | Employer KYB approval, job moderation, community moderation, public site content, user status suspension (`ACTIVE`/`SUSPENDED`) |
| `SUPPORT` | Privileged Admin | **Mandatory** | Yes | Career service order fulfillment & CV download, support/Academy/HR/Partnerships/Bulk enquiries, user status suspension (`ACTIVE`/`SUSPENDED`) |
| `FINANCE_ADMIN` | Privileged Admin | **Mandatory** | Yes | View payments & refund logs, issue audited payment refunds, reconcile transactions, read-only view of career orders |
| `DEVELOPER_OPS` | Privileged Admin | **Mandatory** | Yes | System health, OpenAPI diagnostics (`system:ops_read`, `system:ops_config`), read-only user list |
| `SUPER_ADMIN` | Privileged Admin (Owner) | **Mandatory** | Yes (Full) | All 26 permissions including owner analytics (`analytics:owner_read`) and role assignment (`admin:users_role`) |

### 3.2 Complete 26-Permission Matrix (`packages/contracts/src/rbac.ts`)

| Permission | `CANDIDATE` | `EMPLOYER` | `MODERATOR` | `SUPPORT` | `FINANCE_ADMIN` | `DEVELOPER_OPS` | `SUPER_ADMIN` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `jobs:read` | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `jobs:apply` | Yes | — | — | — | — | — | Yes |
| `candidate:manage_own` | Yes | — | — | — | — | — | Yes |
| `career_orders:manage_own` | Yes | Yes | — | — | — | — | Yes |
| `talent_network:manage_own` | Yes | — | — | — | — | — | Yes |
| `community:post` | Yes | Yes | Yes | Yes | — | — | Yes |
| `employer:manage_own` | — | Yes | — | — | — | — | Yes |
| `employer:post_jobs` | — | Yes | — | — | — | — | Yes |
| `admin:console_access` | — | — | Yes | Yes | Yes | Yes | Yes |
| `admin:employers_verify` | — | — | Yes | — | — | — | Yes |
| `admin:jobs_moderate` | — | — | Yes | — | — | — | Yes |
| `admin:community_moderate` | — | — | Yes | — | — | — | Yes |
| `admin:content_write` | — | — | Yes | — | — | — | Yes |
| `admin:career_orders_read` | — | — | — | Yes | Yes | — | Yes |
| `admin:career_orders_write` | — | — | — | Yes | — | — | Yes |
| `admin:enquiries_read` | — | — | — | Yes | — | — | Yes |
| `admin:enquiries_write` | — | — | — | Yes | — | — | Yes |
| `admin:users_read` | — | — | Yes | Yes | — | Yes | Yes |
| `admin:users_status` | — | — | Yes | Yes | — | — | Yes |
| `admin:users_role` | — | — | — | — | — | — | **Yes** |
| `finance:payments_read` | — | — | — | — | **Yes** | — | **Yes** |
| `finance:refund_create` | — | — | — | — | **Yes** | — | **Yes** |
| `finance:reconcile` | — | — | — | — | **Yes** | — | **Yes** |
| `system:ops_read` | — | — | — | — | — | **Yes** | **Yes** |
| `system:ops_config` | — | — | — | — | — | **Yes** | **Yes** |
| `analytics:owner_read` | — | — | — | — | — | — | **Yes** |

### 3.3 Mutual Exclusion: `FINANCE_ADMIN` vs. `DEVELOPER_OPS` & Owner Controls

To prevent single-actor financial fraud or privilege escalation:
1. **`FINANCE_ADMIN` cannot alter system configuration, users, or content**: `FINANCE_ADMIN` has `finance:payments_read`, `finance:refund_create`, `finance:reconcile`, and read-only `admin:career_orders_read`, but is explicitly denied `system:ops_read`, `system:ops_config`, `admin:users_*`, `admin:content_write`, `admin:employers_verify`, `admin:jobs_moderate`, and `analytics:owner_read`.
2. **`DEVELOPER_OPS` cannot read or mutate financial records**: `DEVELOPER_OPS` receives HTTP `403 FORBIDDEN` on `/api/v1/admin/payments`, `/api/v1/admin/refunds`, `/api/v1/admin/analytics`, and `GET /api/v1/payments/verify/:reference` (unless owner of the tx). Furthermore, `DEVELOPER_OPS` only has read-only `admin:users_read` (cannot suspend accounts or promote roles).
3. **`SUPER_ADMIN` Owner Governance**: Only `SUPER_ADMIN` holds `analytics:owner_read` (`GET /api/v1/admin/analytics`) and `admin:users_role` (`PATCH /api/v1/admin/users/:id` role changes). Changing any user's role or suspending an account immediately increments `users.session_version` (`apps/api/src/routes/admin.ts:466-475`), invalidating active JWTs, and writes an entry to `audit_logs`. In `apps/admin/src/pages/UsersPage.tsx`, self-role modification is disabled in the UI (`isSelf`).

---

## 4. Key Rotation & Contractor Offboarding SOP

### 4.1 Scheduled & Emergency Key Rotation

| Secret / Credential | Rotation Cadence | Rotation Impact & Procedure |
|---|---|---|
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Every 90 days (or immediately on breach/offboarding) | Rotating invalidates all active user and admin JWTs; users re-authenticate cleanly. |
| `MFA_ENCRYPTION_KEY` | Every 180 days (or immediately on suspected compromise) | **Critical:** `mfa_secrets.totp_secret_encrypted` uses `AES-256-GCM` keyed by `SHA-256(MFA_ENCRYPTION_KEY)`. Re-encrypt existing `mfa_secrets` rows in a maintenance transaction before retiring the old key, or require privileged admins to re-enroll MFA. |
| `PAYSTACK_*` / `FLUTTERWAVE_*` | On compromise or annual audit | Generate new keys in BVODAC merchant dashboard, update Secrets Manager, reload API, verify webhooks (`POST /api/v1/payments/webhooks/:provider`), then revoke old keys. |
| `SMTP_PASS` / `S3_*` / `DATABASE_URL` | Every 90–180 days | Rotate in provider/DB first using dual-credential window where supported, update Secrets Manager, restart API, revoke old credential. |
| `BACKUP_ENCRYPTION_KEY` | Every 180 days | Keep previous archival keys securely in BVODAC offline vault for historical `.xjbak` retention lifetime. |
| Android Keystore & Apple `.p12` | Annually / per cert expiry | Stored solely in BVODAC vault & GitHub protected environment secrets. |

### 4.2 Contractor & Staff Offboarding Checklist (Complete Within 1 Hour of Exit)

1. **Identity & Source Control**: Remove contractor from BVODAC GitHub Org, revoke deploy keys, PATs, SSH keys, and CI environment access.
2. **Admin Account Termination**: Via `SUPER_ADMIN` in Admin Console (`/users` or `PATCH /api/v1/admin/users/:id`), set `status: "SUSPENDED"` (atomically increments `sessionVersion` and revokes active admin sessions).
3. **Infrastructure & Merchant Access**: Revoke VPN, cloud IAM, PostgreSQL roles, Cloudflare/DNS, Paystack/Flutterwave dashboard logins, and Google Play / Apple Developer team membership.
4. **Secret Rotation**: If the departing individual ever had access to production or staging `.env` secrets, rotate `DATABASE_URL` passwords, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `PAYSTACK_WEBHOOK_SECRET`, `FLUTTERWAVE_WEBHOOK_HASH`, `SMTP_PASS`, `S3_SECRET_ACCESS_KEY`, and `BACKUP_ENCRYPTION_KEY`.
5. **Audit Verification**: Inspect `audit_logs` around the offboarding window to confirm zero unauthorized actions.
