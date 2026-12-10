import { BRAND_CONFIG } from "@xjobs/config";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/client-ui";
import { ContactForm } from "@/components/contact-form";

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-crimson">
          Let&apos;s Build Something Meaningful.
        </p>
        <h1 className="text-3xl font-bold text-navy">
          Contact {BRAND_CONFIG.productName}
        </h1>
        <p className="text-sm text-slate">
          General Enquiries · Recruitment Support · Career Services · Training · Partnerships. Reach
          our Nigerian recruitment support desk, enterprise account managers, or data privacy officer.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Direct Channels</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-ink">
            <div>
              <p className="font-semibold text-navy">General Support</p>
              <a href={`mailto:${BRAND_CONFIG.supportEmail}`} className="text-crimson underline">
                {BRAND_CONFIG.supportEmail}
              </a>
            </div>
            <div>
              <p className="font-semibold text-navy">NDPA Privacy Officer</p>
              <a href={`mailto:${BRAND_CONFIG.privacyEmail}`} className="text-crimson underline">
                {BRAND_CONFIG.privacyEmail}
              </a>
            </div>
            <div>
              <p className="font-semibold text-navy">Operated By</p>
              <p className="text-slate">{BRAND_CONFIG.legalEntity} (Nigeria)</p>
            </div>
          </CardContent>
        </Card>

        <ContactForm />
      </div>
    </div>
  );
}
