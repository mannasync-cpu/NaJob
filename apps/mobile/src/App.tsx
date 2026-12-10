import { BRAND_CONFIG } from "@xjobs/config";
import { Skeleton, SkeletonCard } from "@xjobs/ui";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { EmptyState } from "./components/EmptyState";
import { MobileShell } from "./components/MobileShell";
import { AuthProvider } from "./context/AuthContext";
import { NetworkProvider } from "./context/NetworkContext";
import {
  type MobileRoute,
  resolveInitialRouteFromPathname,
  routeToPathname,
} from "./lib/routes";
import { AuthScreen } from "./screens/AuthScreen";
import type { FutureDomain } from "./screens/FutureActivationScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { JobsScreen } from "./screens/JobsScreen";

const CandidateApplicationsScreen = lazy(() =>
  import("./screens/CandidateApplicationsScreen").then((m) => ({
    default: m.CandidateApplicationsScreen,
  })),
);
const CandidateProfileScreen = lazy(() =>
  import("./screens/CandidateProfileScreen").then((m) => ({
    default: m.CandidateProfileScreen,
  })),
);
const CandidateSavedAlertsScreen = lazy(() =>
  import("./screens/CandidateSavedAlertsScreen").then((m) => ({
    default: m.CandidateSavedAlertsScreen,
  })),
);
const CareerServicesScreen = lazy(() =>
  import("./screens/CareerServicesScreen").then((m) => ({
    default: m.CareerServicesScreen,
  })),
);
const EmployerApplicantsScreen = lazy(() =>
  import("./screens/EmployerApplicantsScreen").then((m) => ({
    default: m.EmployerApplicantsScreen,
  })),
);
const EmployerBulkBillingScreen = lazy(() =>
  import("./screens/EmployerBulkBillingScreen").then((m) => ({
    default: m.EmployerBulkBillingScreen,
  })),
);
const EmployerDashboardScreen = lazy(() =>
  import("./screens/EmployerDashboardScreen").then((m) => ({
    default: m.EmployerDashboardScreen,
  })),
);
const EmployerJobsScreen = lazy(() =>
  import("./screens/EmployerJobsScreen").then((m) => ({
    default: m.EmployerJobsScreen,
  })),
);
const FutureActivationScreen = lazy(() =>
  import("./screens/FutureActivationScreen").then((m) => ({
    default: m.FutureActivationScreen,
  })),
);
const InvoicesScreen = lazy(() =>
  import("./screens/InvoicesScreen").then((m) => ({
    default: m.InvoicesScreen,
  })),
);
const JobDetailScreen = lazy(() =>
  import("./screens/JobDetailScreen").then((m) => ({
    default: m.JobDetailScreen,
  })),
);
const NdpaPrivacyScreen = lazy(() =>
  import("./screens/NdpaPrivacyScreen").then((m) => ({
    default: m.NdpaPrivacyScreen,
  })),
);
const PublicInfoScreen = lazy(() =>
  import("./screens/PublicInfoScreen").then((m) => ({
    default: m.PublicInfoScreen,
  })),
);
const TalentCommunityScreen = lazy(() =>
  import("./screens/TalentCommunityScreen").then((m) => ({
    default: m.TalentCommunityScreen,
  })),
);

