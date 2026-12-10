# Xjobs Database Schema & Migration Guide

**Database Engine:** PostgreSQL 16+ (`node-postgres` in staging/production; `@electric-sql/pglite` for zero-Docker local & CI testing)  
**ORM & Migrations:** Drizzle ORM `^0.45.4` + Drizzle Kit `^0.31.11` (`packages/db/`)  
**Baseline Migration:** `packages/db/drizzle/0000_public_gladiator.sql` (26 tables, 15 unique column constraints, 5 composite unique indexes, 28 non-unique btree indexes, 27 foreign keys)

---

## 1. Architecture & Dual-Mode Client (`packages/db/src/client.ts`)

`createDb(options)` exposes a unified Drizzle database handle (`{ db, mode, migrate, close }`) across both runtimes:

- **`mode: "pglite"`**: Uses `@electric-sql/pglite` (`new PGlite(dataDir)` on disk or in-memory `new PGlite()` when `dataDir` is omitted). Used for local development (`DB_MODE=pglite`, `PGLITE_DATA_DIR=.pglite-data`), `apps/api` tests, and `infra/backup-restore` recovery drills.
- **`mode: "postgres"`**: Uses `pg.Pool({ connectionString })` and `drizzle-orm/node-postgres`. Mandatory when `NODE_ENV` is `staging` or `production`.
- **Migrations**: `handle.migrate()` resolves `packages/db/drizzle/` automatically via `resolveMigrationsFolder()` and applies pending SQL migrations (`migratePglite` / `migratePg`).

### Schema Design Conventions
- **Application-Layer Enums**: No PostgreSQL `CREATE TYPE ... AS ENUM` or SQL `CHECK` constraints are used in `0000_public_gladiator.sql`. Status, role, currency, and category domains are stored as `varchar` and validated strictly at the boundary using Zod schemas in `@xjobs/contracts` and `@xjobs/config`.
- **Timestamps & Money**: All timestamps use `timestamp with time zone` (`timestamptz`) defaulting to `now()`. All monetary values (`price_minor`, `amount_minor`, `expected_salary_minor`, `subtotal_minor`, `tax_minor`, `total_minor`) are stored as integer minor units (e.g., kobo for NGN, cents for USD, pence for GBP).
- **Advisory-Lock Invoice Sequencing**: Sequential fiscal-year invoice numbers (`INV-YYYY-XXXX`) are generated inside a database transaction using `pg_advisory_xact_lock` in `@xjobs/payments` (`packages/payments/`), preventing duplicate sequence numbers under concurrent checkouts/webhooks.

---

## 2. Migration & Seeding Workflow

| Command | Script / Implementation | Behavior & Safety Guards |
|---|---|---|
| `pnpm db:generate` | `drizzle-kit generate` (`packages/db/drizzle.config.ts`) | Compares `packages/db/src/schema/index.ts` against `packages/db/drizzle/meta/_journal.json` and emits the next SQL migration file. |
| `pnpm db:migrate` | `packages/db/src/cli-migrate.ts` | Parses env via `parseEnv(process.env)`, initializes `createDb({ mode: env.DB_MODE, connectionString: env.DATABASE_URL, dataDir: env.PGLITE_DATA_DIR })`, runs `handle.migrate()`, and closes pool cleanly. |
| `pnpm db:seed` | `packages/db/src/cli-seed.ts` -> `seedDatabase(db, options)` | **Production Guard:** Throws an error if `NODE_ENV === "production"` unless `options.allowInProduction === true`. |

