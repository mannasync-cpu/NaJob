import { CURRENCIES, type Currency } from "@xjobs/config";
import type {
  AcademyProgramDto,
  AuthUserDto,
  CandidateApplicationDto,
  CandidateProfileDto,
  CareerOrderDto,
  CareerServiceDto,
  CommunityCommentDto,
  CommunityPostDto,
  CvFileDto,
  EmployerApplicationDto,
  EmployerBillingResponse,
  EmployerJobDto,
  EmployerProfileDto,
  EnquiryBookingDto,
  HrPackageDto,
  InvoiceDto,
  InvoiceLineItem,
  JobAlertDto,
  JobDetailDto,
  JobSummaryDto,
  PaginatedJobsResponse,
  PartnershipTierDto,
  PaymentTransactionDto,
  PrivacyNoticeDto,
  PublicContentDto,
  Role,
  SavedJobDto,
  TalentProfilePublicDto,
} from "@xjobs/contracts";

const STORAGE_PREFIX = "xjobs.mobile";
const SESSION_KEY = `${STORAGE_PREFIX}.session`;
const CACHE_PREFIX = `${STORAGE_PREFIX}.cache.`;
const CVS_PREFIX = `${STORAGE_PREFIX}.cvs.`;
const BULK_PREFIX = `${STORAGE_PREFIX}.bulkRequests.`;

const VALID_ROLES: ReadonlySet<Role> = new Set<Role>([
  "CANDIDATE",
  "EMPLOYER",
  "MODERATOR",
  "SUPPORT",
  "FINANCE_ADMIN",
  "DEVELOPER_OPS",
  "SUPER_ADMIN",
]);

const VALID_CURRENCIES: ReadonlySet<string> = new Set<string>(CURRENCIES);

export interface AuthSession {
  accessToken: string;
  user: AuthUserDto;
}

export interface CachedEntry<T> {
  data: T;
  cachedAt: string;
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && VALID_CURRENCIES.has(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isArrayOf<T>(guard: (item: unknown) => item is T): (value: unknown) => value is T[] {
  return (value: unknown): value is T[] => Array.isArray(value) && value.every(guard);
}

export function isValidAuthUser(value: unknown): value is AuthUserDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.email) &&
    isNonEmptyString(value.fullName) &&
    typeof value.role === "string" &&
    VALID_ROLES.has(value.role as Role) &&
    (value.phone === undefined || isNullableString(value.phone))
  );
}

export function isJobSummaryDto(value: unknown): value is JobSummaryDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.title) &&
    isNonEmptyString(value.employerName) &&
    typeof value.employerVerified === "boolean" &&
    typeof value.industry === "string" &&
    typeof value.location === "string" &&
    isNullableFiniteNumber(value.salaryMin) &&
    isNullableFiniteNumber(value.salaryMax) &&
    isCurrency(value.salaryCurrency) &&
    typeof value.salaryPeriod === "string" &&
    typeof value.experienceLevel === "string" &&
    typeof value.employmentType === "string" &&
    typeof value.workMode === "string" &&
    (value.applicationDeadline === undefined || isNullableString(value.applicationDeadline))
  );
}

export const isJobSummaryArray = isArrayOf(isJobSummaryDto);

export function isPaginatedJobsResponse(value: unknown): value is PaginatedJobsResponse {
  if (!isRecord(value)) return false;
  return (
    isJobSummaryArray(value.items) &&
    isFiniteNumber(value.total) &&
    isFiniteNumber(value.page) &&
    isFiniteNumber(value.limit) &&
    isFiniteNumber(value.totalPages)
  );
}

export function isJobDetailDto(value: unknown): value is JobDetailDto {
  if (!isJobSummaryDto(value)) return false;
  const record = value as unknown as Record<string, unknown>;
  return (
    typeof record.description === "string" &&
    typeof record.requirements === "string" &&
    typeof record.employerIndustry === "string" &&
    typeof record.employerLocation === "string" &&
    (record.employerWebsite === undefined || isNullableString(record.employerWebsite))
  );
}

