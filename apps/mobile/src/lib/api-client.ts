import type { Currency } from "@xjobs/config";
import type {
  AcademyProgramDto,
  AccountDeleteRequest,
  AccountDeleteResponse,
  ApplicationDto,
  ApplyJob,
  AuthMeResponse,
  BulkRecruitmentRequest,
  CandidateApplicationDto,
  CandidateProfileDto,
  CareerOrderDto,
  CareerServiceDto,
  CommunityCommentDto,
  CommunityPostDto,
  ConsentRecordDto,
  ContactEnquiry,
  CreateCareerOrder,
  CreateCommunityComment,
  CreateCommunityPost,
  CreateJob,
  CreateJobAlert,
  CvFileDto,
  EmployerApplicationDto,
  EmployerBillingResponse,
  EmployerJobDto,
  EmployerProfileDto,
  EnquiryBookingDto,
  FutureBooking,
  FutureEnquiry,
  HrPackageDto,
  InvoiceDto,
  JobAlertDto,
  JobDetailResponse,
  JobSearchQuery,
  LoginRequest,
  LoginResponse,
  PaginatedJobsResponse,
  PartnershipTierDto,
  PaymentCheckout,
  PaymentCheckoutResponse,
  PaymentVerifyResponse,
  PrivacyNoticeDto,
  PublicContentDto,
  RegisterRequest,
  RegisterResponse,
  SavedJobDto,
  SubmitEmployerKyb,
  TalentProfilePublicDto,
  TalentSearchQuery,
  UpdateApplicationStatus,
  UpdateConsentsRequest,
  UpdateEmployerProfile,
  UpdateJob,
  UpsertCandidateProfile,
  UpsertTalentProfile,
} from "@xjobs/contracts";
import { resolveApiBaseUrl } from "./config";
import { getAuthSession } from "./storage";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isNetworkError: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
    isNetworkError = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  getToken?: () => string | null;
  fetchImpl?: typeof fetch;
}

export interface HealthResponse {
  status: string;
  productName: string;
  dbOk: boolean;
  timestamp: string;
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val === undefined || val === "") continue;
    sp.set(key, String(val));
  }
  const encoded = sp.toString();
  return encoded ? `?${encoded}` : "";
}

