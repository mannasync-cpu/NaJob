import { INDUSTRIES, NIGERIAN_LOCATIONS } from "@xjobs/config";
import type {
  EmployerBillingResponse,
  EmployerProfileDto,
  EnquiryBookingDto,
} from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { CreditCard, Users } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CheckoutModal } from "../components/CheckoutModal";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatMinorCurrency, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import {
  addUserBulkRequest,
  cacheGet,
  cacheSet,
  getUserBulkRequests,
  isEmployerBillingResponse,
} from "../lib/storage";

export interface EmployerBulkBillingScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function EmployerBulkBillingScreen({ onNavigate }: EmployerBulkBillingScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [profile, setProfile] = useState<EmployerProfileDto | null>(null);
  const [billing, setBilling] = useState<EmployerBillingResponse | null>(() => {
    if (!user) return null;
    return (
      cacheGet<EmployerBillingResponse>(
        `employer.billing.${user.id}`,
        isEmployerBillingResponse,
      )?.data ?? null
    );
  });
  const [bulkRequests, setBulkRequests] = useState<EnquiryBookingDto[]>(() =>
    user ? getUserBulkRequests(user.id) : [],
  );

  // Bulk recruitment form
  const [mode, setMode] = useState<"BULK" | "PROJECT">("BULK");
  const [rolesCount, setRolesCount] = useState("10");
  const [targetIndustry, setTargetIndustry] = useState<string>(INDUSTRIES[0]);
  const [targetLocation, setTargetLocation] = useState("Lagos");
  const [timeline, setTimeline] = useState("Q2 2026 (6 weeks)");
  const [budgetRange, setBudgetRange] = useState("₦2,000,000 – ₦5,000,000");
  const [brief, setBrief] = useState("");

  const [checkoutTarget, setCheckoutTarget] = useState<{
    title: string;
    entityType: "EMPLOYER_SUBSCRIPTION" | "BULK_RECRUITMENT";
    entityId: string;
    subscriptionTier?: "SME_GROWTH" | "ENTERPRISE_PRO";
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "EMPLOYER") return;
    setBulkRequests(getUserBulkRequests(user.id));
    setError(null);
    try {
      const [profRes, billRes] = await Promise.all([
        apiClient.getEmployerProfile(),
        apiClient.getEmployerBilling(),
      ]);
      setProfile(profRes.profile);
      setBilling(billRes);
      cacheSet(`employer.profile.${user.id}`, profRes.profile);
      cacheSet(`employer.billing.${user.id}`, billRes);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cBill = cacheGet<EmployerBillingResponse>(
          `employer.billing.${user.id}`,
          isEmployerBillingResponse,
        );
        if (cBill) setBilling(cBill.data);
        markOfflineFallback(cBill?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load billing overview.");
      }
    }
  }, [user, markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadData();
  }, [loadData, retryTick]);

  if (!user || user.role !== "EMPLOYER") {
    return (
      <EmptyState
        icon={<CreditCard className="h-6 w-6" />}
        title="Employer Sign-In Required"
        description="Sign in as an Employer to manage subscriptions, invoices, and bulk recruitment."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  const handleBulkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const parsedRoles = Number.parseInt(rolesCount, 10);
      const res = await apiClient.createBulkRecruitment({
        mode,
        rolesCount: Number.isFinite(parsedRoles) && parsedRoles >= 2 ? parsedRoles : 2,
        targetIndustries: [targetIndustry],
        locations: [targetLocation],
        timeline: timeline.trim(),
        budgetRange: budgetRange.trim() || undefined,
        brief: brief.trim(),
      });
      const next = addUserBulkRequest(user.id, res.request);
      setBulkRequests(next);
      setBrief("");
      setMessage(`Bulk/project request submitted (Ref: ${res.request.id}).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to submit bulk request.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-lg font-bold text-[#14274E]">
        Billing, Subscriptions &amp; Bulk Hiring
      </h1>

      {message ? (
        <Alert variant="success" title="Submitted">
          {message}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Subscription Plan</CardTitle>
            {billing ? <StatusPill status={billing.subscriptionStatus} /> : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-md bg-[#F3F5F8] p-3 text-sm">
            <p className="font-semibold text-[#14274E]">
              Current Tier: {billing?.subscriptionTier ?? profile?.subscriptionTier ?? "SME_FREE"}
            </p>
            <p className="text-xs text-[#64748B]">
              Upgrade anytime using Paystack, Flutterwave, or Sandbox checkout.
            </p>
          </div>

          {profile ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  setCheckoutTarget({
                    title: "Upgrade to SME Growth (₦25,000)",
                    entityType: "EMPLOYER_SUBSCRIPTION",
                    entityId: profile.id,
                    subscriptionTier: "SME_GROWTH",
                  })
                }
              >
                Upgrade: SME Growth (₦25,000)
              </Button>
              <Button
                variant="accent"
                size="sm"
                onClick={() =>
                  setCheckoutTarget({
                    title: "Upgrade to Enterprise Pro (₦150,000)",
                    entityType: "EMPLOYER_SUBSCRIPTION",
                    entityId: profile.id,
                    subscriptionTier: "ENTERPRISE_PRO",
                  })
                }
              >
                Upgrade: Enterprise Pro (₦150,000)
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users aria-hidden="true" className="h-5 w-5 text-[#D52D3A]" />
            Bulk &amp; Project Recruitment
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={(e) => void handleBulkSubmit(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Engagement Mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as "BULK" | "PROJECT")}
                options={[
                  { value: "BULK", label: "Bulk Hiring (2+ roles)" },
                  { value: "PROJECT", label: "Project Recruitment" },
                ]}
              />
              <Input
                label="Roles Count"
                type="number"
                min={2}
                max={5000}
                required
                value={rolesCount}
                onChange={(e) => setRolesCount(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Target Industry"
                value={targetIndustry}
                onChange={(e) => setTargetIndustry(e.target.value)}
                options={INDUSTRIES.map((i) => ({ value: i, label: i }))}
              />
              <Select
                label="Location"
                value={targetLocation}
                onChange={(e) => setTargetLocation(e.target.value)}
                options={NIGERIAN_LOCATIONS.map((l) => ({ value: l.name, label: l.name }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Timeline"
                required
                value={timeline}
                onChange={(e) => setTimeline(e.target.value)}
              />
              <Input
                label="Budget Range"
                value={budgetRange}
                onChange={(e) => setBudgetRange(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[#14274E]">
                Project Brief <span className="text-[#D52D3A]">*</span>
              </label>
              <textarea
                rows={3}
                required
                minLength={10}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder="Describe roles, assessment needs, and target start dates..."
                className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
              Request Bulk / Project Recruitment
            </Button>
          </form>

          {bulkRequests.length > 0 ? (
            <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
              <p className="text-xs font-semibold uppercase text-[#64748B]">
                Submitted Bulk Requests
              </p>
              {bulkRequests.map((req) => {
                const quoted =
                  typeof req.metadata?.quotedAmountMinor === "number"
                    ? req.metadata.quotedAmountMinor
                    : null;
                return (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[#E2E8F0] p-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#14274E]">
                        {req.subject ?? "Bulk Recruitment Request"}
                      </p>
                      <p className="text-[#64748B]">
                        {formatShortDate(req.createdAt)} •{" "}
                        {quoted ? `Quoted: ${formatMinorCurrency(quoted, "NGN")}` : "Pending Custom Quote"}
                      </p>
                    </div>
                    {quoted && quoted > 0 ? (
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() =>
                          setCheckoutTarget({
                            title: "Pay Bulk Recruitment Quote",
                            entityType: "BULK_RECRUITMENT",
                            entityId: req.id,
                          })
                        }
                      >
                        Pay Quote
                      </Button>
                    ) : (
                      <Badge variant="warning">Pending Quote</Badge>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {billing && (billing.transactions.length > 0 || billing.invoices.length > 0) ? (
        <Card>
          <CardHeader>
            <CardTitle>Recent Invoices &amp; Transactions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {billing.invoices.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between rounded border border-[#E2E8F0] p-2.5"
              >
                <div>
                  <p className="font-semibold text-[#14274E]">{inv.invoiceNumber}</p>
                  <p className="text-[#64748B]">{formatShortDate(inv.issuedAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#14274E]">
                    {formatMinorCurrency(inv.totalMinor, inv.currency)}
                  </span>
                  <StatusPill status={inv.status} />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {checkoutTarget ? (
        <CheckoutModal
          open={Boolean(checkoutTarget)}
          onClose={() => setCheckoutTarget(null)}
          title={checkoutTarget.title}
          entityType={checkoutTarget.entityType}
          entityId={checkoutTarget.entityId}
          subscriptionTier={checkoutTarget.subscriptionTier}
          onVerified={() => {
            void loadData();
          }}
        />
      ) : null}
    </div>
  );
}
