import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiRequest, setUnauthorizedHandler } from "@/lib/api-client";
import { toSafeHttpUrl } from "@/lib/format";

describe("apiRequest 401 unauthorized handler hygiene", () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("invokes globalUnauthorizedHandler exactly once on non-exempt 401 responses", async () => {
    const handler = vi.fn();
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(handler);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            statusCode: 401,
            error: "UNAUTHORIZED",
            message: "Token expired",
          }),
          { status: 401 },
        ),
      ),
    );

    await expect(
      apiRequest("/api/v1/candidate/profile", {
        baseUrl: "http://localhost:4000",
        onUnauthorized,
      }),
    ).rejects.toThrow(ApiClientError);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("honors skipUnauthorizedHandler: true even on non-exempt 401 paths", async () => {
    const handler = vi.fn();
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(handler);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            statusCode: 401,
            error: "INVALID_PASSWORD",
            message: "Wrong password",
          }),
          { status: 401 },
        ),
      ),
    );

    await expect(
      apiRequest("/api/v1/candidate/profile", {
        baseUrl: "http://localhost:4000",
        onUnauthorized,
        skipUnauthorizedHandler: true,
      }),
    ).rejects.toThrow(ApiClientError);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("toSafeHttpUrl edge-case sanitization", () => {
  it("rejects backslash-prefixed relative paths and ASCII control characters", () => {
    expect(toSafeHttpUrl("/\\evil.com")).toBeNull();
    expect(toSafeHttpUrl("//evil.com")).toBeNull();
    expect(toSafeHttpUrl("/\t/evil.com")).toBeNull();
    expect(toSafeHttpUrl("https://example.ng/cv\n.pdf")).toBeNull();
    expect(toSafeHttpUrl("https://example.ng\u0000/bad")).toBeNull();
    expect(toSafeHttpUrl("javascript:alert(1)")).toBeNull();
  });

  it("allows valid relative paths and http/https URLs", () => {
    expect(toSafeHttpUrl("/downloads/cv.pdf")).toBe("/downloads/cv.pdf");
    expect(toSafeHttpUrl("  https://xjobs.ng/jobs?q=lagos  ")).toBe(
      "https://xjobs.ng/jobs?q=lagos",
    );
  });
});
