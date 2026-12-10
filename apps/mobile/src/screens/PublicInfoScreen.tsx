import { BRAND_CONFIG } from "@xjobs/config";
import type { PublicContentDto } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@xjobs/ui";
import { Check, ChevronDown } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import type { MobileRoute } from "../lib/routes";
import { cacheGet, cacheSet, isPublicContentDto } from "../lib/storage";

export interface PublicInfoScreenProps {
  onNavigate: (route: MobileRoute) => void;
}

export function PublicInfoScreen({ onNavigate }: PublicInfoScreenProps) {
  const { user } = useAuth();
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [content, setContent] = useState<PublicContentDto | null>(
    () => cacheGet<PublicContentDto>("public.content", isPublicContentDto)?.data ?? null,
  );
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Contact form
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [company, setCompany] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [contactResult, setContactResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContent = useCallback(async () => {
    try {
      const res = await apiClient.getPublicContent();
      setContent(res);
      cacheSet("public.content", res);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cached = cacheGet<PublicContentDto>("public.content", isPublicContentDto);
        if (cached) setContent(cached.data);
        markOfflineFallback(cached?.cachedAt ?? null);
      }
    }
  }, [markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadContent();
  }, [loadContent, retryTick]);

  const handleContact = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setContactResult(null);
    try {
      const res = await apiClient.submitContactEnquiry({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        company: company.trim() || undefined,
        subject: subject.trim(),
        message: message.trim(),
      });
      setContactResult(`Enquiry received (Ref: ${res.enquiry.id}).`);
      setSubject("");
      setMessage("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send contact enquiry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-heading text-lg font-bold text-[#14274E]">
            About {BRAND_CONFIG.productName}
          </h1>
          <p className="text-xs text-[#64748B]">Pricing, FAQ, Terms &amp; Support</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => onNavigate("ndpa-privacy")}>
          NDPA Privacy
        </Button>
      </div>

      {content ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{content.aboutBvodac.headline}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-[#252B36]">
              <p>{content.aboutBvodac.summary}</p>
              <p className="text-xs text-[#64748B]">{content.aboutBvodac.mission}</p>
              <p className="rounded bg-[#F3F5F8] p-2.5 text-xs font-medium text-[#14274E]">
                {content.aboutBvodac.ownershipStatement}
              </p>
            </CardContent>
          </Card>

          <section className="space-y-2.5">
            <h2 className="font-heading text-base font-semibold text-[#14274E]">Pricing Plans</h2>
            <div className="space-y-2.5">
              {content.pricing.map((plan) => (
                <Card key={plan.tier}>
                  <CardContent className="space-y-2 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-heading text-sm font-semibold text-[#14274E]">
                          {plan.tier}
                        </p>
                        <Badge variant="neutral">{plan.segment}</Badge>
                      </div>
                      <span className="font-heading text-sm font-bold text-[#D52D3A]">
                        {plan.priceLabel}
                      </span>
                    </div>
                    <ul className="space-y-1 text-xs text-[#64748B]">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 text-[#14274E]" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Frequently Asked Questions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {content.faq.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.question} className="rounded border border-[#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-2 p-3 text-left text-xs font-semibold text-[#14274E]"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {isOpen ? (
                      <p className="border-t border-[#E2E8F0] bg-[#F3F5F8] p-3 text-xs text-[#252B36]">
                        {item.answer}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Terms of Service (v{content.terms.version})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-[#252B36]">
              <p className="text-[#64748B]">Updated: {content.terms.updatedAt}</p>
              <p>{content.terms.summary}</p>
            </CardContent>
          </Card>
        </>
      ) : (
        <Alert variant="info">
          Connect to the API to load pricing, FAQ, and {BRAND_CONFIG.legalEntity} details.
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Contact {BRAND_CONFIG.legalEntity}</CardTitle>
        </CardHeader>
        <CardContent>
          {contactResult ? (
            <Alert variant="success" title="Message Sent" className="mb-3">
              {contactResult}
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="error" title="Error" className="mb-3">
              {error}
            </Alert>
          ) : null}
          <form onSubmit={(e) => void handleContact(e)} className="space-y-3">
            <Input
              label="Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="Email Address"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Phone (Optional)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Input
                label="Company (Optional)"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </div>
            <Input
              label="Subject"
              required
              minLength={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Enterprise Hiring or Support Enquiry"
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[#14274E]">
                Message <span className="text-[#D52D3A]">*</span>
              </label>
              <textarea
                rows={3}
                required
                minLength={10}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36]"
              />
            </div>
            <Button type="submit" variant="primary" className="w-full" isLoading={busy}>
              Send Contact Enquiry
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
