import type { InvoiceDto } from "@xjobs/contracts";
import { Alert, Card, CardContent, StatusPill } from "@xjobs/ui";
import { Receipt } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatMinorCurrency, formatShortDate } from "../lib/format";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isInvoiceArray } from "../lib/storage";

export interface InvoicesScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function InvoicesScreen({ onNavigate }: InvoicesScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();
  const [invoices, setInvoices] = useState<InvoiceDto[]>(() => {
    if (!user) return [];
    return cacheGet<InvoiceDto[]>(`invoices.${user.id}`, isInvoiceArray)?.data ?? [];
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    apiClient
      .getInvoices()
      .then((res) => {
        setInvoices(res.items);
        cacheSet(`invoices.${user.id}`, res.items);
        markOnlineSync();
      })
      .catch((err) => {
        if (err instanceof ApiError && err.isNetworkError) {
          const cached = cacheGet<InvoiceDto[]>(`invoices.${user.id}`, isInvoiceArray);
          if (cached) setInvoices(cached.data);
          markOfflineFallback(cached?.cachedAt ?? null);
        } else {
          setError(err instanceof ApiError ? err.message : "Failed to load invoices.");
        }
      });
  }, [user, retryTick, markOnlineSync, markOfflineFallback]);

  if (!user) {
    return (
      <EmptyState
        icon={<Receipt className="h-6 w-6" />}
        title="Sign In Required"
        description="Sign in to view your official tax invoices and payment receipts."
        actionLabel="Sign In"
        onAction={() => onNavigate("auth")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-lg font-bold text-[#14274E]">Invoices &amp; Receipts</h1>

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {invoices.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" />}
          title="No invoices issued yet"
          description="Verified career service or employer subscription payments generate invoices here."
        />
      ) : (
        <div className="space-y-3">
          {invoices.map((inv) => (
            <Card key={inv.id}>
              <CardContent className="space-y-2 p-4 text-xs">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-heading text-sm font-semibold text-[#14274E]">
                      {inv.invoiceNumber}
                    </p>
                    <p className="text-[#64748B]">Issued {formatShortDate(inv.issuedAt)}</p>
                  </div>
                  <StatusPill status={inv.status} />
                </div>
                <div className="space-y-1 rounded bg-[#F3F5F8] p-2.5">
                  {inv.lineItems.map((item) => (
                    <div key={item.description} className="flex justify-between gap-2">
                      <span>
                        {item.description} × {item.quantity}
                      </span>
                      <span className="font-medium">
                        {formatMinorCurrency(item.totalMinor, inv.currency)}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-[#E2E8F0] pt-1 font-semibold text-[#14274E]">
                    <span>Total</span>
                    <span>{formatMinorCurrency(inv.totalMinor, inv.currency)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
