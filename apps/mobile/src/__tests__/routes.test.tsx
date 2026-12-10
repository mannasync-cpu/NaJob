import { BRAND_CONFIG } from "@xjobs/config";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../context/AuthContext";
import { resolveInitialRouteFromPathname } from "../lib/routes";
import { AuthScreen } from "../screens/AuthScreen";
import { installFetchMock, jsonResponse } from "./test-helpers";

describe("Mobile URL pathname routing & 404 fallback", () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("maps known web & Capacitor entry pathnames and returns not-found for unknown paths", () => {
    expect(resolveInitialRouteFromPathname("/")).toEqual({ route: "home" });
    expect(resolveInitialRouteFromPathname("/index.html")).toEqual({ route: "home" });
    expect(resolveInitialRouteFromPathname("/android_asset/public/index.html")).toEqual({
      route: "home",
    });
    expect(resolveInitialRouteFromPathname("file:///android_asset/public/index.html")).toEqual({
      route: "home",
    });
    expect(
      resolveInitialRouteFromPathname("file:///android_asset/public/index.html?v=1#top"),
    ).toEqual({
      route: "home",
    });
    expect(
      resolveInitialRouteFromPathname("/var/containers/Bundle/Application/App/public/index.html"),
    ).toEqual({
      route: "home",
    });
    expect(resolveInitialRouteFromPathname("/login")).toEqual({ route: "auth", authMode: "login" });
    expect(resolveInitialRouteFromPathname("/register")).toEqual({
      route: "auth",
      authMode: "register",
    });
    expect(resolveInitialRouteFromPathname("/jobs")).toEqual({ route: "jobs" });
    expect(resolveInitialRouteFromPathname("/jobs/abc-123")).toEqual({
      route: "job-detail",
      jobId: "abc-123",
    });
    expect(resolveInitialRouteFromPathname("/jobs/%E0%A4%A")).toEqual({
      route: "not-found",
    });
    expect(resolveInitialRouteFromPathname("/candidate/profile")).toEqual({
      route: "candidate-profile",
    });
    expect(resolveInitialRouteFromPathname("/candidate/applications")).toEqual({
      route: "applications",
    });
    expect(resolveInitialRouteFromPathname("/employer/jobs/new")).toEqual({
      route: "employer-jobs",
    });
    expect(resolveInitialRouteFromPathname("/academy")).toEqual({ route: "academy" });
    expect(resolveInitialRouteFromPathname("/non-existent-mobile-route-999")).toEqual({
      route: "not-found",
    });
  });

  it("renders the Home screen when loaded at Capacitor Android entrypoint /android_asset/public/index.html", () => {
    installFetchMock(() => jsonResponse({ items: [] }));
    window.history.replaceState({}, "", "/android_asset/public/index.html");

    render(<App />);

    expect(screen.queryByText(/404 — Page Not Found/i)).toBeNull();
    expect(screen.getByLabelText(/Quick job search/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Search jobs/i })).toBeTruthy();
  });

  it("renders 404 safely without throwing on malformed percent-encoded /jobs/%E0%A4%A", () => {
    installFetchMock(() => jsonResponse({ items: [] }));
    window.history.replaceState({}, "", "/jobs/%E0%A4%A");

    render(<App />);

    expect(screen.getByText(/404 — Page Not Found/i)).toBeTruthy();
  });

  it("opens Create Account mode directly when loaded at /register", () => {
    installFetchMock(() => jsonResponse({ items: [] }));
    window.history.replaceState({}, "", "/register");

    render(<App />);

    expect(
      screen.getByText(new RegExp(`Create ${BRAND_CONFIG.productName} Account`, "i")),
    ).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /NDPA Privacy Notice/i })).toBeTruthy();
  });

  it("syncs AuthScreen mode on initialMode prop updates and browser popstate between /login and /register", () => {
    installFetchMock(() => jsonResponse({ items: [] }));
    const onNavigate = vi.fn();

    const { rerender } = render(
      <AuthProvider>
        <AuthScreen initialMode="login" onNavigate={onNavigate} />
      </AuthProvider>,
    );
    expect(screen.getByText(new RegExp(`Sign in to ${BRAND_CONFIG.productName}`, "i"))).toBeTruthy();

    rerender(
      <AuthProvider>
        <AuthScreen initialMode="register" onNavigate={onNavigate} />
      </AuthProvider>,
    );
    expect(
      screen.getByText(new RegExp(`Create ${BRAND_CONFIG.productName} Account`, "i")),
    ).toBeTruthy();

    cleanup();
    window.history.replaceState({}, "", "/login");
    render(<App />);
    expect(screen.getByText(new RegExp(`Sign in to ${BRAND_CONFIG.productName}`, "i"))).toBeTruthy();

    act(() => {
      window.history.pushState({}, "", "/register");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(
      screen.getByText(new RegExp(`Create ${BRAND_CONFIG.productName} Account`, "i")),
    ).toBeTruthy();

    act(() => {
      window.history.pushState({}, "", "/login");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByText(new RegExp(`Sign in to ${BRAND_CONFIG.productName}`, "i"))).toBeTruthy();
  });

  it("renders a BVODAC 404 fallback screen for unknown routes and navigates home via Return Home", () => {
    installFetchMock(() => jsonResponse({ items: [] }));
    window.history.replaceState({}, "", "/non-existent-mobile-route-999");

    render(<App />);

    expect(screen.getByText(/404 — Page Not Found/i)).toBeTruthy();
    const returnHomeBtn = screen.getByRole("button", { name: /Return Home/i });
    fireEvent.click(returnHomeBtn);

    expect(screen.queryByText(/404 — Page Not Found/i)).toBeNull();
    expect(screen.getByLabelText(/Quick job search/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Search jobs/i })).toBeTruthy();
  });
});
