# Xjobs REST API Reference

**Base Prefix:** `/api/v1` (plus `/health` and `/docs`)  
**Default Local Origin:** `http://localhost:4000` (`PORT=4000`, `0.0.0.0`, `bodyLimit: 2 MiB`, `trustProxy: TRUST_PROXY (default false)`)  
**Live Machine-Readable Spec:** `GET /api/v1/openapi.json` (OpenAPI `3.1.0`) & `GET /docs`  
**Total Live Endpoints:** **77** (3 system + 74 `/api/v1/*` routes matching `apps/api/src/routes/docs.ts`)

---

## 1. Cross-Cutting Standards

### 1.1 Uniform Error Envelope
All non-2xx responses use `ApiErrorSchema` (`apps/api/src/lib/errors.ts`):
```json
{
  "error": "ERROR_CODE",
  "message": "Human-readable explanation",
  "statusCode": 400,
  "details": {}
}
```
Mapped errors:
- `ZodError` -> `400 VALIDATION_ERROR` (with `details: [{ path, message, code }]` from `err.issues.map(...)`)
- PostgreSQL `23505` -> `409 CONFLICT`
- PostgreSQL `22P02` -> `400 INVALID_IDENTIFIER`
- `FST_REQ_FILE_TOO_LARGE` -> `413 FILE_TOO_LARGE`
- `FST_INVALID_MULTIPART_CONTENT_TYPE` / `FST_ERR_CTP_INVALID_MEDIA_TYPE` -> `415 UNSUPPORTED_MEDIA_TYPE`
- `FST_ERR_CTP_INVALID_JSON_BODY` / `FST_ERR_CTP_EMPTY_JSON_BODY` -> `400 BAD_REQUEST`
- Rate limit exceeded -> `429 RATE_LIMIT_EXCEEDED`

### 1.2 Authentication, JWT & RFC 6238 TOTP MFA Flow
- **Bearer Header:** `Authorization: Bearer <token>`
- **Token Structure (HS256):** `{ iat, exp, jti, sub, role, sv, mfaVerified, typ: "access" | "mfa_challenge" }`
  - `sv` is verified against `users.session_version` on every authenticated request; logout, account suspension, and role changes bump `session_version`.
  - `jti` is checked against `RevokedJtiStore` on every request.
- **Privileged Roles (`MODERATOR`, `SUPPORT`, `FINANCE_ADMIN`, `DEVELOPER_OPS`, `SUPER_ADMIN`):**
  1. `POST /api/v1/auth/login` returns `{ mfaRequired: true, mfaChallengeToken, mfaSetupRequired, user }` (`typ: "mfa_challenge"`, `600s` TTL). Challenge tokens are rejected on normal endpoints and accepted **only** on `/auth/logout`, `/auth/mfa/setup`, and `/auth/mfa/verify`.
  2. If `mfaSetupRequired: true` (first login), call `POST /api/v1/auth/mfa/setup` with the challenge Bearer token to receive `{ secret, otpauthUrl, backupCodes }` (8 single-use `XXXX-XXXX` codes).
  3. Call `POST /api/v1/auth/mfa/verify` with `{ code, mfaChallengeToken? }` (6-digit TOTP `±1` 30s window or backup code) -> revokes the challenge `jti` and returns full `{ verified: true, accessToken, user }` (`mfaVerified: true`).
  4. Every `/api/v1/admin/*` route enforces `createRequirePrivilegedMfaHook(ctx, permission)` (`403 MFA_REQUIRED` if `mfaVerified !== true`, `403 FORBIDDEN` if lacking permission).

### 1.3 Rate Limiting (`apps/api/src/plugins/security.ts`)
- **Global:** `RATE_LIMIT_MAX` (`120` in staging/prod; `max(RATE_LIMIT_MAX * 8, 1000)` in local/test) per `RATE_LIMIT_WINDOW_MS` (`60000` ms).
- **Auth Sensitive Endpoints:** `10` requests per `RATE_LIMIT_WINDOW_MS` on `POST /api/v1/auth/login` (keyed by `${ip}:login:${email}`) and `POST /api/v1/auth/mfa/verify` (keyed by `${ip}:mfa-verify:${userId}`).

