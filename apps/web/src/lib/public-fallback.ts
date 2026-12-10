import { BRAND_CONFIG } from "@xjobs/config";
import type { PrivacyNoticeDto, PublicContentDto } from "@xjobs/contracts";

export const FALLBACK_PUBLIC_CONTENT: PublicContentDto = {
  pricing: [
    {
      tier: "SME Free",
      segment: "Small & Growing Nigerian Businesses",
      priceLabel: "₦0 / month",
      features: [
        "Verified Nigerian employer onboarding",
        "1 active job listing per cycle",
        "Structured applicant inbox",
      ],
    },
    {
      tier: "SME Growth",
      segment: "Scaling SMEs across Nigeria",
      priceLabel: "₦45,000 / month",
      features: [
        "Up to 10 active job listings",
        "Priority placement across state and remote feeds",
        "Direct talent shortlisting & interview notes",
      ],
    },
    {
      tier: "Enterprise Pro",
      segment: "Large Industries & Multi-Site Corporates",
      priceLabel: "₦180,000 / month",
      features: [
        "Unlimited job listings and multi-location hiring",
        "Bulk & project-based recruitment desk",
        "Dedicated account support and custom billing invoices",
      ],
    },
  ],
  faq: [
    {
      question: `Who operates ${BRAND_CONFIG.productName}?`,
      answer: `${BRAND_CONFIG.productName} is ${BRAND_CONFIG.attribution}. It is built for Nigerian candidates, SMEs, and large industrial employers.`,
    },
    {
      question: "How are employers verified before posting jobs?",
      answer:
        "Employers submit their CAC registration number, contact officer details, and optional TIN for compliance review before live vacancies are published.",
    },
    {
      question: "How does NDPA 2023 compliance protect my personal data?",
      answer:
        "Consents are unbundled and explicit. Candidates can withdraw Talent Network or Job Alert consent anytime or request self-service account erasure.",
    },
  ],
  aboutBvodac: {
    headline: `${BRAND_CONFIG.productName} — ${BRAND_CONFIG.attribution}`,
    summary: `${BRAND_CONFIG.productName} connects vetted Nigerian employers—from fast-growing SMEs to large industrial enterprises—with verified local and diaspora-ready talent, supported by practical career services, workforce training, and HR advisory.`,
    mission:
      "Deliver reliable, transparent, low-bandwidth recruitment and workforce development across all 36 states, Abuja (FCT), and remote global roles.",
    ownershipStatement: `Owned and governed by ${BRAND_CONFIG.legalEntity} with independent role-based security, auditable payment workflows, and Nigerian Data Protection Act (NDPA 2023) compliance.`,
  },
  terms: {
    version: "1.0.0",
    updatedAt: "2026-01-15",
    summary: `All candidates, employers, and service buyers on ${BRAND_CONFIG.productName} agree to lawful recruitment practices, accurate KYB/profile disclosures, and ${BRAND_CONFIG.legalEntity} governance policies.`,
  },
};

export const FALLBACK_PRIVACY_NOTICE: PrivacyNoticeDto = {
  version: "1.0.0",
  effectiveDate: "2026-01-15",
  controller: BRAND_CONFIG.legalEntity,
  privacyEmail: BRAND_CONFIG.privacyEmail,
  summary: `${BRAND_CONFIG.legalEntity} processes personal data on ${BRAND_CONFIG.productName} in compliance with the Nigeria Data Protection Act (NDPA) 2023.`,
  lawfulBases: [
    "Explicit, unbundled user consent for account registration, optional Talent Network visibility, and Job Alerts.",
    "Contract performance for job applications, career service delivery, and employer subscriptions.",
    "Legal and statutory obligations for verified employer KYB records and sequential tax/payment invoices.",
  ],
  retentionSchedule: [
    {
      category: "Candidate Profiles, CVs & Job Applications",
      period: "Active account lifetime or until self-service erasure",
      basis: "Consent & Contract Performance",
    },
    {
      category: "Financial Invoices & Payment Reconciliation Records",
      period: "7 years (anonymized upon account deletion)",
      basis: "Nigerian Statutory & Tax Compliance",
    },
    {
      category: "Security & Audit Trails",
      period: "24 months",
      basis: "Legitimate Interest & Platform Integrity",
    },
  ],
  subjectRights: [
    "Right to be informed and inspect your stored profile, consents, and application records.",
    "Right to withdraw optional consents (Talent Network, Job Alerts, Marketing) at any time.",
    "Right to self-service account deletion and personal data erasure.",
  ],
};
