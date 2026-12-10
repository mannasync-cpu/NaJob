import { randomBytes, scryptSync } from "node:crypto";
import { BRAND_CONFIG } from "@xjobs/config";
import { eq } from "drizzle-orm";
import type { XjobsDatabase } from "./client.js";
import {
  academyPrograms,
  candidateProfiles,
  careerServices,
  communityPosts,
  employers,
  hrPackages,
  jobs,
  partnershipTiers,
  talentProfiles,
  userConsents,
  users,
} from "./schema/index.js";

function hashPasswordScrypt(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export interface SeedOptions {
  allowInProduction?: boolean;
  defaultDevPassword?: string;
}

export interface SeedSummary {
  usersCount: number;
  employersCount: number;
  jobsCount: number;
  careerServicesCount: number;
  academyProgramsCount: number;
  hrPackagesCount: number;
  partnershipTiersCount: number;
  talentProfilesCount: number;
  communityPostsCount: number;
}

export async function seedDatabase(
  db: XjobsDatabase,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  if (process.env.NODE_ENV === "production" && !options.allowInProduction) {
    throw new Error("Refusing to seed dev/test fixture accounts in NODE_ENV=production");
  }

  const devPass = options.defaultDevPassword ?? "BvodacSeed!2026";
  const privacyVersion = "1.0.0";
  const product = BRAND_CONFIG.productName;
  const entity = BRAND_CONFIG.legalEntity;

  const userSpecs = [
    {
      email: "superadmin@bvodac.internal",
      fullName: "Olumide Adeyemi (Owner)",
      phone: "+2348010000001",
      role: "SUPER_ADMIN",
    },
    {
      email: "moderator@bvodac.internal",
      fullName: "Chidinma Eze",
      phone: "+2348010000002",
      role: "MODERATOR",
    },
    {
      email: "support@bvodac.internal",
      fullName: "Tunde Bakare",
      phone: "+2348010000003",
      role: "SUPPORT",
    },
    {
      email: "finance@bvodac.internal",
      fullName: "Amina Ibrahim",
      phone: "+2348010000004",
      role: "FINANCE_ADMIN",
    },
    {
      email: "devops@bvodac.internal",
      fullName: "Kelechi Okafor",
      phone: "+2348010000005",
      role: "DEVELOPER_OPS",
    },
    {
      email: "adaeze.candidate@example.ng",
      fullName: "Adaeze Nwachukwu",
      phone: "+2348021112233",
      role: "CANDIDATE",
    },
    {
      email: "musa.talent@example.ng",
      fullName: "Musa Abdullahi",
      phone: "+2348021112244",
      role: "CANDIDATE",
    },
    {
      email: "talent@vifintech.example.ng",
      fullName: "Funke Adewale",
      phone: "+2348032223344",
      role: "EMPLOYER",
    },
    {
      email: "hr@ikejacloud.example.ng",
      fullName: "Emeka Obi",
      phone: "+2348032223355",
      role: "EMPLOYER",
    },
    {
      email: "people@phenergy.example.ng",
      fullName: "Tamuno Briggs",
      phone: "+2348032223366",
      role: "EMPLOYER",
    },
    {
      email: "ops@abujaagrifoods.example.ng",
      fullName: "Zainab Bello",
      phone: "+2348032223377",
      role: "EMPLOYER",
    },
  ] as const;

  const userIdsByEmail = new Map<string, string>();
  for (const spec of userSpecs) {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, spec.email))
      .limit(1);

    let userId = existing[0]?.id;
    if (!userId) {
      const inserted = await db
        .insert(users)
        .values({
          email: spec.email,
          passwordHash: hashPasswordScrypt(devPass),
          fullName: spec.fullName,
          phone: spec.phone,
          role: spec.role,
          status: "ACTIVE",
          mfaEnabled: false,
        })
        .returning({ id: users.id });
      userId = inserted[0]!.id;
    }
    userIdsByEmail.set(spec.email, userId);

    await db
      .insert(userConsents)
      .values({
        userId,
        consentType: "PRIVACY_NOTICE",
        version: privacyVersion,
        granted: true,
      })
      .onConflictDoNothing();
  }

  const candidateId = userIdsByEmail.get("adaeze.candidate@example.ng")!;
  const talent2Id = userIdsByEmail.get("musa.talent@example.ng")!;

  await db
    .insert(candidateProfiles)
    .values({
      userId: candidateId,
      headline: "Full-Stack TypeScript & FinTech Engineer",
      summary: "Building resilient payment and marketplace platforms across Lagos and remote teams.",
      location: "Lagos",
      skills: ["TypeScript", "Node.js", "PostgreSQL", "Next.js"],
      yearsExperience: 4,
      currentRole: "Software Engineer",
      preferredIndustries: ["Technology & Software", "Banking, Finance & FinTech"],
      expectedSalaryMin: 850000,
      expectedSalaryCurrency: "NGN",
    })
    .onConflictDoNothing();

  const employerSpecs = [
    {
      ownerEmail: "talent@vifintech.example.ng",
      companyName: "Victoria Island FinTech Ltd",
      slug: "victoria-island-fintech-ltd",
      industry: "Banking, Finance & FinTech",
      companySize: "ENTERPRISE_250_PLUS",
      website: "https://vifintech.example.ng",
      location: "Lagos",
      description: "Licensed Nigerian digital banking, treasury, and enterprise payments infrastructure provider.",
      cacNumber: "RC-1489201",
      tinNumber: "TIN-10492811-0001",
      contactPersonName: "Funke Adewale",
      contactPhone: "+2348032223344",
      verificationStatus: "VERIFIED",
      verifiedAt: new Date(),
      subscriptionTier: "ENTERPRISE_PRO",
    },
    {
      ownerEmail: "hr@ikejacloud.example.ng",
      companyName: "Ikeja Cloud & Logistics Ltd",
      slug: "ikeja-cloud-logistics-ltd",
      industry: "Technology & Software",
      companySize: "SME_11_50",
      website: "https://ikejacloud.example.ng",
      location: "Lagos",
      description: "SME fleet telemetry, warehouse automation, and cloud engineering consultancy in Ikeja.",
      cacNumber: "RC-2041190",
      tinNumber: "TIN-22918402-0001",
      contactPersonName: "Emeka Obi",
      contactPhone: "+2348032223355",
      verificationStatus: "VERIFIED",
      verifiedAt: new Date(),
      subscriptionTier: "SME_GROWTH",
    },
    {
      ownerEmail: "people@phenergy.example.ng",
      companyName: "Port Harcourt Energy & Engineering Plc",
      slug: "port-harcourt-energy-engineering-plc",
      industry: "Oil, Gas & Energy",
      companySize: "ENTERPRISE_250_PLUS",
      website: "https://phenergy.example.ng",
      location: "Rivers",
      description: "Downstream energy operations, HSE engineering, and industrial maintenance across the Niger Delta.",
      cacNumber: "RC-998120",
      tinNumber: "TIN-99210481-0001",
      contactPersonName: "Tamuno Briggs",
      contactPhone: "+2348032223366",
      verificationStatus: "VERIFIED",
      verifiedAt: new Date(),
      subscriptionTier: "ENTERPRISE_PRO",
    },
    {
      ownerEmail: "ops@abujaagrifoods.example.ng",
      companyName: "Abuja AgriFoods Cooperative Ltd",
      slug: "abuja-agrifoods-cooperative-ltd",
      industry: "Agriculture & Agribusiness",
      companySize: "SME_11_50",
      website: "https://abujaagrifoods.example.ng",
      location: "Abuja (FCT)",
      description: "Cold-chain aggregation and agro-processing network serving Abuja and northern corridors.",
      cacNumber: "RC-3108442",
      tinNumber: "TIN-31084421-0001",
      contactPersonName: "Zainab Bello",
      contactPhone: "+2348032223377",
      verificationStatus: "PENDING",
      verifiedAt: null,
      subscriptionTier: "SME_FREE",
    },
  ] as const;

  const employerIdsBySlug = new Map<string, string>();
  for (const spec of employerSpecs) {
    const existing = await db
      .select({ id: employers.id })
      .from(employers)
      .where(eq(employers.slug, spec.slug))
      .limit(1);

    let employerId = existing[0]?.id;
    if (!employerId) {
      const inserted = await db
        .insert(employers)
        .values({
          ownerUserId: userIdsByEmail.get(spec.ownerEmail)!,
          companyName: spec.companyName,
          slug: spec.slug,
          industry: spec.industry,
          companySize: spec.companySize,
          website: spec.website,
          location: spec.location,
          description: spec.description,
          cacNumber: spec.cacNumber,
          tinNumber: spec.tinNumber,
          contactPersonName: spec.contactPersonName,
          contactPhone: spec.contactPhone,
          verificationStatus: spec.verificationStatus,
          verifiedAt: spec.verifiedAt,
          subscriptionTier: spec.subscriptionTier,
          subscriptionStatus: "ACTIVE",
        })
        .returning({ id: employers.id });
      employerId = inserted[0]!.id;
    }
    employerIdsBySlug.set(spec.slug, employerId);
  }

  const viFintechId = employerIdsBySlug.get("victoria-island-fintech-ltd")!;
  const ikejaCloudId = employerIdsBySlug.get("ikeja-cloud-logistics-ltd")!;
  const phEnergyId = employerIdsBySlug.get("port-harcourt-energy-engineering-plc")!;

  const jobSpecs = [
    {
      employerId: viFintechId,
      title: "Senior TypeScript & Fastify Engineer",
      slug: "senior-typescript-fastify-engineer-lagos",
      description:
        "Design and scale high-throughput NGN settlement APIs, webhook processors, and ledger reconciliation tools.",
      requirements:
        "4+ years with TypeScript, Node.js, PostgreSQL, REST APIs, and cryptographic webhook verification.",
      industry: "Technology & Software",
      location: "Lagos",
      salaryMin: 950000,
      salaryMax: 1500000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "SENIOR",
      employmentType: "FULL_TIME",
      workMode: "HYBRID",
    },
    {
      employerId: viFintechId,
      title: "FinTech Compliance & Risk Analyst",
      slug: "fintech-compliance-risk-analyst-lagos",
      description:
        "Manage CBN regulatory reporting, NDPA data protection audits, and merchant KYB onboarding checks.",
      requirements:
        "3+ years in Nigerian banking/FinTech compliance, AML/KYC controls, and NDPA 2023 governance.",
      industry: "Banking, Finance & FinTech",
      location: "Lagos",
      salaryMin: 550000,
      salaryMax: 850000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "FULL_TIME",
      workMode: "ONSITE",
    },
    {
      employerId: phEnergyId,
      title: "HSE Field Operations Lead",
      slug: "hse-field-operations-lead-rivers",
      description:
        "Lead health, safety, and environmental compliance across Port Harcourt terminals and pipeline crews.",
      requirements:
        "NEBOSH certification, 5+ years upstream/downstream Nigerian oil and gas field leadership.",
      industry: "Oil, Gas & Energy",
      location: "Rivers",
      salaryMin: 800000,
      salaryMax: 1250000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "SENIOR",
      employmentType: "FULL_TIME",
      workMode: "ONSITE",
    },
    {
      employerId: ikejaCloudId,
      title: "Regional Supply Chain Coordinator",
      slug: "regional-supply-chain-coordinator-kano",
      description:
        "Coordinate Northern Nigeria fleet dispatch, cold-chain SLAs, and distributor inventory audits from Kano.",
      requirements:
        "B.Sc in Supply Chain or Logistics, 3+ years northern corridor fleet coordination experience.",
      industry: "Logistics, Supply Chain & Maritime",
      location: "Kano",
      salaryMin: 350000,
      salaryMax: 550000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "FULL_TIME",
      workMode: "ONSITE",
    },
    {
      employerId: phEnergyId,
      title: "FMCG Quality Assurance Supervisor",
      slug: "fmcg-quality-assurance-supervisor-ogun",
      description:
        "Oversee ISO 9001 quality gates, NAFDAC compliance documentation, and batch testing along the Ogun industrial corridor.",
      requirements:
        "Degree in Industrial Chemistry or Food Science, 3+ years manufacturing QA leadership.",
      industry: "Manufacturing & FMCG",
      location: "Ogun",
      salaryMin: 400000,
      salaryMax: 650000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "FULL_TIME",
      workMode: "ONSITE",
    },
    {
      employerId: viFintechId,
      title: "Monitoring, Evaluation & Policy Specialist",
      slug: "monitoring-evaluation-policy-specialist-abuja",
      description:
        "Deliver financial inclusion impact evaluations and public-sector stakeholder reports in Abuja (FCT).",
      requirements:
        "3+ years M&E experience with Nigerian development programmes, strong quantitative analysis.",
      industry: "Public Sector, NGO & Development",
      location: "Abuja (FCT)",
      salaryMin: 600000,
      salaryMax: 900000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "MID",
      employmentType: "CONTRACT",
      workMode: "HYBRID",
    },
    {
      employerId: ikejaCloudId,
      title: "NYSC Graduate Associate — Software & Product",
      slug: "nysc-graduate-associate-software-product-lagos",
      description:
        "Serving NYSC corps members collaborate with senior engineers on TypeScript web apps and product QA.",
      requirements:
        "Valid NYSC call-up letter for Lagos, foundational JavaScript/TypeScript and Git skills.",
      industry: "Technology & Software",
      location: "Lagos",
      salaryMin: 120000,
      salaryMax: 180000,
      salaryCurrency: "NGN",
      salaryPeriod: "MONTHLY",
      experienceLevel: "ENTRY",
      employmentType: "NYSC",
      workMode: "HYBRID",
    },
    {
      employerId: ikejaCloudId,
      title: "Remote Distributed Systems Engineer (Diaspora / Global)",
      slug: "remote-distributed-systems-engineer-international",
      description:
        "Build multi-region telemetry pipelines for Nigerian & international enterprise logistics clients.",
      requirements:
        "5+ years distributed systems, PostgreSQL optimization, and cloud-native observability.",
      industry: "Technology & Software",
      location: "International / Remote",
      salaryMin: 4000,
      salaryMax: 6500,
      salaryCurrency: "USD",
      salaryPeriod: "MONTHLY",
      experienceLevel: "SENIOR",
      employmentType: "FULL_TIME",
      workMode: "INTERNATIONAL",
    },
  ] as const;

  const now = new Date();
  for (const job of jobSpecs) {
    await db
      .insert(jobs)
      .values({
        ...job,
        status: "APPROVED",
        publishedAt: now,
      })
      .onConflictDoNothing();
  }

  const careerServiceSpecs = [
    {
      slug: "professional-cv-writing-optimisation",
      title: "Professional CV Writing & Optimisation",
      category: "CV_WRITING",
      description:
        "Comprehensive CV drafting and executive restructuring tailored to Nigerian and global employers.",
      deliverables: [
        "1-on-1 intake questionnaire",
        "Fully rewritten editable DOCX + PDF CV",
        "30-day revision support",
      ],
      priceMinor: 2500000,
      currency: "NGN",
      turnaroundDays: 3,
      sortOrder: 1,
    },
    {
      slug: "ats-friendly-cv-rewrite",
      title: "ATS-Friendly CV Rewrite",
      category: "ATS_CV",
      description:
        "Keyword-aligned, parser-tested CV formatting engineered to pass enterprise Applicant Tracking Systems.",
      deliverables: [
        "ATS compatibility audit",
        "Keyword optimization for target industry",
        "Clean ATS-safe DOCX & PDF",
      ],
      priceMinor: 2000000,
      currency: "NGN",
      turnaroundDays: 2,
      sortOrder: 2,
    },
    {
      slug: "targeted-cover-letter-writing",
      title: "Targeted Cover Letter Writing",
      category: "COVER_LETTER",
      description:
        "Persuasive, role-specific cover letter highlighting measurable impact for local or international roles.",
      deliverables: [
        "Tailored cover letter in DOCX & PDF",
        "Reusable adaptability framework",
      ],
      priceMinor: 1200000,
      currency: "NGN",
      turnaroundDays: 2,
      sortOrder: 3,
    },
    {
      slug: "linkedin-profile-optimisation",
      title: "LinkedIn Profile Optimisation",
      category: "LINKEDIN",
      description:
        "Recruiter-searchable headline, About narrative, skills alignment, and achievement bullets for LinkedIn.",
      deliverables: [
        "Headline & About rewrite",
        "Experience & skills SEO blueprint",
        "Profile visibility checklist",
      ],
      priceMinor: 1800000,
      currency: "NGN",
      turnaroundDays: 3,
      sortOrder: 4,
    },
    {
      slug: "one-on-one-interview-coaching",
      title: "1-on-1 Interview Coaching Session",
      category: "INTERVIEW_COACHING",
      description:
        "Live mock interview and STAR-method feedback with senior Nigerian and global hiring specialists.",
      deliverables: [
        "60-minute live mock interview",
        "Written scorecard & improvement plan",
        "Salary negotiation script",
      ],
      priceMinor: 3000000,
      currency: "NGN",
      turnaroundDays: 2,
      sortOrder: 5,
    },
    {
      slug: "executive-career-transition-counselling",
      title: "Career Counselling & Guidance",
      category: "CAREER_COUNSELLING",
      description:
        "Explore career pathways, professional development options, and actionable strategies for achieving your employment goals.",
      deliverables: [
        "90-minute strategy advisory session",
        "90-day transition & upskilling roadmap",
        "Follow-up check-in review",
      ],
      priceMinor: 4500000,
      currency: "NGN",
      turnaroundDays: 5,
      sortOrder: 6,
    },
    {
      slug: "career-transition-support",
      title: "Career Transition Support",
      category: "CAREER_TRANSITION",
      description:
        "Structured guidance when changing industries, returning to work, or progressing into management and leadership roles.",
      deliverables: [
        "Transferable skills mapping & gap plan",
        "Industry-pivot CV & narrative positioning",
        "Two 45-minute transition coaching check-ins",
      ],
      priceMinor: 3500000,
      currency: "NGN",
      turnaroundDays: 4,
      sortOrder: 7,
    },
    {
      slug: "executive-career-services",
      title: "Executive Career Services",
      category: "EXECUTIVE_CAREER",
      description:
        "Specialized professional branding, executive CV/board bio development, and strategic positioning for senior managers and executives.",
      deliverables: [
        "Executive CV & board profile package",
        "Senior leadership positioning narrative",
        "Executive interview & compensation advisory",
      ],
      priceMinor: 7500000,
      currency: "NGN",
      turnaroundDays: 5,
      sortOrder: 8,
    },
  ] as const;

  for (const svc of careerServiceSpecs) {
    await db
      .insert(careerServices)
      .values({ ...svc, deliverables: [...svc.deliverables] })
      .onConflictDoNothing();
  }

  const academySpecs = [
    {
      slug: "fullstack-cloud-product-engineering-accelerator",
      title: "Full-Stack Cloud & Product Engineering Accelerator",
      trainingArea: "Digital Skills & Workplace Technology",
      deliveryModes: [
        "VIRTUAL_INSTRUCTOR_LED",
        "PHYSICAL_WORKSHOP",
        "SELF_PACED_ONLINE",
      ],
      durationWeeks: 12,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only where explicitly stated under authorized partner arrangements.`,
      description:
        "Hands-on TypeScript, API engineering, PostgreSQL, workplace software, and cloud deployment cohort built for Nigerian tech teams.",
      priceMinor: 25000000,
      currency: "NGN",
    },
    {
      slug: "applied-data-analytics-bi-nigerian-businesses",
      title: "Applied Data Analytics & BI for Nigerian Businesses",
      trainingArea: "Digital Skills & Workplace Technology",
      deliveryModes: [
        "VIRTUAL_INSTRUCTOR_LED",
        "CORPORATE_INSTITUTIONAL",
        "WEBINAR_MASTERCLASS",
      ],
      durationWeeks: 8,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "SQL, Power BI, data management, and operational KPI modelling tailored to Nigerian FinTech, FMCG, and SME leaders.",
      priceMinor: 18000000,
      currency: "NGN",
    },
    {
      slug: "people-operations-nigerian-labour-compliance",
      title: "People Operations & Nigerian Labour Compliance Bootcamp",
      trainingArea: "Human Resource Management",
      deliveryModes: [
        "PHYSICAL_WORKSHOP",
        "VIRTUAL_INSTRUCTOR_LED",
        "PROFESSIONAL_DEVELOPMENT",
      ],
      durationWeeks: 6,
      certificateType: "Certificate of Participation",
      accreditationNote: `Issued by ${product} Academy. External professional body credits apply only under authorized arrangements.`,
      description:
        "Training in recruitment, employee relations, performance management, HR administration, PenCom/NHF/PAYE, and workplace policies.",
      priceMinor: 15000000,
      currency: "NGN",
    },
    {
      slug: "ndpa-2023-enterprise-fintech-governance-clinic",
      title: "NDPA 2023 & Enterprise FinTech Governance Clinic",
      trainingArea: "Corporate Training & Capacity Building",
      deliveryModes: [
        "CORPORATE_INSTITUTIONAL",
        "VIRTUAL_INSTRUCTOR_LED",
        "WEBINAR_MASTERCLASS",
      ],
      durationWeeks: 4,
      certificateType: "Certificate of Participation",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies solely through authorized partner agreements.`,
      description:
        "Customized corporate and institutional training on Nigeria Data Protection Act (NDPA 2023) readiness, DPO governance, and compliance.",
      priceMinor: 22000000,
      currency: "NGN",
    },
    {
      slug: "leadership-management-development-programme",
      title: "Strategic Leadership & Management Development Programme",
      trainingArea: "Leadership & Management Development",
      deliveryModes: [
        "VIRTUAL_INSTRUCTOR_LED",
        "PHYSICAL_WORKSHOP",
        "PROFESSIONAL_DEVELOPMENT",
      ],
      durationWeeks: 6,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "Programmes covering strategic leadership, supervisory skills, team management, decision-making, and organizational effectiveness.",
      priceMinor: 18500000,
      currency: "NGN",
    },
    {
      slug: "project-programme-management-mastery",
      title: "Applied Project & Programme Management Mastery",
      trainingArea: "Project & Programme Management",
      deliveryModes: [
        "VIRTUAL_INSTRUCTOR_LED",
        "SELF_PACED_ONLINE",
        "CORPORATE_INSTITUTIONAL",
      ],
      durationWeeks: 8,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "Practical learning in project planning, implementation, monitoring, evaluation, reporting, and stakeholder coordination.",
      priceMinor: 19500000,
      currency: "NGN",
    },
    {
      slug: "business-development-entrepreneurship-lab",
      title: "Business Development & Entrepreneurship Growth Lab",
      trainingArea: "Business Development & Entrepreneurship",
      deliveryModes: [
        "SELF_PACED_ONLINE",
        "WEBINAR_MASTERCLASS",
        "PHYSICAL_WORKSHOP",
      ],
      durationWeeks: 6,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "Training in business planning, customer acquisition, sales development, business growth, and entrepreneurial management for Nigerian SMEs.",
      priceMinor: 14000000,
      currency: "NGN",
    },
    {
      slug: "customer-service-client-relationship-excellence",
      title: "Customer Service & Client Relationship Management Excellence",
      trainingArea: "Customer Service & Client Relationship Management",
      deliveryModes: [
        "CORPORATE_INSTITUTIONAL",
        "VIRTUAL_INSTRUCTOR_LED",
        "WEBINAR_MASTERCLASS",
      ],
      durationWeeks: 4,
      certificateType: "Certificate of Participation",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "Programmes designed to strengthen customer experience, communication, service delivery, and client retention.",
      priceMinor: 11000000,
      currency: "NGN",
    },
    {
      slug: "employability-career-readiness-bootcamp",
      title: "Graduate Employability & Career Readiness Bootcamp",
      trainingArea: "Employability & Career Readiness",
      deliveryModes: [
        "SELF_PACED_ONLINE",
        "VIRTUAL_INSTRUCTOR_LED",
        "PHYSICAL_WORKSHOP",
      ],
      durationWeeks: 4,
      certificateType: "Certificate of Participation",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "CV development workshops, interview skills, workplace etiquette, professional communication, and job readiness programmes.",
      priceMinor: 6500000,
      currency: "NGN",
    },
    {
      slug: "administrative-office-management-programme",
      title: "Executive Support, Records & Office Administration Programme",
      trainingArea: "Administrative & Office Management",
      deliveryModes: [
        "SELF_PACED_ONLINE",
        "PROFESSIONAL_DEVELOPMENT",
        "CORPORATE_INSTITUTIONAL",
      ],
      durationWeeks: 5,
      certificateType: "Certificate of Completion",
      accreditationNote: `Issued by ${product} Academy. External accreditation applies only through authorized partner arrangements.`,
      description:
        "Practical training in office coordination, records management, executive support, business correspondence, and administrative operations.",
      priceMinor: 12000000,
      currency: "NGN",
    },
  ] as const;

  for (const program of academySpecs) {
    await db
      .insert(academyPrograms)
      .values({ ...program, deliveryModes: [...program.deliveryModes] })
      .onConflictDoNothing();
  }

  const existingAcademyRows = await db.select().from(academyPrograms);
  const academyNoteBySlug = new Map<string, string>(
    academySpecs.map((p) => [p.slug, p.accreditationNote]),
  );
  for (const row of existingAcademyRows) {
    if (row.accreditationNote.includes("BVODAC")) {
      const updatedNote = academyNoteBySlug.get(row.slug);
      if (updatedNote) {
        await db
          .update(academyPrograms)
          .set({ accreditationNote: updatedNote })
          .where(eq(academyPrograms.id, row.id));
      }
    }
  }

  const hrPackageSpecs = [
    {
      slug: "sme-hr-foundation-setup",
      title: "HR Department Setup & SME Foundation",
      targetSegment: "SME",
      scopePillars: [
        "Organizational structures & HR function setup",
        "Staffing procedures & Nigerian employment contracts",
        "PAYE, PenCom, NHF, NSITF & ITF statutory checklist",
      ],
      description:
        "Support for organizations establishing human resource functions, including organizational structures, staffing procedures, and foundational HR documentation.",
      startingPriceMinor: 35000000,
      currency: "NGN",
    },
    {
      slug: "policies-employee-handbook-suite",
      title: "HR Policies & Employee Handbooks Suite",
      targetSegment: "ALL",
      scopePillars: [
        "Customised Employee Handbook & internal guidelines",
        "Workplace, hybrid, leave & Labour Act procedures",
        "NDPA 2023 staff data privacy & compliance policies",
      ],
      description:
        "Development and review of workplace policies, employee handbooks, HR procedures, and internal guidelines aligned with Nigerian law.",
      startingPriceMinor: 45000000,
      currency: "NGN",
    },
    {
      slug: "recruitment-process-development",
      title: "Recruitment Process Development",
      targetSegment: "ALL",
      scopePillars: [
        "Structured recruitment & candidate assessment workflows",
        "Standardized interview scorecards & hiring documentation",
        `Seamless handoff from ${product} ATS to employee onboarding`,
      ],
      description:
        "Design of structured recruitment systems, candidate assessment procedures, onboarding processes, and hiring documentation.",
      startingPriceMinor: 40000000,
      currency: "NGN",
    },
    {
      slug: "onboarding-performance-management-framework",
      title: "Performance Management & Employee Onboarding Systems",
      targetSegment: "ALL",
      scopePillars: [
        "Structured 30/60/90-day onboarding & induction",
        "KPI, OKR & 360-degree staff appraisal frameworks",
        "Manager calibration & promotion review procedures",
      ],
      description:
        "Development of employee appraisal frameworks, performance indicators, staff evaluation procedures, and structured induction programmes.",
      startingPriceMinor: 55000000,
      currency: "NGN",
    },
    {
      slug: "employee-relations-workplace-management",
      title: "Employee Relations & Workplace Management",
      targetSegment: "ALL",
      scopePillars: [
        "Workplace communication & engagement playbooks",
        "Disciplinary & grievance resolution SOPs",
        "Exit management & severance documentation",
      ],
      description:
        "Guidance on workplace communication, disciplinary procedures, grievance management, and employee engagement.",
      startingPriceMinor: 38000000,
      currency: "NGN",
    },
    {
      slug: "hr-training-advisory",
      title: "HR Training & Retainer Advisory",
      targetSegment: "ALL",
      scopePillars: [
        "Practical training for managers, supervisors & HR personnel",
        "Labour compliance & audit readiness clinics",
        "Dedicated monthly Nigerian HR advisory desk",
      ],
      description:
        "Practical training and advisory services for managers, supervisors, and HR personnel across Nigerian workplaces.",
      startingPriceMinor: 30000000,
      currency: "NGN",
    },
    {
      slug: "enterprise-workforce-planning-bulk-recruitment",
      title: "Workforce Planning, Organizational Dev & Bulk Recruitment",
      targetSegment: "ENTERPRISE",
      scopePillars: [
        "Multi-state staffing assessments & role design",
        "Dedicated bulk & project-based recruitment desk",
        "Organizational growth & executive workforce analytics",
      ],
      description:
        "Support for staffing assessments, role design, workforce coordination, organizational growth, and high-volume enterprise hiring.",
      startingPriceMinor: 150000000,
      currency: "NGN",
    },
    {
      slug: "frappe-hr-nigeria-cloud-payroll-suite",
      title: "Managed Frappe HRIS & Automated Nigerian Payroll Cloud",
      targetSegment: "ALL",
      scopePillars: [
        "Automated Nigeria Tax Act 2025 PAYE, PenCom (8%/10%), NHF, NHIA, NSITF & ITF",
        "Employee Self-Service PWA, leave/attendance, GPS/biometrics & Earned Wage Access",
        "NIBSS/NIP, Remita, Paystack & Flutterwave bulk salary & statutory remittance schedules",
      ],
      description:
        "Full open-source Frappe HR deployment localized for Nigerian companies with employee self-service, biometric/GPS attendance, 360 appraisals, and statutory gross-to-net payroll.",
      startingPriceMinor: 25000000,
      currency: "NGN",
    },
  ] as const;

  for (const pkg of hrPackageSpecs) {
    await db
      .insert(hrPackages)
      .values({ ...pkg, scopePillars: [...pkg.scopePillars] })
      .onConflictDoNothing();
  }

  const partnershipSpecs = [
    {
      slug: "university-nysc-talent-pipeline-partner",
      title: "Educational Institutions & NYSC Talent Pipeline Partner",
      partnerType: "EDUCATIONAL_INSTITUTION",
      benefits: [
        "Graduate employability programmes & campus workshops",
        "Internships & school-to-work transition initiatives",
        "Verified NYSC & graduate placement feeds",
      ],
      description:
        "Collaborate with universities, polytechnics, and NYSC cohorts on graduate employability, internships, and school-to-work transition.",
    },
    {
      slug: "enterprise-hiring-industry-association-partner",
      title: "Corporate Organizations & Industry Association Partner",
      partnerType: "CORPORATE_ORGANIZATION",
      benefits: [
        "Recruitment partnerships & employer engagement programmes",
        "Staff training & workforce development tracks",
        "Member SME hiring support & sector roundtables",
      ],
      description:
        "Structured recruitment partnerships, staff training, workforce development, and employer engagement for corporations and chambers of commerce.",
    },
    {
      slug: "authorized-training-accreditation-partner",
      title: "Training & Professional Bodies Partner",
      partnerType: "TRAINING_PROFESSIONAL_BODY",
      benefits: [
        "Joint learning programmes & professional development",
        "Appropriately authorised training & credential partnerships",
        "Curriculum alignment & certification governance",
      ],
      description:
        "Partner with accredited training providers and professional bodies for joint learning programmes and authorized external accreditations.",
    },
    {
      slug: "government-development-institutions-partner",
      title: "Government & Development Institutions Partner",
      partnerType: "GOVERNMENT_DEVELOPMENT",
      benefits: [
        "Employment initiatives & youth empowerment programmes",
        "Skills development projects & state workforce portals",
        "Multi-stakeholder capacity-building collaborations",
      ],
      description:
        "Partner with ministries, MDAs, and development institutions on employment initiatives, youth empowerment, and capacity-building collaborations.",
    },
    {
      slug: "nonprofit-community-organizations-partner",
      title: "Nonprofit & Community Organizations Partner",
      partnerType: "NONPROFIT_COMMUNITY",
      benefits: [
        "Career readiness programmes & employability workshops",
        "Volunteer & social-impact placement opportunities",
        "Community-based workforce development initiatives",
      ],
      description:
        "Collaborate with NGOs and community organizations on career readiness programmes, volunteer placements, and employability workshops.",
    },
    {
      slug: "ecosystem-assessment-technology-partner",
      title: "Ecosystem, Assessment & Technology Partner",
      partnerType: "TECHNOLOGY_ECOSYSTEM",
      benefits: [
        "Skill assessment & KYB verification integrations",
        "Frappe HR, biometric & payroll ecosystem connectors",
        "Joint regional & pan-African workforce programs",
      ],
      description:
        "Integrate verification, technical testing, and open-source HR technology solutions into the workforce ecosystem.",
    },
  ] as const;

  for (const tier of partnershipSpecs) {
    await db
      .insert(partnershipTiers)
      .values({ ...tier, benefits: [...tier.benefits] })
      .onConflictDoNothing();
  }

  await db
    .insert(talentProfiles)
    .values([
      {
        userId: candidateId,
        displayName: "Adaeze Nwachukwu",
        headline: "Full-Stack TypeScript & FinTech Engineer",
        bio: "Experienced in building CBN-compliant payment microservices and accessible React apps.",
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        skills: ["TypeScript", "Fastify", "PostgreSQL", "Next.js"],
        availability: "TWO_WEEKS",
        portfolioUrl: "https://adaeze.example.ng",
        isVisible: true,
      },
      {
        userId: talent2Id,
        displayName: "Musa Abdullahi",
        headline: "Supply Chain & Industrial Operations Lead",
        bio: "8 years optimizing Northern Nigeria FMCG distribution, warehouse SLAs, and fleet analytics.",
        industry: "Logistics, Supply Chain & Maritime",
        location: "Kano",
        experienceLevel: "SENIOR",
        skills: ["Supply Chain", "ERP", "Fleet Operations", "Inventory Control"],
        availability: "OPEN",
        portfolioUrl: null,
        isVisible: true,
      },
    ])
    .onConflictDoNothing();

  const existingPosts = await db.select({ id: communityPosts.id }).from(communityPosts).limit(1);
  const seededWelcomeTitle = `Welcome to the ${product} Talent & Workforce Community`;
  const seededWelcomeBody = `${BRAND_CONFIG.attribution} — this community connects Nigerian job seekers, SME founders, and enterprise HR leaders to share verified hiring insights and career playbooks.`;
  const seededTalentTitle = `I Am ${BRAND_CONFIG.logoName} Talent: Every Career Has a Story (${BRAND_CONFIG.communityHashtag})`;
  const seededTalentBody = `Being part of ${entity}'s talent network is about recognizing your potential, investing in your development, and taking meaningful steps toward your future. Share your story with ${BRAND_CONFIG.communityHashtag}.`;
  const seededAuthorName = `Olumide Adeyemi (${entity})`;

  if (existingPosts.length === 0) {
    await db.insert(communityPosts).values([
      {
        authorId: userIdsByEmail.get("superadmin@bvodac.internal")!,
        authorNameSnapshot: seededAuthorName,
        title: seededWelcomeTitle,
        body: seededWelcomeBody,
        category: "BVODAC_UPDATE",
        status: "PUBLISHED",
      },
      {
        authorId: candidateId,
        authorNameSnapshot: "Adaeze Nwachukwu",
        title: "Structuring an ATS-Ready CV for Nigerian FinTech & Global Remote Roles",
        body: "Highlight measurable outcomes (latency reductions, settlement uptime, team size) and align your skills section with the exact role requirements.",
        category: "CAREER_ADVICE",
        status: "PUBLISHED",
      },
      {
        authorId: userIdsByEmail.get("superadmin@bvodac.internal")!,
        authorNameSnapshot: seededAuthorName,
        title: seededTalentTitle,
        body: seededTalentBody,
        category: "BVODAC_UPDATE",
        status: "PUBLISHED",
      },
    ]);
  } else {
    const legacyPosts = await db
      .select()
      .from(communityPosts)
      .where(eq(communityPosts.category, "BVODAC_UPDATE"));
    for (const post of legacyPosts) {
      if (post.authorNameSnapshot.includes("BVODAC") || post.title.includes("BVODAC") || post.body.includes("BVODAC")) {
        const isTalentPost = post.title.includes("Recruit") || post.body.includes("Recruit");
        await db
          .update(communityPosts)
          .set({
            authorNameSnapshot: post.authorNameSnapshot.includes("BVODAC")
              ? seededAuthorName
              : post.authorNameSnapshot,
            title: isTalentPost ? seededTalentTitle : post.title,
            body: isTalentPost ? seededTalentBody : seededWelcomeBody,
          })
          .where(eq(communityPosts.id, post.id));
      }
    }
  }

  return {
    usersCount: userSpecs.length,
    employersCount: employerSpecs.length,
    jobsCount: jobSpecs.length,
    careerServicesCount: careerServiceSpecs.length,
    academyProgramsCount: academySpecs.length,
    hrPackagesCount: hrPackageSpecs.length,
    partnershipTiersCount: partnershipSpecs.length,
    talentProfilesCount: 2,
    communityPostsCount: 3,
  };
}
