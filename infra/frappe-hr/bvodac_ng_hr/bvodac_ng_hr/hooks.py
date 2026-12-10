app_name = "bvodac_ng_hr"
app_title = "BVODAC Nigeria HR & Payroll"
app_publisher = "BVODAC Ltd"
app_description = "Nigerian statutory payroll (NTA 2025 PAYE, PenCom, NHF, NHIA, NSITF, ITF), EWA, biometric/GPS attendance, 360 appraisals, and Xjobs onboarding bridge"
app_email = "engineering@bvodac.com"
app_license = "GPL-3.0"

app_include_css = ["/assets/bvodac_ng_hr/css/bvodac_theme.css"]

fixtures = [
    {"dt": "Custom Field", "filters": [["module", "=", "BVODAC NG HR"]]},
]

doc_events = {
    "Salary Slip": {
        "validate": "bvodac_ng_hr.payroll.nigeria_tax.apply_nigeria_salary_slip_hook",
    },
}