### What `seedDatabase()` Populates (`packages/db/src/seed.ts`)
`seedDatabase()` is fully idempotent (checks existence or uses `.onConflictDoNothing()`):
- **11 Users** (default dev password `"BvodacSeed!2026"` hashed with `scryptSync`): 5 `@bvodac.internal` privileged roles (`SUPER_ADMIN`, `MODERATOR`, `SUPPORT`, `FINANCE_ADMIN`, `DEVELOPER_OPS`), 2 candidates (`Adaeze Nwachukwu`, `Musa Abdullahi`), and 4 employers.
- **11 `user_consents`** (`PRIVACY_NOTICE` v`1.0.0`, `granted: true`).
- **1 `candidate_profiles`** (`Adaeze Nwachukwu`).
- **4 `employers`**: 3 `VERIFIED` (`Victoria Island FinTech Ltd`, `Ikeja Cloud & Logistics Ltd`, `Port Harcourt Energy & Engineering Plc`), 1 `PENDING` (`Abuja AgriFoods Cooperative Ltd`).
- **8 `jobs`** (all `APPROVED`, spanning `NGN` and `USD`, including `NYSC` and `INTERNATIONAL` roles).
- **6 `career_services`** (`CV_WRITING`, `ATS_CV`, `COVER_LETTER`, `LINKEDIN`, `INTERVIEW_COACHING`, `CAREER_COUNSELLING`).
- **4 `academy_programs`**, **4 `hr_packages`**, **4 `partnership_tiers`**.
- **2 `talent_profiles`** (`isVisible: true`) and **2 `community_posts`** (`PUBLISHED`).

---

## 3. Complete 26-Table Schema Reference

### Module 1: `packages/db/src/schema/auth.ts` (4 Tables)

#### 1. `users`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `email varchar(255) NOT NULL UNIQUE`, `password_hash text NOT NULL`, `full_name varchar(160) NOT NULL`, `phone varchar(32)`, `role varchar(32) NOT NULL DEFAULT 'CANDIDATE'`, `status varchar(24) NOT NULL DEFAULT 'ACTIVE'`, `mfa_enabled boolean NOT NULL DEFAULT false`, `session_version integer NOT NULL DEFAULT 1`, `retention_expires_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `users_email_unique (email)`
- **Indexes:** `idx_users_role (role)`, `idx_users_status (status)`

#### 2. `mfa_secrets`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid NOT NULL UNIQUE` -> `users.id` (`ON DELETE CASCADE`), `totp_secret_encrypted text NOT NULL`, `backup_codes_hashes jsonb NOT NULL DEFAULT '[]'`, `verified_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `mfa_secrets_user_id_unique (user_id)`

#### 3. `user_consents`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid NOT NULL` -> `users.id` (`ON DELETE CASCADE`), `consent_type varchar(64) NOT NULL`, `version varchar(32) NOT NULL`, `granted boolean NOT NULL`, `granted_at timestamptz NOT NULL DEFAULT now()`, `withdrawn_at timestamptz`, `ip_address varchar(64)`, `user_agent varchar(255)`
- **Unique Indexes:** `uq_user_consent_type (user_id, consent_type)`

#### 4. `ndpa_deletion_logs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `anonymized_user_hash varchar(64) NOT NULL`, `role_at_deletion varchar(32) NOT NULL`, `reason text`, `erased_entities_summary jsonb NOT NULL`, `anonymized_invoices_count integer NOT NULL DEFAULT 0`, `deleted_at timestamptz NOT NULL DEFAULT now()`

---

### Module 2: `packages/db/src/schema/candidate.ts` (3 Tables)

#### 5. `candidate_profiles`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid NOT NULL UNIQUE` -> `users.id` (`ON DELETE CASCADE`), `headline varchar(180)`, `summary text`, `location varchar(80)`, `skills jsonb NOT NULL DEFAULT '[]'`, `years_experience integer DEFAULT 0`, `current_role varchar(140)`, `preferred_industries jsonb NOT NULL DEFAULT '[]'`, `expected_salary_min integer`, `expected_salary_currency varchar(3) NOT NULL DEFAULT 'NGN'`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `candidate_profiles_user_id_unique (user_id)`

#### 6. `cv_files`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid NOT NULL` -> `users.id` (`ON DELETE CASCADE`), `original_filename varchar(255) NOT NULL`, `storage_key varchar(255) NOT NULL UNIQUE`, `mime_type varchar(120) NOT NULL`, `size_bytes integer NOT NULL`, `sha256 varchar(64) NOT NULL`, `is_primary boolean NOT NULL DEFAULT false`, `uploaded_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `cv_files_storage_key_unique (storage_key)`
- **Indexes:** `idx_cv_files_user (user_id)`

