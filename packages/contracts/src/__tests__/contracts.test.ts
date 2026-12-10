import { describe, expect, it } from "vitest";
import {
  AccountDeleteRequestSchema,
  AdminUpdateCareerOrderSchema,
  ApplyJobSchema,
  CreateJobAlertSchema,
  CreateJobSchema,
  CreateRefundSchema,
  FINANCE_MUTATION_ROLES,
  FINANCE_READ_ROLES,
  JobSearchQuerySchema,
  PG_INT32_MAX,
  PRIVILEGED_MFA_ROLES,
  PaginationQuerySchema,
  PaymentCheckoutSchema,
  ROLES,
  RegisterRequestSchema,
  SYSTEM_OPS_ROLES,
  UpdateEmployerProfileSchema,
  UpdateJobSchema,
  UpsertCandidateProfileSchema,
  UpsertTalentProfileSchema,
  canAccessOwnerAnalytics,
  canMutateFinance,
  canMutateSystemOps,
  canReadFinance,
  hasAnyPermission,
  hasPermission,
  isPrivilegedRole,
  requiresMfa,
} from "../index.js";

describe("@xjobs/contracts RBAC matrix & separation of duties", () => {
  it("defines all 7 required roles and marks 5 privileged roles as requiring MFA", () => {
    expect(ROLES).toEqual([
      "CANDIDATE",
      "EMPLOYER",
      "MODERATOR",
      "SUPPORT",
      "FINANCE_ADMIN",
      "DEVELOPER_OPS",
      "SUPER_ADMIN",
    ]);

    expect(PRIVILEGED_MFA_ROLES).toEqual([
      "MODERATOR",
      "SUPPORT",
      "FINANCE_ADMIN",
      "DEVELOPER_OPS",
      "SUPER_ADMIN",
    ]);

    expect(requiresMfa("CANDIDATE")).toBe(false);
    expect(requiresMfa("EMPLOYER")).toBe(false);
    expect(isPrivilegedRole("CANDIDATE")).toBe(false);
    for (const role of PRIVILEGED_MFA_ROLES) {
      expect(requiresMfa(role)).toBe(true);
      expect(isPrivilegedRole(role)).toBe(true);
    }
  });

  it("enforces strict separation between FINANCE_ADMIN and DEVELOPER_OPS", () => {
    expect(FINANCE_READ_ROLES).toEqual(["FINANCE_ADMIN", "SUPER_ADMIN"]);
    expect(FINANCE_MUTATION_ROLES).toEqual(["FINANCE_ADMIN", "SUPER_ADMIN"]);
    expect(SYSTEM_OPS_ROLES).toEqual(["DEVELOPER_OPS", "SUPER_ADMIN"]);

    expect(canReadFinance("FINANCE_ADMIN")).toBe(true);
    expect(canMutateFinance("FINANCE_ADMIN")).toBe(true);
    expect(canMutateSystemOps("FINANCE_ADMIN")).toBe(false);
    expect(hasPermission("FINANCE_ADMIN", "system:ops_read")).toBe(false);

    expect(canReadFinance("DEVELOPER_OPS")).toBe(false);
    expect(canMutateFinance("DEVELOPER_OPS")).toBe(false);
    expect(hasPermission("DEVELOPER_OPS", "finance:reconcile")).toBe(false);
    expect(canMutateSystemOps("DEVELOPER_OPS")).toBe(true);

    expect(canReadFinance("SUPER_ADMIN")).toBe(true);
    expect(canMutateFinance("SUPER_ADMIN")).toBe(true);
    expect(canMutateSystemOps("SUPER_ADMIN")).toBe(true);
  });

  it("restricts owner analytics to SUPER_ADMIN only", () => {
    expect(canAccessOwnerAnalytics("SUPER_ADMIN")).toBe(true);
    expect(canAccessOwnerAnalytics("MODERATOR")).toBe(false);
    expect(canAccessOwnerAnalytics("SUPPORT")).toBe(false);
    expect(canAccessOwnerAnalytics("FINANCE_ADMIN")).toBe(false);
    expect(canAccessOwnerAnalytics("DEVELOPER_OPS")).toBe(false);
    expect(hasAnyPermission("CANDIDATE", ["admin:console_access", "finance:payments_read"])).toBe(
      false,
    );
  });
});

