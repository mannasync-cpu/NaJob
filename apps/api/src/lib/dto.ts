import type { Currency } from "@xjobs/config";
import type {
  AdminUserDto,
  ApplicationDto,
  AuthUserDto,
  CareerOrderDto,
  CommunityCommentDto,
  CommunityPostDto,
  EmployerJobDto,
  EmployerProfileDto,
  EnquiryBookingDto,
  InvoiceDto,
  JobDetailDto,
  JobSummaryDto,
  PaymentTransactionDto,
  RefundLogDto,
  Role,
  TalentProfilePublicDto,
  UserStatus,
} from "@xjobs/contracts";
import type {
  careerOrders,
  communityComments,
  communityPosts,
  employers,
  enquiriesBookings,
  invoices,
  jobs,
  paymentTransactions,
  refundLogs,
  talentProfiles,
  users,
  applications,
} from "@xjobs/db";

type UserRow = typeof users.$inferSelect;
type EmployerRow = typeof employers.$inferSelect;
type JobRow = typeof jobs.$inferSelect;
type ApplicationRow = typeof applications.$inferSelect;
type CareerOrderRow = typeof careerOrders.$inferSelect;
type EnquiryRow = typeof enquiriesBookings.$inferSelect;
type PaymentTxRow = typeof paymentTransactions.$inferSelect;
type InvoiceRow = typeof invoices.$inferSelect;
type RefundLogRow = typeof refundLogs.$inferSelect;
type TalentProfileRow = typeof talentProfiles.$inferSelect;
type CommunityPostRow = typeof communityPosts.$inferSelect;
type CommunityCommentRow = typeof communityComments.$inferSelect;

