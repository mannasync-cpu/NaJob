import { BRAND_CONFIG } from "@xjobs/config";
import type { PublicContentDto } from "@xjobs/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@xjobs/ui";
import { Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { adminApi } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";

export function ContentPage() {
  const { accessToken } = useAuth();
  const [content, setContent] = useState<PublicContentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadContent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getPublicContent();
      setContent(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load public content.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!accessToken || !content) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const normalizedContent: PublicContentDto = {
      ...content,
      pricing: content.pricing.map((tier) => ({
        ...tier,
        features: tier.features.map((line) => line.trim()).filter(Boolean),
      })),
    };
    try {
      const updated = await adminApi.updatePublicContent(accessToken, normalizedContent);
      setContent(updated);
      setNotice(`Public site pricing, FAQs, About ${BRAND_CONFIG.productName}, and Terms updated successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save public content.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Public Content Management"
        description={`Edit published pricing tiers, FAQ entries, About ${BRAND_CONFIG.productName} messaging, and Terms summary.`}
        actions={
          <Button variant="outline" size="sm" isLoading={loading} onClick={() => void loadContent()}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            <span>Reload Content</span>
          </Button>
        }
      />

      {notice ? (
        <Alert variant="success" title="Content Published" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Content Error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      {loading || !content ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-[#64748B]">
            Loading public content configuration...
          </CardContent>
        </Card>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
          {/* Pricing Tiers */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle>Pricing Tiers</CardTitle>
                  <CardDescription>Displayed on the public Pricing &amp; Employers pages</CardDescription>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setContent({
                      ...content,
                      pricing: [
                        ...content.pricing,
                        { tier: "", segment: "", priceLabel: "", features: [] },
                      ],
                    })
                  }
                >
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  <span>Add Tier</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {content.pricing.map((item, idx) => (
                <div
                  key={`pricing-${idx}`}
                  className="space-y-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                      Tier #{idx + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setContent({
                          ...content,
                          pricing: content.pricing.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4 text-[#D52D3A]" />
                      <span>Remove</span>
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      label="Tier Name"
                      required
                      value={item.tier}
                      onChange={(e) => {
                        const next = [...content.pricing];
                        next[idx] = { ...item, tier: e.target.value };
                        setContent({ ...content, pricing: next });
                      }}
                    />
                    <Input
                      label="Segment"
                      required
                      value={item.segment}
                      onChange={(e) => {
                        const next = [...content.pricing];
                        next[idx] = { ...item, segment: e.target.value };
                        setContent({ ...content, pricing: next });
                      }}
                    />
                    <Input
                      label="Price Label"
                      required
                      value={item.priceLabel}
                      onChange={(e) => {
                        const next = [...content.pricing];
                        next[idx] = { ...item, priceLabel: e.target.value };
                        setContent({ ...content, pricing: next });
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`pricing-features-${idx}`}
                      className="text-sm font-medium text-[#14274E]"
                    >
                      Features (one per line)
                    </label>
                    <textarea
                      id={`pricing-features-${idx}`}
                      rows={3}
                      className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
                      value={item.features.join("\n")}
                      onChange={(e) => {
                        const next = [...content.pricing];
                        next[idx] = {
                          ...item,
                          features: e.target.value.split("\n"),
                        };
                        setContent({ ...content, pricing: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* FAQs */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle>Frequently Asked Questions</CardTitle>
                  <CardDescription>Displayed on the public FAQ page</CardDescription>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setContent({
                      ...content,
                      faq: [...content.faq, { question: "", answer: "" }],
                    })
                  }
                >
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  <span>Add FAQ</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {content.faq.map((entry, idx) => (
                <div
                  key={`faq-${idx}`}
                  className="space-y-3 rounded-md border border-[#E2E8F0] bg-[#F3F5F8] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#14274E]">
                      FAQ #{idx + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setContent({
                          ...content,
                          faq: content.faq.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4 text-[#D52D3A]" />
                      <span>Remove</span>
                    </Button>
                  </div>
                  <Input
                    label="Question"
                    required
                    value={entry.question}
                    onChange={(e) => {
                      const next = [...content.faq];
                      next[idx] = { ...entry, question: e.target.value };
                      setContent({ ...content, faq: next });
                    }}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`faq-answer-${idx}`}
                      className="text-sm font-medium text-[#14274E]"
                    >
                      Answer
                    </label>
                    <textarea
                      id={`faq-answer-${idx}`}
                      rows={2}
                      required
                      className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
                      value={entry.answer}
                      onChange={(e) => {
                        const next = [...content.faq];
                        next[idx] = { ...entry, answer: e.target.value };
                        setContent({ ...content, faq: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* About & Terms */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>About {BRAND_CONFIG.productName}</CardTitle>
                <CardDescription>Corporate ownership &amp; mission narrative</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  label="Headline"
                  required
                  value={content.aboutBvodac.headline}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      aboutBvodac: { ...content.aboutBvodac, headline: e.target.value },
                    })
                  }
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="about-summary" className="text-sm font-medium text-[#14274E]">
                    Summary
                  </label>
                  <textarea
                    id="about-summary"
                    rows={3}
                    required
                    className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
                    value={content.aboutBvodac.summary}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        aboutBvodac: { ...content.aboutBvodac, summary: e.target.value },
                      })
                    }
                  />
                </div>
                <Input
                  label="Mission"
                  required
                  value={content.aboutBvodac.mission}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      aboutBvodac: { ...content.aboutBvodac, mission: e.target.value },
                    })
                  }
                />
                <Input
                  label="Ownership Statement"
                  required
                  value={content.aboutBvodac.ownershipStatement}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      aboutBvodac: { ...content.aboutBvodac, ownershipStatement: e.target.value },
                    })
                  }
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Terms of Service Metadata</CardTitle>
                <CardDescription>Versioned public terms summary</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  label="Terms Version"
                  required
                  value={content.terms.version}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      terms: { ...content.terms, version: e.target.value },
                    })
                  }
                />
                <Input
                  label="Updated Date"
                  required
                  value={content.terms.updatedAt}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      terms: { ...content.terms, updatedAt: e.target.value },
                    })
                  }
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="terms-summary" className="text-sm font-medium text-[#14274E]">
                    Terms Summary
                  </label>
                  <textarea
                    id="terms-summary"
                    rows={4}
                    required
                    className="w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#252B36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14274E]"
                    value={content.terms.summary}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        terms: { ...content.terms, summary: e.target.value },
                      })
                    }
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="lg" isLoading={saving}>
              <Save aria-hidden="true" className="h-4 w-4" />
              <span>Save &amp; Publish Public Content</span>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
