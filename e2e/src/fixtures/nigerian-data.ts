import { uniqueEmail, uniqueId, uniquePhone } from '../helpers/api-client';

export const NIGERIAN_STATES = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'FCT Abuja',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
] as const;

export const EXTRA_WORK_LOCATIONS = ['Remote', 'International'] as const;

export const ALL_JOB_LOCATIONS = [
  ...NIGERIAN_STATES,
  ...EXTRA_WORK_LOCATIONS,
] as const;

export const NIGERIAN_INDUSTRIES = [
  'Fintech & Banking',
  'Oil, Gas & Energy',
  'Telecommunications & ICT',
  'Agriculture & Agrotech',
  'Healthcare & Pharmaceuticals',
  'Manufacturing & FMCG',
  'Logistics & Supply Chain',
  'Construction & Real Estate',
  'Education & EdTech',
  'Retail & E-Commerce',
  'Legal, Advisory & Professional Services',
  'Media, Creative & Hospitality',
] as const;

export const WORK_MODES = ['ONSITE', 'HYBRID', 'REMOTE', 'INTERNATIONAL'] as const;
export const EMPLOYMENT_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
  'GRADUATE_TRAINEE',
] as const;
export const EXPERIENCE_LEVELS = [
  'ENTRY',
  'JUNIOR',
  'MID',
  'SENIOR',
  'LEAD',
  'EXECUTIVE',
] as const;

export const NGN_SALARY_BANDS = [
  { label: 'Entry / NYSC (NGN 80k - 150k)', min: 80_000, max: 150_000, currency: 'NGN' },
  { label: 'Junior (NGN 150k - 350k)', min: 150_000, max: 350_000, currency: 'NGN' },
  { label: 'Mid-Level (NGN 350k - 750k)', min: 350_000, max: 750_000, currency: 'NGN' },
  { label: 'Senior (NGN 750k - 1.5M)', min: 750_000, max: 1_500_000, currency: 'NGN' },
  { label: 'Executive (NGN 1.5M+)', min: 1_500_000, max: 5_000_000, currency: 'NGN' },
] as const;

export const CAREER_SERVICES_CATALOG_EXPECTATIONS = [
  {
    key: 'cv-writing-optimisation',
    titleKeywords: ['cv writing', 'optimisation', 'optimization'],
    samplePriceNgn: 25_000,
  },
  {
    key: 'ats-friendly-cv',
    titleKeywords: ['ats', 'ats-friendly'],
    samplePriceNgn: 30_000,
  },
  {
    key: 'cover-letter',
    titleKeywords: ['cover letter'],
    samplePriceNgn: 15_000,
  },
  {
    key: 'linkedin-optimisation',
    titleKeywords: ['linkedin'],
    samplePriceNgn: 25_000,
  },
  {
    key: 'interview-coaching',
    titleKeywords: ['interview', 'coaching'],
    samplePriceNgn: 35_000,
  },
  {
    key: 'career-counselling',
    titleKeywords: ['career counselling', 'career counseling', 'counselling'],
    samplePriceNgn: 20_000,
  },
] as const;

export const SME_EMPLOYER_PRESETS = [
  {
    companyName: 'ZoboPay Microfinance Services Ltd',
    industry: 'Fintech & Banking',
    state: 'Lagos',
    city: 'Ikeja',
    companySize: '11-50',
    cacNumber: 'RC-1842901',
  },
  {
    companyName: 'Aso AgroProcessing Ventures',
    industry: 'Agriculture & Agrotech',
    state: 'FCT Abuja',
    city: 'Wuse II',
    companySize: '1-10',
    cacNumber: 'BN-3920144',
  },
] as const;

export const ENTERPRISE_EMPLOYER_PRESETS = [
  {
    companyName: 'Atlantic Energy & Infrastructure Plc',
    industry: 'Oil, Gas & Energy',
    state: 'Rivers',
    city: 'Port Harcourt',
    companySize: '500+',
    cacNumber: 'RC-412008',
  },
  {
    companyName: 'NaijaTel Communications Group',
    industry: 'Telecommunications & ICT',
    state: 'Lagos',
    city: 'Victoria Island',
    companySize: '500+',
    cacNumber: 'RC-529104',
  },
] as const;

export const CANDIDATE_PROFILE_PRESETS = [
  {
    fullName: 'Chidi Okafor',
    headline: 'Senior Full-Stack TypeScript & FinTech Engineer',
    location: 'Lagos',
    experienceLevel: 'SENIOR',
    skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Paystack Integration', 'Next.js'],
    expectedSalaryNgn: 950_000,
  },
  {
    fullName: 'Amina Bello',
    headline: 'Human Resources & Talent Operations Specialist',
    location: 'FCT Abuja',
    experienceLevel: 'MID',
    skills: ['HR Policies', 'Employee Onboarding', 'NDPA Compliance', 'Payroll'],
    expectedSalaryNgn: 450_000,
  },
  {
    fullName: 'Tunde Adeyemi',
    headline: 'Supply Chain & FMCG Operations Coordinator',
    location: 'Ogun',
    experienceLevel: 'MID',
    skills: ['Inventory Control', 'Fleet Dispatch', 'Procurement', 'SAP'],
    expectedSalaryNgn: 400_000,
  },
] as const;

export interface NdpaConsentPayload {
  privacyNotice: boolean;
  talentNetwork: boolean;
  jobAlerts: boolean;
  marketing?: boolean;
}

export function buildNdpaConsentPayload(
  overrides: Partial<NdpaConsentPayload> = {},
): NdpaConsentPayload {
  return {
    privacyNotice: true,
    talentNetwork: false,
    jobAlerts: true,
    ...overrides,
  };
}

