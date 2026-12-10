# Xjobs (An Initiative of BVODAC Ltd) — Build Strategy, Open-Source Evaluation & Product Naming

**Owner:** BVODAC Ltd  
**Product:** Xjobs (`An initiative of BVODAC Ltd`)  
**Scope:** Nigerian SME & Large-Industry Recruitment, Career Development, Training/Academy, HR Solutions & Partnerships (Web, Android, iOS, Shared API & Admin Console)

---

## Executive Summary

**Xjobs** (an initiative of **BVODAC Ltd**) is designed as Nigeria's unified workforce, recruitment, career development, and HR enablement platform serving two distinct yet interconnected domestic segments—**Small & Medium Enterprises (SMEs)** and **Large Industries / Multinationals**—while seamlessly connecting Nigerian and diaspora talent to local and international remote roles.

Rather than locking BVODAC Ltd into rigid SaaS plugins or fragmented codebases, Xjobs is built on a **modular, open-source TypeScript monorepo** (`Next.js` SSR web, `Fastify` REST API, `PostgreSQL` + `Drizzle ORM`, `Vite + React` Admin Console, and `Capacitor 7` mobile shells for Android and iOS). All brand identity—product name (`"Xjobs"`), legal attribution (`"An initiative of BVODAC Ltd"`), BVODAC visual palette (`#14274E` Navy, `#D52D3A` Crimson, `#FFFFFF`, `#F3F5F8`, `#64748B`, `#252B36`, **strictly zero green or teal**), and typography (`Poppins` + `Inter`)—is governed by a single centralized configuration package (`@xjobs/config`) and enforced by automated CI checks (`scripts/sync-brand.ts` and `scripts/check-brand.ts`).

---

## 1. Nigerian-Market SME & Large-Industry Build Strategy (Feature F1)

### 1.1 Dual-Segment Product & UX Architecture

Nigerian employers span two very different operational realities:

| Dimension | Nigerian SMEs (1–50 staff) | Large Industries & Multinationals (250+ staff) |
|---|---|---|
| **Primary Pain Points** | Informal hiring, unverified CVs, lack of HR policies, high cost of agencies | High-volume graduate/NYSC intake, multi-state operations (Lagos, Abuja, Rivers, Kano, Ogun), compliance/KYB rigour |
| **Platform Entry Points** | Free/low-cost SME job tier, self-serve job posting, SME HR Foundation packages | Bulk/project recruitment desks, enterprise workforce planning, verified talent network search |
| **Trust Requirements** | Fast onboarding with clear pricing in NGN | Mandatory CAC (`RC`/`BN`) + TIN KYB verification, audit logs, SLA support |
| **Candidate Touchpoints** | Mobile-first job search, WhatsApp/email-friendly alerts, NYSC & entry-level filters | ATS-optimised CVs, interview coaching, executive career counselling, diaspora remote roles |

**Location & Industry Coverage:**
- Canonical location taxonomy spans **all 36 Nigerian States + Abuja (FCT) + International / Remote (38 locations)** via `@xjobs/config`, with alias normalization (e.g., `"Abuja"` / `"FCT"` → `"Abuja (FCT)"`, `"Port Harcourt"` → `"Rivers"`, `"Remote"` / `"Diaspora"` → `"International / Remote"`).
- **17 industry verticals** tailored to Nigeria's economy—including *Technology & Software*, *Banking, Finance & FinTech*, *Oil, Gas & Energy*, *Telecommunications*, *Manufacturing & FMCG*, *Agriculture & Agribusiness*, *Logistics, Supply Chain & Maritime*, and *Public Sector, NGO & Development*—plus explicit support for **NYSC** employment type and **Monthly vs. Annual** salary bands.

### 1.2 Low-Bandwidth & Mobile-First Engineering for 3G / Patchy 4G

