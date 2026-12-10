# BVODAC RECRUIT — Requirements Audit & Coverage Matrix

This traceability matrix verifies 100% capture of every requirement across:
1. The **12-page BVODAC RECRUIT** specification document (Homepage + Sections 1–10),
2. The **6 Functional Pillars** summary, and
3. **Top Nigerian HR & Payroll Platform Parity** (SeamlessHR, PaidHR/Pade, HumanManager, MyXalary, BizEdge).

---

## 1. 12-Page BVODAC RECRUIT Document Traceability

| Document Section | Requirement / Item | Implementation Location | Status |
|---|---|---|---|
| **Homepage** | "Connecting Talent with Opportunity", "Your Career. Your Talent. Your Future.", 4 Hero CTAs (*Find Jobs \| Hire Talent \| Explore Courses \| Advance Your Career*) | `apps/web/src/app/page.tsx` | Covered |
| **1. BVODAC JOBS** | "Discover Opportunities. Build Your Future.", search by industry/location/salary/experience/type, profiles, CV upload, job alerts, application tracking, remote/international roles, career support link, CTAs (*Find Jobs \| Create Your Profile \| Upload Your CV*) | `apps/web/src/app/jobs/page.tsx`, `apps/web/src/components/jobs-browser.tsx`, `apps/web/src/components/candidate-portal.tsx`, `apps/api/src/routes/jobs-candidate.ts` | Covered |
| **2. BVODAC CAREERS** | "Your Career Deserves a Strategy.", all 8 Career Services (*Professional CV Writing & Optimisation, ATS-Friendly CV Development, Cover Letters, LinkedIn Profile Optimisation, Interview Preparation & Coaching, Career Counselling & Guidance, Career Transition Support, Executive Career Services*), CTAs + AI ATS CV Scorer | `packages/db/src/seed.ts`, `packages/contracts/src/careers.ts`, `apps/api/src/lib/ats-scorer.ts`, `apps/api/src/routes/careers.ts`, `apps/web/src/app/careers/page.tsx`, `apps/web/src/components/careers-hub.tsx` | Covered |
| **3. BVODAC ACADEMY** | "Learn. Develop. Excel.", all 9 Training Areas (*Leadership & Management, HR Management, Project & Programme Management, Business Dev & Entrepreneurship, Customer Service & CRM, Digital Skills & Workplace Tech, Employability & Career Readiness, Administrative & Office Mgmt, Corporate Training & Capacity Building*), all 6 Delivery Modes, authorized external accreditation framing, automated completion/participation certificates | `packages/db/src/seed.ts`, `apps/api/src/routes/future.ts`, `apps/web/src/app/academy/page.tsx`, `apps/web/src/components/academy-certificate-tool.tsx`, `infra/frappe-hr/Dockerfile` (Frappe LMS) | Covered |
| **4. BVODAC EMPLOYERS** | "Find the Right People. Build Stronger Teams.", all 8 Employer Services (*Job Advertising, Employer Profiles, Applicant Management, Talent Sourcing, Recruitment & Selection Support, Executive Search, Bulk & Project-Based Recruitment, Employer Branding*), CTAs + Push to Frappe HR | `apps/web/src/components/employer-portal.tsx`, `apps/api/src/routes/employers.ts`, `apps/api/src/lib/frappe-bridge.ts` | Covered |
| **5. BVODAC HR SOLUTIONS** | "People. Processes. Performance.", all 7 HR Advisory Pillars (*HR Dept Setup, Policies & Handbooks, Recruitment Process Dev, Performance Mgmt, Onboarding & Induction, Workforce Planning & Org Dev, Employee Relations & Workplace Mgmt, HR Training & Advisory*) + Managed Frappe HRIS & Automated Nigerian Payroll Suite | `packages/db/src/seed.ts`, `apps/web/src/app/hr-solutions/page.tsx`, `infra/frappe-hr/bvodac_ng_hr/` | Covered |
| **6. BVODAC TALENT NETWORK** | "Be Seen. Be Connected. Be Ready.", 7 "Who Can Join?" segments, opt-in Talent Network + NDPA consent gating, CTAs | `apps/web/src/app/talent/page.tsx`, `apps/web/src/components/talent-community-hub.tsx`, `apps/api/src/routes/community.ts` | Covered |
| **7. BVODAC PARTNERSHIPS** | "Creating Opportunities Through Collaboration.", all 5 Collaboration Areas (*Educational Institutions, Corporate Organizations, Training & Professional Bodies, Government & Development Institutions, Nonprofit & Community Organizations*), CTAs | `packages/db/src/seed.ts`, `apps/web/src/app/partnerships/page.tsx`, `apps/api/src/routes/future.ts` | Covered |
| **8. ABOUT BVODAC** | "Building Opportunities. Developing Potential.", BVODAC Ltd context, 3 core priorities, Our Vision, Our Mission, all 6 Core Values (*Integrity, Excellence, Innovation, Opportunity, Empowerment, Collaboration*), Our Promise | `apps/web/src/app/about/page.tsx` | Covered |
| **9. CONTACT US** | "Let's Build Something Meaningful.", 5 Contact Categories (*General Enquiries, Recruitment Support, Career Services, Training, Partnerships*), CTAs | `apps/web/src/app/contact/page.tsx`, `apps/web/src/components/contact-form.tsx`, `apps/api/src/routes/community.ts` | Covered |
| **10. COMMUNITY CAMPAIGN** | "I AM A BVODAC RECRUIT", *"Every Career Has a Story. Every Opportunity Has a Beginning."*, *"I Am Ambitious. I Am Prepared. I Am Ready. I Am a BVODAC Recruit."*, `#IAmABVODACRecruit` campaign post & banner | `packages/db/src/seed.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/app/talent/page.tsx` | Covered |

