import type { Currency } from "@xjobs/config";
import type {
  AdminEnquiryQuery,
  AdminPaymentsQuery,
  AdminPaymentsResponse,
  AdminUpdateCareerOrder,
  AdminUpdateEnquiry,
  AdminUpdateUser,
  AdminUserDto,
  AdminUserListQuery,
  AuthMeResponse,
  CareerOrderDto,
  CommunityPostDto,
  CreateRefund,
  CreateRefundResponse,
  EmployerJobDto,
  EmployerProfileDto,
  EnquiryBookingDto,
  HealthResponse,
  InvoiceDto,
  LoginRequest,
  LoginResponse,
  MfaSetupResponse,
  MfaVerifyRequest,
  MfaVerifyResponse,
  ModerateCommunityPost,
  ModerateJobDecision,
  OwnerAnalyticsDto,
  PublicContentDto,
  UpdatePublicContent,
  VerifyEmployerDecision,
} from "@xjobs/contracts";
import { getApiBaseUrl } from "./env";

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly details?: unknown;

  constructor(statusCode: number, errorCode: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export type AdminUpdateEnquiryPayload = AdminUpdateEnquiry & {
  quotedAmountMinor?: number;
  currency?: Currency;
};

type AuthInvalidatedHandler = () => void;

let authInvalidatedHandler: AuthInvalidatedHandler | null = null;

export function setAuthInvalidatedHandler(handler: AuthInvalidatedHandler | null): void {
  authInvalidatedHandler = handler;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  token?: string | null;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  suppressAuthInvalidation?: boolean;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${base}${normalizedPath}`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url.toString();
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const fallbackMessage = response.statusText || `Request failed with status ${response.status}`;
  try {
    const data = (await response.json()) as Partial<{
      error: string;
      message: string;
      statusCode: number;
      details: unknown;
    }>;
    return new ApiClientError(
      data.statusCode ?? response.status,
      data.error ?? "REQUEST_FAILED",
      data.message ?? fallbackMessage,
      data.details,
    );
  } catch {
    return new ApiClientError(response.status, "REQUEST_FAILED", fallbackMessage);
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", token, body, query, suppressAuthInvalidation = false } = options;
  const headers: Record<string, string> = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let serializedBody: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }

  const response = await fetch(buildUrl(path, query), {
    method,
    headers,
    ...(serializedBody !== undefined ? { body: serializedBody } : {}),
  });

  if (!response.ok) {
    const err = await parseErrorResponse(response);
    const shouldInvalidate =
      !suppressAuthInvalidation &&
      Boolean(token) &&
      (err.statusCode === 401 || (err.statusCode === 403 && err.errorCode === "MFA_REQUIRED"));

    if (shouldInvalidate && authInvalidatedHandler) {
      authInvalidatedHandler();
    }
    throw err;
  }

  return (await response.json()) as T;
}

export async function downloadAuthenticatedBlob(
  path: string,
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(buildUrl(path), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const err = await parseErrorResponse(response);
    if (
      err.statusCode === 401 ||
      (err.statusCode === 403 && err.errorCode === "MFA_REQUIRED")
    ) {
      authInvalidatedHandler?.();
    }
    throw err;
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? "candidate-cv";
  const blob = await response.blob();
  return { blob, filename };
}

export const adminApi = {
  getHealth(): Promise<HealthResponse> {
    return apiRequest<HealthResponse>("/health", { suppressAuthInvalidation: true });
  },

  getOpenApiSpec(): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>("/api/v1/openapi.json", {
      suppressAuthInvalidation: true,
    });
  },

  login(payload: LoginRequest): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/api/v1/auth/login", {
      method: "POST",
      body: payload,
      suppressAuthInvalidation: true,
    });
  },

  setupMfa(token: string): Promise<MfaSetupResponse> {
    return apiRequest<MfaSetupResponse>("/api/v1/auth/mfa/setup", {
      method: "POST",
      token,
      body: {},
      suppressAuthInvalidation: true,
    });
  },

  verifyMfa(payload: MfaVerifyRequest, token?: string | null): Promise<MfaVerifyResponse> {
    return apiRequest<MfaVerifyResponse>("/api/v1/auth/mfa/verify", {
      method: "POST",
      token: token ?? undefined,
      body: payload,
      suppressAuthInvalidation: true,
    });
  },

  getMe(token: string): Promise<AuthMeResponse> {
    return apiRequest<AuthMeResponse>("/api/v1/auth/me", {
      token,
    });
  },

  logout(token: string): Promise<{ loggedOut: boolean }> {
    return apiRequest<{ loggedOut: boolean }>("/api/v1/auth/logout", {
      method: "POST",
      token,
      body: {},
      suppressAuthInvalidation: true,
    });
  },

  getPendingEmployers(token: string): Promise<{ items: EmployerProfileDto[] }> {
    return apiRequest<{ items: EmployerProfileDto[] }>("/api/v1/admin/employers/pending", {
      token,
    });
  },

  verifyEmployer(
    token: string,
    employerId: string,
    payload: VerifyEmployerDecision,
  ): Promise<{ employer: EmployerProfileDto }> {
    return apiRequest<{ employer: EmployerProfileDto }>(
      `/api/v1/admin/employers/${employerId}/verify`,
      {
        method: "PATCH",
        token,
        body: payload,
      },
    );
  },

  getPendingJobs(token: string): Promise<{ items: EmployerJobDto[] }> {
    return apiRequest<{ items: EmployerJobDto[] }>("/api/v1/admin/jobs/pending", {
      token,
    });
  },

  moderateJob(
    token: string,
    jobId: string,
    payload: ModerateJobDecision,
  ): Promise<{ job: EmployerJobDto }> {
    return apiRequest<{ job: EmployerJobDto }>(`/api/v1/admin/jobs/${jobId}/moderate`, {
      method: "PATCH",
      token,
      body: payload,
    });
  },

  getCommunityPosts(page = 1, limit = 20): Promise<PaginatedResult<CommunityPostDto>> {
    return apiRequest<PaginatedResult<CommunityPostDto>>("/api/v1/community/posts", {
      query: { page, limit },
    });
  },

  moderateCommunityPost(
    token: string,
    postId: string,
    payload: ModerateCommunityPost,
  ): Promise<{ post: CommunityPostDto }> {
    return apiRequest<{ post: CommunityPostDto }>(`/api/v1/admin/community/posts/${postId}`, {
      method: "PATCH",
      token,
      body: payload,
    });
  },

  getCareerOrders(token: string): Promise<{ orders: CareerOrderDto[] }> {
    return apiRequest<{ orders: CareerOrderDto[] }>("/api/v1/admin/career-orders", {
      token,
    });
  },

  updateCareerOrder(
    token: string,
    orderId: string,
    payload: AdminUpdateCareerOrder,
  ): Promise<{ order: CareerOrderDto }> {
    return apiRequest<{ order: CareerOrderDto }>(`/api/v1/admin/career-orders/${orderId}`, {
      method: "PATCH",
      token,
      body: payload,
    });
  },

  downloadCandidateCv(token: string, cvFileId: string): Promise<{ blob: Blob; filename: string }> {
    return downloadAuthenticatedBlob(`/api/v1/candidate/cv/${cvFileId}`, token);
  },

  getPublicContent(): Promise<PublicContentDto> {
    return apiRequest<PublicContentDto>("/api/v1/content/public");
  },

  updatePublicContent(token: string, payload: UpdatePublicContent): Promise<PublicContentDto> {
    return apiRequest<PublicContentDto>("/api/v1/admin/content/public", {
      method: "PUT",
      token,
      body: payload,
    });
  },

  getUsers(
    token: string,
    query: Partial<AdminUserListQuery> = {},
  ): Promise<PaginatedResult<AdminUserDto>> {
    return apiRequest<PaginatedResult<AdminUserDto>>("/api/v1/admin/users", {
      token,
      query,
    });
  },

  updateUser(
    token: string,
    userId: string,
    payload: AdminUpdateUser,
  ): Promise<{ user: AdminUserDto }> {
    return apiRequest<{ user: AdminUserDto }>(`/api/v1/admin/users/${userId}`, {
      method: "PATCH",
      token,
      body: payload,
    });
  },

  getEnquiries(
    token: string,
    query: Partial<AdminEnquiryQuery> = {},
  ): Promise<{ items: EnquiryBookingDto[] }> {
    return apiRequest<{ items: EnquiryBookingDto[] }>("/api/v1/admin/enquiries", {
      token,
      query,
    });
  },

  updateEnquiry(
    token: string,
    enquiryId: string,
    payload: AdminUpdateEnquiryPayload,
  ): Promise<{ enquiry: EnquiryBookingDto }> {
    return apiRequest<{ enquiry: EnquiryBookingDto }>(`/api/v1/admin/enquiries/${enquiryId}`, {
      method: "PATCH",
      token,
      body: payload,
    });
  },

  getPayments(
    token: string,
    query: Partial<AdminPaymentsQuery> = {},
  ): Promise<AdminPaymentsResponse> {
    return apiRequest<AdminPaymentsResponse>("/api/v1/admin/payments", {
      token,
      query,
    });
  },

  createRefund(token: string, payload: CreateRefund): Promise<CreateRefundResponse> {
    return apiRequest<CreateRefundResponse>("/api/v1/admin/refunds", {
      method: "POST",
      token,
      body: payload,
    });
  },

  getInvoice(token: string, invoiceId: string): Promise<{ invoice: InvoiceDto }> {
    return apiRequest<{ invoice: InvoiceDto }>(`/api/v1/invoices/${invoiceId}`, {
      token,
    });
  },

  getOwnerAnalytics(token: string): Promise<OwnerAnalyticsDto> {
    return apiRequest<OwnerAnalyticsDto>("/api/v1/admin/analytics", {
      token,
    });
  },
};