In Nigeria, a large share of candidates and SME hiring managers access platforms over mobile data (3G/4G) on mid-range Android devices:
- **Server-Side Rendering (SSR) & Lean Payloads:** Public job search, company profiles, Career Services, Academy, HR Solutions, and Partnerships pages render server-side HTML via Next.js App Router, targeting `<150 KB` compressed initial JS for search/detail routes.
- **Zero External Font CDN Dependency:** `@fontsource/poppins` and `@fontsource/inter` are self-hosted inside `@xjobs/ui`, eliminating render-blocking Google Fonts handshakes and ensuring consistent typography offline or on throttled networks.
- **Asset & Upload Discipline:** CV uploads are capped at **5 MB** (`PDF`/`DOCX`) with client feedback and server-side magic-byte inspection.
- **Capacitor 7 Local Shell:** Bundling the mobile UI inside native Android and iOS shells caches static UI assets locally on-device so only compact JSON API payloads traverse the cellular network.

### 1.3 Trust, KYB Verification & Anti-Fraud Controls

Job-board scams erode trust rapidly in Nigeria. Xjobs embeds trust verification directly into the core workflow:
- **Employer KYB Queue:** Employers submit Corporate Affairs Commission registration numbers (`RC` / `BN`), Tax Identification Numbers (`TIN`), registration document references, and designated contact officers.
- **Moderation Gates:** New employers start `UNSUBMITTED` / `PENDING` until reviewed by `MODERATOR` or `SUPER_ADMIN` in the MFA-gated Admin Console; jobs default to `PENDING_APPROVAL` before public listing.
- **Status Visibility:** Verified employers and approved listings carry BVODAC Navy (`#14274E` on `#E8EDF5`) verification pills—never using green or teal.

### 1.4 Multi-Currency Pricing & Dual-Gateway Nigerian Payments

- **Minor-Unit Integer Accounting:** All monetary amounts are stored as integer minor units (kobo for `NGN`, cents for `USD`, pence for `GBP`) to eliminate floating-point rounding discrepancies.
- **Dual Nigerian Gateway Architecture (`PaymentGatewayAdapter`):**
  - **Primary Domestic:** **Paystack** (Cards, Bank Transfer, USSD, Pay with Bank) authenticated via raw-body HMAC-SHA512 (`x-paystack-signature` / `paystack-signature`).
  - **Secondary / Failover & Pan-African:** **Flutterwave** (multi-currency NGN/USD/GBP cards & regional rails) authenticated via constant-time `verif-hash` comparison.
  - **Local / CI Testing:** **Sandbox** adapter implementing the exact same checkout, server-side verify, webhook signature, and idempotency lifecycle without external network calls or live keys.
- **Financial Integrity:**
  - Server-side `/payments/verify/:reference` confirmation before fulfilling Career Service orders or subscriptions.
  - Database-enforced webhook deduplication (`payment_webhook_events` unique `(provider, event_id)`).
  - Sequential statutory invoices (`INV-YYYY-XXXX`, unique `(fiscal_year, sequence_number)`).
  - Refund logging (`refund_logs`) strictly segregated to `FINANCE_ADMIN` and `SUPER_ADMIN`.

### 1.5 NDPA 2023 Compliance-by-Design

To comply with the **Nigeria Data Protection Act (NDPA 2023)**:
1. **Upfront Privacy Notice & Unbundled Consent:** Registration requires explicit `privacyNotice: true` acceptance while keeping `talentNetwork`, `jobAlerts`, and `marketing` consents unbundled and individually toggleable/withdrawable (`PUT /api/v1/ndpa/consents`).
2. **Consent-Gated Discovery:** Withdrawing `talentNetwork` consent immediately hides the candidate's profile from the public Talent Network directory.
3. **Self-Service Erasure & Statutory Retention:** `POST /api/v1/account/delete` (password + explicit confirmation) runs an atomic transaction that deletes CV files, scrubs PII, cascades personal records (`candidate_profiles`, `cv_files`, `saved_jobs`, `job_alerts`, `user_consents`, `applications`), logs a non-PII SHA-256 receipt in `ndpa_deletion_logs`, and **anonymizes** statutory invoices (`customerName = "Anonymized User"`, `customerEmail = "anonymized@ndpa.local"`, `isAnonymized = true`) rather than breaking accounting records.

### 1.6 BVODAC Ltd Ownership Governance & Security Posture

