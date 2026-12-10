import { BRAND_CONFIG } from "@xjobs/config";
import type { HealthResponse } from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  StatusPill,
} from "@xjobs/ui";
import { Activity, ArrowRight, ExternalLink, FileCode2, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { getApiBaseUrl } from "../lib/env";
import { formatDateTime, formatRoleLabel, toSafeHttpUrl } from "../lib/format";
import { getPermittedNavItems } from "../lib/rbac";

interface QueueCounts {
  pendingEmployers?: number;
  pendingJobs?: number;
  careerOrders?: number;
  enquiries?: number;
}

export function OverviewPage() {
  const { user, accessToken, mfaVerified, permissions, can } = useAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);

  const [counts, setCounts] = useState<QueueCounts>({});
  const [openApiSummary, setOpenApiSummary] = useState<{
    version: string;
    title: string;
    pathsCount: number;
  } | null>(null);
  const [openApiError, setOpenApiError] = useState<string | null>(null);

  const apiBaseUrl = getApiBaseUrl();

  const fetchHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const res = await adminApi.getHealth();
      setHealth(res);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : "Health check failed.");
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const fetchDiagnostics = useCallback(async () => {
    if (!can("system:ops_read")) return;
    setOpenApiError(null);
    try {
      const spec = await adminApi.getOpenApiSpec();
      const info = (spec.info as { title?: string; version?: string } | undefined) ?? {};
      const paths = (spec.paths as Record<string, unknown> | undefined) ?? {};
      setOpenApiSummary({
        title: info.title ?? `${BRAND_CONFIG.productName} API`,
        version: String(spec.openapi ?? info.version ?? "3.1.0"),
        pathsCount: Object.keys(paths).length,
      });
    } catch (err) {
      setOpenApiError(err instanceof Error ? err.message : "Unable to load OpenAPI specification.");
    }
  }, [can]);

  useEffect(() => {
    void fetchHealth();
    void fetchDiagnostics();
  }, [fetchDiagnostics, fetchHealth]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;

    const loadQueueSummaries = async () => {
      const next: QueueCounts = {};
      const tasks: Promise<void>[] = [];

      if (can("admin:employers_verify")) {
        tasks.push(
          adminApi
            .getPendingEmployers(accessToken)
            .then((r) => {
              next.pendingEmployers = r.items.length;
            })
            .catch(() => {}),
        );
      }
      if (can("admin:jobs_moderate")) {
        tasks.push(
          adminApi
            .getPendingJobs(accessToken)
            .then((r) => {
              next.pendingJobs = r.items.length;
            })
            .catch(() => {}),
        );
      }
      if (can("admin:career_orders_read")) {
        tasks.push(
          adminApi
            .getCareerOrders(accessToken)
            .then((r) => {
              next.careerOrders = r.orders.length;
            })
            .catch(() => {}),
        );
      }
      if (can("admin:enquiries_read")) {
        tasks.push(
          adminApi
            .getEnquiries(accessToken)
            .then((r) => {
              next.enquiries = r.items.length;
            })
            .catch(() => {}),
        );
      }

      await Promise.all(tasks);
      if (active) {
        setCounts(next);
      }
    };

    void loadQueueSummaries();
    return () => {
      active = false;
    };
  }, [accessToken, can]);

  if (!user) return null;

  const quickNavItems = getPermittedNavItems(user.role, permissions).filter(
    (item) => item.id !== "overview",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Console Overview & System Health"
        description={`Role-scoped operations workspace for ${BRAND_CONFIG.productName}.`}
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loadingHealth}
            onClick={() => {
              void fetchHealth();
              void fetchDiagnostics();
            }}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Health</span>
          </Button>
        }
      />

      {/* Session & Health Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Session &amp; RBAC Posture</CardTitle>
              <ShieldCheck aria-hidden="true" className="h-5 w-5 text-[#14274E]" />
            </div>
            <CardDescription>Active least-privilege identity and MFA verification state</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="navy">{formatRoleLabel(user.role)}</Badge>
              <StatusPill
                status={mfaVerified ? "VERIFIED" : "PENDING"}
                label={mfaVerified ? "TOTP MFA Verified" : "MFA Unverified"}
              />
              <StatusPill status={user.status} />
            </div>
            <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs">
              <p className="font-medium text-[#14274E]">
                Signed in as {user.fullName} ({user.email})
              </p>
              <p className="mt-1 text-[#64748B]">
                Granted permissions ({permissions.length}):{" "}
                <span className="font-mono text-[#252B36]">{permissions.join(", ")}</span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>API Service Health</CardTitle>
              <Activity aria-hidden="true" className="h-5 w-5 text-[#14274E]" />
            </div>
            <CardDescription>Live probe against {apiBaseUrl}/health</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {healthError ? (
              <Alert variant="error" title="Health Probe Failed">
                {healthError}
              </Alert>
            ) : health ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status="ACTIVE" label={`Status: ${health.status.toUpperCase()}`} />
                  {health.dbOk !== undefined ? (
                    <Badge variant={health.dbOk ? "navy" : "crimson"}>
                      Database: {health.dbOk ? "Connected" : "Degraded"}
                    </Badge>
                  ) : null}
                </div>
                <dl className="grid grid-cols-2 gap-2 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs">
                  <div>
                    <dt className="text-[#64748B]">Product</dt>
                    <dd className="font-semibold text-[#14274E]">{health.productName}</dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Timestamp</dt>
                    <dd className="font-semibold text-[#252B36]">
                      {formatDateTime(health.timestamp)}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div role="status" aria-label="Checking API health" className="space-y-2.5">
                <div className="flex gap-2">
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="h-6 w-32 rounded-full" />
                </div>
                <Skeleton className="h-14 w-full rounded-md" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Operations Queue KPIs */}
      {(counts.pendingEmployers !== undefined ||
        counts.pendingJobs !== undefined ||
        counts.careerOrders !== undefined ||
        counts.enquiries !== undefined) ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {counts.pendingEmployers !== undefined ? (
            <Link to="/employers" className="group block">
              <Card interactive className="h-full">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Pending Employer KYB</p>
                    <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#14274E]">
                      {counts.pendingEmployers}
                    </p>
                  </div>
                  <Badge variant={counts.pendingEmployers > 0 ? "crimson" : "navy"}>
                    {counts.pendingEmployers > 0 ? "Action needed" : "Clear"}
                  </Badge>
                </CardContent>
              </Card>
            </Link>
          ) : null}
          {counts.pendingJobs !== undefined ? (
            <Link to="/jobs" className="group block">
              <Card interactive className="h-full">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Pending Job Approvals</p>
                    <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#14274E]">
                      {counts.pendingJobs}
                    </p>
                  </div>
                  <Badge variant={counts.pendingJobs > 0 ? "crimson" : "navy"}>
                    {counts.pendingJobs > 0 ? "Review" : "Clear"}
                  </Badge>
                </CardContent>
              </Card>
            </Link>
          ) : null}
          {counts.careerOrders !== undefined ? (
            <Link to="/career-orders" className="group block">
              <Card interactive className="h-full">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Career Orders</p>
                    <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#14274E]">
                      {counts.careerOrders}
                    </p>
                  </div>
                  <Badge variant="navy">Total</Badge>
                </CardContent>
              </Card>
            </Link>
          ) : null}
          {counts.enquiries !== undefined ? (
            <Link to="/enquiries" className="group block">
              <Card interactive className="h-full">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Support &amp; Enquiries</p>
                    <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#14274E]">
                      {counts.enquiries}
                    </p>
                  </div>
                  <Badge variant="warning">Queue</Badge>
                </CardContent>
              </Card>
            </Link>
          ) : null}
        </div>
      ) : null}

      {/* Developer Ops / OpenAPI Diagnostics */}
      {can("system:ops_read") ? (
        <Card data-testid="ops-diagnostics-card">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Developer Operations &amp; OpenAPI Diagnostics</CardTitle>
                <CardDescription>
                  API documentation, OpenAPI 3.1 contract inspection, and runtime endpoints
                </CardDescription>
              </div>
              <Server aria-hidden="true" className="h-5 w-5 text-[#14274E]" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {openApiError ? (
              <Alert variant="warning" title="OpenAPI Spec Unavailable">
                {openApiError}
              </Alert>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                <p className="text-xs text-[#64748B]">API Endpoint</p>
                <p className="mt-1 truncate font-mono text-xs font-semibold text-[#14274E]">
                  {apiBaseUrl}
                </p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                <p className="text-xs text-[#64748B]">OpenAPI Specification</p>
                <p className="mt-1 text-sm font-semibold text-[#14274E]">
                  {openApiSummary ? `v${openApiSummary.version} (${openApiSummary.title})` : "—"}
                </p>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3">
                <p className="text-xs text-[#64748B]">Registered API Paths</p>
                <p className="mt-1 text-sm font-semibold text-[#14274E]">
                  {openApiSummary ? `${openApiSummary.pathsCount} routes` : "—"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              {(() => {
                const openApiHref = toSafeHttpUrl(`${apiBaseUrl}/api/v1/openapi.json`);
                const docsHref = toSafeHttpUrl(`${apiBaseUrl}/docs`);
                return (
                  <>
                    {openApiHref ? (
                      <a
                        href={openApiHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-md border border-[#14274E] bg-[#FFFFFF] px-3 py-1.5 text-sm font-medium text-[#14274E] hover:bg-[#F3F5F8]"
                      >
                        <FileCode2 aria-hidden="true" className="h-4 w-4" />
                        <span>Inspect OpenAPI JSON</span>
                        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                    {docsHref ? (
                      <a
                        href={docsHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-md bg-[#14274E] px-3 py-1.5 text-sm font-medium text-[#FFFFFF] hover:bg-[#0F1E3D]"
                      >
                        <span>Open Interactive API Docs (/docs)</span>
                        <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </>
                );
              })()}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Role-Filtered Permitted Workflows */}
      <div className="space-y-3">
        <h2 className="font-heading text-lg font-semibold text-[#14274E]">
          Permitted Workspaces
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quickNavItems.map((item) => {
            let countBadge: string | null = null;
            if (item.id === "employers" && counts.pendingEmployers !== undefined) {
              countBadge = `${counts.pendingEmployers} pending`;
            } else if (item.id === "jobs" && counts.pendingJobs !== undefined) {
              countBadge = `${counts.pendingJobs} pending`;
            } else if (item.id === "career-orders" && counts.careerOrders !== undefined) {
              countBadge = `${counts.careerOrders} total`;
            } else if (item.id === "enquiries" && counts.enquiries !== undefined) {
              countBadge = `${counts.enquiries} items`;
            }

            return (
              <Card key={item.id} interactive className="group flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{item.label}</CardTitle>
                    {countBadge ? <Badge variant="warning">{countBadge}</Badge> : null}
                  </div>
                  <CardDescription>{item.description}</CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <Link
                    to={item.path}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14274E] transition-colors hover:text-[#D52D3A]"
                  >
                    <span>Open workspace</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                    />
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