function MobileScreenFallback() {
  return (
    <div role="status" aria-label="Loading screen" className="space-y-4">
      <Skeleton className="h-6 w-48" />
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}

export interface AppProps {
  initialRoute?: MobileRoute;
  initialJobId?: string;
  initialAuthMode?: "login" | "register";
}

function shouldSyncBrowserHistory(hasExplicitInitialRoute: boolean): boolean {
  if (hasExplicitInitialRoute || typeof window === "undefined") {
    return false;
  }
  if (window.location.protocol === "file:" || window.location.protocol === "capacitor:") {
    return false;
  }
  const path = window.location.pathname.toLowerCase();
  if (path === "/index.html" || path.endsWith(".html")) {
    return false;
  }
  return typeof window.history?.pushState === "function";
}

export function MobileAppContent({
  initialRoute,
  initialJobId,
  initialAuthMode,
}: AppProps) {
  const hasExplicitInitialRoute = initialRoute !== undefined;
  const resolvedInitial = hasExplicitInitialRoute
    ? {
        route: initialRoute,
        authMode: initialAuthMode ?? ("login" as const),
        jobId: initialJobId,
        q: undefined,
      }
    : resolveInitialRouteFromPathname(
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/",
      );

  const [route, setRoute] = useState<MobileRoute>(resolvedInitial.route);
  const [authMode, setAuthMode] = useState<"login" | "register">(
    initialAuthMode ?? resolvedInitial.authMode ?? "login",
  );
  const [selectedJobId, setSelectedJobId] = useState<string>(
    initialJobId ?? resolvedInitial.jobId ?? "",
  );
  const [initialJobQuery, setInitialJobQuery] = useState<string>(resolvedInitial.q ?? "");

  useEffect(() => {
    if (!shouldSyncBrowserHistory(hasExplicitInitialRoute)) return;
    const onPopState = () => {
      const next = resolveInitialRouteFromPathname(
        `${window.location.pathname}${window.location.search}`,
      );
      setRoute(next.route);
      if (next.authMode) setAuthMode(next.authMode);
      if (next.jobId !== undefined) setSelectedJobId(next.jobId);
      if (next.route === "jobs") {
        setInitialJobQuery(next.q ?? "");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [hasExplicitInitialRoute]);

  const navigate = useCallback(
    (nextRoute: MobileRoute, params?: { jobId?: string; q?: string; authMode?: "login" | "register" }) => {
      if (params?.jobId !== undefined) {
        setSelectedJobId(params.jobId);
      }
      if (params?.authMode !== undefined) {
        setAuthMode(params.authMode);
      } else if (nextRoute === "auth") {
        setAuthMode("login");
      }
      if (params?.q !== undefined) {
        setInitialJobQuery(params.q);
      } else if (nextRoute === "jobs") {
        setInitialJobQuery("");
      }
      setRoute(nextRoute);
      if (shouldSyncBrowserHistory(hasExplicitInitialRoute)) {
        const nextPath = routeToPathname(nextRoute, params);
        const currentFullPath = `${window.location.pathname}${window.location.search}`;
        if (currentFullPath !== nextPath) {
          window.history.pushState({ route: nextRoute }, "", nextPath);
        }
      }
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0 });
      }
    },
    [hasExplicitInitialRoute],
  );

  const renderScreen = () => {
    switch (route) {
      case "home":
        return <HomeScreen onNavigate={navigate} />;
      case "auth":
        return <AuthScreen initialMode={authMode} onNavigate={navigate} />;
      case "jobs":
        return <JobsScreen initialQuery={initialJobQuery} onNavigate={navigate} />;
      case "job-detail":
        return <JobDetailScreen jobId={selectedJobId} onNavigate={navigate} />;
      case "saved-alerts":
        return <CandidateSavedAlertsScreen onNavigate={navigate} />;
      case "applications":
        return <CandidateApplicationsScreen onNavigate={navigate} />;
      case "candidate-profile":
        return <CandidateProfileScreen onNavigate={navigate} />;
      case "careers":
        return <CareerServicesScreen onNavigate={navigate} />;
      case "employer-overview":
        return <EmployerDashboardScreen onNavigate={navigate} />;
      case "employer-jobs":
        return <EmployerJobsScreen onNavigate={navigate} />;
      case "employer-applicants":
        return <EmployerApplicantsScreen initialJobId={selectedJobId} onNavigate={navigate} />;
      case "employer-billing":
        return <EmployerBulkBillingScreen onNavigate={navigate} />;
      case "talent":
        return <TalentCommunityScreen initialTab="directory" onNavigate={navigate} />;
      case "community":
        return <TalentCommunityScreen initialTab="community" onNavigate={navigate} />;
      case "academy":
      case "hr-solutions":
      case "partnerships":
        return (
          <FutureActivationScreen
            domain={route}
            onSelectDomain={(d: FutureDomain) => navigate(d)}
          />
        );
      case "public-info":
        return <PublicInfoScreen onNavigate={navigate} />;
      case "invoices":
        return <InvoicesScreen onNavigate={navigate} />;
      case "ndpa-privacy":
        return <NdpaPrivacyScreen onNavigate={navigate} />;
      case "not-found":
        return (
          <div className="space-y-4">
            <h1 className="font-heading text-lg font-bold text-[#14274E]">
              404 — Page Not Found
            </h1>
            <EmptyState
              title="Page Not Found"
              description={`The requested route does not exist on ${BRAND_CONFIG.productName}.`}
              actionLabel="Return Home"
              onAction={() => navigate("home")}
            />
          </div>
        );
    }
  };

  return (
    <MobileShell currentRoute={route} onNavigate={(r) => navigate(r)}>
      <Suspense fallback={<MobileScreenFallback />}>{renderScreen()}</Suspense>
    </MobileShell>
  );
}

export function App(props: AppProps = {}) {
  return (
    <NetworkProvider>
      <AuthProvider>
        <MobileAppContent {...props} />
      </AuthProvider>
    </NetworkProvider>
  );
}

export default App;
