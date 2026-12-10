import { BRAND_CONFIG } from "@xjobs/config";
import type { Metadata } from "next";
import { EmployerPortal } from "@/components/employer-portal";

export const metadata: Metadata = {
  title: {
    absolute: `${BRAND_CONFIG.stacks.hire.byTitle} — Employer ATS & KYB Portal`,
  },
};

export default function EmployerPage() {
  return <EmployerPortal initialTab="profile" />;
}