- **Entity-Controlled Accounts:** BVODAC Ltd retains sole administrative ownership of the Git repository, DNS domains (`xjobs.ng`, `api.xjobs.ng`, `admin.xjobs.ng`), cloud infrastructure, S3/R2 object storage, SMTP relay, and Paystack/Flutterwave merchant accounts.
- **7-Role Least-Privilege RBAC & Duty Separation:**
  - Public roles: `CANDIDATE`, `EMPLOYER`.
  - Privileged roles (mandatory TOTP MFA): `MODERATOR`, `SUPPORT`, `FINANCE_ADMIN`, `DEVELOPER_OPS`, `SUPER_ADMIN`.
  - **Strict Separation:** `DEVELOPER_OPS` can manage system/ops configuration and view non-financial diagnostics, but receives `HTTP 403` on `/admin/payments` and `/admin/refunds`. Conversely, `FINANCE_ADMIN` manages payments/reconciliation/refunds but cannot mutate system ops configuration. Owner-level revenue/conversion analytics (`/admin/analytics`) are restricted to `SUPER_ADMIN`.
- **Staging vs. Production Isolation:** Completely separate PostgreSQL instances, object buckets, JWT/MFA encryption keys, and gateway keys (`sk_test_` vs `sk_live_`), validated at startup by `@xjobs/config`'s `envSchema`.
- **Encrypted Backups & Recovery Drills:** Automated daily `pg_dump` encrypted at rest with AES-256/age + off-host replication to Cloudflare R2, paired with scheduled restore-and-verify drills into an isolated staging PostgreSQL instance.

---

## 2. Open-Source Foundation & Tech-Stack Evaluation (Feature F2)

### 2.1 Job Board & Recruitment Platform Foundations

| Option | License & Ecosystem | Upfront Cost | Scalability & Multi-Surface Fit | Maintainability & Lock-In | Verdict for Xjobs |
|---|---|---|---|---|---|
| **WordPress + WP Job Manager** | GPLv2 (PHP/MySQL); paid add-ons for applications, alerts, resumes | Low initially, but $300–$800+/yr in commercial add-ons | Poor fit for a unified REST API serving Next.js SSR, dedicated Admin Console, and Android/iOS mobile apps; plugin conflicts on custom Paystack/NDPA flows | High plugin fragility; tightly coupled to WP postmeta schema | **Rejected** — unsuitable for multi-role RBAC, KYB, Career Services orders, and mobile API parity |
| **PeelJobs** | MIT / GPL (Python + Django monolith) | Free | Monolithic Django templates; requires heavy refactoring to expose clean typed JSON APIs for React/Next.js + Capacitor mobile and Nigerian payment webhooks | Dated frontend conventions; smaller active community | **Rejected** — slower to customize than a typed TypeScript workspace |
| **OSS Next.js / Laravel Job-Board Boilerplates** | MIT (varies; often incomplete stubs or tied to Stripe/Clerk/Supabase) | Free–$200 | Frequently assume US/EU Stripe billing and proprietary SaaS auth (Clerk/Auth0/Supabase), introducing vendor lock-in and weak Nigerian Paystack/Flutterwave + NDPA support | Medium; requires ripping out SaaS auth/billing primitives | **Partial Reference Only** — avoid SaaS-locked templates |
| **Custom Modular TypeScript Monorepo (`Next.js 16` + `Fastify 5` + `Drizzle ORM` + `PostgreSQL`)** | MIT / Apache-2.0 OSS stack; 100% BVODAC-owned code | **$0 licensing** | **High:** Single shared Zod contract layer (`@xjobs/contracts`) powers Web SSR, Admin Console, Mobile, and OpenAPI docs; PostgreSQL scales cleanly from SME launch to enterprise traffic | **High:** End-to-end strict TypeScript, zero proprietary SaaS lock-in, portable to any Docker/VPS/K8s host | **SELECTED** — optimal balance of control, Nigerian payment/NDPA fit, and zero lock-in |

### 2.2 LMS & Training Foundations (Academy — Requirement R3)

Requirement R3 calls for **Academy**, **HR Solutions**, and **Partnerships** to launch as dedicated landing, enquiry, and booking workflows structured for future activation without major redevelopment, with external accreditation framed strictly through authorized partner arrangements.

