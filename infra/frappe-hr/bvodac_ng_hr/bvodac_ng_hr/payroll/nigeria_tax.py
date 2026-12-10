from __future__ import annotations

from dataclasses import dataclass, asdict
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple


# Nigeria Tax Act (NTA) 2025 annual chargeable income brackets (effective Jan 1, 2026)
NTA_2025_TAX_BANDS: Tuple[Tuple[Optional[Decimal], Decimal], ...] = (
    (Decimal("800000"), Decimal("0.00")),
    (Decimal("2200000"), Decimal("0.15")),
    (Decimal("9000000"), Decimal("0.18")),
    (Decimal("13000000"), Decimal("0.21")),
    (Decimal("25000000"), Decimal("0.23")),
    (None, Decimal("0.25")),
)

MONTHLY_MINIMUM_WAGE_NGN = Decimal("70000.00")
MAX_ANNUAL_RENT_RELIEF_NGN = Decimal("500000.00")


def _q2(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _dec(value: float | int | str | Decimal) -> Decimal:
    return Decimal(str(value))


@dataclass
class NigeriaPayrollInput:
    basic_monthly: float
    housing_monthly: float = 0.0
    transport_monthly: float = 0.0
    other_allowances_monthly: float = 0.0
    bonus_or_13th_monthly: float = 0.0
    annual_rent_paid: float = 0.0
    pension_employee_rate: float = 0.08
    pension_employer_rate: float = 0.10
    nhf_applicable: bool = True
    nhf_rate: float = 0.025
    nhia_employee_monthly: float = 0.0
    nhia_employer_monthly: float = 0.0
    nsitf_employer_rate: float = 0.01
    itf_applicable: bool = True
    itf_employer_rate: float = 0.01
    ewa_or_loan_deduction_monthly: float = 0.0
    currency: str = "NGN"
    use_legacy_cra: bool = False


@dataclass
class NigeriaPayrollResult:
    currency: str
    gross_monthly: float
    bht_monthly: float
    annual_gross: float
    pension_employee_monthly: float
    pension_employer_monthly: float
    nhf_monthly: float
    nhia_employee_monthly: float
    nhia_employer_monthly: float
    annual_rent_relief: float
    annual_tax_free_reliefs: float
    annual_chargeable_income: float
    annual_paye: float
    monthly_paye: float
    minimum_wage_exempt: bool
    ewa_and_loan_deduction_monthly: float
    total_employee_deductions_monthly: float
    net_pay_monthly: float
    nsitf_employer_monthly: float
    itf_employer_monthly: float
    total_employer_statutory_monthly: float
    group_life_min_cover_annual: float
    tax_band_breakdown: List[Dict[str, float]]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def calculate_annual_paye_nta_2025(annual_chargeable_income: Decimal) -> Tuple[Decimal, List[Dict[str, float]]]:
    if annual_chargeable_income <= Decimal("0"):
        return Decimal("0.00"), []

    remaining = annual_chargeable_income
    total_tax = Decimal("0.00")
    breakdown: List[Dict[str, float]] = []

    for cap, rate in NTA_2025_TAX_BANDS:
        if remaining <= Decimal("0"):
            break
        taxable_in_band = remaining if cap is None else min(remaining, cap)
        band_tax = _q2(taxable_in_band * rate)
        total_tax += band_tax
        breakdown.append(
            {
                "taxable_amount": float(_q2(taxable_in_band)),
                "rate": float(rate),
                "tax": float(band_tax),
            }
        )
        remaining -= taxable_in_band

    return _q2(total_tax), breakdown


def calculate_nigeria_monthly_payroll(inp: NigeriaPayrollInput) -> NigeriaPayrollResult:
    if inp.pension_employee_rate < 0 or inp.pension_employer_rate < 0:
        raise ValueError("Pension rates cannot be negative")

    basic = _q2(_dec(inp.basic_monthly))
    housing = _q2(_dec(inp.housing_monthly))
    transport = _q2(_dec(inp.transport_monthly))
    other = _q2(_dec(inp.other_allowances_monthly))
    bonus = _q2(_dec(inp.bonus_or_13th_monthly))

    bht_monthly = _q2(basic + housing + transport)
    gross_monthly = _q2(bht_monthly + other + bonus)
    annual_gross = _q2(gross_monthly * Decimal("12"))

    # PRA 2014 PenCom (min 8% employee + 10% employer on Basic + Housing + Transport)
    pension_ee = _q2(bht_monthly * _dec(inp.pension_employee_rate))
    pension_er = _q2(bht_monthly * _dec(inp.pension_employer_rate))

    # NHF (2.5% of Basic salary when applicable/opted in)
    nhf_monthly = _q2(basic * _dec(inp.nhf_rate)) if inp.nhf_applicable else Decimal("0.00")

    # NHIA / Health Insurance
    nhia_ee = _q2(_dec(inp.nhia_employee_monthly))
    nhia_er = _q2(_dec(inp.nhia_employer_monthly))

    # Minimum wage exemption (NTA 2025: <= NGN 70,000 / month is PAYE exempt)
    minimum_wage_exempt = inp.currency.upper() == "NGN" and gross_monthly <= MONTHLY_MINIMUM_WAGE_NGN

    # Relief calculation: NTA 2025 Rent Relief (20% of rent, max NGN 500k) vs optional legacy CRA
    if inp.use_legacy_cra:
        consolidated_relief = max(Decimal("200000.00"), _q2(annual_gross * Decimal("0.01"))) + _q2(
            annual_gross * Decimal("0.20")
        )
        annual_rent_relief = _q2(consolidated_relief)
    else:
        annual_rent_relief = min(
            MAX_ANNUAL_RENT_RELIEF_NGN,
            _q2(_dec(max(0.0, inp.annual_rent_paid)) * Decimal("0.20")),
        )

    annual_statutory_pretax = _q2((pension_ee + nhf_monthly + nhia_ee) * Decimal("12"))
    annual_total_reliefs = _q2(annual_statutory_pretax + annual_rent_relief)
    annual_chargeable = max(Decimal("0.00"), _q2(annual_gross - annual_total_reliefs))

    if minimum_wage_exempt:
        annual_paye = Decimal("0.00")
        band_breakdown: List[Dict[str, float]] = []
    else:
        annual_paye, band_breakdown = calculate_annual_paye_nta_2025(annual_chargeable)

    monthly_paye = _q2(annual_paye / Decimal("12"))
    ewa_loan = _q2(_dec(max(0.0, inp.ewa_or_loan_deduction_monthly)))

    total_ee_deductions = _q2(pension_ee + nhf_monthly + nhia_ee + monthly_paye + ewa_loan)
    net_pay = max(Decimal("0.00"), _q2(gross_monthly - total_ee_deductions))

    # Employer-only statutory levies (not deducted from employee net pay)
    nsitf_er = _q2(gross_monthly * _dec(inp.nsitf_employer_rate))
    itf_er = _q2(gross_monthly * _dec(inp.itf_employer_rate)) if inp.itf_applicable else Decimal("0.00")
    total_er_statutory = _q2(pension_er + nhia_er + nsitf_er + itf_er)

    # PRA 2014 mandatory Group Life Insurance minimum cover: 3x annual total emolument (BHT * 12)
    group_life_cover = _q2(bht_monthly * Decimal("12") * Decimal("3"))

    return NigeriaPayrollResult(
        currency=inp.currency.upper(),
        gross_monthly=float(gross_monthly),
        bht_monthly=float(bht_monthly),
        annual_gross=float(annual_gross),
        pension_employee_monthly=float(pension_ee),
        pension_employer_monthly=float(pension_er),
        nhf_monthly=float(nhf_monthly),
        nhia_employee_monthly=float(nhia_ee),
        nhia_employer_monthly=float(nhia_er),
        annual_rent_relief=float(annual_rent_relief),
        annual_tax_free_reliefs=float(annual_total_reliefs),
        annual_chargeable_income=float(annual_chargeable),
        annual_paye=float(annual_paye),
        monthly_paye=float(monthly_paye),
        minimum_wage_exempt=minimum_wage_exempt,
        ewa_and_loan_deduction_monthly=float(ewa_loan),
        total_employee_deductions_monthly=float(total_ee_deductions),
        net_pay_monthly=float(net_pay),
        nsitf_employer_monthly=float(nsitf_er),
        itf_employer_monthly=float(itf_er),
        total_employer_statutory_monthly=float(total_er_statutory),
        group_life_min_cover_annual=float(group_life_cover),
        tax_band_breakdown=band_breakdown,
    )


def apply_nigeria_salary_slip_hook(doc: Any, method: Optional[str] = None) -> None:
    """
    Frappe Salary Slip doc_event hook (`validate`).
    Reads earnings & Employee custom fields and updates Nigerian statutory deductions (PAYE, PenCom, NHF)
    plus employer statutory accruals before Frappe saves the slip.
    """
    try:
        import frappe  # type: ignore
    except ImportError:
        return

    emp = frappe.get_cached_doc("Employee", doc.employee)
    earnings_map: Dict[str, float] = {}
    for row in getattr(doc, "earnings", []) or []:
        earnings_map[(row.salary_component or "").strip().lower()] = float(row.amount or 0)

    basic = earnings_map.get("basic", 0.0) or float(getattr(doc, "gross_pay", 0) or 0) * 0.5
    housing = earnings_map.get("housing allowance", 0.0) or float(getattr(doc, "gross_pay", 0) or 0) * 0.25
    transport = earnings_map.get("transport allowance", 0.0) or float(getattr(doc, "gross_pay", 0) or 0) * 0.15
    other = max(0.0, float(getattr(doc, "gross_pay", 0) or 0) - (basic + housing + transport))

    result = calculate_nigeria_monthly_payroll(
        NigeriaPayrollInput(
            basic_monthly=basic,
            housing_monthly=housing,
            transport_monthly=transport,
            other_allowances_monthly=other,
            annual_rent_paid=float(getattr(emp, "annual_rent_declared", 0) or 0),
            nhf_applicable=bool(getattr(emp, "nhf_applicable", 1)),
            currency=getattr(doc, "currency", "NGN") or "NGN",
        )
    )

    statutory_components = {
        "PAYE Tax": result.monthly_paye,
        "PenCom Employee (8%)": result.pension_employee_monthly,
        "NHF (2.5%)": result.nhf_monthly,
    }
    for row in getattr(doc, "deductions", []) or []:
        comp = (row.salary_component or "").strip()
        if comp in statutory_components:
            row.amount = statutory_components[comp]
