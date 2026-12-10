import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "../lib/api-client";
import { resolveApiBaseUrl } from "../lib/config";
import { jsonResponse } from "./test-helpers";

describe("api-client & environment configuration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves API base URL preferring VITE_API_BASE_URL, falling back to VITE_API_URL, and stripping trailing slashes", () => {
    expect(
      resolveApiBaseUrl({
        VITE_API_BASE_URL: "https://api.example.ng///",
        VITE_API_URL: "http://localhost:4001",
      }),
    ).toBe("https://api.example.ng");

    expect(
      resolveApiBaseUrl({
        VITE_API_URL: "http://10.0.2.2:4000/",
      }),
    ).toBe("http://10.0.2.2:4000");

    expect(resolveApiBaseUrl({})).toBe("http://localhost:4000");
  });

  it("injects only CORS-safe headers (Authorization & Content-Type), handles empty POST bodies, and omits Content-Type on FormData", async () => {
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(async () => jsonResponse({ loggedOut: true }));
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getToken: () => "jwt-token-123",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await client.logout();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, logoutInit] = fetchMock.mock.calls[0]!;
    expect(logoutInit?.method).toBe("POST");
    expect(logoutInit?.body).toBeUndefined();
    expect(logoutInit?.headers).toEqual({
      Authorization: "Bearer jwt-token-123",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          cv: {
            id: "cv-1",
            originalFilename: "resume.pdf",
            mimeType: "application/pdf",
            sizeBytes: 1024,
            isPrimary: true,
            uploadedAt: "2026-02-01T00:00:00.000Z",
          },
        },
        201,
      ),
    );
    const pdf = new File(["%PDF-1.4"], "resume.pdf", { type: "application/pdf" });
    await client.uploadCv(pdf);
    const [, uploadInit] = fetchMock.mock.calls[1]!;
    expect(uploadInit?.body).toBeInstanceOf(FormData);
    expect(uploadInit?.headers).toEqual({
      Authorization: "Bearer jwt-token-123",
    });
  });

  it("parses structured ApiError responses and marks network rejections cleanly", async () => {
    const apiErrClient = createApiClient({
      baseUrl: "http://localhost:4000",
      getToken: () => null,
      fetchImpl: (async () =>
        jsonResponse(
          { error: "CONSENT_REQUIRED", message: "Talent Network consent required" },
          403,
        )) as unknown as typeof fetch,
    });

    await expect(
      apiErrClient.upsertTalentProfile({
        headline: "Engineer",
        skills: ["TypeScript"],
        industry: "Technology & Software",
        location: "Lagos",
        experienceLevel: "MID",
        availability: "OPEN",
        isVisible: true,
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "CONSENT_REQUIRED",
      isNetworkError: false,
    });

    const offlineClient = createApiClient({
      baseUrl: "http://localhost:4000",
      getToken: () => null,
      fetchImpl: (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
    });

    try {
      await offlineClient.searchJobs({});
      throw new Error("Expected network error");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).isNetworkError).toBe(true);
      expect((err as ApiError).code).toBe("NETWORK_ERROR");
    }
  });
});