#### 7. `job_alerts`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `candidate_id uuid NOT NULL` -> `users.id` (`ON DELETE CASCADE`), `name varchar(120) NOT NULL`, `keywords varchar(200)`, `industry varchar(100)`, `location varchar(80)`, `work_mode varchar(24)`, `employment_type varchar(24)`, `min_salary_ngn integer`, `frequency varchar(16) NOT NULL DEFAULT 'DAILY'`, `is_active boolean NOT NULL DEFAULT true`, `last_triggered_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_job_alerts_candidate (candidate_id)`

---

### Module 3: `packages/db/src/schema/recruitment.ts` (4 Tables)

#### 8. `employers`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `owner_user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `company_name varchar(180) NOT NULL`, `slug varchar(200) NOT NULL UNIQUE`, `industry varchar(100) NOT NULL`, `company_size varchar(32) NOT NULL DEFAULT 'SME_11_50'`, `website varchar(255)`, `location varchar(80) NOT NULL`, `description text`, `cac_number varchar(40)`, `tin_number varchar(40)`, `registration_doc_ref varchar(255)`, `contact_person_name varchar(140)`, `contact_phone varchar(32)`, `verification_status varchar(24) NOT NULL DEFAULT 'UNSUBMITTED'`, `verification_notes text`, `verified_at timestamptz`, `subscription_tier varchar(32) NOT NULL DEFAULT 'SME_FREE'`, `subscription_status varchar(24) NOT NULL DEFAULT 'ACTIVE'`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `employers_slug_unique (slug)`
- **Indexes:** `idx_employers_verification (verification_status)`, `idx_employers_owner (owner_user_id)`

#### 9. `jobs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `employer_id uuid NOT NULL` -> `employers.id` (`ON DELETE CASCADE`), `title varchar(180) NOT NULL`, `slug varchar(220) NOT NULL UNIQUE`, `description text NOT NULL`, `requirements text NOT NULL`, `industry varchar(100) NOT NULL`, `location varchar(80) NOT NULL`, `salary_min integer`, `salary_max integer`, `salary_currency varchar(3) NOT NULL DEFAULT 'NGN'`, `salary_period varchar(16) NOT NULL DEFAULT 'MONTHLY'`, `experience_level varchar(24) NOT NULL`, `employment_type varchar(24) NOT NULL`, `work_mode varchar(24) NOT NULL`, `status varchar(24) NOT NULL DEFAULT 'PENDING_APPROVAL'`, `moderation_reason text`, `application_deadline timestamptz`, `published_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `jobs_slug_unique (slug)`
- **Indexes (8):** `idx_jobs_status_published (status, published_at)`, `idx_jobs_industry (industry)`, `idx_jobs_location (location)`, `idx_jobs_work_mode (work_mode)`, `idx_jobs_employment_type (employment_type)`, `idx_jobs_experience_level (experience_level)`, `idx_jobs_salary (salary_currency, salary_min, salary_max)`, `idx_jobs_employer (employer_id)`

#### 10. `saved_jobs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `candidate_id uuid NOT NULL` -> `users.id` (`ON DELETE CASCADE`), `job_id uuid NOT NULL` -> `jobs.id` (`ON DELETE CASCADE`), `created_at timestamptz NOT NULL DEFAULT now()`
- **Unique Indexes:** `uq_saved_jobs_candidate_job (candidate_id, job_id)`

#### 11. `applications`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `job_id uuid NOT NULL` -> `jobs.id` (`ON DELETE CASCADE`), `candidate_id uuid NOT NULL` -> `users.id` (`ON DELETE CASCADE`), `cv_file_id uuid` -> `cv_files.id` (`ON DELETE SET NULL`), `cover_note text`, `expected_salary_minor integer`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `status varchar(24) NOT NULL DEFAULT 'SUBMITTED'`, `employer_notes text`, `applied_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Indexes:** `uq_applications_candidate_job (candidate_id, job_id)`
- **Indexes:** `idx_applications_job_status (job_id, status)`

---

### Module 4: `packages/db/src/schema/careers.ts` (2 Tables)