### 1.4 CV Upload Validation (`apps/api/src/lib/uploads.ts`)
- Multipart single file (`files: 1`, `fields: 10`), max **`5,242,880` bytes (5 MiB)**.
- Allowed extensions & MIME types: `.pdf` (`application/pdf`) and `.docx` (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`).
- Magic-byte inspection: `.pdf` must start with `%PDF-`; `.docx` must start with `PK\x03\x04` and contain `[Content_Types].xml` and `word/` entries.

---

## 2. System & Documentation Routes (3)

| Method | Path | Auth | Summary & Response |
|---|---|---|---|
| `GET` | `/health` | Public | Probes DB (`SELECT 1`); `200 { status: "ok", productName, dbOk: true, timestamp }` |
| `GET` | `/api/v1/openapi.json` | Public | Returns full OpenAPI `3.1.0` JSON specification covering all 77 routes |
| `GET` | `/docs` | Public | Returns BVODAC-styled interactive HTML API documentation page |

---

## 3. Auth & NDPA 2023 Routes (10)

Source: `apps/api/src/routes/auth-ndpa.ts`, `packages/contracts/src/auth-ndpa.ts`

| Method | Path | Auth / Rate Limit | Request & Response Details |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | Body: `{ email, password (8..128), fullName (2..160), phone?, role: "CANDIDATE"\|"EMPLOYER", companyName? (req if EMPLOYER), consents: { privacyNotice: true, talentNetwork?: bool, jobAlerts?: bool } }`. `201 { user, accessToken }`; `409 EMAIL_EXISTS`. |
| `POST` | `/api/v1/auth/login` | Public (10/min per IP+email) | Body: `{ email, password }`. `200` discriminated union (`mfaRequired: false -> { accessToken, user }`; `mfaRequired: true -> { mfaChallengeToken, mfaSetupRequired, user }`). `401 INVALID_CREDENTIALS`, `403 ACCOUNT_SUSPENDED`. |
| `POST` | `/api/v1/auth/logout` | Auth (`access` or `mfa_challenge`) | Revokes token `jti`, increments `users.session_version`, logs `AUTH_LOGOUT`. `200 { loggedOut: true }`. |
| `POST` | `/api/v1/auth/mfa/setup` | Auth (`access` or `mfa_challenge`) | Generates 20-byte Base32 secret (AES-256-GCM encrypted) + 8 `scrypt`-hashed backup codes. `200 { secret, otpauthUrl, backupCodes }`; `409 MFA_ALREADY_ENABLED` if already verified. |
| `POST` | `/api/v1/auth/mfa/verify` | Challenge/Access token (10/min per IP+user) | Body: `{ code (6..24), mfaChallengeToken? }`. Verifies RFC 6238 TOTP or single-use backup code; revokes challenge `jti`. `200 { verified: true, accessToken, user }`; `400 MFA_NOT_CONFIGURED`, `401 INVALID_MFA_CODE`. |
| `GET` | `/api/v1/auth/me` | Auth | `200 { user, mfaEnabled, mfaVerified, permissions }`. |
| `GET` | `/api/v1/ndpa/privacy-notice` | Public | `200 PrivacyNoticeDto` (`version`, `effectiveDate`, `controller: "BVODAC Ltd"`, `privacyEmail`, `summary`, `lawfulBases[]`, `retentionSchedule[]`, `subjectRights[]`). |
| `GET` | `/api/v1/ndpa/consents` | Auth | `200 { consents: ConsentRecordDto[] }`. |
| `PUT` | `/api/v1/ndpa/consents` | Auth | Body: `{ talentNetwork?, jobAlerts?, marketing?, privacyNotice? }`. Rejects `privacyNotice: false` with `400 PRIVACY_NOTICE_REQUIRED`. Withdrawing `talentNetwork: false` automatically sets `talent_profiles.is_visible = false`. `200 { consents }`. |
| `POST` | `/api/v1/account/delete` | Auth | Body: `{ password, confirmErasure: true, reason? }`. Verifies password (`401 INVALID_PASSWORD`), atomically anonymizes statutory `invoices`, scrubs `enquiries_bookings`/`email_outbox`/`community_*`/`employers`, deletes user & CVs, logs `ndpa_deletion_logs`. `200 { deleted: true, deletionReceiptId, erasedAt, anonymizedInvoicesCount }`. |

---

## 4. Jobs & Candidate Portal Routes (14)

Source: `apps/api/src/routes/jobs-candidate.ts`, `packages/contracts/src/jobs-candidate.ts`

| Method | Path | Auth / Permission | Request & Response Details |
|---|---|---|---|
| `GET` | `/api/v1/jobs` | Public | Query: `q`, `industry`, `location` (normalized via `normalizeLocation`), `salaryMin`, `salaryMax`, `currency`, `experienceLevel`, `employmentType`, `workMode`, `page` (1), `limit` (20, max 100). Returns `APPROVED` jobs. `200 PaginatedJobsResponse`. |
| `GET` | `/api/v1/jobs/:id` | Public | `:id` accepts either **UUID or slug** (`JobLookupParamSchema`). Returns `APPROVED` job detail `200 { job }`; `404 JOB_NOT_FOUND`. |
| `POST` | `/api/v1/jobs/:id/apply` | `jobs:apply` | Body: `{ cvFileId?, coverNote?, expectedSalaryMinor?, currency? }`. Checks job `APPROVED` (`409 JOB_NOT_OPEN`), CV ownership (`403`), duplicate application (`409 ALREADY_APPLIED`); dispatches `application_submitted` email. `201 { application }`. |
| `GET` | `/api/v1/candidate/profile` | `candidate:manage_own` | Auto-creates empty profile row if absent. `200 { profile: CandidateProfileDto }`. |
| `PUT` | `/api/v1/candidate/profile` | `candidate:manage_own` | Body (`UpsertCandidateProfileSchema`): `headline`, `summary`, `location`, `skills[]`, `yearsExperience`, `currentRole`, `preferredIndustries[]`, `expectedSalaryMin`, `expectedSalaryCurrency`, `phone`. `200 { profile }`. |
| `POST` | `/api/v1/candidate/cv` | `candidate:manage_own` | Multipart single file (`<= 5 MiB`, PDF/DOCX magic-byte verified). Marks uploaded CV `isPrimary: true`. `201 { cv: CvFileDto }`; `413` / `415`. |
| `GET` | `/api/v1/candidate/cv/:id` | Auth (Owner, `admin:users_read`, or Employer with applicant) | Streams binary CV with `content-disposition: attachment` & `x-content-type-options: nosniff`. `200` binary; `403` / `404`. |
| `GET` | `/api/v1/candidate/saved-jobs` | `candidate:manage_own` | `200 { items: SavedJobDto[] }`. |
| `POST` | `/api/v1/candidate/saved-jobs/:jobId` | `candidate:manage_own` | Saves `APPROVED` job. `201 { savedJob }`. |
| `DELETE` | `/api/v1/candidate/saved-jobs/:jobId` | `candidate:manage_own` | `200 { deleted: true, jobId }`. |
| `GET` | `/api/v1/candidate/alerts` | `candidate:manage_own` | `200 { items: JobAlertDto[] }`. |
| `POST` | `/api/v1/candidate/alerts` | `candidate:manage_own` | Body (`CreateJobAlertSchema`): `name`, `keywords?`, `industry?`, `location?`, `workMode?`, `employmentType?`, `minSalaryNgn?`, `frequency`. `201 { alert }`. |
| `DELETE` | `/api/v1/candidate/alerts/:id` | `candidate:manage_own` | Owner check (`403`). `200 { deleted: true, id }`. |
| `GET` | `/api/v1/candidate/applications` | `candidate:manage_own` | `200 { items: CandidateApplicationDto[] }`. |

---

## 5. Career Services Routes (4)

Source: `apps/api/src/routes/careers.ts`, `packages/contracts/src/careers.ts`

| Method | Path | Auth / Permission | Request & Response Details |
|---|---|---|---|
| `GET` | `/api/v1/career-services` | Public | Lists active services (`CV_WRITING`, `ATS_CV`, `COVER_LETTER`, `LINKEDIN`, `INTERVIEW_COACHING`, `CAREER_COUNSELLING`) ordered by `sortOrder`. `200 { items: CareerServiceDto[] }`. |
| `POST` | `/api/v1/career-services/orders` | `career_orders:manage_own` | Body: `{ serviceId, notes?, targetRole?, cvFileId?, currency? }`. Server derives `amountMinor` from `career_services.price_minor` (prevents client price tampering), generates `ORD-...`, sends confirmation email. `201 { order }`. |
| `GET` | `/api/v1/career-services/orders` | `career_orders:manage_own` | Lists caller's orders. `200 { items: CareerOrderDto[] }`. |
| `GET` | `/api/v1/career-services/orders/:id` | `career_orders:manage_own` | Owner check (`403`). `200 { order: CareerOrderDto }`. |

---

## 6. Employer Portal Routes (10)

Source: `apps/api/src/routes/employers.ts`, `packages/contracts/src/employers.ts`

| Method | Path | Auth / Permission | Request & Response Details |
|---|---|---|---|
| `GET` | `/api/v1/employer/profile` | `employer:manage_own` | `200 { profile: EmployerProfileDto }`. |
| `PUT` | `/api/v1/employer/profile` | `employer:manage_own` | Body (`UpdateEmployerProfileSchema`): `companyName`, `industry`, `companySize`, `website` (`""` clears), `location`, `description?`, `contactEmail?`, `contactPhone?`. `200 { profile: EmployerProfileDto }`. |
| `POST` | `/api/v1/employer/verification` | `employer:manage_own` | Body (`SubmitEmployerKybSchema`): `cacNumber`, `tinNumber?`, `registrationDocRef?`, `contactPersonName`, `contactPhone`, `notes?`. Sets `verificationStatus: "PENDING"`, sends email. `200 { employer }`. |
| `GET` | `/api/v1/employer/jobs` | `employer:post_jobs` | Lists jobs belonging to caller's employer record. `200 { items: EmployerJobDto[] }`. |
| `POST` | `/api/v1/employer/jobs` | `employer:post_jobs` | Requires `employer.verificationStatus === "VERIFIED"` (`403 EMPLOYER_NOT_VERIFIED`). Body: `CreateJobSchema`. Creates as `PENDING_APPROVAL`. `201 { job }`. |
| `PATCH` | `/api/v1/employer/jobs/:id` | `employer:post_jobs` | Ownership check. Body: `UpdateJobSchema`. `200 { job }`. |
| `GET` | `/api/v1/employer/jobs/:id/applications` | `employer:post_jobs` | Ownership check. `200 { items: EmployerApplicationDto[] }`. |
| `PATCH` | `/api/v1/employer/applications/:appId` | `employer:post_jobs` | Ownership check. Body: `{ status: "SUBMITTED"\|"SHORTLISTED"\|"INTERVIEW"\|"OFFERED"\|"REJECTED", employerNotes? }`. Emails candidate on status update. `200 { application }`. |
| `POST` | `/api/v1/employer/bulk-recruitment` | `employer:manage_own` | Body: `{ mode: "BULK"\|"PROJECT", rolesCount (2..5000), targetIndustries[], locations[], timeline, budgetRange?, brief }`. Inserts `BULK_RECRUITMENT` `BOOKING` in `enquiries_bookings`. `201 { request }`. |
| `GET` | `/api/v1/employer/billing` | `employer:manage_own` | `200 { subscriptionTier, subscriptionStatus, transactions, invoices }`. |

---

## 7. Talent Network, Community & Public Content Routes (7)

Source: `apps/api/src/routes/community.ts`, `packages/contracts/src/community.ts`

| Method | Path | Auth / Permission | Request & Response Details |
|---|---|---|---|
| `GET` | `/api/v1/talent-network` | Public | Query (`TalentSearchQuerySchema`): `q`, `industry`, `location`, `experienceLevel`, `page`, `limit`. Returns opt-in profiles (`isVisible = true` and `TALENT_NETWORK` consent not withdrawn). `200 { items, total, page, limit, totalPages }`. |
| `PUT` | `/api/v1/talent-network/profile` | `talent_network:manage_own` | Body (`UpsertTalentProfileSchema`). Rejects `isVisible: true` with `403 CONSENT_REQUIRED` if `TALENT_NETWORK` consent is missing/withdrawn. `200 { profile }`. |
| `GET` | `/api/v1/community/posts` | Public | Query: `page`, `limit`. Returns paginated `PUBLISHED` posts with `PUBLISHED` comments. `200 { items, total, page, limit, totalPages }`. |
| `POST` | `/api/v1/community/posts` | `community:post` | Body: `{ title (5..200), body (10..8000), category }`. `201 { post }`. |
| `POST` | `/api/v1/community/posts/:id/comments` | `community:post` | Body: `{ body (2..3000) }`. `201 { comment }`. |
| `POST` | `/api/v1/enquiries/contact` | Optional Auth | Body (`ContactEnquirySchema`): `fullName`, `email`, `phone?`, `company?`, `subject`, `message`. `201 { enquiry }`. |
| `GET` | `/api/v1/content/public` | Public | Returns `{ pricing, faq, aboutBvodac, terms }`. |

---

## 8. Future-Activation Routes: Academy, HR Solutions & Partnerships (9)

Source: `apps/api/src/routes/future.ts`, `packages/contracts/src/future.ts`

| Method | Path | Auth | Request & Response Details |
|---|---|---|---|
| `GET` | `/api/v1/academy/programs` | Public | `200 { items: AcademyProgramDto[] }` |
| `POST` | `/api/v1/academy/enquiries` | Optional Auth | Body: `FutureEnquirySchema` (`programId?`, `fullName`, `email`, `phone?`, `organisation?`, `message`). `201 { enquiry }` |
| `POST` | `/api/v1/academy/bookings` | Optional Auth | Body: `FutureBookingSchema` (`programId?`, `fullName`, `email`, `phone?`, `organisation?`, `preferredDate?`, `participantCount?`, `deliveryMode?`, `notes?`). `201 { booking }` |
| `GET` | `/api/v1/hr-solutions/packages` | Public | `200 { items: HrPackageDto[] }` |
| `POST` | `/api/v1/hr-solutions/enquiries` | Optional Auth | Body: `FutureEnquirySchema` (`packageId?`, ...). `201 { enquiry }` |
| `POST` | `/api/v1/hr-solutions/bookings` | Optional Auth | Body: `FutureBookingSchema` (`packageId?`, ...). `201 { booking }` |
| `GET` | `/api/v1/partnerships/tiers` | Public | `200 { items: PartnershipTierDto[] }` |
| `POST` | `/api/v1/partnerships/enquiries` | Optional Auth | Body: `FutureEnquirySchema` (`tierId?`, ...). `201 { enquiry }` |
| `POST` | `/api/v1/partnerships/bookings` | Optional Auth | Body: `FutureBookingSchema` (`tierId?`, ...). `201 { booking }` |

---

## 9. Payments, Webhooks & Invoices Routes (5)

Source: `apps/api/src/routes/payments.ts`, `packages/payments/`

| Method | Path | Auth / Security | Request & Response Details |
|---|---|---|---|
| `POST` | `/api/v1/payments/checkout` | Auth + entity ownership | Body: `PaymentCheckoutSchema` (`entityType: "CAREER_ORDER"\|"EMPLOYER_SUBSCRIPTION"\|"BULK_RECRUITMENT"`, `entityId`, `provider?`, `currency?`, `callbackUrl?`) + route-level `subscriptionTier?: "SME_GROWTH" \| "ENTERPRISE_PRO"`. Enforces strict `ownerUserId/userId === principal.id` ownership; `BULK_RECRUITMENT` uses admin-quoted `metadata.quotedAmountMinor`. `201 { reference, authorizationUrl, provider, amountMinor, currency }`. |
| `GET` | `/api/v1/payments/verify/:reference` | Auth (Owner or MFA `finance:payments_read`) | Calls gateway adapter `verifyTransaction`, validates amount & currency, settles in `FOR UPDATE` transaction, generates sequential `INV-YYYY-XXXX` via `pg_advisory_xact_lock`, sends `payment_receipt` email once. `200 PaymentVerifyResponse`. |
| `POST` | `/api/v1/payments/webhooks/:provider` | Raw Buffer HMAC / `verif-hash` | Encapsulated Fastify plugin parses `application/json` & `application/octet-stream` as raw `Buffer`. Paystack verifies `x-paystack-signature` or timestamped `paystack-signature` (`t=...,v1=...`) HMAC-SHA512; Flutterwave verifies `verif-hash`; Sandbox verifies `x-sandbox-signature` HMAC using `crypto.timingSafeEqual`. Deduplicates via `payment_webhook_events(provider, event_id)` (`duplicate: true` suppresses duplicate emails). `200 { received: true, duplicate, eventId }`; `401` on invalid signature. |
| `GET` | `/api/v1/invoices` | Auth | Lists caller's invoices (`isAnonymized = false` / owned). `200 { items: InvoiceDto[] }`. |
| `GET` | `/api/v1/invoices/:id` | Auth (Owner or MFA `finance:payments_read`) | `200 { invoice: InvoiceDto }`; `403` / `404`. |

---

## 10. Admin Console Routes (15)

Source: `apps/api/src/routes/admin.ts` — **ALL routes require privileged role + `mfaVerified: true` + exact RBAC permission.**

| Method | Path | Required Permission | Allowed Roles | Request & Response Details |
|---|---|---|---|---|
| `GET` | `/api/v1/admin/employers/pending` | `admin:employers_verify` | `MODERATOR`, `SUPER_ADMIN` | Lists `PENDING` KYB employers. `200 { items: EmployerProfileDto[] }`. |
| `PATCH` | `/api/v1/admin/employers/:id/verify` | `admin:employers_verify` | `MODERATOR`, `SUPER_ADMIN` | Body: `{ decision: "VERIFIED"\|"REJECTED", notes? }`. Emails employer & logs audit event. `200 { employer }`. |
| `GET` | `/api/v1/admin/jobs/pending` | `admin:jobs_moderate` | `MODERATOR`, `SUPER_ADMIN` | Lists `PENDING_APPROVAL` jobs. `200 { items: EmployerJobDto[] }`. |
| `PATCH` | `/api/v1/admin/jobs/:id/moderate` | `admin:jobs_moderate` | `MODERATOR`, `SUPER_ADMIN` | Body: `{ decision: "APPROVED"\|"REJECTED"\|"ARCHIVED", reason? }`. Sets `publishedAt` on `APPROVED`. `200 { job }`. |
| `GET` | `/api/v1/admin/career-orders` | `admin:career_orders_read` | `SUPPORT`, `FINANCE_ADMIN`, `SUPER_ADMIN` | `200 { orders: CareerOrderDto[] }`. |
| `PATCH` | `/api/v1/admin/career-orders/:id` | `admin:career_orders_write` | `SUPPORT`, `SUPER_ADMIN` | Body: `{ deliveryStatus, deliveryNotes?, deliverableUrl? }`. Emails customer on update. `200 { order }`. |
| `PATCH` | `/api/v1/admin/community/posts/:id` | `admin:community_moderate` | `MODERATOR`, `SUPER_ADMIN` | Body: `{ status: "PUBLISHED"\|"FLAGGED"\|"HIDDEN", moderationReason? }`. `200 { post }`. |
| `PUT` | `/api/v1/admin/content/public` | `admin:content_write` | `MODERATOR`, `SUPER_ADMIN` | Body: `UpdatePublicContentSchema` (`pricing`, `faq`, `aboutBvodac`, `terms`). Returns saved `PublicContent` directly at top level: `200 { pricing, faq, aboutBvodac, terms }`. |
| `GET` | `/api/v1/admin/users` | `admin:users_read` | `MODERATOR`, `SUPPORT`, `DEVELOPER_OPS`, `SUPER_ADMIN` | Query: `page`, `limit`, `role?`, `status?`, `q?`. `200 { items: AdminUserDto[], total, page, limit, totalPages }`. |
| `PATCH` | `/api/v1/admin/users/:id` | `admin:users_status` (for `status`), `admin:users_role` (for `role`) | Status: `MODERATOR`, `SUPPORT`, `SUPER_ADMIN`; Role: **`SUPER_ADMIN` only** | Body: `{ status?, role? }`. Bumps `session_version` on `SUSPENDED` or role change; writes `audit_logs`. `200 { user }`. |
| `GET` | `/api/v1/admin/enquiries` | `admin:enquiries_read` | `SUPPORT`, `SUPER_ADMIN` | Query: `domain?`, `type?`, `status?`. `200 { items: EnquiryBookingDto[] }`. |
| `PATCH` | `/api/v1/admin/enquiries/:id` | `admin:enquiries_write` | `SUPPORT`, `SUPER_ADMIN` | Body (`AdminUpdateEnquirySchema` + route extension): `{ status, adminNotes?, quotedAmountMinor?, currency? }`. Persists quote in `metadata` for `BULK_RECRUITMENT`. `200 { enquiry }`. |
| `GET` | `/api/v1/admin/payments` | `finance:payments_read` | `FINANCE_ADMIN`, `SUPER_ADMIN` (**`DEVELOPER_OPS` gets `403`**) | Query: `page`, `limit`, `status?`, `provider?`. `200 { transactions, refunds }`. |
| `POST` | `/api/v1/admin/refunds` | `finance:refund_create` | `FINANCE_ADMIN`, `SUPER_ADMIN` (**`DEVELOPER_OPS` gets `403`**) | Body: `{ transactionId, amountMinor, reason (min 5) }`. Executes 3-phase lock/reserve -> gateway refund -> finalize + full-refund side effects (`career_orders.payment_status = "REFUNDED"`, `invoices.status = "REFUNDED"`). `200 { refund, transaction }`. |
| `GET` | `/api/v1/admin/analytics` | `analytics:owner_read` | **`SUPER_ADMIN` only** | Returns `OwnerAnalyticsDto` (`usersByRole`, `jobsByStatus`, `totalApplications`, `employersByVerification`, `revenueByCurrencyMinor`, `paidOrdersCount`, `conversionEvents`). |
