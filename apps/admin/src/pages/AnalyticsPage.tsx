import { BVODAC_PALETTE } from "@xjobs/config";
import type { OwnerAnalyticsDto } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@xjobs/ui";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatMinorCurrency, formatRoleLabel } from "../lib/format";

const CHART_COLORS = [
  BVODAC_PALETTE.navy,
  BVODAC_PALETTE.crimson,
  "#1E3A8A",
  "#B45309",
  BVODAC_PALETTE.slate,
] as const;

interface BreakdownBarProps {
  title: string;
  subtitle: string;
  entries: ReadonlyArray<{ label: string; value: number; displayValue?: string }>;
}

function BreakdownBarCard({ title, subtitle, entries }: BreakdownBarProps) {
  const maxVal = Math.max(1, ...entries.map((e) => e.value));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {entries.length === 0 ? (
          <p className="text-sm text-[#64748B]">No data recorded yet.</p>
        ) : (
          entries.map((entry, idx) => {
            const pct = Math.max(4, Math.round((entry.value / maxVal) * 100));
            const color = CHART_COLORS[idx % CHART_COLORS.length] ?? BVODAC_PALETTE.navy;
            return (
              <div key={entry.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#252B36]">{entry.label}</span>
                  <span className="font-semibold text-[#14274E]">
                    {entry.displayValue ?? entry.value}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F3F5F8]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: color }}
                  />
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}

export function AnalyticsPage() {
  const { accessToken } = useAuth();
  const [data, setData] = useState<OwnerAnalyticsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getOwnerAnalytics(accessToken);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load owner analytics.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const funnelSteps = data
    ? [
        { label: "Registered Users", value: data.conversionEvents.totalRegisteredUsers },
        { label: "Published Jobs", value: data.conversionEvents.publishedJobs },
        { label: "Submitted Applications", value: data.conversionEvents.submittedApplications },
        { label: "Paid Transactions", value: data.conversionEvents.paidTransactions },
        { label: "Enquiries & Bookings", value: data.conversionEvents.enquiriesAndBookings },
      ]
    : [];

  const maxFunnel = Math.max(1, ...funnelSteps.map((s) => s.value));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Owner Executive Analytics"
        description="Platform-wide users, job marketplace liquidity, KYB verification, revenue, and conversion telemetry."
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={() => void loadAnalytics()}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Metrics</span>
          </Button>
        }
      />

      {error ? (
        <Alert variant="error" title="Analytics Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {loading || !data ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading executive platform analytics...
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* KPI Summary Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Registered Users</CardDescription>
                <CardTitle className="text-2xl">
                  {data.conversionEvents.totalRegisteredUsers}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Published Jobs</CardDescription>
                <CardTitle className="text-2xl">
                  {data.conversionEvents.publishedJobs}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Applications</CardDescription>
                <CardTitle className="text-2xl">{data.totalApplications}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Paid Career Orders</CardDescription>
                <CardTitle className="text-2xl">{data.paidOrdersCount}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Enquiries &amp; Bookings</CardDescription>
                <CardTitle className="text-2xl">
                  {data.conversionEvents.enquiriesAndBookings}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          {/* SVG Conversion Funnel + Revenue */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base">Conversion Funnel</CardTitle>
                    <CardDescription>End-to-end marketplace activity volume</CardDescription>
                  </div>
                  <Badge variant="navy">SVG Chart</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <svg
                  role="img"
                  aria-label="Platform Conversion Funnel Chart"
                  viewBox="0 0 520 215"
                  className="w-full"
                >
                  {funnelSteps.map((step, index) => {
                    const y = 12 + index * 40;
                    const barWidth = Math.max(16, Math.round((step.value / maxFunnel) * 260));
                    const fill = CHART_COLORS[index % CHART_COLORS.length] ?? BVODAC_PALETTE.navy;
                    return (
                      <g key={step.label}>
                        <text
                          x={0}
                          y={y + 18}
                          fontSize="12"
                          fill={BVODAC_PALETTE.ink}
                          fontFamily="Inter, sans-serif"
                        >
                          {step.label}
                        </text>
                        <rect
                          x={175}
                          y={y + 4}
                          width={260}
                          height={20}
                          rx={6}
                          fill={BVODAC_PALETTE.surfaceMuted}
                        />
                        <rect
                          x={175}
                          y={y + 4}
                          width={barWidth}
                          height={20}
                          rx={6}
                          fill={fill}
                        />
                        <text
                          x={448}
                          y={y + 18}
                          fontSize="12"
                          fontWeight="600"
                          fill={BVODAC_PALETTE.navy}
                          fontFamily="Inter, sans-serif"
                        >
                          {step.value}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </CardContent>
            </Card>

            <BreakdownBarCard
              title="Paid Revenue by Currency"
              subtitle="Gross settled transaction volume across supported currencies"
              entries={Object.entries(data.revenueByCurrencyMinor).map(([curr, minor]) => ({
                label: curr,
                value: minor,
                displayValue: formatMinorCurrency(minor, curr),
              }))}
            />
          </div>

          {/* Role, Job Status, Employer KYB Breakdowns */}
          <div className="grid gap-6 lg:grid-cols-3">
            <BreakdownBarCard
              title="Users by Role"
              subtitle="Distribution across marketplace and admin roles"
              entries={Object.entries(data.usersByRole).map(([role, count]) => ({
                label: formatRoleLabel(role),
                value: count,
              }))}
            />
            <BreakdownBarCard
              title="Jobs by Status"
              subtitle="Moderation and lifecycle distribution"
              entries={Object.entries(data.jobsByStatus).map(([status, count]) => ({
                label: status.replace(/_/g, " "),
                value: count,
              }))}
            />
            <BreakdownBarCard
              title="Employers by KYB Status"
              subtitle="CAC/TIN verification funnel"
              entries={Object.entries(data.employersByVerification).map(([status, count]) => ({
                label: status.replace(/_/g, " "),
                value: count,
              }))}
            />
          </div>
        </div>
      )}
    </div>
  );
}
