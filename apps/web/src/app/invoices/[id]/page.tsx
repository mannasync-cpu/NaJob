"use client";

import { BRAND_CONFIG } from "@xjobs/config";
import type { InvoiceDto } from "@xjobs/contracts";
import { Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusPill,
} from "@/components/ui/client-ui";
import { ApiClientError, apiRequest } from "@/lib/api-client";
import { formatCurrencyMinor, formatDate } from "@/lib/format";

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const { user, token, isLoading } = useAuth();
  const [invoice, setInvoice] = useState<InvoiceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    if (!token || !params?.id) return;
    setFetching(true);
    setError(null);
    void apiRequest<{ invoice: InvoiceDto }>(
      `/api/v1/invoices/${encodeURIComponent(params.id)}`,
      { token },
    )
      .then((res) => setInvoice(res.invoice))
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Could not load invoice."),
      )
      .finally(() => setFetching(false));
  }, [params?.id, token]);

  if (isLoading || fetching) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-slate">Loading invoice...</div>
    );
  }

  if (!token) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <Alert variant="info" title="Sign in required">
          Please{" "}
          <Link href="/login" className="font-semibold underline">
            log in
          </Link>{" "}
          to view this invoice.
        </Alert>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <Alert variant="error" title="Invoice unavailable">
          {error ?? "Invoice could not be found."}
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={user?.role === "EMPLOYER" ? "/employer" : "/careers"}
          className="text-sm font-medium text-navy hover:underline"
        >
          {user?.role === "EMPLOYER" ? "← Back to Employer Portal" : "← Back to Career Services"}
        </Link>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Print Invoice
        </Button>
      </div>

      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
                {BRAND_CONFIG.productName} · {BRAND_CONFIG.attribution}
              </p>
              <CardTitle className="mt-1 text-2xl">{invoice.invoiceNumber}</CardTitle>
              <p className="text-xs text-slate">Issued {formatDate(invoice.issuedAt)}</p>
            </div>
            <StatusPill status={invoice.status} />
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase text-slate">Billed To</p>
              <p className="font-semibold text-navy">{invoice.customerName}</p>
              <p className="text-slate">{invoice.customerEmail}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase text-slate">Fiscal Year</p>
              <p className="font-semibold text-navy">{invoice.fiscalYear}</p>
              <p className="font-mono text-xs text-slate">TX: {invoice.transactionId}</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-surface-muted text-xs uppercase text-slate">
                <tr>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Unit Price</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoice.lineItems.map((item, idx) => (
                  <tr key={`${item.description}-${idx}`}>
                    <td className="px-4 py-3 text-ink">{item.description}</td>
                    <td className="px-4 py-3 text-right">{item.quantity}</td>
                    <td className="px-4 py-3 text-right">
                      {formatCurrencyMinor(item.unitPriceMinor, invoice.currency)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-navy">
                      {formatCurrencyMinor(item.totalMinor, invoice.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ml-auto max-w-xs space-y-1.5 text-sm">
            <div className="flex justify-between text-slate">
              <span>Subtotal</span>
              <span>{formatCurrencyMinor(invoice.subtotalMinor, invoice.currency)}</span>
            </div>
            <div className="flex justify-between text-slate">
              <span>Tax</span>
              <span>{formatCurrencyMinor(invoice.taxMinor, invoice.currency)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-navy">
              <span>Total Paid</span>
              <span>{formatCurrencyMinor(invoice.totalMinor, invoice.currency)}</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
