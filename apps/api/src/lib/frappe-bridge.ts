import { randomBytes } from "node:crypto";
import type { AppEnv } from "@xjobs/config";
import type { OnboardToHrisRequest, OnboardToHrisResponse } from "@xjobs/contracts";
import { ApiHttpError } from "./errors.js";

export interface FrappeCandidatePayload {
  applicationId: string;
  candidateName: string;
  candidateEmail: string;
  companyName: string;
  jobTitle: string;
  cvUrl?: string | null;
  onboarding: OnboardToHrisRequest;
}

export async function dispatchToFrappeHr(
  env: Pick<AppEnv, "FRAPPE_HR_URL" | "FRAPPE_HR_API_KEY" | "FRAPPE_HR_API_SECRET">,
  payload: FrappeCandidatePayload,
  fetchImpl: typeof fetch = fetch,
): Promise<OnboardToHrisResponse> {
  const designation = payload.onboarding.designation ?? payload.jobTitle;

  if (!env.FRAPPE_HR_URL || !env.FRAPPE_HR_API_KEY || !env.FRAPPE_HR_API_SECRET) {
    const sandboxRef = `FRAPPE-SANDBOX-${randomBytes(4).toString("hex").toUpperCase()}`;
    return {
      status: "QUEUED_SANDBOX",
      frappeReference: sandboxRef,
      applicationId: payload.applicationId,
      employeeName: payload.candidateName,
      designation,
      message:
        "Candidate marked OFFERED and queued in sandbox HRIS bridge. Configure FRAPPE_HR_URL, FRAPPE_HR_API_KEY, and FRAPPE_HR_API_SECRET to push live into Frappe HR.",
    };
  }

  const endpoint = `${env.FRAPPE_HR_URL.replace(/\/+$/, "")}/api/method/bvodac_ng_hr.api.xjobs_bridge.onboard_hired_candidate`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `token ${env.FRAPPE_HR_API_KEY}:${env.FRAPPE_HR_API_SECRET}`,
    },
    body: JSON.stringify({
      xjobs_application_id: payload.applicationId,
      candidate_name: payload.candidateName,
      candidate_email: payload.candidateEmail,
      company_name: payload.companyName,
      designation,
      department: payload.onboarding.department ?? "Operations",
      start_date: payload.onboarding.startDate ?? new Date().toISOString().slice(0, 10),
      gross_monthly_salary_minor: payload.onboarding.grossMonthlySalaryMinor ?? 0,
      currency: payload.onboarding.currency ?? "NGN",
      work_location: payload.onboarding.workLocation ?? "Lagos",
      cv_url: payload.cvUrl ?? null,
    }),
  });

  if (!res.ok) {
    throw new ApiHttpError(
      502,
      "FRAPPE_HR_SYNC_FAILED",
      `Frappe HR onboarding bridge returned HTTP ${res.status}`,
    );
  }

  const body = (await res.json()) as {
    message?: { onboarding_id?: string; employee_id?: string; status?: string };
  };

  const frappeReference =
    body.message?.onboarding_id ??
    body.message?.employee_id ??
    `FRAPPE-${randomBytes(4).toString("hex").toUpperCase()}`;

  return {
    status: "SYNCED",
    frappeReference,
    applicationId: payload.applicationId,
    employeeName: payload.candidateName,
    designation,
    message: `Onboarding record ${frappeReference} created in Frappe HR.`,
  };
}