| LMS Candidate | Architecture & License | Operational Overhead | Fit for Xjobs R3 (Now) & Future Activation (Phase 2) | Verdict |
|---|---|---|---|---|
| **Moodle** | PHP + MySQL/PG (GPLv3) | Medium–High (heavy PHP theme/plugin maintenance; separate user/UI design system) | Overkill for R3 enquiry/booking; difficult to enforce BVODAC UI consistency and zero-green/teal rules inside Moodle themes | **Not selected for R3** (optional LTI integration later if institutional clients demand Moodle) |
| **Open edX (Tutor)** | Python/Django + MongoDB + MySQL + Docker/K8s (AGPL) | Very High (requires 16–32 GB RAM minimum just to run core services cleanly) | Prohibitive TCO and ops complexity for Nigerian SME-stage launch | **Rejected** — excessive infrastructure footprint |
| **Canvas LMS (OSS)** | Ruby on Rails + PostgreSQL + Redis (AGPLv3) | High (complex Ruby asset/job pipeline and enterprise hosting requirements) | Heavy footprint; weak alignment with TypeScript monorepo | **Rejected** |
| **Frappe LMS** | Python/Frappe + MariaDB (AGPLv3) | Low–Medium (clean modern UI, lightweight container) | Strong candidate for **Phase 2 self-paced LMS** behind a reverse proxy (`academy.xjobs.ng`) or SSO/OAuth bridge once `FEATURE_FLAGS.academyLmsFullMode` is enabled | **Recommended Phase-2 LMS Option** |
| **Xjobs Future-Activation Module (`academy_programs` + `enquiries_bookings` + `FEATURE_FLAGS.academyLmsFullMode`)** | Native PostgreSQL + Fastify + Next.js/Capacitor | **Zero extra infra** | Ships complete catalogue, delivery modes, certificate-of-participation/completion framing, and enquiry/booking pipelines today, cleanly decoupled for future LMS activation | **SELECTED for M1–M5 Launch** |

### 2.3 Cross-Platform Mobile Foundations (Android & iOS)

| Framework | Shared Code with Web/API | Windows Build & CI Ergonomics | Offline / Low-Bandwidth Performance | Vendor Lock-In | Verdict |
|---|---|---|---|---|---|
| **Flutter** | Low (requires rewriting all React UI components & Zod validation in Dart) | Good Android builds on Windows; iOS requires macOS | Excellent native rendering, but doubles frontend engineering team skills (TS + Dart) | Low (BSD), though Google-steered | **Rejected** — duplicates UI/contract engineering across Dart and TypeScript |
| **React Native + Expo** | Medium (shares TS contracts, but cannot share Tailwind/CSS web DOM components directly; EAS encourages Expo cloud build services) | Metro/Gradle heavy on Windows; EAS SaaS optionality can drift into build-service dependency | Good native UX; larger binary size | Low–Medium (Expo EAS cloud optional) | **Not selected** — cannot directly reuse `@xjobs/ui` Tailwind components |
| **Capacitor 7 (`--packagemanager SPM`) + Vite + React** | **100% shared `@xjobs/config`, `@xjobs/contracts`, and `@xjobs/ui`** | Generates real `android/` Gradle project (builds cleanly on Windows with JBR 21 + Android SDK 36) and `ios/` Swift Package Manager (`Package.swift`) project (syncs on Windows, compiles `.ipa` via `xcodebuild` on `macos-latest` GitHub Actions) | Local bundled HTML/CSS/JS assets load instantaneously over 3G/4G; native plugins handle storage/links | **Zero lock-in** (MIT OSS; standard Android Studio & Xcode projects) | **SELECTED** — fastest path to production parity across Web, Android, and iOS with one codebase |

---

## 3. Hosting, Infrastructure Architecture & TCO Options (Features F1 / F2)

### 3.1 Zero-Lock-In Reference Architecture

To ensure BVODAC Ltd can migrate providers at any time without rewriting application code:
- **Compute:** Standard OCI Docker containers (`apps/api`, `apps/web`, `apps/admin`) behind Caddy or Nginx TLS termination (or Cloudflare Tunnel/Proxy).
- **Database:** Standard **PostgreSQL 16+** (compatible with Managed Postgres, Docker Postgres, or local `@electric-sql/pglite` for zero-Docker developer & CI tests).
- **Object Storage:** S3-compatible API (`STORAGE_MODE=s3`) targeting **Cloudflare R2** (zero egress fees—ideal for CV PDF downloads) or MinIO self-hosted, with local filesystem fallback (`STORAGE_MODE=local`) for development.
- **CDN & WAF:** Cloudflare CDN/DNS with West Africa/Europe edge caching to lower latency for Lagos, Abuja, and Port Harcourt users.
- **Transactional Email:** Standard SMTP (`nodemailer`) compatible with Amazon SES, Mailgun SMTP, Postmark SMTP, or self-hosted relay—abstracted behind `@xjobs/email`.

