import json
import sys
import unittest
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[1]
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from bvodac_ng_hr.api.xjobs_bridge import onboard_hired_candidate
from bvodac_ng_hr.attendance.biometric import ingest_biometric_punch, is_within_geofence
from bvodac_ng_hr.ewa.calculator import calculate_ewa_limit
from bvodac_ng_hr.payroll.exporters import (
    export_flutterwave_bulk_payout,
    export_nibss_nip_schedule,
    export_paystack_bulk_transfers,
    export_pencom_pfa_schedule,
    export_remita_payroll_schedule,
    export_state_irs_paye_schedule,
    summarize_statutory_remittances,
)
from bvodac_ng_hr.payroll.nigeria_tax import (
    NigeriaPayrollInput,
    calculate_nigeria_monthly_payroll,
)


class NigeriaHrAndPayrollTests(unittest.TestCase):
    def test_minimum_wage_exemption_under_nta_2025(self) -> None:
        res = calculate_nigeria_monthly_payroll(
            NigeriaPayrollInput(
                basic_monthly=40000,
                housing_monthly=20000,
                transport_monthly=10000,
                nhf_applicable=False,
            )
        )
        self.assertTrue(res.minimum_wage_exempt)
        self.assertEqual(res.gross_monthly, 70000.0)
        self.assertEqual(res.monthly_paye, 0.0)
        self.assertEqual(res.pension_employee_monthly, 5600.0)
        self.assertEqual(res.pension_employer_monthly, 7000.0)
        self.assertEqual(res.nsitf_employer_monthly, 700.0)
        self.assertEqual(res.itf_employer_monthly, 700.0)

    def test_mid_income_nta_2025_with_rent_relief_pencom_nhf(self) -> None:
        res = calculate_nigeria_monthly_payroll(
            NigeriaPayrollInput(
                basic_monthly=250000,
                housing_monthly=150000,
                transport_monthly=100000,
                annual_rent_paid=3000000,  # 20% = 600k, capped at 500k
                nhf_applicable=True,
                nhia_employee_monthly=5000,
                nhia_employer_monthly=10000,
            )
        )
        self.assertFalse(res.minimum_wage_exempt)
        self.assertEqual(res.annual_gross, 6000000.0)
        self.assertEqual(res.annual_rent_relief, 500000.0)
        self.assertEqual(res.pension_employee_monthly, 40000.0)
        self.assertEqual(res.pension_employer_monthly, 50000.0)
        self.assertEqual(res.nhf_monthly, 6250.0)
        # Annual pre-tax = (40000 + 6250 + 5000)*12 = 615,000 + 500,000 rent = 1,115,000
        self.assertEqual(res.annual_tax_free_reliefs, 1115000.0)
        self.assertEqual(res.annual_chargeable_income, 4885000.0)
        # PAYE: 0 on first 800k + 15% of 2.2M (330k) + 18% of 1.885M (339.3k) = 669,300
        self.assertEqual(res.annual_paye, 669300.0)
        self.assertEqual(res.monthly_paye, 55775.0)
        self.assertEqual(res.group_life_min_cover_annual, 18000000.0)

    def test_high_earner_top_25_percent_band_and_voluntary_nhf_off(self) -> None:
        res = calculate_nigeria_monthly_payroll(
            NigeriaPayrollInput(
                basic_monthly=3000000,
                housing_monthly=1500000,
                transport_monthly=1000000,
                annual_rent_paid=12000000,
                nhf_applicable=False,
                ewa_or_loan_deduction_monthly=150000,
            )
        )
        self.assertEqual(res.nhf_monthly, 0.0)
        self.assertGreater(res.annual_chargeable_income, 50000000.0)
        self.assertEqual(res.tax_band_breakdown[-1]["rate"], 0.25)
        self.assertGreater(res.net_pay_monthly, 0.0)

    def test_bank_and_statutory_exporters(self) -> None:
        slip = calculate_nigeria_monthly_payroll(
            NigeriaPayrollInput(basic_monthly=200000, housing_monthly=100000, transport_monthly=50000)
        ).to_dict()
        slip.update(
            {
                "employee_id": "EMP-001",
                "employee_name": "Adaeze Nwachukwu",
                "bank_account_no": "0123456789",
                "bank_code": "058",
                "tin": "TIN-99001122",
                "pfa_name": "Stanbic IBTC Pension",
                "rsa_pin": "PEN100200300400",
            }
        )

        nibss = export_nibss_nip_schedule([slip])
        self.assertIn("Adaeze Nwachukwu", nibss)
        self.assertIn("058", nibss)

        paystack = export_paystack_bulk_transfers([slip])
        self.assertEqual(paystack[0]["amount"], int(round(slip["net_pay_monthly"] * 100)))

        flw = export_flutterwave_bulk_payout([slip])
        self.assertEqual(flw["bulk_data"][0]["bank_code"], "058")

        remita = export_remita_payroll_schedule([slip], "2026-12")
        self.assertIn("2026-12", remita)

        paye_csv = export_state_irs_paye_schedule([slip], "LIRS")
        self.assertIn("LIRS", paye_csv)

        pencom_csv = export_pencom_pfa_schedule([slip])
        self.assertIn("Stanbic IBTC Pension", pencom_csv)

        totals = summarize_statutory_remittances([slip])
        self.assertEqual(totals["total_gross"], 350000.0)

    def test_ewa_geofence_biometric_and_xjobs_bridge(self) -> None:
        ewa = calculate_ewa_limit(
            estimated_monthly_net=300000.0,
            days_worked_in_cycle=15,
            total_days_in_cycle=30,
            already_withdrawn_or_loan_due=20000.0,
        )
        self.assertTrue(ewa.eligible)
        self.assertEqual(ewa.accrued_net_to_date, 150000.0)
        self.assertEqual(ewa.max_withdrawable, 75000.0)
        self.assertEqual(ewa.remaining_available, 55000.0)

        # Victoria Island Lagos ~50m check vs Abuja check
        inside = is_within_geofence(6.4281, 3.4219, 6.4284, 3.4221, radius_meters=200.0)
        outside = is_within_geofence(9.0765, 7.3986, 6.4284, 3.4221, radius_meters=200.0)
        self.assertTrue(inside["within_geofence"])
        self.assertFalse(outside["within_geofence"])

        punch = ingest_biometric_punch("EMP-001", "2026-12-03T08:55:00", "IN")
        self.assertEqual(punch["status"], "dry_run")

        onb = onboard_hired_candidate(
            xjobs_application_id="11111111-2222-3333-4444-555555555555",
            candidate_name="Musa Abdullahi",
            candidate_email="musa@example.ng",
            company_name="Ikeja Cloud & Logistics Ltd",
            designation="Supply Chain Lead",
        )
        self.assertEqual(onb["onboarding_id"], "ONB-11111111")

    def test_fixtures_are_valid_json(self) -> None:
        fixtures_dir = APP_ROOT / "bvodac_ng_hr" / "fixtures"
        for fname in (
            "custom_field.json",
            "nigeria_holidays_2026.json",
            "leave_policies_ng.json",
            "appraisal_template_360.json",
        ):
            data = json.loads((fixtures_dir / fname).read_text(encoding="utf-8"))
            self.assertTrue(bool(data))


if __name__ == "__main__":
    unittest.main()