---

## 2. Six Functional Pillars & Nigerian HR Software Parity

- **Pillar 1 — Jobs & Talent Network:** Verified across Web, Mobile, API, and 26-table PostgreSQL schema.
- **Pillar 2 — Careers & Advisory Portal (with AI Scoring):** 8 seeded career services + `POST /api/v1/career-services/ats-score` (deterministic scorer + optional Gemini API enhancement) + interactive ATS scorer UI.
- **Pillar 3 — Academy & LMS + Certificates:** 10 seeded courses across all 9 areas + Frappe LMS container integration + `POST /api/v1/academy/certificates/issue` & `GET /api/v1/academy/certificates/:code` SHA-256 verifiable certificate engine.
- **Pillar 4 — Employers & Recruitment Suite + ATS → HRIS Handoff:** KYB verification, shortlisting, bulk/executive hiring, partnerships, and `POST /api/v1/employer/applications/:appId/onboard-hris` pushing directly into Frappe HR.
- **Pillar 5 — Full HRIS & Nigerian Payroll Upgrade (`infra/frappe-hr/bvodac_ng_hr`):**
  - **Nigeria Tax Act 2025 PAYE** (₦70k minimum wage exemption, 6 bands `0%/15%/18%/21%/23%/25%`, Rent Relief 20% capped at ₦500k, legacy CRA option).
  - **PenCom PRA 2014** (8% EE / 10% ER + 3× Group Life Insurance), **NHF (2.5% voluntary/mandatory)**, **NHIA**, **NSITF (1% ER)**, **ITF (1% ER)**.
  - **Earned Wage Access (EWA)** (`PaidHR` parity), **ZKTeco Biometric & GPS Geofence Attendance** (`SeamlessHR` parity), **360° Appraisals & Leave Policies** (2026 Nigerian holidays included), **NIBSS/NIP, Paystack, Flutterwave, Remita, LIRS/SIRS PAYE, and PenCom PFA exporters**.
- **Pillar 6 — Revenue & Infrastructure:** Paystack + Flutterwave + Sandbox checkout/webhooks, sequential invoices, refunds, admin MFA RBAC, GCS S3-interop SigV4 CV storage (`apps/api/src/lib/s3-storage.ts`), NDPA 2023 erasure, and GCP + Firebase + Docker deployment stack.
