export const BRAND_CONFIG = {
  productName: "NaJob HR",
  logoName: "NaJob",
  shortCode: "NJ",
  logoTagline: "Work, sorted.",
  legalEntity: "NaJob HR",
  attribution: "Nigeria's Workforce & HR Platform",
  communityHashtag: "#NaJobTalent",
  certificatePrefix: "NAJOB-CERT",
  tagline: "The operating system for Nigerian work.",
  launchCopy: {
    heroHook: "Running a team in Nigeria? Na job. Running payroll? No stress.",
    welcomeLine: "HR no suppose hard. Welcome to NaJob HR.",
    originNote:
      "In Nigerian Pidgin, “Na job o” means hard work—NaJob HR flips the script so hiring, HRIS, attendance, and payroll run without stress.",
  },
  stacks: {
    core: {
      code: "NJ Core",
      byTitle: "NJ Core by NaJob",
      pipeTitle: "NaJob | NJ Core",
      title: "Core HRIS & People Operations",
      summary: "Employee records, onboarding, leave, shifts, and org charts (HRIS).",
      href: "/hr-solutions#nj-core",
    },
    pay: {
      code: "NJ Pay",
      byTitle: "NJ Pay by NaJob",
      pipeTitle: "NaJob | NJ Pay",
      title: "Statutory Payroll & Remittances",
      summary: "Salaries, PAYE tax, PenCom pensions, NHF, and statutory remittances.",
      href: "/hr-solutions#nj-pay",
    },
    hire: {
      code: "NJ Hire",
      byTitle: "NJ Hire by NaJob",
      pipeTitle: "NaJob | NJ Hire",
      title: "Recruitment & Applicant Tracking",
      summary: "Job postings, applicant tracking (ATS), and candidate screening.",
      href: "/jobs",
    },
    pulse: {
      code: "NJ Pulse",
      byTitle: "NJ Pulse by NaJob",
      pipeTitle: "NaJob | NJ Pulse",
      title: "Performance, OKRs & Engagement",
      summary: "Performance reviews, KPIs/OKRs, and employee engagement.",
      href: "/talent",
    },
    flex: {
      code: "NJ Flex",
      altCode: "NJ Vault",
      byTitle: "NJ Flex by NaJob",
      pipeTitle: "NaJob | NJ Flex",
      title: "Earned Wage Access & Staff Benefits",
      summary: "Earned wage access (salary advances), staff loans, and benefits.",
      href: "/hr-solutions#nj-flex",
    },
    time: {
      code: "NJ Time",
      byTitle: "NJ Time by NaJob",
      pipeTitle: "NaJob | NJ Time",
      title: "Biometric & Geofenced Attendance",
      summary: "Biometric/geofenced clock-ins and attendance for frontline or hybrid teams.",
      href: "/hr-solutions#nj-time",
    },
  },
  supportEmail: "support@najobhr.com",
  privacyEmail: "privacy@najobhr.com",
  domains: {
    web: "https://najobhr.web.app",
    api: "https://najobhr-api.web.app",
    admin: "https://najobhr-admin.web.app",
  },
  mobile: {
    appId: "com.bvodac.xjobs",
    scheme: "xjobs",
  },
  defaultLocale: "en-NG",
  defaultCurrency: "NGN",
} as const;

export type NajobStacks = typeof BRAND_CONFIG.stacks;
export type NajobStackKey = keyof NajobStacks;

export function formatStackTitle(key: NajobStackKey, style: "by" | "pipe" = "by"): string {
  return style === "pipe" ? BRAND_CONFIG.stacks[key].pipeTitle : BRAND_CONFIG.stacks[key].byTitle;
}

export const BVODAC_PALETTE = {
  navy: "#14274E",
  crimson: "#D52D3A",
  white: "#FFFFFF",
  surfaceMuted: "#F3F5F8",
  slate: "#64748B",
  ink: "#252B36",
} as const;

// Strictly derived semantic tokens — zero green or teal
export const SEMANTIC_COLORS = {
  primary: BVODAC_PALETTE.navy,
  primaryHover: "#0F1E3D",
  accent: BVODAC_PALETTE.crimson,
  accentHover: "#B8222E",
  background: BVODAC_PALETTE.white,
  surfaceMuted: BVODAC_PALETTE.surfaceMuted,
  textPrimary: BVODAC_PALETTE.ink,
  textMuted: BVODAC_PALETTE.slate,
  border: "#E2E8F0",
  successBg: "#E8EDF5",
  successText: "#14274E",
  warningBg: "#FEF3C7",
  warningText: "#B45309",
  dangerBg: "#FEE2E2",
  dangerText: "#D52D3A",
  infoBg: "#EFF6FF",
  infoText: "#1E3A8A",
} as const;

export const TYPOGRAPHY = {
  headingFont: "Poppins",
  bodyFont: "Inter",
  headingFontStack: '"Poppins", ui-sans-serif, system-ui, sans-serif',
  bodyFontStack: '"Inter", ui-sans-serif, system-ui, sans-serif',
} as const;

export const FEATURE_FLAGS = {
  academyLmsFullMode: false,
  hrSolutionsSelfServeBilling: false,
  partnershipsPortalV2: false,
} as const;

export type BrandConfig = typeof BRAND_CONFIG;
export type BvodacPalette = typeof BVODAC_PALETTE;
export type SemanticColors = typeof SEMANTIC_COLORS;
export type TypographyConfig = typeof TYPOGRAPHY;
export type FeatureFlags = typeof FEATURE_FLAGS;
