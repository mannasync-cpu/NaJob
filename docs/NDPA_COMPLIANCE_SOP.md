# Xjobs NDPA 2023 Compliance Standard Operating Procedure (SOP)

**Data Controller:** BVODAC Ltd  
**Platform:** Xjobs (*An initiative of BVODAC Ltd*)  
**Privacy Contact:** `privacy@xjobs.bvodac.com` (`BRAND_CONFIG.privacyEmail`)  
**Governing Law:** Nigeria Data Protection Act (NDPA) 2023  
**Current Privacy Notice Version:** `1.0.0` (`NDPA_PRIVACY_VERSION`)

---

## 1. Versioned Privacy Notice (`GET /api/v1/ndpa/privacy-notice`)

Xjobs publishes a machine- and human-readable privacy notice dynamically from `apps/api/src/routes/auth-ndpa.ts:621-658` (`PrivacyNoticeDto`):
- **Controller:** `BVODAC Ltd` (`privacy@xjobs.bvodac.com`)
- **Version & Effective Date:** `env.NDPA_PRIVACY_VERSION` (`1.0.0`), effective `2026-01-01`
- **Lawful Bases:** Consent (`user_consents`), Contract Performance (recruitment applications, career service fulfillment, employer subscriptions), and Legal/Tax Obligation (statutory invoice & refund ledger retention)
- **Data Subject Rights Disclosed:** Right to information/access, rectification, consent withdrawal, restriction/objection, data portability, and permanent erasure (`POST /api/v1/account/delete`).

> **Policy Change SOP:** When updating privacy terms, increment `NDPA_PRIVACY_VERSION` (e.g., `1.1.0`), update `effectiveDate` and `summary` in `apps/api/src/routes/auth-ndpa.ts`, and record the updated consent version on next user sign-in or consent update.

---

## 2. Unbundled Explicit Opt-In Consent & Withdrawal

### 2.1 Registration Consent (`POST /api/v1/auth/register`)
- `consents.privacyNotice` **must** be explicitly `true` (`z.literal(true)` in `RegisterRequestSchema`).
- Optional processing purposes are strictly **unbundled** and default to `false`:
  - `TALENT_NETWORK`: Public/employer-discoverable Talent Network directory (`talent_profiles`)
  - `JOB_ALERTS`: Automated job alert notifications (`job_alerts`)
  - `MARKETING`: Promotional updates (`MARKETING`)
- Every consent state change records `version`, `granted`, `granted_at`, `withdrawn_at`, `ip_address`, and `user_agent` in `user_consents` (`UNIQUE (user_id, consent_type)`).

### 2.2 Managing & Withdrawing Consent (`GET` / `PUT /api/v1/ndpa/consents`)
- Authenticated users can inspect all consent rows via `GET /api/v1/ndpa/consents` and toggle optional consents (`talentNetwork`, `jobAlerts`, `marketing`) via `PUT /api/v1/ndpa/consents`.
- Attempting `{ "privacyNotice": false }` via `PUT /api/v1/ndpa/consents` is rejected with `400 PRIVACY_NOTICE_REQUIRED` (users wishing to withdraw core privacy notice consent are directed to self-service account deletion).
- **Automated Withdrawal Side Effect (`auth-ndpa.ts:727-732` & `community.ts:113-185`):**
  - Setting `talentNetwork: false` **automatically updates** `talent_profiles.is_visible = false` in PostgreSQL and stamps `withdrawn_at = now()`.
  - `PUT /api/v1/talent-network/profile` with `isVisible: true` fails closed with `403 CONSENT_REQUIRED` unless `TALENT_NETWORK` consent is actively granted.

---

## 3. Data Retention Schedule & Inactive-Account Purge SOP

| Data Category | Retention Basis & Period | Technical Mechanism |
|---|---|---|
| Active Candidate / Employer Account & Profile | Active account lifetime + inactivity window (`retention_expires_at`) | `users.retention_expires_at` (`timestamptz`) |
| Uploaded CVs (`cv_files` + `UPLOAD_DIR`) | Active account lifetime or until replaced/erased | Deleted on `/account/delete` (`CASCADE` + `deleteCvFileQuietly`) |
| Job Applications & Saved Jobs | Active account lifetime | Cascaded on user deletion (`ON DELETE CASCADE`) |
| Consents (`user_consents`) & MFA Secrets (`mfa_secrets`) | Active account lifetime | Cascaded on user deletion (`ON DELETE CASCADE`) |
| Financial Invoices (`invoices`), Transactions (`payment_transactions`), Refunds (`refund_logs`) | **Statutory Tax / Audit Retention (6 years)** | **Retained with PII anonymized** (`is_anonymized = true`, `customer_name = "Anonymized User"`, `customer_email = "erased-<uuid>@anonymized.invalid"`, `user_id = NULL`) |
| Erasure Proof (`ndpa_deletion_logs`) | Statutory compliance proof | Stores one-way `sha256Hex(user.id)` (`anonymized_user_hash`), `role_at_deletion`, entity count summary, and `anonymized_invoices_count` (zero raw PII) |

