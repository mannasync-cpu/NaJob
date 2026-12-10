import type {
  InvoiceDto,
  PaymentProvider,
  PaymentTransactionDto,
  PaymentTransactionStatus,
  RefundLogDto,
} from "@xjobs/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  Select,
  StatusPill,
} from "@xjobs/ui";
import { CreditCard, FileSearch, RefreshCw, RotateCcw } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { formatDateTime, formatMinorCurrency, majorToMinor, minorToMajorString } from "../lib/format";

const PAGE_SIZE = 20;

export function FinancePage() {
  const { accessToken, can } = useAuth();
  const canIssueRefund = can("finance:refund_create");

  const [transactions, setTransactions] = useState<PaymentTransactionDto[]>([]);
  const [refunds, setRefunds] = useState<RefundLogDto[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [refundTarget, setRefundTarget] = useState<PaymentTransactionDto | null>(null);
  const [refundMajor, setRefundMajor] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [invoiceIdInput, setInvoiceIdInput] = useState("");
  const [invoiceResult, setInvoiceResult] = useState<InvoiceDto | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getPayments(accessToken, {
        page,
        limit: PAGE_SIZE,
        ...(statusFilter ? { status: statusFilter as PaymentTransactionStatus } : {}),
        ...(providerFilter ? { provider: providerFilter as PaymentProvider } : {}),
      });
      setTransactions(res.transactions);
      setRefunds(res.refunds);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load payments ledger.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, page, providerFilter, statusFilter]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const computeRemainingMinor = (tx: PaymentTransactionDto): number => {
    const refundedPrior = refunds
      .filter(
        (r) =>
          r.transactionId === tx.id && (r.status === "RECORDED" || r.status === "PROCESSED"),
      )
      .reduce((acc, r) => acc + r.amountMinor, 0);
    return Math.max(0, tx.amountMinor - refundedPrior);
  };

  const openRefundModal = (tx: PaymentTransactionDto) => {
    const remaining = computeRemainingMinor(tx);
    setRefundTarget(tx);
    setRefundMajor(minorToMajorString(remaining > 0 ? remaining : tx.amountMinor));
    setRefundReason("");
    setModalError(null);
  };

  const closeRefundModal = () => {
    setRefundTarget(null);
    setModalError(null);
  };

  const submitRefund = async () => {
    if (!accessToken || !refundTarget || !canIssueRefund) return;
    const minor = majorToMinor(refundMajor);
    if (minor === null) {
      setModalError("Refund amount must be a positive value.");
      return;
    }
    if (refundReason.trim().length < 5) {
      setModalError("Refund reason must be at least 5 characters.");
      return;
    }

    setRefunding(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await adminApi.createRefund(accessToken, {
        transactionId: refundTarget.id,
        amountMinor: minor,
        reason: refundReason.trim(),
      });
      setTransactions((prev) =>
        prev.map((tx) => (tx.id === res.transaction.id ? res.transaction : tx)),
      );
      setRefunds((prev) => [res.refund, ...prev]);
      setNotice(
        `Refund of ${formatMinorCurrency(res.refund.amountMinor, res.refund.currency)} recorded for ${res.transaction.reference}.`,
      );
      closeRefundModal();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Refund creation failed.");
    } finally {
      setRefunding(false);
    }
  };

  const handleLookupInvoice = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken || !invoiceIdInput.trim()) return;
    setInvoiceLoading(true);
    setInvoiceError(null);
    setInvoiceResult(null);
    try {
      const res = await adminApi.getInvoice(accessToken, invoiceIdInput.trim());
      setInvoiceResult(res.invoice);
    } catch (err) {
      setInvoiceError(err instanceof Error ? err.message : "Invoice not found.");
    } finally {
      setInvoiceLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments, Invoices & Refunds Reconciliation"
        description="Inspect gateway transactions, reconcile refund logs, and verify issued VAT/statutory invoices."
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={loading}
            onClick={() => void loadPayments()}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Refresh Ledger</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="Refund Recorded" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Finance Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
          <Select
            label="Transaction Status"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            options={[
              { value: "", label: "All Statuses" },
              { value: "INITIALIZED", label: "INITIALIZED" },
              { value: "PAID", label: "PAID" },
              { value: "FAILED", label: "FAILED" },
              { value: "PARTIALLY_REFUNDED", label: "PARTIALLY REFUNDED" },
              { value: "REFUNDED", label: "REFUNDED" },
            ]}
          />
          <Select
            label="Payment Provider"
            value={providerFilter}
            onChange={(e) => {
              setPage(1);
              setProviderFilter(e.target.value);
            }}
            options={[
              { value: "", label: "All Providers" },
              { value: "sandbox", label: "Sandbox" },
              { value: "paystack", label: "Paystack" },
              { value: "flutterwave", label: "Flutterwave" },
            ]}
          />
        </CardContent>
      </Card>

      {/* Transactions Table */}
      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading payment transactions...
          </CardContent>
        </Card>
      ) : transactions.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No Transactions Found"
          description={
            page > 1
              ? `No payment transactions were found on page ${page}.`
              : "No payment transactions match the selected status or provider filters."
          }
          action={
            page > 1 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous Page
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Payment Transactions (Page {page})</CardTitle>
            <CardDescription>Server-verified checkout and webhook settlement ledger</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-xs uppercase tracking-wide text-[#64748B]">
                  <th className="py-3 pr-4">Reference</th>
                  <th className="py-3 pr-4">Provider</th>
                  <th className="py-3 pr-4">Entity</th>
                  <th className="py-3 pr-4">Amount</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Created</th>
                  {canIssueRefund ? <th className="py-3 text-right">Reconciliation</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {transactions.map((tx) => {
                  const refundable = tx.status === "PAID" || tx.status === "PARTIALLY_REFUNDED";
                  return (
                    <tr key={tx.id}>
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#14274E]">
                        {tx.reference}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant="outline">{tx.provider.toUpperCase()}</Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#252B36]">
                        {tx.entityType.replace(/_/g, " ")}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-[#14274E]">
                        {formatMinorCurrency(tx.amountMinor, tx.currency)}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusPill status={tx.status} />
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#64748B]">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      {canIssueRefund ? (
                        <td className="py-3 text-right">
                          {refundable ? (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => openRefundModal(tx)}
                            >
                              <RotateCcw aria-hidden="true" className="h-4 w-4" />
                              <span>Refund</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-[#64748B]">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between border-t border-[#E2E8F0] pt-4">
              <p className="text-xs text-[#64748B]">Page {page}</p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={transactions.length < PAGE_SIZE}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Refund Logs & Invoice Lookup */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent Refund Logs</CardTitle>
            <CardDescription>Immutable audit trail of finance refunds</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {refunds.length === 0 ? (
              <p className="text-sm text-[#64748B]">No refunds have been recorded yet.</p>
            ) : (
              refunds.map((rf) => (
                <div
                  key={rf.id}
                  className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#14274E]">
                      {formatMinorCurrency(rf.amountMinor, rf.currency)}
                    </span>
                    <StatusPill status={rf.status} />
                  </div>
                  <p className="mt-1 text-[#252B36]">{rf.reason}</p>
                  <p className="mt-1 font-mono text-[#64748B]">
                    Tx: {rf.transactionId} • By {rf.processedByRole} •{" "}
                    {formatDateTime(rf.createdAt)}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Invoice Lookup</CardTitle>
            <CardDescription>Inspect issued invoice details by Invoice UUID</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => void handleLookupInvoice(e)}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <Input
                  label="Invoice UUID"
                  placeholder="Enter invoice UUID"
                  value={invoiceIdInput}
                  onChange={(e) => setInvoiceIdInput(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" isLoading={invoiceLoading}>
                <FileSearch aria-hidden="true" className="h-4 w-4" />
                <span>Lookup</span>
              </Button>
            </form>

            {invoiceError ? (
              <Alert variant="error" title="Invoice Lookup Failed">
                {invoiceError}
              </Alert>
            ) : null}

            {invoiceResult ? (
              <div
                data-testid="invoice-detail-card"
                className="space-y-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-heading text-sm font-bold text-[#14274E]">
                    {invoiceResult.invoiceNumber}
                  </span>
                  <StatusPill status={invoiceResult.status} />
                </div>
                <p className="text-[#252B36]">
                  Customer: {invoiceResult.customerName} ({invoiceResult.customerEmail})
                  {invoiceResult.isAnonymized ? " [NDPA Anonymized]" : ""}
                </p>
                <ul className="space-y-1 border-t border-[#E2E8F0] pt-2">
                  {invoiceResult.lineItems.map((line, i) => (
                    <li key={`${line.description}-${i}`} className="flex justify-between">
                      <span>
                        {line.description} × {line.quantity}
                      </span>
                      <span className="font-semibold text-[#14274E]">
                        {formatMinorCurrency(line.totalMinor, invoiceResult.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-between border-t border-[#E2E8F0] pt-2 font-semibold text-[#14274E]">
                  <span>Total</span>
                  <span>
                    {formatMinorCurrency(invoiceResult.totalMinor, invoiceResult.currency)}
                  </span>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={closeRefundModal}
        title={`Issue Refund — ${refundTarget?.reference ?? ""}`}
        description={
          refundTarget
            ? `Original: ${formatMinorCurrency(refundTarget.amountMinor, refundTarget.currency)} • Remaining refundable: ${formatMinorCurrency(computeRemainingMinor(refundTarget), refundTarget.currency)}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={closeRefundModal}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              isLoading={refunding}
              onClick={() => void submitRefund()}
            >
              Submit Refund
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError ? (
            <Alert variant="error" title="Refund Error" onDismiss={() => setModalError(null)}>
              {modalError}
            </Alert>
          ) : null}
          <Input
            label={`Refund Amount (${refundTarget?.currency ?? "NGN"} Major Units)`}
            type="number"
            step="0.01"
            min="0.01"
            required
            value={refundMajor}
            onChange={(e) => setRefundMajor(e.target.value)}
            hint="Converted cleanly to minor units (×100) before submission."
          />
          <Input
            label="Refund Reason"
            required
            placeholder="Duplicate charge or service cancellation"
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
