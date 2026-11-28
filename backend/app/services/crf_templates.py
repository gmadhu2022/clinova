"""Standard CRF template library for the Database Builder.

Ready-made panels in the same "draft" format the AI drafter produces, so a data manager can pick
templates, adjust them in the review grid and create them in one step. Every assessment panel
follows the convention agreed with the study team:

* an indicator question first ("Were vital signs performed?"); answering No files a protocol
  deviation and raises a query, and shows "If no, specify the reason" (mandatory),
* identification headers (screening number, initials, visit) are shown by the EDC on every form,
* Age is never typed: Informed Consent date − Date of birth,
* BMI is derived from weight and height, Date of visit is auto-populated from the visit.
"""
from __future__ import annotations

from copy import deepcopy

NORMAL = ["Normal", "Abnormal, not clinically significant", "Abnormal, clinically significant", "Not done"]


def f(label: str, col: str, itype: str = "TEXT", **kw) -> dict:
    base = {"label": label, "column_name": col, "item_type": itype, "mandatory": False, "options": [], "unit": None,
            "size": None, "decimals": None, "derived_formula": None, "autofill": None, "deviation_if": None,
            "visible_if": None, "help_text": None, "min_value": None, "max_value": None}
    base.update(kw)
    return base


def assessment(prefix: str, question: str, fields: list[dict], date_label: str | None = "Date of assessment") -> list[dict]:
    """Indicator + reason, then the assessment fields shown only when it was performed."""
    ind = f"{prefix}PERF"
    head = [f(question, ind, "YESNO", mandatory=True, deviation_if="N",
              help_text="Answering No files a protocol deviation"),
            f("If no, specify the reason", f"{prefix}REAS", "TEXT", size=200, mandatory=True,
              visible_if={"field": ind, "equals": "N"})]
    if date_label:
        fields = [f(date_label, f"{prefix}DAT", "DATE", mandatory=True, autofill="VISIT_DATE")] + fields
    for x in fields:
        x["visible_if"] = x["visible_if"] or {"field": ind, "equals": "Y"}
    return head + fields


