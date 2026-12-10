from __future__ import annotations

from typing import Any, Callable, Dict, TypeVar

_F = TypeVar("_F", bound=Callable[..., Any])

try:
    import frappe as _frappe  # type: ignore

    _whitelist = _frappe.whitelist()
except ImportError:
    def _whitelist(fn: _F) -> _F:
        return fn


@_whitelist
def onboard_hired_candidate(
    xjobs_application_id: str,
    candidate_name: str,
    candidate_email: str,
    company_name: str,
    designation: str,
    department: str = "Operations",
    start_date: str | None = None,
    gross_monthly_salary_minor: int = 0,
    currency: str = "NGN",
    work_location: str = "Lagos",
    cv_url: str | None = None,
) -> Dict[str, Any]:
    """
    Whitelisted Frappe REST endpoint called by Xjobs API when an employer hires a candidate:
      POST /api/method/bvodac_ng_hr.api.xjobs_bridge.onboard_hired_candidate
    Creates a Job Applicant + Employee Onboarding draft inside the tenant's Frappe HR workspace.
    """
    try:
        import frappe  # type: ignore

        frappe.only_for(("HR Manager", "HR User", "System Manager"))
        if not frappe.db.exists("Job Applicant", {"email_id": candidate_email}):
            applicant = frappe.get_doc(
                {
                    "doctype": "Job Applicant",
                    "applicant_name": candidate_name,
                    "email_id": candidate_email,
                    "status": "Accepted",
                    "resume_link": cv_url,
                }
            )
            applicant.insert(ignore_permissions=True)
            applicant_name = applicant.name
        else:
            applicant_name = frappe.db.get_value("Job Applicant", {"email_id": candidate_email}, "name")

        onboarding = frappe.get_doc(
            {
                "doctype": "Employee Onboarding",
                "job_applicant": applicant_name,
                "employee_name": candidate_name,
                "company": company_name,
                "department": department,
                "designation": designation,
                "date_of_joining": start_date or frappe.utils.today(),
                "boarding_status": "Pending",
                "custom_xjobs_application_id": xjobs_application_id,
                "custom_work_location": work_location,
                "custom_gross_monthly_minor": gross_monthly_salary_minor,
                "custom_currency": currency,
            }
        )
        onboarding.insert(ignore_permissions=True)
        return {
            "status": "created",
            "onboarding_id": onboarding.name,
            "applicant_id": applicant_name,
        }
    except ImportError:
        return {
            "status": "dry_run",
            "onboarding_id": f"ONB-{xjobs_application_id[:8].upper()}",
            "candidate_name": candidate_name,
            "designation": designation,
        }
