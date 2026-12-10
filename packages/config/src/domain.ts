export interface NigerianLocation {
  readonly code: string;
  readonly name: string;
  readonly region: string;
  readonly isInternational?: boolean;
}

export const NIGERIAN_LOCATIONS = [
  { code: "NG-AB", name: "Abia", region: "South East" },
  { code: "NG-AD", name: "Adamawa", region: "North East" },
  { code: "NG-AK", name: "Akwa Ibom", region: "South South" },
  { code: "NG-AN", name: "Anambra", region: "South East" },
  { code: "NG-BA", name: "Bauchi", region: "North East" },
  { code: "NG-BY", name: "Bayelsa", region: "South South" },
  { code: "NG-BE", name: "Benue", region: "North Central" },
  { code: "NG-BO", name: "Borno", region: "North East" },
  { code: "NG-CR", name: "Cross River", region: "South South" },
  { code: "NG-DE", name: "Delta", region: "South South" },
  { code: "NG-EB", name: "Ebonyi", region: "South East" },
  { code: "NG-ED", name: "Edo", region: "South South" },
  { code: "NG-EK", name: "Ekiti", region: "South West" },
  { code: "NG-EN", name: "Enugu", region: "South East" },
  { code: "NG-FC", name: "Abuja (FCT)", region: "North Central" },
  { code: "NG-GO", name: "Gombe", region: "North East" },
  { code: "NG-IM", name: "Imo", region: "South East" },
  { code: "NG-JI", name: "Jigawa", region: "North West" },
  { code: "NG-KD", name: "Kaduna", region: "North West" },
  { code: "NG-KN", name: "Kano", region: "North West" },
  { code: "NG-KT", name: "Katsina", region: "North West" },
  { code: "NG-KE", name: "Kebbi", region: "North West" },
  { code: "NG-KO", name: "Kogi", region: "North Central" },
  { code: "NG-KW", name: "Kwara", region: "North Central" },
  { code: "NG-LA", name: "Lagos", region: "South West" },
  { code: "NG-NA", name: "Nasarawa", region: "North Central" },
  { code: "NG-NI", name: "Niger", region: "North Central" },
  { code: "NG-OG", name: "Ogun", region: "South West" },
  { code: "NG-ON", name: "Ondo", region: "South West" },
  { code: "NG-OS", name: "Osun", region: "South West" },
  { code: "NG-OY", name: "Oyo", region: "South West" },
  { code: "NG-PL", name: "Plateau", region: "North Central" },
  { code: "NG-RI", name: "Rivers", region: "South South" },
  { code: "NG-SO", name: "Sokoto", region: "North West" },
  { code: "NG-TA", name: "Taraba", region: "North East" },
  { code: "NG-YO", name: "Yobe", region: "North East" },
  { code: "NG-ZA", name: "Zamfara", region: "North West" },
  { code: "INTL", name: "International / Remote", region: "Global", isInternational: true },
] as const satisfies readonly NigerianLocation[];

export const LOCATION_NAMES = NIGERIAN_LOCATIONS.map((loc) => loc.name) as readonly string[];
export const LOCATION_CODES = NIGERIAN_LOCATIONS.map((loc) => loc.code) as readonly string[];

const LOCATION_ALIAS_MAP = new Map<string, string>([
  ...NIGERIAN_LOCATIONS.flatMap((loc): Array<[string, string]> => [
    [loc.name.toLowerCase(), loc.name],
    [loc.code.toLowerCase(), loc.name],
  ]),
  ["abuja", "Abuja (FCT)"],
  ["fct", "Abuja (FCT)"],
  ["fct abuja", "Abuja (FCT)"],
  ["abuja fct", "Abuja (FCT)"],
  ["federal capital territory", "Abuja (FCT)"],
  ["port harcourt", "Rivers"],
  ["lagos state", "Lagos"],
  ["remote", "International / Remote"],
  ["international", "International / Remote"],
  ["global", "International / Remote"],
  ["diaspora", "International / Remote"],
]);

export function normalizeLocation(query: string): string | null {
  const cleaned = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) return null;
  return LOCATION_ALIAS_MAP.get(cleaned) ?? null;
}

export const INDUSTRIES = [
  "Technology & Software",
  "Banking, Finance & FinTech",
  "Oil, Gas & Energy",
  "Telecommunications",
  "Manufacturing & FMCG",
  "Healthcare & Pharmaceuticals",
  "Construction & Real Estate",
  "Agriculture & Agribusiness",
  "Education & Training",
  "Logistics, Supply Chain & Maritime",
  "Media, Marketing & Creative",
  "Professional Services & Consulting",
  "Hospitality, Tourism & Aviation",
  "Retail & E-Commerce",
  "Public Sector, NGO & Development",
  "Mining & Solid Minerals",
  "Legal & Compliance",
] as const;

export type Industry = (typeof INDUSTRIES)[number];

export const EXPERIENCE_LEVELS = ["ENTRY", "MID", "SENIOR", "EXECUTIVE"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  ENTRY: "Entry / Graduate & NYSC",
  MID: "Mid-Level",
  SENIOR: "Senior",
  EXECUTIVE: "Executive / Director",
};

export const EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "PART_TIME",
  "CONTRACT",
  "INTERNSHIP",
  "NYSC",
  "TEMPORARY",
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE", "INTERNATIONAL"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const SALARY_PERIODS = ["MONTHLY", "ANNUAL"] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const CURRENCIES = ["NGN", "USD", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_META: Record<
  Currency,
  { readonly symbol: string; readonly name: string; readonly minorUnitFactor: number }
> = {
  NGN: { symbol: "₦", name: "Nigerian Naira", minorUnitFactor: 100 },
  USD: { symbol: "$", name: "US Dollar", minorUnitFactor: 100 },
  GBP: { symbol: "£", name: "British Pound", minorUnitFactor: 100 },
};

export const COMPANY_SIZES = [
  "SME_1_10",
  "SME_11_50",
  "MID_51_250",
  "ENTERPRISE_250_PLUS",
] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export const CV_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const CV_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;