export function isCandidateApplicationDto(value: unknown): value is CandidateApplicationDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.jobId) &&
    typeof value.jobTitle === "string" &&
    typeof value.employerName === "string" &&
    typeof value.location === "string" &&
    typeof value.workMode === "string" &&
    typeof value.status === "string" &&
    typeof value.appliedAt === "string"
  );
}
export const isCandidateApplicationArray = isArrayOf(isCandidateApplicationDto);

export function isSavedJobDto(value: unknown): value is SavedJobDto {
  if (!isRecord(value)) return false;
  return isNonEmptyString(value.id) && isNonEmptyString(value.jobId) && isJobSummaryDto(value.job);
}
export const isSavedJobArray = isArrayOf(isSavedJobDto);

export function isJobAlertDto(value: unknown): value is JobAlertDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.name === "string" &&
    typeof value.frequency === "string" &&
    (value.keywords === undefined || isNullableString(value.keywords)) &&
    (value.industry === undefined || isNullableString(value.industry)) &&
    (value.location === undefined || isNullableString(value.location)) &&
    (value.workMode === undefined || isNullableString(value.workMode)) &&
    (value.employmentType === undefined || isNullableString(value.employmentType)) &&
    (value.minSalaryNgn === undefined || isNullableFiniteNumber(value.minSalaryNgn))
  );
}
export const isJobAlertArray = isArrayOf(isJobAlertDto);

export function isCandidateProfileDto(value: unknown): value is CandidateProfileDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.userId) &&
    isStringArray(value.skills) &&
    isStringArray(value.preferredIndustries) &&
    isNullableFiniteNumber(value.expectedSalaryMin) &&
    isCurrency(value.expectedSalaryCurrency) &&
    (value.headline === undefined || isNullableString(value.headline)) &&
    (value.summary === undefined || isNullableString(value.summary)) &&
    (value.location === undefined || isNullableString(value.location)) &&
    (value.currentRole === undefined || isNullableString(value.currentRole)) &&
    (value.phone === undefined || isNullableString(value.phone)) &&
    (value.yearsExperience === undefined || isNullableFiniteNumber(value.yearsExperience))
  );
}

export function isCareerServiceDto(value: unknown): value is CareerServiceDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.category === "string" &&
    typeof value.description === "string" &&
    isStringArray(value.deliverables) &&
    isFiniteNumber(value.priceMinor) &&
    isCurrency(value.currency) &&
    isFiniteNumber(value.turnaroundDays)
  );
}
export const isCareerServiceArray = isArrayOf(isCareerServiceDto);

export function isCareerOrderDto(value: unknown): value is CareerOrderDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.orderNumber === "string" &&
    typeof value.paymentStatus === "string" &&
    typeof value.deliveryStatus === "string" &&
    isFiniteNumber(value.amountMinor) &&
    isCurrency(value.currency) &&
    typeof value.createdAt === "string" &&
    (value.serviceTitle === undefined || typeof value.serviceTitle === "string") &&
    (value.targetRole === undefined || isNullableString(value.targetRole)) &&
    (value.deliveryNotes === undefined || isNullableString(value.deliveryNotes)) &&
    (value.deliverableUrl === undefined || isNullableString(value.deliverableUrl))
  );
}
export const isCareerOrderArray = isArrayOf(isCareerOrderDto);

export function isEmployerProfileDto(value: unknown): value is EmployerProfileDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.companyName === "string" &&
    typeof value.industry === "string" &&
    typeof value.companySize === "string" &&
    typeof value.location === "string" &&
    typeof value.verificationStatus === "string" &&
    (value.subscriptionTier === undefined || typeof value.subscriptionTier === "string") &&
    (value.website === undefined || isNullableString(value.website)) &&
    (value.description === undefined || isNullableString(value.description)) &&
    (value.cacNumber === undefined || isNullableString(value.cacNumber)) &&
    (value.tinNumber === undefined || isNullableString(value.tinNumber)) &&
    (value.contactPersonName === undefined || isNullableString(value.contactPersonName)) &&
    (value.contactPhone === undefined || isNullableString(value.contactPhone)) &&
    (value.verificationNotes === undefined || isNullableString(value.verificationNotes))
  );
}