#### 12. `career_services`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `slug varchar(100) NOT NULL UNIQUE`, `title varchar(160) NOT NULL`, `category varchar(64) NOT NULL`, `description text NOT NULL`, `deliverables jsonb NOT NULL DEFAULT '[]'`, `price_minor integer NOT NULL`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `turnaround_days integer NOT NULL`, `is_active boolean NOT NULL DEFAULT true`, `sort_order integer NOT NULL DEFAULT 0`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `career_services_slug_unique (slug)`

#### 13. `career_orders`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `order_number varchar(32) NOT NULL UNIQUE`, `user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `service_id uuid NOT NULL` -> `career_services.id` (`ON DELETE RESTRICT`), `cv_file_id uuid` -> `cv_files.id` (`ON DELETE SET NULL`), `amount_minor integer NOT NULL`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `payment_status varchar(24) NOT NULL DEFAULT 'UNPAID'`, `delivery_status varchar(24) NOT NULL DEFAULT 'PENDING'`, `target_role varchar(160)`, `notes text`, `delivery_notes text`, `deliverable_url varchar(500)`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `career_orders_order_number_unique (order_number)`
- **Indexes:** `idx_career_orders_user (user_id)`, `idx_career_orders_status (payment_status, delivery_status)`

---

### Module 5: `packages/db/src/schema/community.ts` (3 Tables)

#### 14. `talent_profiles`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid NOT NULL UNIQUE` -> `users.id` (`ON DELETE CASCADE`), `display_name varchar(140) NOT NULL`, `headline varchar(180) NOT NULL`, `bio text`, `industry varchar(100) NOT NULL`, `location varchar(80) NOT NULL`, `experience_level varchar(24) NOT NULL`, `skills jsonb NOT NULL DEFAULT '[]'`, `availability varchar(24) NOT NULL DEFAULT 'OPEN'`, `portfolio_url varchar(255)`, `is_visible boolean NOT NULL DEFAULT false`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `talent_profiles_user_id_unique (user_id)`
- **Indexes:** `idx_talent_visible_industry_loc (is_visible, industry, location)`

#### 15. `community_posts`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `author_id uuid` -> `users.id` (`ON DELETE SET NULL`), `author_name_snapshot varchar(140) NOT NULL`, `title varchar(200) NOT NULL`, `body text NOT NULL`, `category varchar(40) NOT NULL`, `status varchar(24) NOT NULL DEFAULT 'PUBLISHED'`, `moderation_reason text`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_community_posts_status (status, created_at)`

#### 16. `community_comments`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `post_id uuid NOT NULL` -> `community_posts.id` (`ON DELETE CASCADE`), `author_id uuid` -> `users.id` (`ON DELETE SET NULL`), `author_name_snapshot varchar(140) NOT NULL`, `body text NOT NULL`, `status varchar(24) NOT NULL DEFAULT 'PUBLISHED'`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_community_comments_post (post_id, created_at)`

---

### Module 6: `packages/db/src/schema/future.ts` (4 Tables)

#### 17. `academy_programs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `slug varchar(120) NOT NULL UNIQUE`, `title varchar(180) NOT NULL`, `training_area varchar(100) NOT NULL`, `delivery_modes jsonb NOT NULL DEFAULT '[]'`, `duration_weeks integer NOT NULL`, `certificate_type varchar(80) NOT NULL`, `accreditation_note text NOT NULL`, `description text NOT NULL`, `price_minor integer`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `is_active boolean NOT NULL DEFAULT true`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `academy_programs_slug_unique (slug)`

#### 18. `hr_packages`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `slug varchar(120) NOT NULL UNIQUE`, `title varchar(180) NOT NULL`, `target_segment varchar(24) NOT NULL`, `scope_pillars jsonb NOT NULL DEFAULT '[]'`, `description text NOT NULL`, `starting_price_minor integer`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `is_active boolean NOT NULL DEFAULT true`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `hr_packages_slug_unique (slug)`

#### 19. `partnership_tiers`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `slug varchar(120) NOT NULL UNIQUE`, `title varchar(180) NOT NULL`, `partner_type varchar(64) NOT NULL`, `benefits jsonb NOT NULL DEFAULT '[]'`, `description text NOT NULL`, `is_active boolean NOT NULL DEFAULT true`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `partnership_tiers_slug_unique (slug)`