### 3.2 Comparative Monthly TCO Estimates (USD)

| Stage / Tier | DigitalOcean (Frankfurt / London) | Hetzner Cloud + Managed/Container PG + Cloudflare R2 | Notes |
|---|---|---|---|
| **Staging / SME Launch** (2 vCPU / 4 GB app node, 1–2 GB PG, 50 GB storage, CDN) | ~$48–$68 / mo (App Droplet $24 + Managed PG $15–$30 + Spaces $5) | **~$28–$45 / mo** (CPX21 €8 + staging node €5 + automated PG backup + R2 free tier/low usage) | Best NGN FX resilience on Hetzner; DigitalOcean offers slightly simpler 1-click Managed PG |
| **Enterprise / High-Traffic Scale** (HA API + Web nodes, 8 GB Managed PG w/ standby, R2 storage, monitoring) | ~$220–$350 / mo | **~$140–$230 / mo** | Zero proprietary PaaS markups; predictable FX budgeting for BVODAC Ltd |

*Recommendation:* Start with **Hetzner Cloud (Falkenstein/Helsinki) or DigitalOcean (London — low latency to Lagos subsea cables) + Cloudflare R2 + Cloudflare CDN**, maintaining portable Docker Compose / Terraform manifests under BVODAC Ltd's account.

---

## 4. Centralized Product Naming & Backup Shortlist (Features F3, F4)

### 4.1 Single Source of Truth Implementation

The active product name **`Xjobs`** and attribution **`An initiative of BVODAC Ltd`** are defined **once** in `packages/config/src/brand.ts` (`BRAND_CONFIG.productName`).
- Backend API (`/health`), Web SSR (`apps/web`), Admin Console (`apps/admin`), Mobile (`apps/mobile`), Transactional Emails (`packages/email`), and seeded community messaging all read `BRAND_CONFIG` dynamically.
- `pnpm brand:sync` (`scripts/sync-brand.ts`) propagates `BRAND_CONFIG.productName` and `BVODAC_PALETTE` to static platform descriptors (`manifest.webmanifest`, `index.html`, `capacitor.config.ts`, `android/.../strings.xml`, `android/.../colors.xml`, `ios/.../Info.plist`).
- `pnpm brand:check` (`scripts/check-brand.ts`) fails CI if any UI/application source file hardcodes `"Xjobs"` instead of importing `BRAND_CONFIG`, introduces green/teal colors, or deviates from `Poppins` / `Inter`.

### 4.2 Complementary & Backup Product Name Shortlist

Should BVODAC Ltd launch regional sub-brands, enterprise spin-offs, or require an alternate primary brand in the future (changeable in one line in `packages/config/src/brand.ts`), the following six options are recommended:

| # | Candidate Name | Strategic Positioning | Best Use Case |
|---|---|---|---|
| 1 | **BVODAC Careers** | Direct institutional trust and corporate authority | Large-industry RFPs, government/NGO tenders, and enterprise HR retainers |
| 2 | **TalentGrid NG** | Structured skills matching, verified talent pools, and workforce analytics | SME-to-enterprise recruitment marketplace and Talent Network |
| 3 | **WorkVantage Africa** | Pan-African and global remote/diaspora career mobility | Cross-border remote engineering, diaspora hiring, and USD/GBP roles |
| 4 | **CareerForge NG** | Active career acceleration—CVs, coaching, and upskilling | Bundled Career Services + Academy cohort sub-brand |
| 5 | **HireBridge NG** | Verified trust bridge between CAC-vetted employers and vetted candidates | Compliance-first recruitment and KYB-verified hiring campaigns |
| 6 | **VodaWork** | Short, crisp, mobile-friendly extension rooted in the BVODAC name | App store presence, mobile-first SME hiring, and HR Solutions suite |