export function isEmployerJobDto(value: unknown): value is EmployerJobDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    typeof value.requirements === "string" &&
    typeof value.industry === "string" &&
    typeof value.location === "string" &&
    typeof value.status === "string" &&
    typeof value.experienceLevel === "string" &&
    typeof value.workMode === "string" &&
    typeof value.employmentType === "string" &&
    isNullableFiniteNumber(value.salaryMin) &&
    isNullableFiniteNumber(value.salaryMax) &&
    isCurrency(value.salaryCurrency) &&
    typeof value.salaryPeriod === "string" &&
    (value.moderationReason === undefined || isNullableString(value.moderationReason))
  );
}
export const isEmployerJobArray = isArrayOf(isEmployerJobDto);

export function isEmployerApplicationDto(value: unknown): value is EmployerApplicationDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.candidateName === "string" &&
    typeof value.candidateEmail === "string" &&
    typeof value.status === "string" &&
    isNullableFiniteNumber(value.expectedSalaryMinor) &&
    isCurrency(value.currency) &&
    typeof value.appliedAt === "string" &&
    (value.cvFileId === undefined || isNullableString(value.cvFileId)) &&
    (value.coverNote === undefined || isNullableString(value.coverNote)) &&
    (value.employerNotes === undefined || isNullableString(value.employerNotes))
  );
}
export const isEmployerApplicationArray = isArrayOf(isEmployerApplicationDto);

export function isInvoiceLineItem(value: unknown): value is InvoiceLineItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.description === "string" &&
    isFiniteNumber(value.quantity) &&
    (value.unitPriceMinor === undefined || isFiniteNumber(value.unitPriceMinor)) &&
    isFiniteNumber(value.totalMinor)
  );
}

export function isInvoiceDto(value: unknown): value is InvoiceDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.invoiceNumber === "string" &&
    typeof value.status === "string" &&
    typeof value.issuedAt === "string" &&
    isFiniteNumber(value.totalMinor) &&
    isCurrency(value.currency) &&
    isArrayOf(isInvoiceLineItem)(value.lineItems)
  );
}
export const isInvoiceArray = isArrayOf(isInvoiceDto);

export function isPaymentTransactionDto(value: unknown): value is PaymentTransactionDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.reference === "string" &&
    typeof value.provider === "string" &&
    typeof value.entityType === "string" &&
    typeof value.entityId === "string" &&
    isFiniteNumber(value.amountMinor) &&
    isCurrency(value.currency) &&
    typeof value.status === "string" &&
    typeof value.createdAt === "string"
  );
}

export function isEmployerBillingResponse(value: unknown): value is EmployerBillingResponse {
  if (!isRecord(value)) return false;
  return (
    typeof value.subscriptionTier === "string" &&
    typeof value.subscriptionStatus === "string" &&
    isArrayOf(isPaymentTransactionDto)(value.transactions) &&
    isInvoiceArray(value.invoices)
  );
}

export function isAcademyProgramDto(value: unknown): value is AcademyProgramDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.trainingArea === "string" &&
    isFiniteNumber(value.durationWeeks) &&
    typeof value.certificateType === "string" &&
    typeof value.accreditationNote === "string" &&
    typeof value.description === "string" &&
    isNullableFiniteNumber(value.priceMinor) &&
    isCurrency(value.currency) &&
    isStringArray(value.deliveryModes)
  );
}
export const isAcademyProgramArray = isArrayOf(isAcademyProgramDto);