#### 20. `enquiries_bookings`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `domain varchar(32) NOT NULL`, `submission_type varchar(24) NOT NULL`, `reference_entity_id uuid`, `full_name varchar(160) NOT NULL`, `email varchar(255) NOT NULL`, `phone varchar(32)`, `organisation varchar(180)`, `subject varchar(200)`, `message text`, `preferred_date timestamptz`, `participant_count integer`, `delivery_mode varchar(40)`, `metadata jsonb`, `status varchar(24) NOT NULL DEFAULT 'NEW'`, `admin_notes text`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_enquiries_domain_status (domain, status)`

---

### Module 7: `packages/db/src/schema/billing.ts` (4 Tables)

#### 21. `payment_transactions`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `reference varchar(100) NOT NULL UNIQUE`, `provider varchar(24) NOT NULL`, `provider_reference varchar(140)`, `entity_type varchar(40) NOT NULL`, `entity_id uuid NOT NULL`, `amount_minor integer NOT NULL`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `status varchar(24) NOT NULL DEFAULT 'INITIALIZED'`, `authorization_url text`, `verified_at timestamptz`, `raw_response jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `payment_transactions_reference_unique (reference)`
- **Indexes:** `idx_pay_tx_user (user_id)`, `idx_pay_tx_entity (entity_type, entity_id)`, `idx_pay_tx_status (status)`

#### 22. `payment_webhook_events`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `provider varchar(24) NOT NULL`, `event_id varchar(191) NOT NULL`, `event_type varchar(80) NOT NULL`, `reference varchar(100)`, `signature_valid boolean NOT NULL`, `payload jsonb NOT NULL`, `processed_at timestamptz NOT NULL DEFAULT now()`
- **Unique Indexes:** `uq_webhook_provider_event (provider, event_id)`

#### 23. `invoices`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `transaction_id uuid NOT NULL UNIQUE` -> `payment_transactions.id` (`ON DELETE RESTRICT`), `user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `invoice_number varchar(32) NOT NULL UNIQUE`, `fiscal_year integer NOT NULL`, `sequence_number integer NOT NULL`, `customer_name varchar(180) NOT NULL`, `customer_email varchar(255) NOT NULL`, `line_items jsonb NOT NULL`, `subtotal_minor integer NOT NULL`, `tax_minor integer NOT NULL DEFAULT 0`, `total_minor integer NOT NULL`, `currency varchar(3) NOT NULL DEFAULT 'NGN'`, `status varchar(24) NOT NULL DEFAULT 'ISSUED'`, `is_anonymized boolean NOT NULL DEFAULT false`, `anonymized_at timestamptz`, `issued_at timestamptz NOT NULL DEFAULT now()`
- **Unique Constraints:** `invoices_transaction_id_unique (transaction_id)`, `invoices_invoice_number_unique (invoice_number)`
- **Unique Indexes:** `uq_invoices_year_seq (fiscal_year, sequence_number)`

#### 24. `refund_logs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `transaction_id uuid NOT NULL` -> `payment_transactions.id` (`ON DELETE RESTRICT`), `processed_by_user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `processed_by_role varchar(32) NOT NULL`, `amount_minor integer NOT NULL`, `currency varchar(3) NOT NULL`, `reason text NOT NULL`, `status varchar(24) NOT NULL DEFAULT 'RECORDED'`, `provider_refund_ref varchar(140)`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_refund_logs_tx (transaction_id)`

---

### Module 8: `packages/db/src/schema/ops.ts` (2 Tables)

#### 25. `email_outbox`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `recipient_email varchar(255) NOT NULL`, `template_key varchar(80) NOT NULL`, `subject varchar(255) NOT NULL`, `body_text text NOT NULL`, `body_html text NOT NULL`, `provider varchar(24) NOT NULL DEFAULT 'sandbox'`, `status varchar(24) NOT NULL DEFAULT 'SENT'`, `provider_message_id varchar(180)`, `error_message text`, `sent_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_email_outbox_recipient (recipient_email, created_at)`