export function buildCandidateRegistration(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('cand');
  return {
    email: uniqueEmail('candidate'),
    password: `Xjobs#${id}Pass99!`,
    fullName: `Adaeze Nwosu (${id})`,
    phone: uniquePhone(),
    role: 'CANDIDATE',
    location: 'Lagos',
    consents: buildNdpaConsentPayload(),
    ...overrides,
  };
}

export function buildEmployerRegistration(
  tier: 'sme' | 'enterprise' = 'sme',
  overrides: Record<string, unknown> = {},
) {
  const id = uniqueId(tier);
  const preset =
    tier === 'enterprise'
      ? ENTERPRISE_EMPLOYER_PRESETS[0]
      : SME_EMPLOYER_PRESETS[0];

  return {
    email: uniqueEmail(`employer-${tier}`),
    password: `Xjobs#${id}Emp99!`,
    fullName: `${preset.companyName} Admin (${id})`,
    companyName: `${preset.companyName} ${id}`,
    industry: preset.industry,
    location: preset.state,
    city: preset.city,
    companySize: preset.companySize,
    cacNumber: preset.cacNumber,
    phone: uniquePhone(),
    role: 'EMPLOYER',
    consents: buildNdpaConsentPayload({ jobAlerts: false }),
    ...overrides,
  };
}

export function buildJobPosting(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('job');
  const resolvedCurrency =
    typeof overrides.salaryCurrency === 'string'
      ? overrides.salaryCurrency
      : typeof overrides.currency === 'string'
        ? overrides.currency
        : 'NGN';
  return {
    title: `Backend Software Engineer (${id})`,
    summary: `Build resilient Nigerian FinTech payment and recruitment systems (${id}).`,
    description:
      'Design scalable REST APIs, PostgreSQL schemas, and low-bandwidth mobile endpoints for Nigerian SMEs and enterprises.',
    requirements:
      '3+ years building TypeScript REST APIs, PostgreSQL schemas, and production Nigerian enterprise systems.',
    industry: 'Fintech & Banking',
    location: 'Lagos',
    workMode: 'HYBRID',
    employmentType: 'FULL_TIME',
    experienceLevel: 'MID',
    salaryMin: 450_000,
    salaryMax: 850_000,
    salaryCurrency: resolvedCurrency,
    salaryPeriod: 'MONTHLY',
    currency: resolvedCurrency,
    ...overrides,
  };
}

export function buildCareerServiceOrder(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('order');
  return {
    serviceSlug: 'ats-friendly-cv',
    notes: `Target Lagos & Remote FinTech engineering roles (${id})`,
    targetRole: 'Senior Backend Engineer',
    paymentProvider: 'SANDBOX',
    ...overrides,
  };
}

export function buildAcademyEnquiry(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('acad-enq');
  return {
    fullName: `Ibrahim Musa (${id})`,
    email: uniqueEmail('academy'),
    phone: uniquePhone(),
    organisation: `Kano Digital SME (${id})`,
    trainingArea: 'Digital & Tech Skills',
    deliveryMode: 'HYBRID',
    participantCount: 15,
    message: 'Requesting corporate cohort syllabus and certificate of completion details.',
    ...overrides,
  };
}

export function buildAcademyBooking(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('acad-book');
  return {
    fullName: `Ngozi Eze (${id})`,
    email: uniqueEmail('academy-book'),
    phone: uniquePhone(),
    programSlug: 'hr-compliance-nigeria',
    deliveryMode: 'VIRTUAL',
    preferredDate: '2026-12-15',
    attendees: 10,
    notes: `Cohort booking enquiry (${id})`,
    ...overrides,
  };
}

export function buildHrSolutionsEnquiry(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('hr-enq');
  return {
    contactName: `Folake Balogun (${id})`,
    email: uniqueEmail('hr'),
    phone: uniquePhone(),
    companyName: `Mainland Logistics SME (${id})`,
    companySize: '11-50',
    serviceFocus: 'Employee Handbook & HR Policies',
    message: 'Need Nigerian Labour Act & NDPA compliant employee handbook setup.',
    ...overrides,
  };
}

export function buildHrSolutionsBooking(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('hr-book');
  return {
    contactName: `Damilola Ogunleye (${id})`,
    email: uniqueEmail('hr-book'),
    phone: uniquePhone(),
    companyName: `West Coast Manufacturing Plc (${id})`,
    packageSlug: 'enterprise-workforce-planning',
    preferredDate: '2026-12-18',
    headcount: 250,
    notes: `Enterprise workforce & performance management consultation (${id})`,
    ...overrides,
  };
}

export function buildPartnershipEnquiry(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('part-enq');
  return {
    contactName: `Emeka Onyeama (${id})`,
    email: uniqueEmail('partner'),
    phone: uniquePhone(),
    organisation: `Nigerian University Career Centre (${id})`,
    partnershipTier: 'INSTITUTIONAL_TRAINING',
    message: 'Exploring campus employability and talent pipeline partnership with BVODAC Ltd.',
    ...overrides,
  };
}

export function buildPartnershipBooking(overrides: Record<string, unknown> = {}) {
  const id = uniqueId('part-book');
  return {
    contactName: `Sadiq Abdullahi (${id})`,
    email: uniqueEmail('partner-book'),
    phone: uniquePhone(),
    organisation: `Northern SME Chamber (${id})`,
    tierSlug: 'enterprise-hiring-partner',
    preferredDate: '2026-12-20',
    notes: `Strategic partnership discovery session (${id})`,
    ...overrides,
  };
}