export function isHrPackageDto(value: unknown): value is HrPackageDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.targetSegment === "string" &&
    typeof value.description === "string" &&
    isNullableFiniteNumber(value.startingPriceMinor) &&
    isCurrency(value.currency) &&
    isStringArray(value.scopePillars)
  );
}
export const isHrPackageArray = isArrayOf(isHrPackageDto);

export function isPartnershipTierDto(value: unknown): value is PartnershipTierDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.partnerType === "string" &&
    typeof value.description === "string" &&
    isStringArray(value.benefits)
  );
}
export const isPartnershipTierArray = isArrayOf(isPartnershipTierDto);

function isRetentionScheduleRow(
  value: unknown,
): value is PrivacyNoticeDto["retentionSchedule"][number] {
  if (!isRecord(value)) return false;
  return (
    typeof value.category === "string" &&
    typeof value.period === "string" &&
    typeof value.basis === "string"
  );
}

export function isPrivacyNoticeDto(value: unknown): value is PrivacyNoticeDto {
  if (!isRecord(value)) return false;
  return (
    typeof value.version === "string" &&
    typeof value.effectiveDate === "string" &&
    typeof value.controller === "string" &&
    typeof value.privacyEmail === "string" &&
    typeof value.summary === "string" &&
    isStringArray(value.lawfulBases) &&
    isArrayOf(isRetentionScheduleRow)(value.retentionSchedule) &&
    isStringArray(value.subjectRights)
  );
}

function isPublicPricingPlan(value: unknown): value is PublicContentDto["pricing"][number] {
  if (!isRecord(value)) return false;
  return (
    typeof value.tier === "string" &&
    typeof value.segment === "string" &&
    typeof value.priceLabel === "string" &&
    isStringArray(value.features)
  );
}

function isPublicFaqItem(value: unknown): value is PublicContentDto["faq"][number] {
  if (!isRecord(value)) return false;
  return typeof value.question === "string" && typeof value.answer === "string";
}

export function isPublicContentDto(value: unknown): value is PublicContentDto {
  if (!isRecord(value)) return false;
  return (
    isRecord(value.aboutBvodac) &&
    typeof value.aboutBvodac.headline === "string" &&
    typeof value.aboutBvodac.summary === "string" &&
    typeof value.aboutBvodac.mission === "string" &&
    typeof value.aboutBvodac.ownershipStatement === "string" &&
    isArrayOf(isPublicPricingPlan)(value.pricing) &&
    isArrayOf(isPublicFaqItem)(value.faq) &&
    isRecord(value.terms) &&
    typeof value.terms.version === "string" &&
    typeof value.terms.updatedAt === "string" &&
    typeof value.terms.summary === "string"
  );
}

export function isTalentProfilePublicDto(value: unknown): value is TalentProfilePublicDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.displayName === "string" &&
    typeof value.headline === "string" &&
    typeof value.location === "string" &&
    typeof value.industry === "string" &&
    typeof value.experienceLevel === "string" &&
    typeof value.availability === "string" &&
    isStringArray(value.skills)
  );
}
export const isTalentProfileArray = isArrayOf(isTalentProfilePublicDto);

export function isCommunityCommentDto(value: unknown): value is CommunityCommentDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.postId) &&
    typeof value.authorName === "string" &&
    typeof value.body === "string" &&
    typeof value.createdAt === "string" &&
    (value.status === undefined || typeof value.status === "string")
  );
}

export function isCommunityPostDto(value: unknown): value is CommunityPostDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.title === "string" &&
    typeof value.body === "string" &&
    typeof value.category === "string" &&
    typeof value.authorName === "string" &&
    typeof value.createdAt === "string" &&
    (value.comments === undefined || isArrayOf(isCommunityCommentDto)(value.comments)) &&
    (value.commentsCount === undefined || isFiniteNumber(value.commentsCount))
  );
}
export const isCommunityPostArray = isArrayOf(isCommunityPostDto);

