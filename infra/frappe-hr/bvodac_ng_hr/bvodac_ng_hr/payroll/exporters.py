from __future__ import annotations

import csv
import io
from typing import Any, Dict, Iterable, List


def _to_csv(headers: List[str], rows: List[List[Any]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue()


def export_nibss_nip_schedule(employees: Iterable[Dict[str, Any]], narration: str = "Monthly Salary") -> str:
    """NIBSS / NIP bulk bank payout schedule."""
    headers = ["Beneficiary Name", "Account Number", "Bank Code", "Amount", "Currency", "Narration", "Reference"]
    rows = [
        [
            e["employee_name"],
            e["bank_account_no"],
            e["bank_code"],
            f"{float(e['net_pay_monthly']):.2f}",
            e.get("currency", "NGN"),
            narration,
            e["employee_id"],
        ]
        for e in employees
    ]
    return _to_csv(headers, rows)


def export_paystack_bulk_transfers(employees: Iterable[Dict[str, Any]], reason: str = "Salary Payout") -> List[Dict[str, Any]]:
    """Paystack Bulk Transfer API payload (amounts in minor units: kobo)."""
    return [
        {
            "source": "balance",
            "amount": int(round(float(e["net_pay_monthly"]) * 100)),
            "recipient_name": e["employee_name"],
            "account_number": e["bank_account_no"],
            "bank_code": e["bank_code"],
            "currency": e.get("currency", "NGN"),
            "reason": reason,
            "reference": f"PAY-{e['employee_id']}",
        }
        for e in employees
    ]


def export_flutterwave_bulk_payout(employees: Iterable[Dict[str, Any]], batch_title: str = "Monthly Payroll") -> Dict[str, Any]:
    """Flutterwave Bulk Transfer API payload."""
    return {
        "title": batch_title,
        "bulk_data": [
            {
                "bank_code": e["bank_code"],
                "account_number": e["bank_account_no"],
                "amount": round(float(e["net_pay_monthly"]), 2),
                "currency": e.get("currency", "NGN"),
                "narration": f"Salary - {e['employee_name']}",
                "reference": f"FLW-{e['employee_id']}",
            }
            for e in employees
        ],
    }


def export_remita_payroll_schedule(employees: Iterable[Dict[str, Any]], period_label: str) -> str:
    """Remita bulk salary schedule CSV."""
    headers = ["Employee ID", "Full Name", "Bank Code", "Account Number", "Net Amount", "Period"]
    rows = [
        [
            e["employee_id"],
            e["employee_name"],
            e["bank_code"],
            e["bank_account_no"],
            f"{float(e['net_pay_monthly']):.2f}",
            period_label,
        ]
        for e in employees
    ]
    return _to_csv(headers, rows)


def export_state_irs_paye_schedule(employees: Iterable[Dict[str, Any]], tax_authority: str = "LIRS") -> str:
    """State IRS / LIRS / FIRS monthly PAYE remittance CSV."""
    headers = [
        "Tax Authority",
        "Employee ID",
        "Employee Name",
        "TIN",
        "Gross Monthly (NGN)",
        "Annual Rent Relief (NGN)",
        "Chargeable Annual (NGN)",
        "Monthly PAYE (NGN)",
    ]
    rows = [
        [
            tax_authority,
            e["employee_id"],
            e["employee_name"],
            e.get("tin", ""),
            f"{float(e['gross_monthly']):.2f}",
            f"{float(e.get('annual_rent_relief', 0.0)):.2f}",
            f"{float(e.get('annual_chargeable_income', 0.0)):.2f}",
            f"{float(e['monthly_paye']):.2f}",
        ]
        for e in employees
    ]
    return _to_csv(headers, rows)


def export_pencom_pfa_schedule(employees: Iterable[Dict[str, Any]]) -> str:
    """PenCom RSA & PFA monthly pension remittance CSV."""
    headers = [
        "PFA Name",
        "RSA PIN",
        "Employee ID",
        "Employee Name",
        "Employee Pension (8%)",
        "Employer Pension (10%)",
        "Total Contribution",
    ]
    rows = []
    for e in employees:
        ee = float(e["pension_employee_monthly"])
        er = float(e["pension_employer_monthly"])
        rows.append(
            [
                e.get("pfa_name", "Unspecified PFA"),
                e.get("rsa_pin", ""),
                e["employee_id"],
                e["employee_name"],
                f"{ee:.2f}",
                f"{er:.2f}",
                f"{ee + er:.2f}",
            ]
        )
    return _to_csv(headers, rows)


def summarize_statutory_remittances(employees: Iterable[Dict[str, Any]]) -> Dict[str, float]:
    """Aggregate monthly totals for PAYE, PenCom, NHF, NHIA, NSITF, and ITF."""
    totals = {
        "total_gross": 0.0,
        "total_net": 0.0,
        "total_paye": 0.0,
        "total_pension_employee": 0.0,
        "total_pension_employer": 0.0,
        "total_nhf": 0.0,
        "total_nhia_employee": 0.0,
        "total_nhia_employer": 0.0,
        "total_nsitf_employer": 0.0,
        "total_itf_employer": 0.0,
    }
    for e in employees:
        totals["total_gross"] += float(e.get("gross_monthly", 0.0))
        totals["total_net"] += float(e.get("net_pay_monthly", 0.0))
        totals["total_paye"] += float(e.get("monthly_paye", 0.0))
        totals["total_pension_employee"] += float(e.get("pension_employee_monthly", 0.0))
        totals["total_pension_employer"] += float(e.get("pension_employer_monthly", 0.0))
        totals["total_nhf"] += float(e.get("nhf_monthly", 0.0))
        totals["total_nhia_employee"] += float(e.get("nhia_employee_monthly", 0.0))
        totals["total_nhia_employer"] += float(e.get("nhia_employer_monthly", 0.0))
        totals["total_nsitf_employer"] += float(e.get("nsitf_employer_monthly", 0.0))
        totals["total_itf_employer"] += float(e.get("itf_employer_monthly", 0.0))
    return {k: round(v, 2) for k, v in totals.items()}