TEMPLATES: list[dict] = [
    {"key": "DOV", "name": "Date of Visit", "short_name": "DOV", "category": "Visit",
     "description": "Date and 24-hour time of the visit, with visit-not-done and its reason.",
     "fields": [
         f("Date of visit", "DOVDAT", "DATE", mandatory=True, autofill="VISIT_DATE", help_text="DD-MMM-YYYY calendar"),
         f("Time of visit (24 hrs)", "DOVTIM", "TIME", mandatory=True),
         f("Visit not done", "DOVND", "YESNO"),
         f("If not done, please specify the reason", "DOVREAS", "TEXT", size=200, mandatory=True,
           visible_if={"field": "DOVND", "equals": "Y"}),
     ]},
    {"key": "ICF", "name": "Informed Consent", "short_name": "ICF", "category": "Screening",
     "description": "Consent obtained, date (defaults to today), time, ICF version and copy given. "
                    "The ICF date is the reference date for Age.",
     "fields": [
         f("Did the subject provide written informed consent?", "ICYN", "YESNO", mandatory=True, deviation_if="N",
           help_text="No consent: the subject must not continue — a deviation is filed"),
         f("Date of informed consent", "ICDAT", "DATE", mandatory=True, autofill="TODAY"),
         f("Time informed consent signed (24 hrs)", "ICTIM", "TIME", mandatory=True),
         f("ICF version", "ICVER", "TEXT", size=10, mandatory=True),
         f("Did the subject receive a signed copy of the ICF?", "ICCOPY", "YESNO", mandatory=True),
     ]},
    {"key": "IE", "name": "Inclusion / Exclusion Criteria", "short_name": "IE", "category": "Screening",
     "description": "Eligibility as defined in the protocol (e.g. age 18–50, temperature ≥ 105 °F).",
     "fields": [
         f("Does the subject meet all inclusion criteria?", "IEINC", "YESNO", mandatory=True, deviation_if="N"),
         f("Does the subject meet any exclusion criterion?", "IEEXC", "YESNO", mandatory=True, deviation_if="Y"),
         f("If criteria not met, specify the criterion number(s)", "IENUM", "TEXT", size=60),
     ]},
    {"key": "DMG", "name": "Demographics", "short_name": "DMG", "category": "Screening",
     "description": "Gender LOV, calendar date of birth and Age auto-calculated from the Informed Consent date.",
     "fields": [
         f("Gender", "DMGSL", "RADIO", mandatory=True, options=["Male", "Female", "Transgender"], size=10),
         f("Date of birth", "DMGDOB", "DATE", mandatory=True),
         f("Age (years)", "DMGAGE", "NUMBER", size=3, unit="years", derived_formula="AGE:DMGDOB,ICDAT",
           help_text="Auto-calculated: Informed Consent date − Date of birth"),
         f("Height", "DMGH", "NUMBER", size=3, unit="cm", mandatory=True, min_value=120, max_value=210),
         f("Ethnicity", "DMGETH", "SELECT", mandatory=True,
           options=["Hispanic or Latino", "Not Hispanic or Latino", "Not reported"]),
         f("Race", "DMGRC", "SELECT", mandatory=True,
           options=["Asian", "Black or African American", "White", "American Indian or Alaska Native",
                    "Native Hawaiian or Other Pacific Islander", "Other"]),
         f("If other, please specify", "DMGRCOT", "TEXT", size=100, mandatory=True,
           visible_if={"field": "DMGRC", "equals": "Other"}),
         f("Reproductive status", "DMGREP", "SELECT", mandatory=True,
           options=["Yes - of child-bearing potential", "No - not of child-bearing potential"],
           visible_if={"field": "DMGSL", "equals": "Female"}),
         f("If Yes, specify the method of contraception", "DMGCON", "SELECT", mandatory=True,
           options=["Hormonal birth control", "Double barrier method", "Intra-uterine device", "Abstinence", "Other"],
           visible_if={"field": "DMGREP", "equals": "Yes - of child-bearing potential"}),
         f("Other: If Other, please specify", "DMGCONOT", "TEXT", size=100, mandatory=True,
           visible_if={"field": "DMGCON", "equals": "Other"}),
         f("If No, select the reason", "DMGNCBP", "SELECT", mandatory=True,
           options=["Post-menopausal", "Surgically sterile"],
           visible_if={"field": "DMGREP", "equals": "No - not of child-bearing potential"}),
         f("Postmenopausal date", "DMGPMDT", "DATE", mandatory=True,
           visible_if={"field": "DMGNCBP", "equals": "Post-menopausal"}),
         f("Surgical sterilization date", "DMGSSDT", "DATE", mandatory=True,
           visible_if={"field": "DMGNCBP", "equals": "Surgically sterile"}),
     ]},
    {"key": "MH", "name": "Medical / Surgical History", "short_name": "MH", "category": "Screening",
     "description": "Relevant medical and surgical history with partial start dates.",
     "fields": [
         f("Any relevant medical or surgical history?", "MHYN", "YESNO", mandatory=True),
         f("Condition / procedure", "MHTERM", "TEXT", size=200, mandatory=True, visible_if={"field": "MHYN", "equals": "Y"}),
         f("Start date", "MHSTDAT", "PARTIAL_DATE", visible_if={"field": "MHYN", "equals": "Y"},
           help_text="Use UN for an unknown day or month"),
         f("Ongoing?", "MHONGO", "YESNO", visible_if={"field": "MHYN", "equals": "Y"}),
     ]},
    {"key": "VS", "name": "Vital Signs", "short_name": "VS", "category": "Assessment",
     "description": "BP, pulse, temperature, respiration, weight, height and derived BMI.",
     "fields": assessment("VS", "Were vital signs performed?", [
         f("Systolic blood pressure", "VSSYS", "NUMBER", size=3, unit="mmHg", mandatory=True, min_value=90, max_value=160),
         f("Diastolic blood pressure", "VSDIA", "NUMBER", size=3, unit="mmHg", mandatory=True, min_value=50, max_value=100),
         f("Pulse rate", "VSPULSE", "NUMBER", size=3, unit="bpm", mandatory=True, min_value=50, max_value=110),
         f("Body temperature", "VSTEMP", "NUMBER", size=3, decimals=1, unit="°C", min_value=35.5, max_value=38.0),
         f("Respiratory rate", "VSRESP", "NUMBER", size=2, unit="/min", min_value=10, max_value=24),
         f("Weight", "VSWT", "NUMBER", size=3, decimals=1, unit="kg", mandatory=True, min_value=35, max_value=150),
         f("Height", "VSHT", "NUMBER", size=3, unit="cm", mandatory=True, min_value=120, max_value=210),
         f("BMI", "VSBMI", "NUMBER", size=2, decimals=1, unit="kg/m²", derived_formula="BMI:VSWT,VSHT",
           help_text="Auto-calculated: weight (kg) / height (m)²"),
     ])},
    {"key": "PE", "name": "Physical Examination", "short_name": "PE", "category": "Assessment",
     "description": "Body-system examination with clinical-significance grading.",
     "fields": assessment("PE", "Has the physical examination been performed?", [
         f("General appearance", "PEGEN", "SELECT", mandatory=True, options=NORMAL),
         f("Cardiovascular system", "PECV", "SELECT", mandatory=True, options=NORMAL),
         f("Respiratory system", "PERESP", "SELECT", mandatory=True, options=NORMAL),
         f("Abdomen", "PEABD", "SELECT", mandatory=True, options=NORMAL),
         f("Nervous system", "PENEUR", "SELECT", mandatory=True, options=NORMAL),
         f("Skin", "PESKIN", "SELECT", options=NORMAL),
         f("Comments on abnormal findings", "PECOMM", "TEXTAREA", size=1000),
     ])},
    {"key": "XRAY", "name": "Chest X-ray", "short_name": "XRAY", "category": "Assessment",
     "description": "X-ray performed indicator, result and findings.",
     "fields": assessment("XR", "Has the chest X-ray been performed?", [
         f("Result", "XRRES", "RADIO", mandatory=True, options=["Normal", "Abnormal NCS", "Abnormal CS"]),
         f("Findings", "XRFIND", "TEXTAREA", size=1000),
     ], date_label="Date of X-ray")},
    {"key": "ECG", "name": "12-lead ECG", "short_name": "ECG", "category": "Assessment",
     "description": "ECG intervals and overall interpretation.",
     "fields": assessment("EG", "Was the 12-lead ECG performed?", [
         f("Time of ECG (24 hrs)", "EGTIM", "TIME", mandatory=True),
         f("Heart rate", "EGHR", "NUMBER", size=3, unit="bpm", mandatory=True, min_value=50, max_value=100),
         f("PR interval", "EGPR", "NUMBER", size=3, unit="ms", min_value=120, max_value=200),
         f("QRS duration", "EGQRS", "NUMBER", size=3, unit="ms", min_value=60, max_value=110),
         f("QTcF", "EGQTCF", "NUMBER", size=3, unit="ms", mandatory=True, min_value=350, max_value=450),
         f("Interpretation", "EGINT", "RADIO", mandatory=True, options=["Normal", "Abnormal NCS", "Abnormal CS"]),
     ], date_label="Date of ECG")},
    {"key": "HEM", "name": "Haematology", "short_name": "HEM", "category": "Laboratory",
     "description": "Haemoglobin, RBC, WBC, platelets and haematocrit (site lab ranges apply).",
     "fields": assessment("HE", "Was the haematology sample collected?", [
         f("Haemoglobin", "HEHGB", "NUMBER", size=2, decimals=1, unit="g/dL", mandatory=True, min_value=12, max_value=17.5),
         f("RBC count", "HERBC", "NUMBER", size=2, decimals=2, unit="10⁶/µL", mandatory=True, min_value=4.2, max_value=5.9),
         f("WBC count", "HEWBC", "NUMBER", size=2, decimals=1, unit="10³/µL", mandatory=True, min_value=4, max_value=11),
         f("Platelet count", "HEPLT", "NUMBER", size=3, unit="10³/µL", mandatory=True, min_value=150, max_value=450),
         f("Haematocrit", "HEHCT", "NUMBER", size=2, decimals=1, unit="%", min_value=36, max_value=52),
     ], date_label="Sample collection date")},
    {"key": "BIO", "name": "Biochemistry", "short_name": "BIO", "category": "Laboratory",
     "description": "Liver and kidney function and glucose.",
     "fields": assessment("BI", "Was the biochemistry sample collected?", [
         f("ALT (SGPT)", "BIALT", "NUMBER", size=3, unit="U/L", mandatory=True, min_value=0, max_value=45),
         f("AST (SGOT)", "BIAST", "NUMBER", size=3, unit="U/L", mandatory=True, min_value=0, max_value=40),
         f("Total bilirubin", "BIBILI", "NUMBER", size=2, decimals=1, unit="mg/dL", min_value=0.1, max_value=1.2),
         f("Serum creatinine", "BICREAT", "NUMBER", size=1, decimals=2, unit="mg/dL", mandatory=True, min_value=0.5, max_value=1.3),
         f("Fasting glucose", "BIGLU", "NUMBER", size=3, unit="mg/dL", min_value=70, max_value=110),
     ], date_label="Sample collection date")},
    {"key": "UA", "name": "Urinalysis", "short_name": "UA", "category": "Laboratory",
     "description": "Dipstick urinalysis.",
     "fields": assessment("UA", "Was the urine sample collected?", [
         f("pH", "UAPH", "NUMBER", size=1, decimals=1, min_value=4.5, max_value=8),
         f("Specific gravity", "UASG", "NUMBER", size=1, decimals=3, min_value=1.005, max_value=1.030),
         f("Protein", "UAPROT", "SELECT", options=["Negative", "Trace", "1+", "2+", "3+"]),
         f("Glucose", "UAGLU", "SELECT", options=["Negative", "Trace", "1+", "2+", "3+"]),
     ], date_label="Sample collection date")},
    {"key": "AE", "name": "Adverse Events", "short_name": "AE", "category": "Log", "is_repeating": True,
     "description": "Repeating log: term, onset, severity, causality, seriousness and outcome.",
     "fields": [
         f("Did the subject experience any adverse event?", "AEYN", "YESNO", mandatory=True),
         f("Adverse event term", "AETERM", "TEXT", size=200, mandatory=True, visible_if={"field": "AEYN", "equals": "Y"}),
         f("Onset date", "AESTDAT", "DATE", mandatory=True, visible_if={"field": "AEYN", "equals": "Y"}),
         f("Severity", "AESEV", "RADIO", mandatory=True, options=["Mild", "Moderate", "Severe"],
           visible_if={"field": "AEYN", "equals": "Y"}),
         f("Relationship to study drug", "AEREL", "SELECT", mandatory=True,
           options=["Not related", "Unlikely", "Possible", "Probable", "Definite"], visible_if={"field": "AEYN", "equals": "Y"}),
         f("Serious adverse event?", "AESER", "YESNO", mandatory=True, visible_if={"field": "AEYN", "equals": "Y"}),
         f("Outcome", "AEOUT", "SELECT", options=["Recovered", "Recovering", "Not recovered", "Recovered with sequelae", "Fatal"],
           visible_if={"field": "AEYN", "equals": "Y"}),
     ]},
    {"key": "CM", "name": "Prior & Concomitant Medications", "short_name": "CM", "category": "Log", "is_repeating": True,
     "description": "Repeating log of medications.",
     "fields": [
         f("Any prior or concomitant medication?", "CMYN", "YESNO", mandatory=True),
         f("Medication name", "CMTRT", "TEXT", size=200, mandatory=True, visible_if={"field": "CMYN", "equals": "Y"}),
         f("Indication", "CMINDC", "TEXT", size=200, visible_if={"field": "CMYN", "equals": "Y"}),
         f("Dose and unit", "CMDOSE", "TEXT", size=50, visible_if={"field": "CMYN", "equals": "Y"}),
         f("Start date", "CMSTDAT", "PARTIAL_DATE", visible_if={"field": "CMYN", "equals": "Y"}),
         f("Ongoing?", "CMONGO", "YESNO", visible_if={"field": "CMYN", "equals": "Y"}),
     ]},
]

