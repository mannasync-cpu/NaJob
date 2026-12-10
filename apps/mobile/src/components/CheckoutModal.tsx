import type { Currency } from "@xjobs/config";
import type {
  PaymentCheckoutResponse,
  PaymentEntityType,
  PaymentProvider,
  PaymentVerifyResponse,
} from "@xjobs/contracts";
import { Alert, Button, Modal, Select, StatusPill } from "@xjobs/ui";
import { ExternalLink, Receipt } from "lucide-react";
import { useState } from "react";
import { ApiError, apiClient } from "../lib/api-client";
import { formatMinorCurrency, toSafeHttpUrl } from "../lib/format";

export interface CheckoutModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  entityType: PaymentEntityType;
  entityId: string;
  subscriptionTier?: "SME_GROWTH" | "ENTERPRISE_PRO";
  defaultCurrency?: Currency;
  onVerified?: (result: PaymentVerifyResponse) => void;
}

const PROVIDER_OPTIONS = [
  { value: "sandbox", label: "Sandbox Gateway (Local / Test)" },
  { value: "paystack", label: "Paystack (NGN / Cards)" },
  { value: "flutterwave", label: "Flutterwave (NGN / USD / GBP)" },
] as const;

const CURRENCY_OPTIONS = [
  { value: "NGN", label: "NGN (₦)" },
  { value: "USD", label: "USD ($)" },
  { value: "GBP", label: "GBP (£)" },
] as const;

export function CheckoutModal({
  open,
  onClose,
  title,
  entityType,
  entityId,
  subscriptionTier,
  defaultCurrency = "NGN",
  onVerified,
}: CheckoutModalProps) {
  const [provider, setProvider] = useState<PaymentProvider>("sandbox");
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const [checkout, setCheckout] = useState<PaymentCheckoutResponse | null>(null);
  const [verification, setVerification] = useState<PaymentVerifyResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setCheckout(null);
    setVerification(null);
    setError(null);
    onClose();
  };

  const handleInitialize = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.checkoutPayment({
        entityType,
        entityId,
        provider,
        currency,
        subscriptionTier,
      });
      setCheckout(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to initialize checkout.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (!checkout) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.verifyPayment(checkout.reference);
      setVerification(res);
      if (res.status === "PAID") {
        onVerified?.(res);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Payment verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRetryCheckout = () => {
    setCheckout(null);
    setVerification(null);
    setError(null);
  };

  return (
    <Modal open={open} onClose={handleClose} title={title} description="Secure payment checkout">
      <div className="space-y-4">
        {error ? (
          <Alert variant="error" title="Checkout Error">
            {error}
          </Alert>
        ) : null}

        {!checkout ? (
          <>
            <Select
              label="Payment Gateway"
              value={provider}
              onChange={(e) => setProvider(e.target.value as PaymentProvider)}
              options={PROVIDER_OPTIONS}
            />
            <Select
              label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              options={CURRENCY_OPTIONS}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
              <Button variant="accent" isLoading={busy} onClick={() => void handleInitialize()}>
                Initialize Checkout
              </Button>
            </div>
          </>
        ) : !verification ? (
          <div className="space-y-4">
            <div className="rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-3 text-sm">
              <p className="font-medium text-[#14274E]">
                Amount: {formatMinorCurrency(checkout.amountMinor, checkout.currency)}
              </p>
              <p className="text-xs text-[#64748B]">Reference: {checkout.reference}</p>
              <p className="text-xs text-[#64748B]">Provider: {checkout.provider}</p>
            </div>

            {(() => {
              const safeAuthUrl = toSafeHttpUrl(checkout.authorizationUrl);
              return safeAuthUrl ? (
                <a
                  href={safeAuthUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#14274E] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#14274E] hover:bg-[#F3F5F8]"
                >
                  <ExternalLink aria-hidden="true" className="h-4 w-4" />
                  Open Gateway Authorization URL
                </a>
              ) : null;
            })()}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={handleClose}>
                Close
              </Button>
              <Button variant="primary" isLoading={busy} onClick={() => void handleVerify()}>
                Verify Payment &amp; Issue Invoice
              </Button>
            </div>
          </div>
        ) : verification.status === "PAID" ? (
          <div className="space-y-4">
            <Alert variant="success" title="Payment Verified">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">Transaction Status:</span>
                  <StatusPill status={verification.status} />
                </div>
                <p className="text-xs">Reference: {verification.reference}</p>
                {verification.invoice ? (
                  <div className="mt-2 flex items-center gap-2 rounded border border-[#14274E]/20 bg-[#FFFFFF] p-2 text-xs text-[#14274E]">
                    <Receipt aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>
                      Invoice <strong>{verification.invoice.invoiceNumber}</strong> —{" "}
                      {formatMinorCurrency(
                        verification.invoice.totalMinor,
                        verification.invoice.currency,
                      )}
                    </span>
                  </div>
                ) : null}
              </div>
            </Alert>
            <div className="flex justify-end">
              <Button variant="primary" onClick={handleClose}>
                Done
              </Button>
            </div>
          </div>
        ) : verification.status === "INITIALIZED" ? (
          <div className="space-y-4">
            <Alert variant="warning" title="Payment Pending">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">Transaction Status:</span>
                  <StatusPill status={verification.status} />
                </div>
                <p className="text-xs">
                  Payment has not settled yet. Complete gateway authorization and check
                  verification again.
                </p>
                <p className="text-xs">Reference: {verification.reference}</p>
              </div>
            </Alert>

            {(() => {
              const safeAuthUrl = toSafeHttpUrl(checkout.authorizationUrl);
              return safeAuthUrl ? (
                <a
                  href={safeAuthUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#14274E] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#14274E] hover:bg-[#F3F5F8]"
                >
                  <ExternalLink aria-hidden="true" className="h-4 w-4" />
                  Open Gateway Authorization URL
                </a>
              ) : null;
            })()}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={handleClose}>
                Close
              </Button>
              <Button variant="primary" isLoading={busy} onClick={() => void handleVerify()}>
                Check Verification Again
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Alert variant="error" title="Payment Failed">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">Transaction Status:</span>
                  <StatusPill status={verification.status} />
                </div>
                <p className="text-xs">
                  Payment could not be completed. You can retry checkout with another attempt or
                  gateway.
                </p>
                <p className="text-xs">Reference: {verification.reference}</p>
              </div>
            </Alert>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={handleClose}>
                Close
              </Button>
              <Button variant="accent" onClick={handleRetryCheckout}>
                Retry Checkout
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
