# Xjobs Admin Console Operational Manual

**Console Application:** `apps/admin` (`@xjobs/admin`, default local URL `http://localhost:3001`, production `https://admin.xjobs.ng`)  
**Access Policy:** Strictly restricted to the **5 privileged roles** (`PRIVILEGED_MFA_ROLES`) with **mandatory RFC 6238 TOTP MFA** verified on every session.

---

## 1. Role-by-Page Capability Matrix

Enforced on the client by `apps/admin/src/lib/rbac.ts` & `RequirePermission` (`apps/admin/src/App.tsx`), and on the server by `createRequirePrivilegedMfaHook` (`apps/api/src/routes/admin.ts`).

| Console Route | Page | `MODERATOR` | `SUPPORT` | `FINANCE_ADMIN` | `DEVELOPER_OPS` | `SUPER_ADMIN` |
|---|---|:---:|:---:|:---:|:---:|:---:|
| `/` | Overview & Health | Yes | Yes | Yes | Yes (+ OpenAPI Diagnostics) | Full |
| `/employers` | Employer KYB Queue | **Yes** | — | — | — | **Yes** |
| `/jobs` | Job Approvals | **Yes** | — | — | — | **Yes** |
| `/community` | Community Moderation | **Yes** | — | — | — | **Yes** |
| `/career-orders` | Career Services Orders | — | **Read + Write + CV Download** | **Read-Only Banner** | — | **Full** |
| `/enquiries` | Support & Enquiries | — | **Yes** (incl. Bulk Quote) | — | — | **Yes** |
| `/content` | Public Content | **Yes** | — | — | — | **Yes** |
| `/users` | Users & Access | **Read + Status** | **Read + Status** | — | **Read-Only Banner** | **Read + Status + Role** |
| `/finance` | Payments & Refunds | — | — | **Yes** | **403 Denied** | **Yes** |
| `/analytics` | Owner Analytics | — | — | — | **403 Denied** | **Yes** |

---

## 2. Login & TOTP MFA Gate Procedure (`LoginPage` -> `MfaGatePage`)

1. **Sign In (`LoginPage.tsx`):** Enter BVODAC staff email and password.
   - Non-privileged accounts (`CANDIDATE`, `EMPLOYER`) are rejected on the Admin Console even with valid credentials.
   - Valid privileged credentials issue an in-memory `mfaChallengeToken` (`600s` TTL) and transition to `MfaGatePage`.
2. **Branch A — First-Time MFA Enrollment (`mfaSetupRequired === true`):**
   - `MfaGatePage` automatically calls `POST /api/v1/auth/mfa/setup` and displays:
     - A BVODAC-navy QR SVG (`QrCodeSvg`) to scan in Google Authenticator, Authy, 1Password, or Microsoft Authenticator.
     - The manual Base32 secret (`mfa-manual-secret`).
     - **8 single-use backup codes** (`XXXX-XXXX`, `mfa-backup-codes`) — record these securely in BVODAC's vault before proceeding.
   - Enter the 6-digit TOTP code from your authenticator app and submit to `POST /api/v1/auth/mfa/verify`.
3. **Branch B — Returning Staff (`mfaEnabled === true`):**
   - `MfaGatePage` skips `/mfa/setup` and prompts directly for your current 6-digit TOTP code (or an unused `XXXX-XXXX` backup code).
4. **Session Handling:** Access tokens are stored in `window.sessionStorage` (`xjobs_admin_access_token`). Any `401` or `403 MFA_REQUIRED` invalidates the session and returns you to `LoginPage`.

---

## 3. Step-by-Step Operational SOPs (All 10 Routes)

### 3.1 `/` — Overview & Health (`OverviewPage.tsx`)
- Displays your role, MFA verification badge, permitted workspace cards with live queue counts, and a live `GET /health` probe (`productName`, `dbOk`, `timestamp`).
- **`DEVELOPER_OPS` & `SUPER_ADMIN`:** Also displays the **Developer Operations & OpenAPI Diagnostics** card (`system:ops_read`) with direct link to `/api/v1/openapi.json` and `/docs`.

### 3.2 `/employers` — Employer KYB Verification Queue (`EmployersQueuePage.tsx`)
- **Roles:** `MODERATOR`, `SUPER_ADMIN`
- **Workflow:**
  1. Review pending employers (`verificationStatus = "PENDING"`), verifying `companyName`, `cacNumber`, `tinNumber`, `registrationDocRef`, `contactPersonName`, and `contactPhone`.
  2. Click **Review** to open the decision modal.
  3. Select **`VERIFIED`** (enables job posting via `POST /api/v1/employer/jobs`) or **`REJECTED`**, enter clear `notes` (required operationally when rejecting so the employer knows what CAC/TIN document to fix), and submit (`PATCH /api/v1/admin/employers/:id/verify`). The employer receives a transactional email notification.

### 3.3 `/jobs` — Job Approvals Queue (`JobsQueuePage.tsx`)
- **Roles:** `MODERATOR`, `SUPER_ADMIN`
- **Workflow:**
  1. Inspect each `PENDING_APPROVAL` job for Nigerian labour compliance, accurate salary currency/range, non-discriminatory wording, and absence of recruitment scams/advance-fee solicitation.
  2. Click **Moderate** and select **`APPROVED`** (publishes immediately and sets `publishedAt`), **`REJECTED`**, or **`ARCHIVED`** with an optional `reason` (`PATCH /api/v1/admin/jobs/:id/moderate`).