SCHEDULE = [
    {"code": "SCR", "name": "Screening Visit", "day_offset": -14, "window_before": 0, "window_after": 0,
     "is_randomization_visit": False,
     "forms": ["DOV", "ICF", "IE", "DMG", "MH", "VS", "PE", "HEM", "BIO", "UA", "ECG", "XRAY", "CM"]},
    {"code": "BL", "name": "Baseline / Randomization", "day_offset": 1, "window_before": 0, "window_after": 0,
     "is_randomization_visit": True, "forms": ["DOV", "VS", "PE", "AE", "CM"]},
    {"code": "V3", "name": "Visit 3 (Day 14)", "day_offset": 14, "window_before": 2, "window_after": 2,
     "is_randomization_visit": False, "forms": ["DOV", "VS", "AE", "CM"]},
    {"code": "EOS", "name": "End of Study (Day 28)", "day_offset": 28, "window_before": 3, "window_after": 3,
     "is_randomization_visit": False, "forms": ["DOV", "VS", "PE", "HEM", "BIO", "UA", "ECG", "AE", "CM"]},
]


def catalogue() -> dict:
    return {"templates": [{**deepcopy(t), "is_repeating": t.get("is_repeating", False)} for t in TEMPLATES],
            "schedule": deepcopy(SCHEDULE)}
