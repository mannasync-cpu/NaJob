# NaJob HR

> **Nigeria's Workforce & HR Platform** — *The operating system for Nigerian work.*

NaJob HR is a source-available TypeScript monorepo delivering an integrated HRIS, statutory payroll, recruitment/ATS, performance management, earned wage access, and biometric/geofenced attendance suite built for Nigerian teams.

---

## Product Suite

| Module | Title | Capabilities |
|---|---|---|
| **NJ Core** | Core HRIS & People Operations | Employee records, onboarding, leave, shifts, and org charts |
| **NJ Pay** | Statutory Payroll & Remittances | Salaries, Nigeria Tax Act 2025 PAYE bands, PenCom pensions, NHF, and statutory remittances |
| **NJ Hire** | Recruitment & Applicant Tracking | Job postings, applicant tracking (ATS), CV screening, and opt-in talent network |
| **NJ Pulse** | Performance, OKRs & Engagement | Performance reviews, KPIs/OKRs, and employee engagement |
| **NJ Flex** | Earned Wage Access & Staff Benefits | Earned wage access (salary advances), staff loans, and benefits |
| **NJ Time** | Biometric & Geofenced Attendance | Biometric/geofenced clock-ins and attendance for frontline or hybrid teams |

---

## Monorepo Structure

### Applications (`apps/`)

| Path | Package | Description |
|---|---|---|
| [`apps/web`](./apps/web) | `@xjobs/web` | Next.js 16 + React 19 public platform, job portal, HR solutions & candidate/employer portals |
| [`apps/api`](./apps/api) | `@xjobs/api` | Fastify 5 TypeScript REST API + OpenAPI, 7-role RBAC + mandatory TOTP MFA, Paystack/Flutterwave webhooks & NDPA 2023 compliance |
| [`apps/admin`](./apps/admin) | `@xjobs/admin` | React + Vite operations, KYB verification, moderation, finance & support console |
| [`apps/mobile`](./apps/mobile) | `@xjobs/mobile` | Capacitor 7 Android & iOS companion app |

### Shared Workspace Packages (`packages/`)

| Path | Package | Description |
|---|---|---|
| [`packages/config`](./packages/config) | `@xjobs/config` | Centralized brand configuration, palette tokens & Zod environment validation |
| [`packages/contracts`](./packages/contracts) | `@xjobs/contracts` | Shared TypeScript domain schemas & 26-permission RBAC matrix |
| [`packages/db`](./packages/db) | `@xjobs/db` | Drizzle ORM schema, migrations & seeders (PostgreSQL & zero-config local PGlite) |
| [`packages/email`](./packages/email) | `@xjobs/email` | Transactional HTML email templates & database outbox engine |
| [`packages/payments`](./packages/payments) | `@xjobs/payments` | Paystack & Flutterwave payment adapters + HMAC webhook verification |
| [`packages/ui`](./packages/ui) | `@xjobs/ui` | Shared React UI component library & design tokens |

### Infrastructure & Testing

| Path | Description |
|---|---|
| [`infra`](./infra) | Multi-cloud deployment manifests, Docker/Frappe HR stack & AES-256 encrypted backup/restore CLI |
| [`e2e`](./e2e) | Standalone Tier 1–4 end-to-end governance, security & Nigerian workload test harness |
| [`docs`](./docs) | Architecture, API, database, security, NDPA compliance & operations runbooks |
| [`scripts`](./scripts) | Brand sync & governance verification scripts |

---

## Quick Start

### Prerequisites

- **Node.js** `>= 24.0.0`
- **pnpm** `>= 11.0.0`

### Local Setup

```bash
cp .env.example .env
pnpm install   # automatically compiles shared @xjobs/* workspace packages via prepare
pnpm db:migrate
pnpm db:seed
```

### Common Commands

```bash
# Build shared packages and all apps
pnpm build

# Typecheck all workspace projects
pnpm typecheck

# Run workspace and script test suites
pnpm test

# Verify centralized brand sync and design/governance rules
pnpm brand:sync:check
pnpm brand:check
```

---

## Documentation

- [API Reference](./docs/API_REFERENCE.md)
- [Database & Migrations](./docs/DATABASE_AND_MIGRATIONS.md)
- [Admin Manual](./docs/ADMIN_MANUAL.md)
- [NDPA Compliance SOP](./docs/NDPA_COMPLIANCE_SOP.md)
- [Security Checklist](./docs/SECURITY_CHECKLIST.md)
- [Deployment & Backup Runbook](./docs/DEPLOYMENT_AND_BACKUP_RUNBOOK.md)
- [Multi-Cloud Deployment Guide](./docs/MULTI_CLOUD_DEPLOYMENT_GUIDE.md)
- [Build Strategy & OSS Evaluation](./docs/BUILD_STRATEGY_AND_OSS_EVALUATION.md)
- [Dependency Inventory](./docs/DEPENDENCY_INVENTORY.md)
- [Ownership & Governance](./docs/OWNERSHIP_AND_GOVERNANCE.md)

---

## Licensing

Copyright (c) 2026 Godswill Olemgbe. Distributed under the [**NaJob Community & Enterprise License v1.0**](./LICENSE):

| Tier | Eligibility | Terms |
|---|---|---|
| **Community (Free)** | Organizations with **up to 5 employees / staff members** (total headcount including admins) | **Free** for internal self-hosted business operations, non-production evaluation, and contributing back |
| **Enterprise & Commercial (Paid)** | Organizations with **more than 5 employees / staff members**, multi-entity enterprise deployments, white-labeling, or SaaS / managed-service hosting | Requires a paid **NaJob Enterprise License** — contact **support@najobhr.com** or visit [najobhr.web.app](https://najobhr.web.app) |

See [`LICENSE`](./LICENSE) for complete legal terms.