export function createApiClient(options: ApiClientOptions = {}) {
  const getBaseUrl = () => (options.baseUrl ?? resolveApiBaseUrl()).replace(/\/+$/, "");
  const getToken = options.getToken ?? (() => getAuthSession()?.accessToken ?? null);
  const doFetch: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    opts: { body?: unknown; formData?: FormData; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (opts.auth !== false) {
      const token = getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    let bodyInit: BodyInit | undefined;
    if (opts.formData) {
      bodyInit = opts.formData;
    } else if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyInit = JSON.stringify(opts.body);
    }

    let response: Response;
    try {
      response = await doFetch(`${getBaseUrl()}${path}`, {
        method,
        headers,
        body: bodyInit,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Network connection failed. Please try again.";
      throw new ApiError(0, "NETWORK_ERROR", msg, undefined, true);
    }

    if (!response.ok) {
      let code = "API_ERROR";
      let message = `Request failed (${response.status})`;
      let details: unknown;
      try {
        const parsed = (await response.json()) as {
          error?: string;
          message?: string;
          details?: unknown;
        };
        if (typeof parsed.error === "string") code = parsed.error;
        if (typeof parsed.message === "string") message = parsed.message;
        details = parsed.details;
      } catch {
        // Non-JSON error response
      }
      throw new ApiError(response.status, code, message, details, false);
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  return {
    getBaseUrl,

    getHealth() {
      return request<HealthResponse>("GET", "/health", { auth: false });
    },

    // Auth & NDPA
    register(payload: RegisterRequest) {
      return request<RegisterResponse>("POST", "/api/v1/auth/register", {
        body: payload,
        auth: false,
      });
    },
    login(payload: LoginRequest) {
      return request<LoginResponse>("POST", "/api/v1/auth/login", {
        body: payload,
        auth: false,
      });
    },
    logout() {
      return request<{ loggedOut: true }>("POST", "/api/v1/auth/logout");
    },
    getMe() {
      return request<AuthMeResponse>("GET", "/api/v1/auth/me");
    },
    getPrivacyNotice() {
      return request<PrivacyNoticeDto>("GET", "/api/v1/ndpa/privacy-notice", { auth: false });
    },
    getConsents() {
      return request<{ consents: ConsentRecordDto[] }>("GET", "/api/v1/ndpa/consents");
    },
    updateConsents(payload: UpdateConsentsRequest & { privacyNotice?: boolean }) {
      return request<{ consents: ConsentRecordDto[] }>("PUT", "/api/v1/ndpa/consents", {
        body: payload,
      });
    },
    deleteAccount(payload: AccountDeleteRequest) {
      return request<AccountDeleteResponse>("POST", "/api/v1/account/delete", {
        body: payload,
      });
    },

    // Jobs Marketplace
    searchJobs(query: Partial<JobSearchQuery> = {}) {
      const qs = buildQueryString(query);
      return request<PaginatedJobsResponse>("GET", `/api/v1/jobs${qs}`, { auth: false });
    },
    getJobDetail(idOrSlug: string) {
      return request<JobDetailResponse>("GET", `/api/v1/jobs/${encodeURIComponent(idOrSlug)}`, {
        auth: false,
      });
    },

    // Candidate
    getCandidateProfile() {
      return request<{ profile: CandidateProfileDto }>("GET", "/api/v1/candidate/profile");
    },
    updateCandidateProfile(payload: UpsertCandidateProfile) {
      return request<{ profile: CandidateProfileDto }>("PUT", "/api/v1/candidate/profile", {
        body: payload,
      });
    },
    uploadCv(file: File) {
      const formData = new FormData();
      formData.append("file", file, file.name);
      return request<{ cv: CvFileDto }>("POST", "/api/v1/candidate/cv", { formData });
    },
    async downloadCv(cvId: string): Promise<{ blob: Blob; filename: string }> {
      const token = getToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      let response: Response;
      try {
        response = await doFetch(`${getBaseUrl()}/api/v1/candidate/cv/${encodeURIComponent(cvId)}`, {
          method: "GET",
          headers,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Network error while downloading CV";
        throw new ApiError(0, "NETWORK_ERROR", msg, undefined, true);
      }
      if (!response.ok) {
        throw new ApiError(response.status, "CV_DOWNLOAD_FAILED", `Failed to download CV (${response.status})`);
      }
      const disposition = response.headers.get("content-disposition") ?? "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const filename = match?.[1] ?? `cv-${cvId}.pdf`;
      const blob = await response.blob();
      return { blob, filename };
    },
    getSavedJobs() {
      return request<{ items: SavedJobDto[] }>("GET", "/api/v1/candidate/saved-jobs");
    },
    saveJob(jobId: string) {
      return request<{ savedJob: SavedJobDto }>(
        "POST",
        `/api/v1/candidate/saved-jobs/${encodeURIComponent(jobId)}`,
      );
    },
    unsaveJob(jobId: string) {
      return request<{ deleted: true; jobId: string }>(
        "DELETE",
        `/api/v1/candidate/saved-jobs/${encodeURIComponent(jobId)}`,
      );
    },
    getJobAlerts() {
      return request<{ items: JobAlertDto[] }>("GET", "/api/v1/candidate/alerts");
    },
    createJobAlert(payload: CreateJobAlert) {
      return request<{ alert: JobAlertDto }>("POST", "/api/v1/candidate/alerts", {
        body: payload,
      });
    },
    deleteJobAlert(id: string) {
      return request<{ deleted: true; id: string }>(
        "DELETE",
        `/api/v1/candidate/alerts/${encodeURIComponent(id)}`,
      );
    },
    applyToJob(jobId: string, payload: ApplyJob) {
      return request<{ application: ApplicationDto }>(
        "POST",
        `/api/v1/jobs/${encodeURIComponent(jobId)}/apply`,
        { body: payload },
      );
    },
    getCandidateApplications() {
      return request<{ items: CandidateApplicationDto[] }>(
        "GET",
        "/api/v1/candidate/applications",
      );
    },

    // Career Services
    getCareerServices() {
      return request<{ items: CareerServiceDto[] }>("GET", "/api/v1/career-services", {
        auth: false,
      });
    },
    createCareerOrder(payload: CreateCareerOrder) {
      return request<{ order: CareerOrderDto }>("POST", "/api/v1/career-services/orders", {
        body: payload,
      });
    },
    getCareerOrders() {
      return request<{ items: CareerOrderDto[] }>("GET", "/api/v1/career-services/orders");
    },
    getCareerOrder(id: string) {
      return request<{ order: CareerOrderDto }>(
        "GET",
        `/api/v1/career-services/orders/${encodeURIComponent(id)}`,
      );
    },

    // Employer Portal
    getEmployerProfile() {
      return request<{ profile: EmployerProfileDto }>("GET", "/api/v1/employer/profile");
    },
    updateEmployerProfile(payload: UpdateEmployerProfile) {
      return request<{ profile: EmployerProfileDto }>("PUT", "/api/v1/employer/profile", {
        body: payload,
      });
    },
    submitEmployerVerification(payload: SubmitEmployerKyb) {
      return request<{ employer: EmployerProfileDto }>("POST", "/api/v1/employer/verification", {
        body: payload,
      });
    },
    getEmployerJobs() {
      return request<{ items: EmployerJobDto[] }>("GET", "/api/v1/employer/jobs");
    },
    createEmployerJob(payload: CreateJob) {
      return request<{ job: EmployerJobDto }>("POST", "/api/v1/employer/jobs", {
        body: payload,
      });
    },
    updateEmployerJob(id: string, payload: UpdateJob) {
      return request<{ job: EmployerJobDto }>(
        "PATCH",
        `/api/v1/employer/jobs/${encodeURIComponent(id)}`,
        { body: payload },
      );
    },
    getEmployerJobApplications(jobId: string) {
      return request<{ items: EmployerApplicationDto[] }>(
        "GET",
        `/api/v1/employer/jobs/${encodeURIComponent(jobId)}/applications`,
      );
    },
    updateEmployerApplicationStatus(appId: string, payload: UpdateApplicationStatus) {
      return request<{ application: EmployerApplicationDto }>(
        "PATCH",
        `/api/v1/employer/applications/${encodeURIComponent(appId)}`,
        { body: payload },
      );
    },
    createBulkRecruitment(payload: BulkRecruitmentRequest) {
      return request<{ request: EnquiryBookingDto }>(
        "POST",
        "/api/v1/employer/bulk-recruitment",
        { body: payload },
      );
    },
    getEmployerBilling() {
      return request<EmployerBillingResponse>("GET", "/api/v1/employer/billing");
    },

    // Talent Network, Community & Public
    searchTalentNetwork(query: Partial<TalentSearchQuery> = {}) {
      const qs = buildQueryString(query);
      return request<{
        items: TalentProfilePublicDto[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>("GET", `/api/v1/talent-network${qs}`, { auth: false });
    },
    upsertTalentProfile(payload: UpsertTalentProfile) {
      return request<{ profile: TalentProfilePublicDto }>(
        "PUT",
        "/api/v1/talent-network/profile",
        { body: payload },
      );
    },
    getCommunityPosts(page = 1, limit = 20) {
      const qs = buildQueryString({ page, limit });
      return request<{
        items: CommunityPostDto[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>("GET", `/api/v1/community/posts${qs}`, { auth: false });
    },
    createCommunityPost(payload: CreateCommunityPost) {
      return request<{ post: CommunityPostDto }>("POST", "/api/v1/community/posts", {
        body: payload,
      });
    },
    createCommunityComment(postId: string, payload: CreateCommunityComment) {
      return request<{ comment: CommunityCommentDto }>(
        "POST",
        `/api/v1/community/posts/${encodeURIComponent(postId)}/comments`,
        { body: payload },
      );
    },
    getPublicContent() {
      return request<PublicContentDto>("GET", "/api/v1/content/public", { auth: false });
    },
    submitContactEnquiry(payload: ContactEnquiry) {
      return request<{ enquiry: EnquiryBookingDto }>("POST", "/api/v1/enquiries/contact", {
        body: payload,
      });
    },

    // Future-Activation (Academy, HR Solutions, Partnerships)
    getAcademyPrograms() {
      return request<{ items: AcademyProgramDto[] }>("GET", "/api/v1/academy/programs", {
        auth: false,
      });
    },
    submitAcademyEnquiry(payload: FutureEnquiry) {
      return request<{ enquiry: EnquiryBookingDto }>("POST", "/api/v1/academy/enquiries", {
        body: payload,
      });
    },
    submitAcademyBooking(payload: FutureBooking) {
      return request<{ booking: EnquiryBookingDto }>("POST", "/api/v1/academy/bookings", {
        body: payload,
      });
    },
    getHrPackages() {
      return request<{ items: HrPackageDto[] }>("GET", "/api/v1/hr-solutions/packages", {
        auth: false,
      });
    },
    submitHrEnquiry(payload: FutureEnquiry) {
      return request<{ enquiry: EnquiryBookingDto }>("POST", "/api/v1/hr-solutions/enquiries", {
        body: payload,
      });
    },
    submitHrBooking(payload: FutureBooking) {
      return request<{ booking: EnquiryBookingDto }>("POST", "/api/v1/hr-solutions/bookings", {
        body: payload,
      });
    },
    getPartnershipTiers() {
      return request<{ items: PartnershipTierDto[] }>("GET", "/api/v1/partnerships/tiers", {
        auth: false,
      });
    },
    submitPartnershipEnquiry(payload: FutureEnquiry) {
      return request<{ enquiry: EnquiryBookingDto }>("POST", "/api/v1/partnerships/enquiries", {
        body: payload,
      });
    },
    submitPartnershipBooking(payload: FutureBooking) {
      return request<{ booking: EnquiryBookingDto }>("POST", "/api/v1/partnerships/bookings", {
        body: payload,
      });
    },

    // Payments & Invoices
    checkoutPayment(
      payload: PaymentCheckout & {
        subscriptionTier?: "SME_GROWTH" | "ENTERPRISE_PRO";
        currency?: Currency;
      },
    ) {
      return request<PaymentCheckoutResponse>("POST", "/api/v1/payments/checkout", {
        body: payload,
      });
    },
    verifyPayment(reference: string) {
      return request<PaymentVerifyResponse>(
        "GET",
        `/api/v1/payments/verify/${encodeURIComponent(reference)}`,
      );
    },
    getInvoices() {
      return request<{ items: InvoiceDto[] }>("GET", "/api/v1/invoices");
    },
    getInvoice(id: string) {
      return request<{ invoice: InvoiceDto }>("GET", `/api/v1/invoices/${encodeURIComponent(id)}`);
    },
  };
}

export const apiClient = createApiClient();