### Operational Retention Purge Procedure
While `users.retention_expires_at` is provisioned in `packages/db/src/schema/auth.ts:26`, scheduled batch purging is executed operationally by BVODAC Ops (`SUPER_ADMIN` authorization):
1. Query expired accounts where `retention_expires_at IS NOT NULL AND retention_expires_at < now()`.
2. Send 30-day advance inactivity notice before permanent erasure.
3. Execute the same atomic erasure & statutory-anonymization logic used by `POST /api/v1/account/delete` (`auth-ndpa.ts:756-931`), recording each purge in `ndpa_deletion_logs`.

---

## 4. Self-Service Account Deletion & PII Erasure Workflow (`POST /api/v1/account/delete`)

Implemented atomically in `apps/api/src/routes/auth-ndpa.ts:756-931` across **11 verified steps**:

1. **Confirmation Validation:** Require `{ password, confirmErasure: true, reason? }` (`400` if `confirmErasure !== true`).
2. **Password Re-Verification:** Fetch `users` row (`401` if absent) and verify `scrypt` password (`401 INVALID_PASSWORD`).
3. **Erasure Receipt & Synthetic Email Generation:** Generate `deletionReceiptId = randomUUID()` and `anonymizedEmail = erased-${deletionReceiptId}@anonymized.invalid`.
4. **Collect Physical CV Keys (Inside DB Transaction):** Query `cv_files` (`id`, `storage_key`) for the user before cascading deletion.
5. **Anonymize Statutory Invoices:** Update `invoices` where `user_id = user.id` setting `customer_name = "Anonymized User"`, `customer_email = anonymizedEmail`, `is_anonymized = true`, `anonymized_at = now()` (preserving tax amounts and `INV-YYYY-XXXX` sequence integrity).
6. **Scrub Enquiries & Bookings:** Redact `enquiries_bookings` (`full_name = "Anonymized User"`, `email = anonymizedEmail`, `phone = null`) matching `user_id = user.id` OR (`user_id IS NULL` AND case-insensitive `email`).
7. **Anonymize Community Authorship Snapshots:** Update `community_posts.author_name_snapshot` and `community_comments.author_name_snapshot` to `"Former Member"` where `author_id = user.id`.
8. **Redact Historical Email Outbox:** Update `email_outbox` (`recipient_email = "deleted@redacted.invalid"`, `body_text = "[REDACTED]"`, `body_html = "<p>[REDACTED]</p>"`) matching `user_id = user.id` OR case-insensitive `recipient_email`.
9. **Scrub Employer Contact PII:** Set `employers.contact_person_name = null` and `employers.contact_phone = null` where `owner_user_id = user.id`.
10. **Record Audit Receipt & Delete User:** Count erased entities (`cvFiles`, `jobAlerts`, `savedJobs`, `applications`, `userConsents`), insert non-PII `ndpa_deletion_logs` (`anonymized_user_hash = sha256Hex(user.id)`), and execute `DELETE FROM users` (cascading `mfa_secrets`, `user_consents`, `candidate_profiles`, `cv_files`, `job_alerts`, `saved_jobs`, `applications`, `talent_profiles`; setting `NULL` on `employers`, `career_orders`, `community_*`, `enquiries_bookings`, `invoices`, `payment_transactions`, `refund_logs`, `audit_logs`, `email_outbox`).
11. **Post-Commit Cleanup & Final Receipt Redaction:** Commit transaction -> revoke active JWT `jti` -> unlink CV files from `UPLOAD_DIR` (`deleteCvFileQuietly`) -> send `account_deletion` confirmation email to user's address -> **immediately redact the newly created `account_deletion` row in `email_outbox`** so zero PII remains in the database, returning `200 { deleted: true, deletionReceiptId, erasedAt, anonymizedInvoicesCount }`.
