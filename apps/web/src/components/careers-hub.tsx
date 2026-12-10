"use client";

import { CV_UPLOAD_MAX_BYTES } from "@xjobs/config";
import type {
  AtsScoreResponse,
  CareerOrderDto,
  CareerServiceDto,
  CvFileDto,
  InvoiceDto,
  PaymentCheckoutResponse,
  PaymentProvider,
  PaymentVerifyResponse,
} from "@xjobs/contracts";
import { CheckCircle2, ExternalLink, FileCheck2, Receipt, RefreshCw, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useAuth } from "./auth-provider";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  StatusPill,
} from "./ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatCurrencyMinor, formatDate, formatEnumLabel, toSafeHttpUrl } from "@/lib/format";

export function CareersHub({
  initialServices,
  highlightedOrderId,
}: {
  initialServices: CareerServiceDto[];
  highlightedOrderId?: string;
}) {
  const searchParams = useSearchParams();
  const { user, token, isLoading, cachedCvs, rememberCv } = useAuth();
  const [services, setServices] = useState<CareerServiceDto[]>(initialServices);
  const [orders, setOrders] = useState<CareerOrderDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [selectedService, setSelectedService] = useState<CareerServiceDto | null>(null);
  const [targetRole, setTargetRole] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedCvId, setSelectedCvId] = useState("");
  const [uploadingCv, setUploadingCv] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [provider, setProvider] = useState<PaymentProvider>("sandbox");
  const [checkoutResult, setCheckoutResult] = useState<PaymentCheckoutResponse | null>(null);
  const [verifyResult, setVerifyResult] = useState<PaymentVerifyResponse | null>(null);
  const [manualRef, setManualRef] = useState("");
  const [processingPayment, setProcessingPayment] = useState(false);
  const [atsRole, setAtsRole] = useState("");
  const [atsJobDesc, setAtsJobDesc] = useState("");
  const [atsResume, setAtsResume] = useState("");
  const [scoringAts, setScoringAts] = useState(false);
  const [atsResult, setAtsResult] = useState<AtsScoreResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (services.length === 0) {
      void apiRequest<{ items?: CareerServiceDto[] }>("/api/v1/career-services")
        .then((res) => setServices(res.items ?? []))
        .catch(() => {});
    }
  }, [services.length]);

  const loadOrdersAndInvoices = useCallback(async () => {
    if (!token) {
      setOrders([]);
      setInvoices([]);
      return;
    }
    try {
      const [ordersRes, invoicesRes] = await Promise.all([
        apiRequest<{ items: CareerOrderDto[] }>("/api/v1/career-services/orders", { token }),
        apiRequest<{ items: InvoiceDto[] }>("/api/v1/invoices", { token }),
      ]);
      setOrders(ordersRes.items);
      setInvoices(invoicesRes.items);
    } catch {
      // ignore if user role lacks career order access
    }
  }, [token]);

  useEffect(() => {
    void loadOrdersAndInvoices();
  }, [loadOrdersAndInvoices]);

  const handleVerifyReference = useCallback(
    async (reference: string) => {
      if (!token || !reference.trim()) return;
      setProcessingPayment(true);
      setFeedback(null);
      try {
        const res = await apiRequest<PaymentVerifyResponse>(
          `/api/v1/payments/verify/${encodeURIComponent(reference.trim())}`,
          { token },
        );
        setVerifyResult(res);
        setFeedback({
          type: res.status === "PAID" ? "success" : "error",
          text: `Payment ${res.reference}: status is ${res.status}.${
            res.invoice ? ` Invoice ${res.invoice.invoiceNumber} issued.` : ""
          }`,
        });
        await loadOrdersAndInvoices();
      } catch (err) {
        setFeedback({
          type: "error",
          text: err instanceof ApiClientError ? err.message : "Payment verification failed.",
        });
      } finally {
        setProcessingPayment(false);
      }
    },
    [loadOrdersAndInvoices, token],
  );

  useEffect(() => {
    const callbackRef = searchParams.get("reference");
    if (callbackRef && token) {
      setManualRef(callbackRef);
      void handleVerifyReference(callbackRef);
    }
  }, [handleVerifyReference, searchParams, token]);

  async function handleInlineCvUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !token) return;
    if (file.size > CV_UPLOAD_MAX_BYTES) {
      setFeedback({ type: "error", text: "CV file exceeds 5 MB limit." });
      return;
    }
    setUploadingCv(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest<{ cv: CvFileDto }>("/api/v1/candidate/cv", {
        method: "POST",
        token,
        body: formData,
      });
      rememberCv(res.cv);
      setSelectedCvId(res.cv.id);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "CV upload failed.",
      });
    } finally {
      setUploadingCv(false);
    }
  }

  async function handleCreateOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !selectedService) return;
    setSubmittingOrder(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        serviceId: selectedService.id,
        currency: selectedService.currency,
      };
      if (targetRole.trim()) payload.targetRole = targetRole.trim();
      if (notes.trim()) payload.notes = notes.trim();
      if (selectedCvId) payload.cvFileId = selectedCvId;

      const res = await apiRequest<{ order: CareerOrderDto }>("/api/v1/career-services/orders", {
        method: "POST",
        token,
        body: payload,
      });
      setOrders((prev) => [res.order, ...prev]);
      setSelectedService(null);
      setTargetRole("");
      setNotes("");
      setFeedback({
        type: "success",
        text: `Order ${res.order.orderNumber} created. Proceed below to pay and track delivery.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not place career service order.",
      });
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleCheckout(order: CareerOrderDto) {
    if (!token) return;
    setProcessingPayment(true);
    setFeedback(null);
    try {
      const callbackUrl =
        typeof window !== "undefined" ? `${window.location.origin}/careers` : undefined;
      const res = await apiRequest<PaymentCheckoutResponse>("/api/v1/payments/checkout", {
        method: "POST",
        token,
        body: {
          entityType: "CAREER_ORDER",
          entityId: order.id,
          provider,
          currency: order.currency,
          ...(callbackUrl ? { callbackUrl } : {}),
        },
      });
      setCheckoutResult(res);
      setManualRef(res.reference);
      setFeedback({
        type: "success",
        text: `Checkout initialized via ${res.provider} (Ref: ${res.reference}).`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to initialize checkout.",
      });
    } finally {
      setProcessingPayment(false);
    }
  }

  async function handleRunAtsScore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setScoringAts(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ assessment: AtsScoreResponse }>(
        "/api/v1/career-services/ats-score",
        {
          method: "POST",
          token,
          body: {
            targetRole: atsRole.trim(),
            resumeText: atsResume.trim(),
            ...(atsJobDesc.trim() ? { jobDescription: atsJobDesc.trim() } : {}),
          },
        },
      );
      setAtsResult(res.assessment);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not score CV text right now.",
      });
    } finally {
      setScoringAts(false);
    }
  }

  return (
    <div className="space-y-10">
      {feedback ? (
        <Alert
          variant={feedback.type === "success" ? "success" : "error"}
          onDismiss={() => setFeedback(null)}
        >
          {feedback.text}
        </Alert>
      ) : null}

      {/* Catalogue */}
      <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {services.map((service) => (
          <Card key={service.id} className="flex flex-col justify-between">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="navy">{formatEnumLabel(service.category)}</Badge>
                <span className="text-xs font-medium text-slate">
                  {service.turnaroundDays} business days
                </span>
              </div>
              <CardTitle className="pt-2 text-xl">{service.title}</CardTitle>
              <CardDescription>{service.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-2xl font-bold text-navy">
                {formatCurrencyMinor(service.priceMinor, service.currency)}
              </p>
              <ul className="space-y-1.5 text-xs text-ink">
                {service.deliverables.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crimson" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              {user ? (
                <Button
                  variant="accent"
                  className="w-full"
                  onClick={() => setSelectedService(service)}
                >
                  Order Service
                </Button>
              ) : (
                <Link href="/login" className="w-full">
                  <Button variant="primary" className="w-full">
                    Log In to Order
                  </Button>
                </Link>
              )}
            </CardFooter>
          </Card>
        ))}
      </section>

      {/* AI-Assisted ATS CV Scorer & Interview Prep */}
      <section id="ats-scorer">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-crimson" />
              AI-Assisted ATS CV Scorer &amp; Interview Prep
            </CardTitle>
            <CardDescription>
              Check ATS keyword readiness, quantified impact, cover letter angles, and tailored
              interview questions before submitting applications or ordering a rewrite.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={(e) => void handleRunAtsScore(e)} className="space-y-3">
              <Input
                label="Target Role"
                required
                minLength={2}
                placeholder="e.g. Senior FinTech Operations Analyst"
                value={atsRole}
                onChange={(e) => setAtsRole(e.target.value)}
              />
              <div>
                <label htmlFor="ats-job-desc" className="mb-1.5 block text-sm font-medium text-ink">
                  Target Job Description (optional)
                </label>
                <textarea
                  id="ats-job-desc"
                  rows={3}
                  value={atsJobDesc}
                  onChange={(e) => setAtsJobDesc(e.target.value)}
                  placeholder="Paste key job requirements for exact keyword matching..."
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>
              <div>
                <label htmlFor="ats-resume-text" className="mb-1.5 block text-sm font-medium text-ink">
                  Paste CV Content (min 50 chars)
                </label>
                <textarea
                  id="ats-resume-text"
                  required
                  minLength={50}
                  rows={5}
                  value={atsResume}
                  onChange={(e) => setAtsResume(e.target.value)}
                  placeholder="Paste your CV summary, skills, work experience, and education..."
                  className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
                />
              </div>
              <Button type="submit" variant="primary" isLoading={scoringAts}>
                Score CV &amp; Generate Prep
              </Button>
            </form>

            {atsResult ? (
              <div className="space-y-4 rounded-lg border border-border bg-surface-muted p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate">Overall ATS Score</p>
                    <p className="text-3xl font-bold text-navy">{atsResult.overallScore} / 100</p>
                  </div>
                  <div className="flex gap-2">
                    <Badge variant={atsResult.readinessTier === "ATS_READY" ? "navy" : "crimson"}>
                      {formatEnumLabel(atsResult.readinessTier)}
                    </Badge>
                    <Badge variant="outline">{atsResult.engine}</Badge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded border border-border bg-white p-2">
                    Keyword Match: <strong>{atsResult.breakdown.keywordMatch}%</strong>
                  </div>
                  <div className="rounded border border-border bg-white p-2">
                    Formatting: <strong>{atsResult.breakdown.formattingStructure}%</strong>
                  </div>
                  <div className="rounded border border-border bg-white p-2">
                    Impact Metrics: <strong>{atsResult.breakdown.impactMetrics}%</strong>
                  </div>
                  <div className="rounded border border-border bg-white p-2">
                    Role Readiness: <strong>{atsResult.breakdown.roleReadiness}%</strong>
                  </div>
                </div>

                {atsResult.missingKeywords.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-crimson">Missing Keywords</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {atsResult.missingKeywords.map((kw) => (
                        <Badge key={kw} variant="outline">
                          {kw}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <p className="text-xs font-semibold text-navy">Top Recommendations</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink">
                    {atsResult.recommendations.map((rec) => (
                      <li key={rec}>{rec}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-xs font-semibold text-navy">Targeted Interview Prep Questions</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink">
                    {atsResult.interviewPrepQuestions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-lg border border-dashed border-border bg-surface-muted p-6 text-center text-xs text-slate">
                Paste your CV and target role to view your ATS score breakdown, missing keywords,
                cover letter angles, and Nigerian &amp; global interview questions.
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Signed-out order tracker prompt */}
      {highlightedOrderId && !user && !isLoading ? (
        <Alert variant="info" title="Sign in to view tracked order">
          Please{" "}
          <Link href="/login" className="font-semibold underline">
            log in
          </Link>{" "}
          to inspect status, payment details, and deliverables for order{" "}
          <span className="font-mono font-semibold">{highlightedOrderId}</span>.
        </Alert>
      ) : null}

      {/* Checkout & Verification Box */}
      {user ? (
        <section className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FileCheck2 className="h-5 w-5 text-navy" />
                    My Career Service Orders
                  </CardTitle>
                  <CardDescription>
                    Pay securely and track delivery milestones from submission to final files.
                  </CardDescription>
                </div>
                <div className="w-44">
                  <Select
                    label="Payment Gateway"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as PaymentProvider)}
                    options={[
                      { value: "sandbox", label: "Sandbox (Local)" },
                      { value: "paystack", label: "Paystack" },
                      { value: "flutterwave", label: "Flutterwave" },
                    ]}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {orders.length === 0 ? (
                <p className="text-sm text-slate">
                  You have no career service orders yet. Choose any service above to place an order.
                </p>
              ) : (
                orders.map((order) => {
                  const isHighlighted = highlightedOrderId === order.id;
                  return (
                    <div
                      key={order.id}
                      className={`space-y-3 rounded-lg border p-4 ${
                        isHighlighted ? "border-crimson bg-crimson-tint/20" : "border-border"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <Link
                            href={`/career-services/orders/${order.id}`}
                            className="font-semibold text-navy hover:underline"
                          >
                            {order.orderNumber} — {order.serviceTitle ?? "Career Service"}
                          </Link>
                          <p className="text-xs text-slate">
                            {formatCurrencyMinor(order.amountMinor, order.currency)} · Ordered{" "}
                            {formatDate(order.createdAt)}
                            {order.targetRole ? ` · Target: ${order.targetRole}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill status={order.paymentStatus} />
                          <StatusPill status={order.deliveryStatus} />
                        </div>
                      </div>

                      {order.deliveryNotes ? (
                        <p className="rounded bg-surface-muted p-2.5 text-xs text-ink">
                          <strong>Delivery Note:</strong> {order.deliveryNotes}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2">
                        {order.paymentStatus !== "PAID" ? (
                          <Button
                            variant="accent"
                            size="sm"
                            isLoading={processingPayment}
                            onClick={() => void handleCheckout(order)}
                          >
                            Pay {formatCurrencyMinor(order.amountMinor, order.currency)}
                          </Button>
                        ) : null}
                        {toSafeHttpUrl(order.deliverableUrl) ? (
                          <a
                            href={toSafeHttpUrl(order.deliverableUrl)!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-navy px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy-tint"
                          >
                            Download Deliverable <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <RefreshCw className="h-4 w-4 text-crimson" />
                  Payment Checkout & Verification
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {checkoutResult ? (
                  <div className="space-y-2 rounded-md border border-border bg-surface-muted p-3 text-xs">
                    <p>
                      <strong>Reference:</strong>{" "}
                      <span className="font-mono">{checkoutResult.reference}</span>
                    </p>
                    <p>
                      <strong>Amount:</strong>{" "}
                      {formatCurrencyMinor(checkoutResult.amountMinor, checkoutResult.currency)} (
                      {checkoutResult.provider})
                    </p>
                    {toSafeHttpUrl(checkoutResult.authorizationUrl) ? (
                      <a
                        href={toSafeHttpUrl(checkoutResult.authorizationUrl)!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-crimson underline"
                      >
                        Open Gateway Checkout URL <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-2">
                  <Input
                    label="Payment Reference"
                    placeholder="Enter reference to verify"
                    value={manualRef}
                    onChange={(e) => setManualRef(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="w-full"
                    disabled={!manualRef.trim()}
                    isLoading={processingPayment}
                    onClick={() => void handleVerifyReference(manualRef)}
                  >
                    Verify Payment / Refresh Status
                  </Button>
                </div>

                {verifyResult ? (
                  <div className="rounded-md border border-border bg-navy-tint p-3 text-xs text-navy">
                    <p>
                      Status: <strong>{verifyResult.status}</strong>
                    </p>
                    {verifyResult.invoice ? (
                      <Link
                        href={`/invoices/${verifyResult.invoice.id}`}
                        className="mt-1 inline-block font-semibold text-crimson underline"
                      >
                        View Invoice {verifyResult.invoice.invoiceNumber} →
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Receipt className="h-4 w-4 text-navy" />
                  Invoices
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {invoices.length === 0 ? (
                  <p className="text-xs text-slate">No invoices issued yet.</p>
                ) : (
                  invoices.map((inv) => (
                    <Link
                      key={inv.id}
                      href={`/invoices/${inv.id}`}
                      className="flex items-center justify-between rounded-md border border-border p-2.5 text-xs hover:bg-surface-muted"
                    >
                      <span className="font-semibold text-navy">{inv.invoiceNumber}</span>
                      <span className="font-medium text-ink">
                        {formatCurrencyMinor(inv.totalMinor, inv.currency)}
                      </span>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      ) : null}

      <Modal
        open={Boolean(selectedService)}
        onClose={() => setSelectedService(null)}
        title={selectedService ? `Order: ${selectedService.title}` : "Order Career Service"}
        description={
          selectedService
            ? `${formatCurrencyMinor(selectedService.priceMinor, selectedService.currency)} · ${selectedService.turnaroundDays} business days`
            : undefined
        }
      >
        <form onSubmit={(e) => void handleCreateOrder(e)} className="space-y-4">
          <Input
            label="Target Role / Industry (optional)"
            placeholder="e.g. Senior FinTech Product Manager"
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
          />

          {cachedCvs.length > 0 ? (
            <Select
              label="Attach Existing CV (optional)"
              placeholder="None selected"
              value={selectedCvId}
              onChange={(e) => setSelectedCvId(e.target.value)}
              options={cachedCvs.map((cv) => ({
                value: cv.id,
                label: cv.originalFilename,
              }))}
            />
          ) : null}

          {user?.role === "CANDIDATE" ? (
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-surface-muted p-3 text-xs text-navy">
              <Upload className="h-4 w-4 text-crimson" />
              <span>{uploadingCv ? "Uploading CV..." : "Or upload CV (PDF/DOCX, max 5 MB)"}</span>
              <input
                type="file"
                accept=".pdf,.docx"
                disabled={uploadingCv}
                onChange={(e) => void handleInlineCvUpload(e)}
                className="sr-only"
              />
            </label>
          ) : null}

          <div>
            <label htmlFor="order-notes" className="mb-1.5 block text-sm font-medium text-ink">
              Brief & Goals (optional)
            </label>
            <textarea
              id="order-notes"
              rows={3}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Share target companies, career transition goals, or interview date..."
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSelectedService(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="accent" isLoading={submittingOrder}>
              Confirm Order
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
