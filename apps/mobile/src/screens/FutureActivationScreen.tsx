import { BRAND_CONFIG, FEATURE_FLAGS } from "@xjobs/config";
import type { AcademyProgramDto, HrPackageDto, PartnershipTierDto } from "@xjobs/contracts";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@xjobs/ui";
import { Check, GraduationCap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EnquiryBookingSheet, type FutureSubmissionMode } from "../components/EnquiryBookingSheet";
import { useNetwork } from "../context/NetworkContext";
import { ApiError, apiClient } from "../lib/api-client";
import { formatMinorCurrency } from "../lib/format";
import {
  cacheGet,
  cacheSet,
  isAcademyProgramArray,
  isHrPackageArray,
  isPartnershipTierArray,
} from "../lib/storage";

export type FutureDomain = "academy" | "hr-solutions" | "partnerships";

export interface FutureActivationScreenProps {
  domain: FutureDomain;
  onSelectDomain: (domain: FutureDomain) => void;
}

export function FutureActivationScreen({
  domain,
  onSelectDomain,
}: FutureActivationScreenProps) {
  const { retryTick, markOnlineSync, markOfflineFallback } = useNetwork();

  const [programs, setPrograms] = useState<AcademyProgramDto[]>(
    () => cacheGet<AcademyProgramDto[]>("future.academy", isAcademyProgramArray)?.data ?? [],
  );
  const [packages, setPackages] = useState<HrPackageDto[]>(
    () => cacheGet<HrPackageDto[]>("future.hr", isHrPackageArray)?.data ?? [],
  );
  const [tiers, setTiers] = useState<PartnershipTierDto[]>(
    () =>
      cacheGet<PartnershipTierDto[]>("future.partnerships", isPartnershipTierArray)?.data ?? [],
  );

  const [sheetState, setSheetState] = useState<{
    mode: FutureSubmissionMode;
    entityId?: string;
    entityLabel?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCatalogues = useCallback(async () => {
    setError(null);
    try {
      const [acadRes, hrRes, partRes] = await Promise.all([
        apiClient.getAcademyPrograms(),
        apiClient.getHrPackages(),
        apiClient.getPartnershipTiers(),
      ]);
      setPrograms(acadRes.items);
      setPackages(hrRes.items);
      setTiers(partRes.items);
      cacheSet("future.academy", acadRes.items);
      cacheSet("future.hr", hrRes.items);
      cacheSet("future.partnerships", partRes.items);
      markOnlineSync();
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        const cAcad = cacheGet<AcademyProgramDto[]>("future.academy", isAcademyProgramArray);
        const cHr = cacheGet<HrPackageDto[]>("future.hr", isHrPackageArray);
        const cPart = cacheGet<PartnershipTierDto[]>(
          "future.partnerships",
          isPartnershipTierArray,
        );
        if (cAcad) setPrograms(cAcad.data);
        if (cHr) setPackages(cHr.data);
        if (cPart) setTiers(cPart.data);
        markOfflineFallback(cAcad?.cachedAt ?? cHr?.cachedAt ?? cPart?.cachedAt ?? null);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load programmes.");
      }
    }
  }, [markOnlineSync, markOfflineFallback]);

  useEffect(() => {
    void loadCatalogues();
  }, [loadCatalogues, retryTick]);

  const domainMeta =
    domain === "academy"
      ? {
          title: `${BRAND_CONFIG.productName} Academy`,
          subtitle:
            "Professional training tracks, delivery modes & Certificates of Participation/Completion (external accreditation only through authorized arrangements).",
          flagEnabled: FEATURE_FLAGS.academyLmsFullMode,
          entityKey: "programId" as const,
        }
      : domain === "hr-solutions"
        ? {
            title: `${BRAND_CONFIG.productName} HR Solutions`,
            subtitle:
              "SME & Enterprise HR setup, policies, employee handbooks, onboarding, performance management & workforce planning.",
            flagEnabled: FEATURE_FLAGS.hrSolutionsSelfServeBilling,
            entityKey: "packageId" as const,
          }
        : {
            title: `${BRAND_CONFIG.productName} Partnerships`,
            subtitle:
              "Strategic training, institutional, technology, and corporate workforce partnerships across Nigeria.",
            flagEnabled: FEATURE_FLAGS.partnershipsPortalV2,
            entityKey: "tierId" as const,
          };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-1 text-xs">
        <button
          type="button"
          onClick={() => onSelectDomain("academy")}
          className={`rounded-md py-2 font-semibold ${
            domain === "academy" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Academy
        </button>
        <button
          type="button"
          onClick={() => onSelectDomain("hr-solutions")}
          className={`rounded-md py-2 font-semibold ${
            domain === "hr-solutions" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          HR Solutions
        </button>
        <button
          type="button"
          onClick={() => onSelectDomain("partnerships")}
          className={`rounded-md py-2 font-semibold ${
            domain === "partnerships" ? "bg-[#14274E] text-[#FFFFFF]" : "text-[#64748B]"
          }`}
        >
          Partnerships
        </button>
      </div>

      <section className="rounded-xl bg-[#14274E] p-4 text-[#FFFFFF]">
        <div className="mb-1.5 flex items-center gap-2">
          <GraduationCap aria-hidden="true" className="h-5 w-5 text-[#D52D3A]" />
          <Badge variant="crimson">
            {domainMeta.flagEnabled ? "Full Self-Serve Active" : "Enquiry & Booking Ready"}
          </Badge>
        </div>
        <h1 className="font-heading text-lg font-bold">{domainMeta.title}</h1>
        <p className="mt-1 text-xs text-[#E8EDF5]">{domainMeta.subtitle}</p>
        <div className="mt-3 flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSheetState({ mode: "ENQUIRY" })}
          >
            Send General Enquiry
          </Button>
          <Button
            variant="accent"
            size="sm"
            onClick={() => setSheetState({ mode: "BOOKING" })}
          >
            Request Consultation / Booking
          </Button>
        </div>
      </section>

      {error ? (
        <Alert variant="error" title="Error">
          {error}
        </Alert>
      ) : null}

      {domain === "academy" ? (
        <div className="space-y-3">
          {programs.map((prog) => (
            <Card key={prog.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="navy" className="mb-1">
                      {prog.trainingArea} • {prog.durationWeeks} weeks
                    </Badge>
                    <CardTitle>{prog.title}</CardTitle>
                  </div>
                  {prog.priceMinor !== null ? (
                    <span className="font-heading text-sm font-bold text-[#D52D3A]">
                      {formatMinorCurrency(prog.priceMinor, prog.currency)}
                    </span>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <p className="text-sm text-[#252B36]">{prog.description}</p>
                <div className="flex flex-wrap gap-1">
                  {prog.deliveryModes.map((m) => (
                    <Badge key={m} variant="neutral">
                      {m}
                    </Badge>
                  ))}
                </div>
                <p className="font-medium text-[#14274E]">
                  Certificate: {prog.certificateType}
                </p>
                <p className="text-[#64748B]">{prog.accreditationNote}</p>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "ENQUIRY",
                        entityId: prog.id,
                        entityLabel: prog.title,
                      })
                    }
                  >
                    Enquire
                  </Button>
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "BOOKING",
                        entityId: prog.id,
                        entityLabel: prog.title,
                      })
                    }
                  >
                    Book Cohort
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : domain === "hr-solutions" ? (
        <div className="space-y-3">
          {packages.map((pkg) => (
            <Card key={pkg.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="navy" className="mb-1">
                      Segment: {pkg.targetSegment}
                    </Badge>
                    <CardTitle>{pkg.title}</CardTitle>
                  </div>
                  {pkg.startingPriceMinor !== null ? (
                    <span className="font-heading text-sm font-bold text-[#D52D3A]">
                      From {formatMinorCurrency(pkg.startingPriceMinor, pkg.currency)}
                    </span>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <p className="text-sm text-[#252B36]">{pkg.description}</p>
                <ul className="space-y-1 text-[#64748B]">
                  {pkg.scopePillars.map((p) => (
                    <li key={p} className="flex items-start gap-1.5">
                      <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 text-[#14274E]" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "ENQUIRY",
                        entityId: pkg.id,
                        entityLabel: pkg.title,
                      })
                    }
                  >
                    Enquire
                  </Button>
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "BOOKING",
                        entityId: pkg.id,
                        entityLabel: pkg.title,
                      })
                    }
                  >
                    Book HR Discovery
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {tiers.map((tier) => (
            <Card key={tier.id}>
              <CardHeader>
                <Badge variant="navy" className="mb-1 w-fit">
                  {tier.partnerType}
                </Badge>
                <CardTitle>{tier.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <p className="text-sm text-[#252B36]">{tier.description}</p>
                <ul className="space-y-1 text-[#64748B]">
                  {tier.benefits.map((b) => (
                    <li key={b} className="flex items-start gap-1.5">
                      <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 text-[#14274E]" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "ENQUIRY",
                        entityId: tier.id,
                        entityLabel: tier.title,
                      })
                    }
                  >
                    Enquire
                  </Button>
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() =>
                      setSheetState({
                        mode: "BOOKING",
                        entityId: tier.id,
                        entityLabel: tier.title,
                      })
                    }
                  >
                    Book Partner Call
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <EnquiryBookingSheet
        open={Boolean(sheetState)}
        onClose={() => setSheetState(null)}
        domainLabel={domainMeta.title}
        mode={sheetState?.mode ?? "ENQUIRY"}
        entityKey={domainMeta.entityKey}
        entityId={sheetState?.entityId}
        entityLabel={sheetState?.entityLabel}
        onSubmitEnquiry={(payload) =>
          domain === "academy"
            ? apiClient.submitAcademyEnquiry(payload).then((r) => r.enquiry)
            : domain === "hr-solutions"
              ? apiClient.submitHrEnquiry(payload).then((r) => r.enquiry)
              : apiClient.submitPartnershipEnquiry(payload).then((r) => r.enquiry)
        }
        onSubmitBooking={(payload) =>
          domain === "academy"
            ? apiClient.submitAcademyBooking(payload).then((r) => r.booking)
            : domain === "hr-solutions"
              ? apiClient.submitHrBooking(payload).then((r) => r.booking)
              : apiClient.submitPartnershipBooking(payload).then((r) => r.booking)
        }
      />
    </div>
  );
}
