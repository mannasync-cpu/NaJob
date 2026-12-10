export type MobileRoute =
  | "home"
  | "auth"
  | "jobs"
  | "job-detail"
  | "saved-alerts"
  | "applications"
  | "candidate-profile"
  | "careers"
  | "employer-overview"
  | "employer-jobs"
  | "employer-applicants"
  | "employer-billing"
  | "talent"
  | "community"
  | "academy"
  | "hr-solutions"
  | "partnerships"
  | "public-info"
  | "invoices"
  | "ndpa-privacy"
  | "not-found";

export interface RouteState {
  route: MobileRoute;
  jobId?: string;
}

export interface ResolvedInitialRoute {
  route: MobileRoute;
  authMode?: "login" | "register";
  jobId?: string;
  q?: string;
}

export function resolveInitialRouteFromPathname(pathname: string): ResolvedInitialRoute {
  const rawInput = pathname || "/";
  const hashStripped = rawInput.split("#")[0] ?? "/";
  const qIndex = hashStripped.indexOf("?");
  let rawPath = qIndex >= 0 ? hashStripped.slice(0, qIndex) : hashStripped;
  const rawSearch = qIndex >= 0 ? hashStripped.slice(qIndex + 1) : "";
  if (/^file:\/\//i.test(rawPath)) {
    try {
      rawPath = new URL(rawPath).pathname || "/";
    } catch {
      rawPath = rawPath.replace(/^file:\/\/[^/]*/i, "") || "/";
    }
  }
  const trimmed = rawPath.replace(/\/+$/, "") || "/";
  const normalized = trimmed.toLowerCase();

  if (
    normalized === "/" ||
    normalized === "index.html" ||
    normalized === "/index.html" ||
    normalized.endsWith("/index.html")
  ) {
    return { route: "home" };
  }
  if (normalized === "/auth" || normalized === "/login" || normalized === "/sign-in") {
    return { route: "auth", authMode: "login" };
  }
  if (normalized === "/register" || normalized === "/signup" || normalized === "/sign-up") {
    return { route: "auth", authMode: "register" };
  }
  if (normalized === "/jobs") {
    const q = new URLSearchParams(rawSearch).get("q")?.trim();
    return q ? { route: "jobs", q } : { route: "jobs" };
  }
  if (normalized.startsWith("/jobs/")) {
    let jobId = "";
    try {
      jobId = decodeURIComponent(trimmed.slice("/jobs/".length)).trim();
    } catch {
      return { route: "not-found" };
    }
    if (jobId && !jobId.includes("/")) {
      return { route: "job-detail", jobId };
    }
    return { route: "not-found" };
  }
  if (normalized === "/careers" || normalized === "/career-services") {
    return { route: "careers" };
  }
  if (normalized === "/candidate" || normalized === "/candidate/profile") {
    return { route: "candidate-profile" };
  }
  if (normalized === "/candidate/applications") {
    return { route: "applications" };
  }
  if (
    normalized === "/candidate/saved-jobs" ||
    normalized === "/candidate/alerts" ||
    normalized === "/saved-alerts"
  ) {
    return { route: "saved-alerts" };
  }
  if (
    normalized === "/employer" ||
    normalized === "/employer/overview" ||
    normalized === "/employer/dashboard" ||
    normalized === "/employer/verification"
  ) {
    return { route: "employer-overview" };
  }
  if (normalized === "/employer/jobs" || normalized === "/employer/jobs/new") {
    return { route: "employer-jobs" };
  }
  if (normalized === "/employer/applicants") {
    return { route: "employer-applicants" };
  }
  if (normalized === "/employer/billing") {
    return { route: "employer-billing" };
  }
  if (normalized === "/talent" || normalized === "/talent-network") {
    return { route: "talent" };
  }
  if (normalized === "/community") {
    return { route: "community" };
  }
  if (normalized === "/academy") {
    return { route: "academy" };
  }
  if (normalized === "/hr-solutions") {
    return { route: "hr-solutions" };
  }
  if (normalized === "/partnerships") {
    return { route: "partnerships" };
  }
  if (normalized === "/privacy" || normalized === "/ndpa-privacy") {
    return { route: "ndpa-privacy" };
  }
  if (
    normalized === "/public-info" ||
    normalized === "/about" ||
    normalized === "/pricing" ||
    normalized === "/faq" ||
    normalized === "/contact" ||
    normalized === "/terms"
  ) {
    return { route: "public-info" };
  }
  if (normalized === "/invoices") {
    return { route: "invoices" };
  }

  return { route: "not-found" };
}

export function routeToPathname(
  route: MobileRoute,
  params?: { jobId?: string; q?: string; authMode?: "login" | "register" },
): string {
  switch (route) {
    case "home":
      return "/";
    case "auth":
      return params?.authMode === "register" ? "/register" : "/login";
    case "jobs": {
      const q = params?.q?.trim();
      return q ? `/jobs?q=${encodeURIComponent(q)}` : "/jobs";
    }
    case "job-detail":
      return params?.jobId ? `/jobs/${encodeURIComponent(params.jobId)}` : "/jobs";
    case "saved-alerts":
      return "/candidate/saved-jobs";
    case "applications":
      return "/candidate/applications";
    case "candidate-profile":
      return "/candidate/profile";
    case "careers":
      return "/careers";
    case "employer-overview":
      return "/employer";
    case "employer-jobs":
      return "/employer/jobs";
    case "employer-applicants":
      return "/employer/applicants";
    case "employer-billing":
      return "/employer/billing";
    case "talent":
      return "/talent";
    case "community":
      return "/community";
    case "academy":
      return "/academy";
    case "hr-solutions":
      return "/hr-solutions";
    case "partnerships":
      return "/partnerships";
    case "public-info":
      return "/public-info";
    case "invoices":
      return "/invoices";
    case "ndpa-privacy":
      return "/ndpa-privacy";
    case "not-found":
      return "/404";
  }
}