### 3.4 `/community` — Community Moderation (`CommunityModerationPage.tsx`)
- **Roles:** `MODERATOR`, `SUPER_ADMIN`
- **Workflow:**
  1. Browse paginated `PUBLISHED` community posts.
  2. Click **Flag** or **Hide** on policy-violating posts and supply a `moderationReason` (`PATCH /api/v1/admin/community/posts/:id`).
  3. **Moderated This Session:** Use **Re-publish** to undo an accidental moderation action immediately during the current session.
  4. **Restore by UUID:** Paste any post UUID into the **Moderate or Restore Post by UUID** form to transition a post between `PUBLISHED`, `FLAGGED`, and `HIDDEN`.

### 3.5 `/career-orders` — Career Services Orders (`CareerOrdersPage.tsx`)
- **Roles:** `SUPPORT`, `SUPER_ADMIN` (full control); `FINANCE_ADMIN` (read-only banner)
- **Workflow (`SUPPORT` / `SUPER_ADMIN`):**
  1. Verify `paymentStatus === "PAID"` before fulfilling paid deliverables.
  2. If the candidate attached a CV (`cvFileId`), click **Download CV** (`GET /api/v1/candidate/cv/:id` with Bearer auth).
  3. Click **Update Delivery** to set `deliveryStatus` (`PENDING` -> `IN_PROGRESS` -> `DELIVERED` or `CANCELLED`), add `deliveryNotes`, and paste the `deliverableUrl` (`PATCH /api/v1/admin/career-orders/:id`). Customer receives an email update automatically.

### 3.6 `/enquiries` — Support, Future-Activation & Bulk Recruitment Enquiries (`EnquiriesPage.tsx`)
- **Roles:** `SUPPORT`, `SUPER_ADMIN`
- **Workflow:**
  1. Filter by `domain` (`CONTACT`, `ACADEMY`, `HR_SOLUTIONS`, `PARTNERSHIPS`, `BULK_RECRUITMENT`), `type` (`ENQUIRY`, `BOOKING`), and `status` (`NEW`, `IN_REVIEW`, `SCHEDULED`, `COMPLETED`, `CLOSED`).
  2. Click **Review / Quote** (`PATCH /api/v1/admin/enquiries/:id`).
  3. Update `status` and `adminNotes`.
  4. **Bulk Recruitment Quoting (`domain === "BULK_RECRUITMENT"`):** Enter the quoted fee in **major units** (e.g., `250000` for `₦250,000`) and choose `currency` (`NGN`/`USD`/`GBP`). The UI converts via `majorToMinor` and sends `quotedAmountMinor`, unlocking `POST /api/v1/payments/checkout` (`entityType: "BULK_RECRUITMENT"`) for the employer.

### 3.7 `/content` — Public Content Management (`ContentPage.tsx`)
- **Roles:** `MODERATOR`, `SUPER_ADMIN`
- **Workflow:** Edit **Pricing** tiers (`tier`, `segment`, `priceLabel`, one feature per line), **FAQ** items, **About BVODAC**, and **Terms** summary/version, then save (`PUT /api/v1/admin/content/public`). Changes take effect immediately on `GET /api/v1/content/public`.

### 3.8 `/users` — Users & Access Controls (`UsersPage.tsx`)
- **Roles:** `MODERATOR`, `SUPPORT` (read + `ACTIVE`/`SUSPENDED`); `DEVELOPER_OPS` (read-only banner); `SUPER_ADMIN` (read + status + role assignment)
- **Workflow:**
  1. Search by `q` (email/name) or filter by `role` and `status`.
  2. **Suspend / Activate:** Toggle account status (`PATCH /api/v1/admin/users/:id`). Suspending an account immediately bumps `sessionVersion` and revokes active sessions.
  3. **Role Assignment (`SUPER_ADMIN` only):** Use the role selector to assign roles. Self-role modification (`isSelf`) is disabled in the UI to prevent accidental self-lockout.

### 3.9 `/finance` — Payments, Invoices & Refunds (`FinancePage.tsx`)
- **Roles:** `FINANCE_ADMIN`, `SUPER_ADMIN` (`DEVELOPER_OPS` is strictly blocked with `403`)
- **Workflow:**
  1. Filter transactions by `status` (`INITIALIZED`, `PAID`, `FAILED`, `REFUNDED`, `PARTIALLY_REFUNDED`) and `provider` (`sandbox`, `paystack`, `flutterwave`), navigating pages (use **Previous Page** if a high page number returns empty).
  2. **Issue Refund:** On a `PAID` or `PARTIALLY_REFUNDED` transaction, click **Refund**, enter major-unit amount and a mandatory reason (`>= 5` chars) (`POST /api/v1/admin/refunds`). Full refunds automatically mark linked `career_orders` and `invoices` as `REFUNDED`.
  3. **Invoice Lookup:** Paste an invoice UUID into the lookup panel (`GET /api/v1/invoices/:id`) to inspect line items, totals, and NDPA anonymization status (`isAnonymized`).

### 3.10 `/analytics` — Owner Analytics (`AnalyticsPage.tsx`)
- **Roles:** **`SUPER_ADMIN` only**
- **Metrics Displayed:**
  - 5 KPI cards (Registered Users, Published Jobs, Submitted Applications, Paid Transactions, Paid Orders / Enquiries).
  - BVODAC-palette SVG conversion funnel (`Total Users` -> `Published Jobs` -> `Applications` -> `Paid Transactions` -> `Enquiries & Bookings`).
  - Revenue breakdown by currency (`NGN`, `USD`, `GBP`), users by role, jobs by status, and employers by KYB verification status.