export function toAuthUserDto(row: UserRow): AuthUserDto {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone ?? null,
    role: row.role as Role,
    status: row.status as UserStatus,
    mfaEnabled: row.mfaEnabled,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAdminUserDto(row: UserRow): AdminUserDto {
  return toAuthUserDto(row);
}

export function toEmployerProfileDto(row: EmployerRow): EmployerProfileDto {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId ?? null,
    companyName: row.companyName,
    slug: row.slug,
    industry: row.industry,
    companySize: row.companySize as EmployerProfileDto["companySize"],
    website: row.website ?? null,
    location: row.location,
    description: row.description ?? null,
    cacNumber: row.cacNumber ?? null,
    tinNumber: row.tinNumber ?? null,
    contactPersonName: row.contactPersonName ?? null,
    contactPhone: row.contactPhone ?? null,
    verificationStatus: row.verificationStatus as EmployerProfileDto["verificationStatus"],
    verificationNotes: row.verificationNotes ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    subscriptionTier: row.subscriptionTier,
    subscriptionStatus: row.subscriptionStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toJobSummaryDto(job: JobRow, employer: EmployerRow): JobSummaryDto {
  return {
    id: job.id,
    employerId: job.employerId,
    employerName: employer.companyName,
    employerVerified: employer.verificationStatus === "VERIFIED",
    title: job.title,
    slug: job.slug,
    industry: job.industry,
    location: job.location,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency as Currency,
    salaryPeriod: job.salaryPeriod as JobSummaryDto["salaryPeriod"],
    experienceLevel: job.experienceLevel as JobSummaryDto["experienceLevel"],
    employmentType: job.employmentType as JobSummaryDto["employmentType"],
    workMode: job.workMode as JobSummaryDto["workMode"],
    status: job.status as JobSummaryDto["status"],
    applicationDeadline: job.applicationDeadline ? job.applicationDeadline.toISOString() : null,
    publishedAt: job.publishedAt ? job.publishedAt.toISOString() : null,
  };
}

export function toJobDetailDto(job: JobRow, employer: EmployerRow): JobDetailDto {
  return {
    ...toJobSummaryDto(job, employer),
    description: job.description,
    requirements: job.requirements,
    employerIndustry: employer.industry,
    employerLocation: employer.location,
    employerWebsite: employer.website ?? null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toEmployerJobDto(job: JobRow, employerName?: string): EmployerJobDto {
  return {
    id: job.id,
    employerId: job.employerId,
    ...(employerName !== undefined ? { employerName } : {}),
    title: job.title,
    slug: job.slug,
    description: job.description,
    requirements: job.requirements,
    industry: job.industry,
    location: job.location,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency as Currency,
    salaryPeriod: job.salaryPeriod as EmployerJobDto["salaryPeriod"],
    experienceLevel: job.experienceLevel as EmployerJobDto["experienceLevel"],
    employmentType: job.employmentType as EmployerJobDto["employmentType"],
    workMode: job.workMode as EmployerJobDto["workMode"],
    status: job.status as EmployerJobDto["status"],
    moderationReason: job.moderationReason ?? null,
    applicationDeadline: job.applicationDeadline ? job.applicationDeadline.toISOString() : null,
    publishedAt: job.publishedAt ? job.publishedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export function toApplicationDto(row: ApplicationRow): ApplicationDto {
  return {
    id: row.id,
    jobId: row.jobId,
    candidateId: row.candidateId,
    cvFileId: row.cvFileId ?? null,
    coverNote: row.coverNote ?? null,
    expectedSalaryMinor: row.expectedSalaryMinor ?? null,
    currency: row.currency as Currency,
    status: row.status as ApplicationDto["status"],
    appliedAt: row.appliedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCareerOrderDto(row: CareerOrderRow, serviceTitle?: string): CareerOrderDto {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    userId: row.userId ?? null,
    serviceId: row.serviceId,
    ...(serviceTitle !== undefined ? { serviceTitle } : {}),
    cvFileId: row.cvFileId ?? null,
    amountMinor: row.amountMinor,
    currency: row.currency as Currency,
    paymentStatus: row.paymentStatus as CareerOrderDto["paymentStatus"],
    deliveryStatus: row.deliveryStatus as CareerOrderDto["deliveryStatus"],
    targetRole: row.targetRole ?? null,
    notes: row.notes ?? null,
    deliveryNotes: row.deliveryNotes ?? null,
    deliverableUrl: row.deliverableUrl ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toEnquiryBookingDto(row: EnquiryRow): EnquiryBookingDto {
  return {
    id: row.id,
    userId: row.userId ?? null,
    domain: row.domain as EnquiryBookingDto["domain"],
    submissionType: row.submissionType as EnquiryBookingDto["submissionType"],
    referenceEntityId: row.referenceEntityId ?? null,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone ?? null,
    organisation: row.organisation ?? null,
    subject: row.subject ?? null,
    message: row.message ?? null,
    preferredDate: row.preferredDate ? row.preferredDate.toISOString() : null,
    participantCount: row.participantCount ?? null,
    deliveryMode: row.deliveryMode ?? null,
    metadata: row.metadata ?? null,
    status: row.status as EnquiryBookingDto["status"],
    adminNotes: row.adminNotes ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPaymentTransactionDto(row: PaymentTxRow): PaymentTransactionDto {
  return {
    id: row.id,
    userId: row.userId ?? null,
    reference: row.reference,
    provider: row.provider as PaymentTransactionDto["provider"],
    providerReference: row.providerReference ?? null,
    entityType: row.entityType as PaymentTransactionDto["entityType"],
    entityId: row.entityId,
    amountMinor: row.amountMinor,
    currency: row.currency as Currency,
    status: row.status as PaymentTransactionDto["status"],
    authorizationUrl: row.authorizationUrl ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toInvoiceDto(row: InvoiceRow): InvoiceDto {
  return {
    id: row.id,
    transactionId: row.transactionId,
    userId: row.userId ?? null,
    invoiceNumber: row.invoiceNumber,
    fiscalYear: row.fiscalYear,
    sequenceNumber: row.sequenceNumber,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    lineItems: row.lineItems,
    subtotalMinor: row.subtotalMinor,
    taxMinor: row.taxMinor,
    totalMinor: row.totalMinor,
    currency: row.currency as Currency,
    status: row.status as InvoiceDto["status"],
    isAnonymized: row.isAnonymized,
    anonymizedAt: row.anonymizedAt ? row.anonymizedAt.toISOString() : null,
    issuedAt: row.issuedAt.toISOString(),
  };
}

export function toRefundLogDto(row: RefundLogRow): RefundLogDto {
  return {
    id: row.id,
    transactionId: row.transactionId,
    processedByUserId: row.processedByUserId ?? null,
    processedByRole: row.processedByRole,
    amountMinor: row.amountMinor,
    currency: row.currency as Currency,
    reason: row.reason,
    status: row.status as RefundLogDto["status"],
    providerRefundRef: row.providerRefundRef ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toTalentProfileDto(row: TalentProfileRow): TalentProfilePublicDto {
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName,
    headline: row.headline,
    bio: row.bio ?? null,
    industry: row.industry,
    location: row.location,
    experienceLevel: row.experienceLevel as TalentProfilePublicDto["experienceLevel"],
    skills: row.skills,
    availability: row.availability as TalentProfilePublicDto["availability"],
    portfolioUrl: row.portfolioUrl ?? null,
    isVisible: row.isVisible,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCommunityCommentDto(row: CommunityCommentRow): CommunityCommentDto {
  return {
    id: row.id,
    postId: row.postId,
    authorId: row.authorId ?? null,
    authorName: row.authorNameSnapshot,
    body: row.body,
    status: row.status as CommunityCommentDto["status"],
    createdAt: row.createdAt.toISOString(),
  };
}

export function toCommunityPostDto(
  row: CommunityPostRow,
  comments?: CommunityCommentDto[],
): CommunityPostDto {
  return {
    id: row.id,
    authorId: row.authorId ?? null,
    authorName: row.authorNameSnapshot,
    title: row.title,
    body: row.body,
    category: row.category as CommunityPostDto["category"],
    status: row.status as CommunityPostDto["status"],
    moderationReason: row.moderationReason ?? null,
    ...(comments !== undefined
      ? { commentsCount: comments.length, comments }
      : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
