from __future__ import annotations

from dataclasses import dataclass


@dataclass
class EwaEligibilityResult:
    eligible: bool
    accrued_net_to_date: float
    max_withdrawable: float
    remaining_available: float
    reason: str


def calculate_ewa_limit(
    estimated_monthly_net: float,
    days_worked_in_cycle: int,
    total_days_in_cycle: int = 30,
    max_access_ratio: float = 0.50,
    already_withdrawn_or_loan_due: float = 0.0,
) -> EwaEligibilityResult:
    """
    PaidHR-parity Earned Wage Access (EWA) eligibility calculation.
    Caps advance at max_access_ratio (default 50%) of accrued net wages earned to date.
    """
    if estimated_monthly_net <= 0 or total_days_in_cycle <= 0:
        return EwaEligibilityResult(False, 0.0, 0.0, 0.0, "Invalid salary or payroll cycle length")
    if days_worked_in_cycle <= 0:
        return EwaEligibilityResult(False, 0.0, 0.0, 0.0, "No days worked in current cycle yet")

    clamped_days = min(days_worked_in_cycle, total_days_in_cycle)
    accrued = round(estimated_monthly_net * (clamped_days / total_days_in_cycle), 2)
    ceiling = round(accrued * max(0.0, min(0.80, max_access_ratio)), 2)
    available = max(0.0, round(ceiling - max(0.0, already_withdrawn_or_loan_due), 2))
    if available <= 0:
        return EwaEligibilityResult(False, accrued, ceiling, 0.0, "Available EWA limit exhausted by prior advances")
    return EwaEligibilityResult(True, accrued, ceiling, available, "Eligible for Earned Wage Access")
