import { BRAND_CONFIG } from "@xjobs/config";
import { Skeleton, SkeletonCard } from "@xjobs/ui";
import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AdminLayout } from "./components/AdminLayout";
import { RequirePermission } from "./components/RequirePermission";
import { AuthProvider, useAuth } from "./lib/auth-context";
import { LoginPage } from "./pages/LoginPage";
import { MfaGatePage } from "./pages/MfaGatePage";
import { OverviewPage } from "./pages/OverviewPage";

const AnalyticsPage = lazy(() =>
  import("./pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })),
);
const CareerOrdersPage = lazy(() =>
  import("./pages/CareerOrdersPage").then((m) => ({ default: m.CareerOrdersPage })),
);
const CommunityModerationPage = lazy(() =>
  import("./pages/CommunityModerationPage").then((m) => ({ default: m.CommunityModerationPage })),
);
const ContentPage = lazy(() =>
  import("./pages/ContentPage").then((m) => ({ default: m.ContentPage })),
);
const EmployersQueuePage = lazy(() =>
  import("./pages/EmployersQueuePage").then((m) => ({ default: m.EmployersQueuePage })),
);
const EnquiriesPage = lazy(() =>
  import("./pages/EnquiriesPage").then((m) => ({ default: m.EnquiriesPage })),
);
const FinancePage = lazy(() =>
  import("./pages/FinancePage").then((m) => ({ default: m.FinancePage })),
);
const JobsQueuePage = lazy(() =>
  import("./pages/JobsQueuePage").then((m) => ({ default: m.JobsQueuePage })),
);
const UsersPage = lazy(() =>
  import("./pages/UsersPage").then((m) => ({ default: m.UsersPage })),
);

function RouteSkeletonFallback() {
  return (
    <div role="status" aria-label="Loading admin workspace" className="space-y-6">
      <div className="space-y-2 border-b border-[#E2E8F0] pb-5">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  );
}

export function AdminAppRoutes() {
  const { status } = useAuth();

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5F8] p-6">
        <div className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] px-8 py-6 text-center shadow-[0_10px_24px_rgba(20,39,78,0.08)]">
          <p className="font-heading text-lg font-semibold text-[#14274E]">
            {BRAND_CONFIG.productName} Admin Console
          </p>
          <p className="mt-1 text-sm text-[#64748B]">Verifying privileged session &amp; MFA...</p>
          <div className="mt-4 space-y-2">
            <Skeleton className="mx-auto h-2.5 w-3/4" />
            <Skeleton className="mx-auto h-2.5 w-1/2" />
          </div>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return <LoginPage />;
  }

  if (status === "mfa_setup_required" || status === "mfa_verify_required") {
    return <MfaGatePage />;
  }

  return (
    <Suspense fallback={<RouteSkeletonFallback />}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route
            path="/"
            element={
              <RequirePermission anyOf={["admin:console_access"]} sectionName="Overview & Health">
                <OverviewPage />
              </RequirePermission>
            }
          />
          <Route
            path="/employers"
            element={
              <RequirePermission
                anyOf={["admin:employers_verify"]}
                sectionName="Employer KYB Queue"
              >
                <EmployersQueuePage />
              </RequirePermission>
            }
          />
          <Route
            path="/jobs"
            element={
              <RequirePermission anyOf={["admin:jobs_moderate"]} sectionName="Job Approvals">
                <JobsQueuePage />
              </RequirePermission>
            }
          />
          <Route
            path="/community"
            element={
              <RequirePermission
                anyOf={["admin:community_moderate"]}
                sectionName="Community Moderation"
              >
                <CommunityModerationPage />
              </RequirePermission>
            }
          />
          <Route
            path="/career-orders"
            element={
              <RequirePermission
                anyOf={["admin:career_orders_read"]}
                sectionName="Career Services Orders"
              >
                <CareerOrdersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/enquiries"
            element={
              <RequirePermission
                anyOf={["admin:enquiries_read"]}
                sectionName="Support & Enquiries"
              >
                <EnquiriesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/content"
            element={
              <RequirePermission anyOf={["admin:content_write"]} sectionName="Public Content">
                <ContentPage />
              </RequirePermission>
            }
          />
          <Route
            path="/users"
            element={
              <RequirePermission anyOf={["admin:users_read"]} sectionName="Users & Access">
                <UsersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/finance"
            element={
              <RequirePermission anyOf={["finance:payments_read"]} sectionName="Payments & Refunds">
                <FinancePage />
              </RequirePermission>
            }
          />
          <Route
            path="/analytics"
            element={
              <RequirePermission anyOf={["analytics:owner_read"]} sectionName="Owner Analytics">
                <AnalyticsPage />
              </RequirePermission>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AdminAppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