#### 26. `audit_logs`
- **PK:** `id uuid DEFAULT gen_random_uuid()`
- **Columns:** `actor_user_id uuid` -> `users.id` (`ON DELETE SET NULL`), `actor_role varchar(32)`, `action varchar(100) NOT NULL`, `resource_type varchar(64) NOT NULL`, `resource_id varchar(100)`, `ip_address varchar(64)`, `details jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`
- **Indexes:** `idx_audit_logs_action (action, created_at)`, `idx_audit_logs_actor (actor_user_id)`

---

## 4. Application-Layer Enum Reference (`@xjobs/contracts` & `@xjobs/config`)

| Domain | Allowed Values |
|---|---|
| `Role` | `CANDIDATE`, `EMPLOYER`, `MODERATOR`, `SUPPORT`, `FINANCE_ADMIN`, `DEVELOPER_OPS`, `SUPER_ADMIN` |
| `UserStatus` | `ACTIVE`, `SUSPENDED` |
| `ConsentType` | `PRIVACY_NOTICE`, `TALENT_NETWORK`, `JOB_ALERTS`, `MARKETING` |
| `JobStatus` | `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CLOSED`, `ARCHIVED` |
| `ApplicationStatus` | `SUBMITTED`, `SHORTLISTED`, `INTERVIEW`, `OFFERED`, `REJECTED`, `WITHDRAWN` |
| `AlertFrequency` | `INSTANT`, `DAILY`, `WEEKLY` |
| `ExperienceLevel` | `ENTRY`, `MID`, `SENIOR`, `EXECUTIVE` |
| `EmploymentType` | `FULL_TIME`, `PART_TIME`, `CONTRACT`, `INTERNSHIP`, `NYSC`, `TEMPORARY` |
| `WorkMode` | `ONSITE`, `HYBRID`, `REMOTE`, `INTERNATIONAL` |
| `SalaryPeriod` | `MONTHLY`, `ANNUAL` |
| `Currency` | `NGN`, `USD`, `GBP` |
| `CompanySize` | `SME_1_10`, `SME_11_50`, `MID_51_250`, `ENTERPRISE_250_PLUS` |
| `EmployerVerificationStatus` | `UNSUBMITTED`, `PENDING`, `VERIFIED`, `REJECTED` |
| `CareerServiceCategory` | `CV_WRITING`, `ATS_CV`, `COVER_LETTER`, `LINKEDIN`, `INTERVIEW_COACHING`, `CAREER_COUNSELLING` |
| `CareerOrderPaymentStatus` | `UNPAID`, `PENDING`, `PAID`, `REFUNDED` |
| `CareerOrderDeliveryStatus` | `PENDING`, `IN_PROGRESS`, `DELIVERED`, `CANCELLED` |
| `TalentAvailability` | `IMMEDIATE`, `TWO_WEEKS`, `OPEN`, `NOT_LOOKING` |
| `CommunityPostCategory` | `CAREER_ADVICE`, `INDUSTRY_INSIGHT`, `HIRING_TREND`, `BVODAC_UPDATE` |
| `CommunityPostStatus` | `PUBLISHED`, `FLAGGED`, `HIDDEN` |
| `EnquiryDomain` | `CONTACT`, `ACADEMY`, `HR_SOLUTIONS`, `PARTNERSHIPS`, `BULK_RECRUITMENT` |
| `EnquirySubmissionType` | `ENQUIRY`, `BOOKING` |
| `EnquiryStatus` | `NEW`, `IN_REVIEW`, `SCHEDULED`, `COMPLETED`, `CLOSED` |
| `PaymentProvider` | `sandbox`, `paystack`, `flutterwave` |
| `PaymentEntityType` | `CAREER_ORDER`, `EMPLOYER_SUBSCRIPTION`, `BULK_RECRUITMENT` |
| `PaymentTransactionStatus` | `INITIALIZED`, `PAID`, `FAILED`, `REFUNDED`, `PARTIALLY_REFUNDED` |
| `InvoiceStatus` | `ISSUED`, `REFUNDED` |
| `RefundStatus` | `RECORDED`, `PROCESSED`, `FAILED` |