function isCvFileDto(value: unknown): value is CvFileDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.originalFilename === "string" &&
    isFiniteNumber(value.sizeBytes) &&
    typeof value.uploadedAt === "string" &&
    (value.isPrimary === undefined || typeof value.isPrimary === "boolean") &&
    (value.mimeType === undefined || typeof value.mimeType === "string")
  );
}

function isEnquiryBookingDto(value: unknown): value is EnquiryBookingDto {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.createdAt === "string" &&
    (value.subject === undefined || isNullableString(value.subject)) &&
    (value.metadata === undefined || value.metadata === null || isRecord(value.metadata))
  );
}

export function getAuthSession(): AuthSession | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      isNonEmptyString(parsed.accessToken) &&
      isValidAuthUser(parsed.user)
    ) {
      return { accessToken: parsed.accessToken, user: parsed.user };
    }
    storage.removeItem(SESSION_KEY);
    return null;
  } catch {
    storage.removeItem(SESSION_KEY);
    return null;
  }
}

export function setAuthSession(session: AuthSession): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearAuthSession(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(SESSION_KEY);
}

export function cacheSet<T>(key: string, data: T): CachedEntry<T> {
  const entry: CachedEntry<T> = {
    data,
    cachedAt: new Date().toISOString(),
  };
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }
  return entry;
}

export function cacheGet<T>(
  key: string,
  guard?: (data: unknown) => data is T,
): CachedEntry<T> | null {
  const storage = getStorage();
  if (!storage) return null;
  const cacheKey = `${CACHE_PREFIX}${key}`;
  const raw = storage.getItem(cacheKey);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !("data" in parsed) || typeof parsed.cachedAt !== "string") {
      storage.removeItem(cacheKey);
      return null;
    }
    if (guard && !guard(parsed.data)) {
      storage.removeItem(cacheKey);
      return null;
    }
    return {
      data: parsed.data as T,
      cachedAt: parsed.cachedAt,
    };
  } catch {
    storage.removeItem(cacheKey);
    return null;
  }
}

export function cacheRemove(key: string): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(`${CACHE_PREFIX}${key}`);
}

export function getUserCvs(userId: string): CvFileDto[] {
  const storage = getStorage();
  if (!storage) return [];
  const raw = storage.getItem(`${CVS_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isCvFileDto) : [];
  } catch {
    return [];
  }
}

export function addUserCv(userId: string, cv: CvFileDto): CvFileDto[] {
  const existing = getUserCvs(userId).filter((item) => item.id !== cv.id);
  const updated = [cv, ...existing.map((item) => ({ ...item, isPrimary: false }))];
  const storage = getStorage();
  if (storage) {
    storage.setItem(`${CVS_PREFIX}${userId}`, JSON.stringify(updated));
  }
  return updated;
}

export function getUserBulkRequests(userId: string): EnquiryBookingDto[] {
  const storage = getStorage();
  if (!storage) return [];
  const raw = storage.getItem(`${BULK_PREFIX}${userId}`);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isEnquiryBookingDto) : [];
  } catch {
    return [];
  }
}

export function addUserBulkRequest(userId: string, req: EnquiryBookingDto): EnquiryBookingDto[] {
  const existing = getUserBulkRequests(userId).filter((item) => item.id !== req.id);
  const updated = [req, ...existing];
  const storage = getStorage();
  if (storage) {
    storage.setItem(`${BULK_PREFIX}${userId}`, JSON.stringify(updated));
  }
  return updated;
}

export function clearUserScopedData(userId?: string): void {
  clearAuthSession();
  const storage = getStorage();
  if (!storage) return;

  const keysToRemove: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key) continue;
    if (
      key.startsWith(CACHE_PREFIX) ||
      (userId && (key === `${CVS_PREFIX}${userId}` || key === `${BULK_PREFIX}${userId}`)) ||
      (!userId && (key.startsWith(CVS_PREFIX) || key.startsWith(BULK_PREFIX)))
    ) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    storage.removeItem(key);
  }
}