describe("@xjobs/contracts DTO validation", () => {
  it("requires explicit privacyNotice=true and companyName for EMPLOYER on registration", () => {
    expect(() =>
      RegisterRequestSchema.parse({
        email: "ada@example.ng",
        password: "Password123!",
        fullName: "Adaeze Okafor",
        role: "CANDIDATE",
        consents: { privacyNotice: false },
      }),
    ).toThrow();

    expect(() =>
      RegisterRequestSchema.parse({
        email: "hr@lagostech.ng",
        password: "Password123!",
        fullName: "Chidi Nwosu",
        role: "EMPLOYER",
        consents: { privacyNotice: true },
      }),
    ).toThrow();

    const validCandidate = RegisterRequestSchema.parse({
      email: "ada@example.ng",
      password: "Password123!",
      fullName: "Adaeze Okafor",
      role: "CANDIDATE",
      consents: { privacyNotice: true, talentNetwork: true },
    });
    expect(validCandidate.consents.privacyNotice).toBe(true);
    expect(validCandidate.consents.talentNetwork).toBe(true);
  });

  it("validates account deletion, job search filters, payment checkout, and refund DTOs", () => {
    expect(() =>
      AccountDeleteRequestSchema.parse({
        password: "secret",
        confirmErasure: false,
      }),
    ).toThrow();

    const jobQuery = JobSearchQuerySchema.parse({
      q: "TypeScript",
      location: "Lagos",
      salaryMin: "500000",
      salaryMax: "900000",
      workMode: "HYBRID",
      employmentType: "NYSC",
    });
    expect(jobQuery.salaryMin).toBe(500000);
    expect(jobQuery.salaryMax).toBe(900000);
    expect(jobQuery.page).toBe(1);
    expect(jobQuery.limit).toBe(20);

    expect(() =>
      JobSearchQuerySchema.parse({
        salaryMin: 900000,
        salaryMax: 100000,
      }),
    ).toThrow(/salaryMin cannot exceed salaryMax/);

    const checkout = PaymentCheckoutSchema.parse({
      entityType: "CAREER_ORDER",
      entityId: "11111111-1111-4111-8111-111111111111",
      provider: "paystack",
      currency: "NGN",
    });
    expect(checkout.provider).toBe("paystack");

    const refund = CreateRefundSchema.parse({
      transactionId: "22222222-2222-4222-8222-222222222222",
      amountMinor: "2500000",
      reason: "Duplicate checkout charge reconciled by finance",
    });
    expect(refund.amountMinor).toBe(2500000);
  });

  it("[F-11][F-14] rejects non-http(s) URLs across URL schemas and preserves null salaryMin/salaryMax in UpdateJobSchema", () => {
    for (const unsafeUrl of ["javascript:alert(1)", "data:text/html,<script>1</script>", "vbscript:msgbox(1)"]) {
      expect(() =>
        AdminUpdateCareerOrderSchema.parse({
          deliveryStatus: "DELIVERED",
          deliverableUrl: unsafeUrl,
        }),
      ).toThrow();
      expect(() =>
        UpdateEmployerProfileSchema.parse({
          companyName: "Lagos Tech Ltd",
          industry: "Technology & Software",
          companySize: "SME_11_50",
          location: "Lagos",
          website: unsafeUrl,
        }),
      ).toThrow();
      expect(() =>
        UpsertTalentProfileSchema.parse({
          headline: "Software Engineer",
          skills: ["TypeScript"],
          industry: "Technology & Software",
          location: "Lagos",
          experienceLevel: "MID",
          isVisible: true,
          portfolioUrl: unsafeUrl,
        }),
      ).toThrow();
      expect(() =>
        PaymentCheckoutSchema.parse({
          entityType: "CAREER_ORDER",
          entityId: "11111111-1111-4111-8111-111111111111",
          callbackUrl: unsafeUrl,
        }),
      ).toThrow();
    }

    expect(
      AdminUpdateCareerOrderSchema.parse({
        deliveryStatus: "DELIVERED",
        deliverableUrl: "https://cdn.xjobs.ng/cv.pdf",
      }).deliverableUrl,
    ).toBe("https://cdn.xjobs.ng/cv.pdf");

    const clearedSalary = UpdateJobSchema.parse({
      salaryMin: null,
      salaryMax: null,
    });
    expect(clearedSalary.salaryMin).toBeNull();
    expect(clearedSalary.salaryMax).toBeNull();
  });

  it("[N-02] enforces 32-bit PostgreSQL integer upper bound (2_147_483_647) and rejects booleans across numeric schemas", () => {
    const overMax = 3_000_000_000;

    // Boundary pass at PG_INT32_MAX
    expect(
      CreateJobSchema.parse({
        title: "Senior Systems Engineer",
        description: "Build resilient recruitment systems across Nigeria.",
        requirements: "5+ years TypeScript and PostgreSQL.",
        industry: "Technology & Software",
        location: "Lagos",
        salaryMin: PG_INT32_MAX - 1,
        salaryMax: PG_INT32_MAX,
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      }).salaryMax,
    ).toBe(PG_INT32_MAX);
    expect(JobSearchQuerySchema.parse({ salaryMin: PG_INT32_MAX }).salaryMin).toBe(PG_INT32_MAX);
    expect(PaginationQuerySchema.parse({ page: PG_INT32_MAX }).page).toBe(PG_INT32_MAX);

    // Reject > PG_INT32_MAX
    expect(() =>
      CreateJobSchema.parse({
        title: "Senior Systems Engineer",
        description: "Build resilient recruitment systems across Nigeria.",
        requirements: "5+ years TypeScript and PostgreSQL.",
        industry: "Technology & Software",
        location: "Lagos",
        salaryMin: overMax,
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      }),
    ).toThrow();
    expect(() => UpdateJobSchema.parse({ salaryMax: overMax })).toThrow();
    expect(() => JobSearchQuerySchema.parse({ salaryMin: overMax })).toThrow();
    expect(() => JobSearchQuerySchema.parse({ salaryMax: overMax })).toThrow();
    expect(() => PaginationQuerySchema.parse({ page: overMax })).toThrow();
    expect(() => UpsertCandidateProfileSchema.parse({ expectedSalaryMin: overMax })).toThrow();
    expect(() =>
      CreateJobAlertSchema.parse({ name: "High Salary Alert", minSalaryNgn: overMax }),
    ).toThrow();
    expect(() => ApplyJobSchema.parse({ expectedSalaryMinor: overMax })).toThrow();
    expect(() =>
      CreateRefundSchema.parse({
        transactionId: "22222222-2222-4222-8222-222222222222",
        amountMinor: overMax,
        reason: "Overflow refund rejection test",
      }),
    ).toThrow();

    // Reject booleans cleanly (do not coerce false->0 or true->1)
    expect(() => UpdateJobSchema.parse({ salaryMin: false })).toThrow();
    expect(() => UpdateJobSchema.parse({ salaryMax: true })).toThrow();
    expect(() =>
      CreateJobSchema.parse({
        title: "Senior Systems Engineer",
        description: "Build resilient recruitment systems across Nigeria.",
        requirements: "5+ years TypeScript and PostgreSQL.",
        industry: "Technology & Software",
        location: "Lagos",
        salaryMin: false,
        experienceLevel: "SENIOR",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
      }),
    ).toThrow();
    expect(() => UpsertCandidateProfileSchema.parse({ expectedSalaryMin: false })).toThrow();
  });
});
