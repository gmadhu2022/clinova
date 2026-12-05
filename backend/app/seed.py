"""Build a complete demo study through the public API.

    python -m app.seed            # create tables + demo data (skips if the demo study exists)
    python -m app.seed --reset    # drop everything first (local demos only)

Every step goes through the REST API as the appropriate role, so the seed also
exercises the workflow rules, edit checks and audit trail end to end.
"""
from __future__ import annotations

import os
import sys
from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select

from .database import Base, SessionLocal, engine
from .main import app
from .models import CodeList, FieldDef, FormDef, ItemData, Study, User
from .security import hash_password

PW = "Clinova@2026"
STUDY_CODE = "HCR/III/POLPARAPI/03/2023"

USERS = [
    ("dm@clinova.com", "Murali Dharan", "DATA_MANAGER", None),
    ("crc@clinova.com", "Ram Chandra", "CRC", "01"),
    ("crc2@clinova.com", "Anjali Rao", "CRC", "02"),
    ("pi@clinova.com", "Dr. Kavya Reddy", "INVESTIGATOR", "01"),
    ("cra@clinova.com", "Suresh Kumar", "CRA", None),
    ("sponsor@clinova.com", "Priya Menon", "SPONSOR", None),
    ("mm@clinova.com", "Dr. Arjun Shah", "MEDICAL_MONITOR", None),
    ("pharmacist@clinova.com", "Neha Gupta", "UNBLINDED_PHARMACIST", None),
    ("auditor@clinova.com", "QA Auditor", "AUDITOR", None),
]


class Api:
    def __init__(self, client: TestClient):
        self.c = client
        self.tokens: dict[str, str] = {}

    def _login(self, email: str) -> None:
        r = self.c.post("/api/v1/auth/login", json={"email": email, "password": PW})
        r.raise_for_status()
        self.tokens[email] = r.json()["access_token"]

    def as_(self, email: str) -> "Api":
        if email not in self.tokens:
            self._login(email)
        self.who = email
        return self

    def _call(self, method: str, path: str, body=None):
        # Sessions last 30 minutes; a seed against a remote database can take longer, so sign in again on 401.
        for attempt in (1, 2):
            kw = {"headers": {"Authorization": f"Bearer {self.tokens[self.who]}"}}
            if method != "get":
                kw["json"] = body
            r = getattr(self.c, method)("/api/v1" + path, **kw)
            if r.status_code == 401 and attempt == 1:
                self._login(self.who)
                continue
            return r

    def get(self, path):
        r = self._call("get", path)
        assert r.status_code < 300, (path, r.status_code, r.text)
        return r.json()

    def post(self, path, body=None, ok=True):
        r = self._call("post", path, body)
        if ok:
            assert r.status_code < 300, (self.who, path, r.status_code, r.text)
        return r.json()

    def put(self, path, body, ok=True):
        r = self._call("put", path, body)
        if ok:
            assert r.status_code < 300, (self.who, path, r.status_code, r.text)
        return r.json()

    def patch(self, path, body):
        r = self._call("patch", path, body)
        assert r.status_code < 300, (self.who, path, r.status_code, r.text)
        return r.json()


def lov(api, sid, name, items, desc=""):
    return api.post(f"/studies/{sid}/design/code-lists", {"name": name, "description": desc,
                                                          "items": [{"code": c, "label": l} for c, l in items]})["id"]


def build(api: Api) -> None:
    api.as_("admin@clinova.com")
    s = api.post("/studies", {
        "code": STUDY_CODE, "number": "2304", "phase": "III", "blinding": "DOUBLE", "target_enrollment": 60,
        "title": "A Phase III, randomized, double-blind, active-controlled study of Polmacoxib 2 mg + Paracetamol "
                 "325 mg versus Etoricoxib 60 mg + Paracetamol 325 mg in osteoarthritis pain",
        "protocol_number": "POLPARAPI-03", "sponsor": "Helix Therapeutics Pvt. Ltd.", "therapeutic_area": "Rheumatology",
        "indication": "Osteoarthritis of the knee", "design": "Randomized, parallel, active-controlled",
        "description": "Efficacy and safety of a fixed-dose combination over 28 days of treatment.",
    })
    sid = s["id"]
    P = f"/studies/{sid}"

    sites = {}
    for num, name, pi, city, target in [
        ("01", "Sunrise Multispeciality Hospital", "Dr. Kavya Reddy", "Hyderabad", 25),
        ("02", "Lakeview Medical Research Centre", "Dr. Vikram Iyer", "Bengaluru", 20),
        ("03", "Deccan Clinical Institute", "Dr. Farah Khan", "Pune", 15),
    ]:
        sites[num] = api.post(f"{P}/sites", {"site_number": num, "name": name, "principal_investigator": pi,
                                             "city": city, "target_enrollment": target})["id"]

    for email, name, role, site in USERS:
        api.post(f"{P}/team", {"email": email, "full_name": name, "role": role, "site_id": sites.get(site),
                               "siv_date": "2026-10-01" if site else None,
                               "access_basis": f"User Access Form · SIV 01-Oct-2026 · DDL v1" if site else "User Access Form · study start-up"})
    with SessionLocal() as db:  # demo users get a known password
        for u in db.execute(select(User)).scalars():
            u.password_hash, u.must_change_password = hash_password(PW), False
        db.commit()

    # ---------------------------------------------------------------- IWRS
    t = api.post(f"{P}/arms", {"code": "T", "name": "Test", "allocation_ratio": 1,
                               "description": "Polmacoxib 2 mg + Paracetamol 325 mg capsule"})
    r = api.post(f"{P}/arms", {"code": "R", "name": "Reference", "allocation_ratio": 1,
                               "description": "Etoricoxib 60 mg + Paracetamol 325 mg capsule"})
    kt = api.post(f"{P}/kit-types", {"arm_id": t["id"], "name": "Test", "description": "T of Polmacoxib 2mg + Paracetamol 325mg Capsule"})
    kr = api.post(f"{P}/kit-types", {"arm_id": r["id"], "name": "Reference", "description": "R of Etoricoxib 60mg + Paracetamol 325mg Capsule"})
    api.post(f"{P}/kits/generate", {"rows": [
        {"kit_type_id": kt["id"], "quantity": 40, "prefix": "2304", "batch": "B2304-T1"},
        {"kit_type_id": kr["id"], "quantity": 40, "prefix": "2304", "batch": "B2304-R1"},
    ]})
    api.post(f"{P}/randomization/generate", {"block_size": 4, "total": 80})
    for kid, batch in ((kt["id"], "B2304-T1"), (kr["id"], "B2304-R1")):
        api.post(f"{P}/inward", {"kit_type_id": kid, "batch_number": batch, "quantity": 40, "manufacturer": "Helix Therapeutics, Baddi plant",
                                 "manufactured_on": "2026-06-01", "expiry_on": "2028-05-31", "received_on": "2026-09-15",
                                 "remarks": "Received at 2-8 °C, CoA verified"})

    # ---------------------------------------------------------------- value lists
    D = f"{P}/design"
    L = {
        "SEX": lov(api, sid, "SEX", [("M", "Male"), ("F", "Female"), ("T", "Transgender")], "Sex"),
        "ETHNIC": lov(api, sid, "ETHNIC", [("HL", "Hispanic or Latino"), ("NHL", "Not Hispanic or Latino"), ("NR", "Not reported"), ("UNK", "Unknown")]),
        "RACE": lov(api, sid, "RACE", [("IND", "Indian"), ("AIAN", "American Indian or Alaska Native"), ("ASN", "Asian"),
                                       ("BLK", "Black or African American"), ("NHPI", "Native Hawaiian or other Pacific Islander"),
                                       ("WHT", "White"), ("OTH", "Other")]),
        "REPRO": lov(api, sid, "REPRO", [("Y", "Yes - of child-bearing potential"), ("N", "No - not of child-bearing potential")]),
        "NCBP": lov(api, sid, "NCBP", [("PM", "Post-menopausal"), ("SS", "Surgically sterile")]),
        "CONTRA": lov(api, sid, "CONTRA", [("HBC", "Hormonal birth control"), ("DBM", "Double barrier method"), ("IUD", "Intra-uterine device"), ("ABS", "Abstinence"), ("OTH", "Other")]),
        "NRM": lov(api, sid, "NRM", [("N", "Normal"), ("ANCS", "Abnormal, not clinically significant"), ("ACS", "Abnormal, clinically significant"), ("ND", "Not done")]),
        "SEV": lov(api, sid, "SEV", [("MILD", "Mild"), ("MOD", "Moderate"), ("SEV", "Severe")]),
        "REL": lov(api, sid, "REL", [("NR", "Not related"), ("UNL", "Unlikely"), ("POS", "Possible"), ("PROB", "Probable"), ("DEF", "Definite")]),
        "ROUTE": lov(api, sid, "ROUTE", [("PO", "Oral"), ("IV", "Intravenous"), ("TOP", "Topical"), ("SC", "Subcutaneous")]),
        "PGI": lov(api, sid, "PGI", [("1", "Very much improved"), ("2", "Much improved"), ("3", "Minimally improved"), ("4", "No change"), ("5", "Minimally worse"), ("6", "Much worse"), ("7", "Very much worse")]),
        "EOS": lov(api, sid, "EOS", [("COMP", "Completed"), ("AE", "Adverse event"), ("WC", "Withdrawal of consent"), ("LTF", "Lost to follow-up"), ("PD", "Protocol deviation"), ("OTH", "Other")]),
    }

    def form(name, short, fields, ftype="SIMPLE", seq=10, desc=None):
        f = api.post(f"{D}/forms", {"name": name, "short_name": short, "form_type": ftype, "sequence": seq, "description": desc})
        ids = {}
        for i, fd in enumerate(fields):
            fd = {"sequence": (i + 1) * 10, **fd}
            if "lov" in fd:
                fd["code_list_id"] = L[fd.pop("lov")]
            ids[fd["column_name"]] = api.post(f"{D}/forms/{f['id']}/fields", fd)["id"]
        api.post(f"{D}/forms/{f['id']}/approve")
        return f["id"], ids

    F = {}
    F["DOV"] = form("Date of Visit", "DOV", [
        {"column_name": "DOVDAT", "label": "Date of visit", "item_type": "DATE", "autofill": "VISIT_DATE"},
        {"column_name": "DOVTIM", "label": "Time of visit (24 hrs)", "item_type": "TIME"},
        {"column_name": "DOVND", "label": "Visit not done", "item_type": "YESNO"},
        {"column_name": "DOVREAS", "label": "If not done, specify the reason", "item_type": "TEXT", "size": 200,
         "visible_if": {"field": "DOVND", "equals": "Y"}},
    ], seq=5)
    F["ICF"] = form("Informed Consent", "ICF", [
        {"column_name": "ICYN", "label": "Did the subject provide written informed consent?", "item_type": "YESNO", "mandatory": True,
         "deviation_if": "N"},
        {"column_name": "ICDAT", "label": "Date of informed consent signed by patient", "item_type": "DATE", "mandatory": True,
         "autofill": "TODAY", "help_text": "Reference date for the subject's age"},
        {"column_name": "ICTIM", "label": "Time ICF signed", "item_type": "TIME", "mandatory": True},
        {"column_name": "ICVER", "label": "ICF version", "item_type": "TEXT", "size": 10, "mandatory": True},
        {"column_name": "ICCOPY", "label": "Did the subject receive a signed copy of the informed consent document?", "item_type": "YESNO", "mandatory": True},
    ], seq=10)
    F["IE"] = form("Inclusion / Exclusion Criteria", "IE", [
        {"column_name": "IEINC", "label": "Does the subject meet all inclusion criteria?", "item_type": "YESNO", "mandatory": True,
         "deviation_if": "N"},
        {"column_name": "IEEXC", "label": "Does the subject meet any exclusion criterion?", "item_type": "YESNO", "mandatory": True,
         "deviation_if": "Y"},
        {"column_name": "IENUM", "label": "If criteria not met, specify criterion number(s)", "item_type": "TEXT", "size": 60},
    ], seq=20)
    F["DMG"] = form("Demographics", "DMG", [
        {"column_name": "DMGSL", "label": "Gender", "item_type": "SELECT", "lov": "SEX", "mandatory": True},
        {"column_name": "DMGDOB", "label": "Date of birth", "item_type": "DATE", "mandatory": True},
        {"column_name": "DMGNM", "label": "Age (years)", "item_type": "NUMBER", "size": 3, "derived_formula": "AGE_TODAY:DMGDOB",
         "unit": "years", "help_text": "Auto-calculated from Date of birth and today's date", "min_value": 40, "max_value": 75},
        {"column_name": "DMGH", "label": "Height (cm)", "item_type": "NUMBER", "size": 3, "unit": "cm", "mandatory": True, "min_value": 120, "max_value": 210},
        {"column_name": "DMGETH", "label": "Ethnicity", "item_type": "SELECT", "lov": "ETHNIC", "mandatory": True},
        {"column_name": "DMGRC", "label": "Race", "item_type": "SELECT", "lov": "RACE", "mandatory": True},
        {"column_name": "DMGOSPR", "label": "If other, please specify", "item_type": "TEXT", "size": 100, "visible_if": {"field": "DMGRC", "equals": "OTH"}},
        {"column_name": "DMGREP", "label": "Reproductive status", "item_type": "SELECT", "lov": "REPRO", "visible_if": {"field": "DMGSL", "equals": "F"}, "mandatory": True},
        {"column_name": "DMGCON", "label": "If Yes, specify the method of contraception", "item_type": "SELECT", "lov": "CONTRA", "visible_if": {"field": "DMGREP", "equals": "Y"}, "mandatory": True},
        {"column_name": "DMGCONOT", "label": "Other: If Other, please specify", "item_type": "TEXT", "size": 100, "visible_if": {"field": "DMGCON", "equals": "OTH"}, "mandatory": True},
        {"column_name": "DMGNCBP", "label": "If No, select the reason", "item_type": "SELECT", "lov": "NCBP", "visible_if": {"field": "DMGREP", "equals": "N"}, "mandatory": True},
        {"column_name": "DMGPMDT", "label": "Postmenopausal date", "item_type": "DATE", "visible_if": {"field": "DMGNCBP", "equals": "PM"}, "mandatory": True},
        {"column_name": "DMGSSDT", "label": "Surgical sterilization date", "item_type": "DATE", "visible_if": {"field": "DMGNCBP", "equals": "SS"}, "mandatory": True},
    ], seq=30)
    F["MH"] = form("Medical / Surgical History", "MH", [
        {"column_name": "MHYN", "label": "Any relevant medical or surgical history?", "item_type": "YESNO", "mandatory": True},
        {"column_name": "MHTERM", "label": "Condition / procedure", "item_type": "TEXT", "size": 200, "visible_if": {"field": "MHYN", "equals": "Y"}},
        {"column_name": "MHSTDAT", "label": "Start date", "item_type": "PARTIAL_DATE", "visible_if": {"field": "MHYN", "equals": "Y"}},
        {"column_name": "MHONGO", "label": "Ongoing?", "item_type": "YESNO", "visible_if": {"field": "MHYN", "equals": "Y"}},
    ], seq=40)
    F["VS"] = form("Vital Signs", "VS", [
        {"column_name": "VSPERF", "label": "Were vital signs performed?", "item_type": "YESNO", "mandatory": True, "deviation_if": "N",
         "help_text": "Answering No files a protocol deviation"},
        {"column_name": "VSREAS", "label": "If no, specify the reason", "item_type": "TEXT", "size": 200, "mandatory": True,
         "visible_if": {"field": "VSPERF", "equals": "N"}},
        {"column_name": "VSSYS", "label": "Systolic blood pressure", "item_type": "NUMBER", "size": 3, "unit": "mmHg", "mandatory": True, "min_value": 90, "max_value": 160, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSDIA", "label": "Diastolic blood pressure", "item_type": "NUMBER", "size": 3, "unit": "mmHg", "mandatory": True, "min_value": 50, "max_value": 100, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSPULSE", "label": "Pulse rate", "item_type": "NUMBER", "size": 3, "unit": "bpm", "mandatory": True, "min_value": 50, "max_value": 110, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSTEMP", "label": "Body temperature", "item_type": "NUMBER", "size": 2, "decimals": 1, "unit": "°C", "min_value": 35.5, "max_value": 38.0, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSRESP", "label": "Respiratory rate", "item_type": "NUMBER", "size": 2, "unit": "/min", "min_value": 10, "max_value": 24, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSWT", "label": "Weight", "item_type": "NUMBER", "size": 3, "decimals": 1, "unit": "kg", "mandatory": True, "min_value": 35, "max_value": 150, "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSHT", "label": "Height", "item_type": "NUMBER", "size": 3, "unit": "cm", "visible_if": {"field": "VSPERF", "equals": "Y"}},
        {"column_name": "VSBMI", "label": "BMI", "item_type": "NUMBER", "size": 2, "decimals": 1, "unit": "kg/m²", "derived_formula": "BMI:VSWT,VSHT", "visible_if": {"field": "VSPERF", "equals": "Y"}},
    ], seq=50)
    F["PE"] = form("Physical Examination", "PE", [
        {"column_name": "PEPERF", "label": "Has the physical examination been performed?", "item_type": "YESNO", "mandatory": True,
         "deviation_if": "N", "help_text": "Answering No files a protocol deviation"},
        {"column_name": "PEREAS", "label": "If no, specify the reason", "item_type": "TEXT", "size": 200, "mandatory": True,
         "visible_if": {"field": "PEPERF", "equals": "N"}},
        {"column_name": "PEGEN", "label": "General appearance", "item_type": "SELECT", "lov": "NRM", "mandatory": True, "visible_if": {"field": "PEPERF", "equals": "Y"}},
        {"column_name": "PECV", "label": "Cardiovascular system", "item_type": "SELECT", "lov": "NRM", "mandatory": True, "visible_if": {"field": "PEPERF", "equals": "Y"}},
        {"column_name": "PERESP", "label": "Respiratory system", "item_type": "SELECT", "lov": "NRM", "mandatory": True, "visible_if": {"field": "PEPERF", "equals": "Y"}},
        {"column_name": "PEMSK", "label": "Musculoskeletal (index knee)", "item_type": "SELECT", "lov": "NRM", "mandatory": True, "visible_if": {"field": "PEPERF", "equals": "Y"}},
        {"column_name": "PECOMM", "label": "Comments on abnormal findings", "item_type": "TEXTAREA", "size": 1000, "visible_if": {"field": "PEPERF", "equals": "Y"}},
    ], seq=60)
    F["LB"] = form("Laboratory Evaluation", "LB", [
        {"column_name": "LBPERF", "label": "Was the laboratory sample collected?", "item_type": "YESNO", "mandatory": True,
         "deviation_if": "N", "help_text": "Answering No files a protocol deviation"},
        {"column_name": "LBREAS", "label": "If no, specify the reason", "item_type": "TEXT", "size": 200, "mandatory": True,
         "visible_if": {"field": "LBPERF", "equals": "N"}},
        {"column_name": "LBDAT", "label": "Sample collection date", "item_type": "DATE", "mandatory": True, "visible_if": {"field": "LBPERF", "equals": "Y"}},
        {"column_name": "LBHGB", "label": "Haemoglobin", "item_type": "NUMBER", "size": 2, "decimals": 1, "unit": "g/dL", "min_value": 10, "max_value": 17.5, "visible_if": {"field": "LBPERF", "equals": "Y"}},
        {"column_name": "LBWBC", "label": "WBC count", "item_type": "NUMBER", "size": 2, "decimals": 1, "unit": "10³/µL", "min_value": 4, "max_value": 11, "visible_if": {"field": "LBPERF", "equals": "Y"}},
        {"column_name": "LBALT", "label": "ALT (SGPT)", "item_type": "NUMBER", "size": 3, "unit": "U/L", "min_value": 0, "max_value": 45, "visible_if": {"field": "LBPERF", "equals": "Y"}},
        {"column_name": "LBCREAT", "label": "Serum creatinine", "item_type": "NUMBER", "size": 1, "decimals": 2, "unit": "mg/dL", "min_value": 0.5, "max_value": 1.3, "visible_if": {"field": "LBPERF", "equals": "Y"}},
    ], seq=70)
    F["PAIN"] = form("NPRS / PGI-I", "NPRS", [
        {"column_name": "NPRS", "label": "Numeric pain rating scale (0 = no pain, 10 = worst pain)", "item_type": "NUMBER", "size": 2, "mandatory": True, "min_value": 0, "max_value": 10},
        {"column_name": "PGII", "label": "Patient global impression of improvement", "item_type": "SELECT", "lov": "PGI"},
    ], seq=80)
    F["EX"] = form("IP Dispensing & Accountability", "EX", [
        {"column_name": "EXKIT", "label": "Kit number dispensed", "item_type": "TEXT", "size": 20, "mandatory": True, "autofill": "KIT_NUMBER"},
        {"column_name": "EXDAT", "label": "Date dispensed", "item_type": "DATE", "mandatory": True},
        {"column_name": "EXRET", "label": "Capsules returned", "item_type": "NUMBER", "size": 3},
    ], seq=90)
    F["AE"] = form("Adverse Events", "AE", [
        {"column_name": "AEYN", "label": "Did the subject experience any adverse event?", "item_type": "YESNO", "mandatory": True},
        {"column_name": "AETERM", "label": "Adverse event term", "item_type": "TEXT", "size": 200, "visible_if": {"field": "AEYN", "equals": "Y"}},
        {"column_name": "AESTDAT", "label": "Onset date", "item_type": "DATE", "visible_if": {"field": "AEYN", "equals": "Y"}},
        {"column_name": "AESEV", "label": "Severity", "item_type": "RADIO", "lov": "SEV", "visible_if": {"field": "AEYN", "equals": "Y"}},
        {"column_name": "AEREL", "label": "Relationship to study drug", "item_type": "SELECT", "lov": "REL", "visible_if": {"field": "AEYN", "equals": "Y"}},
        {"column_name": "AESER", "label": "Serious adverse event?", "item_type": "YESNO", "visible_if": {"field": "AEYN", "equals": "Y"}},
    ], ftype="LOG", seq=100)
    F["CM"] = form("Prior & Concomitant Medications", "CM", [
        {"column_name": "CMYN", "label": "Any prior or concomitant medication?", "item_type": "YESNO", "mandatory": True},
        {"column_name": "CMTRT", "label": "Medication name", "item_type": "TEXT", "size": 200, "visible_if": {"field": "CMYN", "equals": "Y"}},
        {"column_name": "CMDOSE", "label": "Dose and unit", "item_type": "TEXT", "size": 50, "visible_if": {"field": "CMYN", "equals": "Y"}},
        {"column_name": "CMROUTE", "label": "Route", "item_type": "SELECT", "lov": "ROUTE", "visible_if": {"field": "CMYN", "equals": "Y"}},
        {"column_name": "CMSTDAT", "label": "Start date", "item_type": "PARTIAL_DATE", "visible_if": {"field": "CMYN", "equals": "Y"}},
    ], ftype="LOG", seq=110)
    F["EOS"] = form("End of Study", "EOS", [
        {"column_name": "EOSDAT", "label": "Date of completion / discontinuation", "item_type": "DATE", "mandatory": True},
        {"column_name": "EOSSTAT", "label": "Subject status", "item_type": "SELECT", "lov": "EOS", "mandatory": True},
        {"column_name": "EOSREAS", "label": "Details", "item_type": "TEXTAREA", "size": 500},
    ], seq=120)

    checks = [
        ("DOV", "DOVDAT", "Date of visit or not-done", "EITHER_OR", {"other": "DOVND"}, "Please provide the response for either Visit Not Done or Date of Visit. Please check."),
        ("DOV", "DOVDAT", "Visit date not in future", "NOT_FUTURE", {}, "Date of visit is in the future. Please verify."),
        ("ICF", "ICDAT", "ICF date not in future", "NOT_FUTURE", {}, "Informed consent date is in the future. Please verify."),
        ("DMG", "DMGDOB", "DOB not in future", "NOT_FUTURE", {}, "Date of birth cannot be in the future."),
        ("VS", "VSDIA", "Diastolic < systolic", "COMPARE", {"op": "<", "other": "VSSYS"}, "Diastolic BP is not lower than systolic BP. Please verify."),
        ("IE", "IENUM", "Criterion number required", "REQUIRED_IF", {"other": "IEINC", "equals": "N"}, "Inclusion criteria not met: specify the criterion number."),
        ("AE", "AETERM", "AE term required", "REQUIRED_IF", {"other": "AEYN", "equals": "Y"}, "Adverse event reported but the AE term is missing."),
        ("CM", "CMTRT", "Medication required", "REQUIRED_IF", {"other": "CMYN", "equals": "Y"}, "Medication reported but the name is missing."),
        ("MH", "MHTERM", "History term required", "REQUIRED_IF", {"other": "MHYN", "equals": "Y"}, "Medical history reported but the condition is missing."),
    ]
    lb_fid, lb_ids = F["LB"]
    for col, sex, lo, hi, lab in [("LBHGB", "M", 13.0, 17.0, "Sunrise central lab"), ("LBHGB", "F", 12.0, 15.5, "Sunrise central lab"),
                                  ("LBALT", "ALL", 7, 40, "Sunrise central lab"), ("LBCREAT", "M", 0.7, 1.3, None), ("LBCREAT", "F", 0.6, 1.1, None)]:
        api.post(f"{P}/lab-ranges", {"field_id": lb_ids[col], "sex": sex, "low": lo, "high": hi, "lab_name": lab})
    for cat, text in [("MISSING", "Response is missing. Kindly verify and update."),
                      ("SOURCE", "Value does not match the source document. Please verify and correct."),
                      ("INCONSISTENT", "Data is inconsistent with another page of this visit. Please review."),
                      ("RANGE", "Value is outside the expected range. Please confirm or correct."),
                      ("GENERAL", "Please provide a comment explaining this entry.")]:
        api.post(f"{P}/query-templates", {"category": cat, "text": text})
    for short, col, name, ctype, params, msg in checks:
        fid, ids = F[short]
        api.post(f"{D}/edit-checks", {"form_id": fid, "field_id": ids[col], "name": name, "check_type": ctype, "params": params, "message": msg})

    visits = {}
    for code, name, seq, off, wb, wa, vtype, rand in [
        ("SCR", "Visit 1 (Screening) up to Day -1", 10, -7, 0, 6, "SCHEDULED", False),
        ("BL", "Visit 2 (Baseline / Randomization) Day 1", 20, 0, 0, 0, "SCHEDULED", True),
        ("V3", "Visit 3 Day 7", 30, 7, 1, 1, "SCHEDULED", False),
        ("V4", "Visit 4 Day 14", 40, 14, 2, 2, "SCHEDULED", False),
        ("EOS", "Visit 5 (End of Study) Day 28", 50, 28, 3, 3, "SCHEDULED", False),
        ("UNS", "Unscheduled Visit", 90, 0, 0, 0, "UNSCHEDULED", False),
    ]:
        visits[code] = api.post(f"{D}/visits", {"code": code, "name": name, "sequence": seq, "day_offset": off,
                                                "window_before": wb, "window_after": wa, "visit_type": vtype,
                                                "is_randomization_visit": rand})["id"]
    soa = {
        "SCR": ["DOV", "ICF", "IE", "DMG", "MH", "VS", "PE", "LB", "CM"],
        "BL": ["DOV", "IE", "VS", "PAIN", "EX", "AE", "CM"],
        "V3": ["DOV", "VS", "PAIN", "EX", "AE", "CM"],
        "V4": ["DOV", "VS", "PAIN", "LB", "AE", "CM"],
        "EOS": ["DOV", "VS", "PE", "LB", "PAIN", "AE", "CM", "EOS"],
        "UNS": ["DOV", "VS", "AE", "CM"],
    }
    api.put(f"{D}/schedule", {"matrix": {visits[v]: [F[f][0] for f in fl] for v, fl in soa.items()}})

    # ---------------------------------------------------------------- Design -> UAT -> Production
    cases = [
        ("Subject", "Enroll a subject at site 01", "Add New Subject, enter initials, Enroll Subject",
         "Screening number <study><site>S<nnn> generated; Screening Visit created with the IWRS panel"),
        ("eCRF", "Age is auto-calculated", "Enter ICF date and date of birth",
         "Age = Informed Consent date − Date of birth; recalculated when the ICF date changes"),
        ("eCRF", "Mandatory field left blank", "Save DOV without Date of visit",
         "Yellow flag: 'Response for Date of visit missing. Please verify and update.'"),
        ("Query", "Query workflow", "Respond to the missing-data query, then close and re-query as DM",
         "Open → Responded (green) → Closed, or Re-opened and responded again"),
        ("Deviation", "Assessment not performed", "Answer 'Were vital signs performed?' = No",
         "Protocol deviation filed automatically and a query raised"),
        ("IWRS", "Blinded randomization", "Randomize a subject as CRC in a double-blind study",
         "Randomization and kit number shown; treatment arm hidden"),
        ("Roles", "CRC limited to one site", "Grant the site-01 CRC access to site 02",
         "Rejected: a CRC works at only one site per study"),
    ]
    case_ids = [api.post(f"{P}/releases/uat-cases", {"area": a, "title": t, "steps": st, "expected": e})["id"]
                for a, t, st, e in cases]
    rel = api.post(f"{P}/releases", {"to_status": "UAT", "notes": "eCRF build v1 complete per CRF specification v1.0"})
    for who in ("dm@clinova.com", "sponsor@clinova.com"):
        api.as_(who).post(f"{P}/releases/{rel['id']}/decision", {"decision": "APPROVE", "password": PW, "comment": "Build reviewed"})
    api.as_("dm@clinova.com")
    for cid in case_ids:
        api.post(f"{P}/releases/uat-cases/{cid}/result", {"result": "PASS", "actual": "As expected"})
    rel = api.post(f"{P}/releases", {"to_status": "LIVE", "notes": "Database release form signed",
                                     "uat_summary": f"{len(cases)} UAT test cases executed, all passed, 0 open defects. Edit checks, derivations and IWRS verified."})
    for who in ("admin@clinova.com", "sponsor@clinova.com"):
        api.as_(who).post(f"{P}/releases/{rel['id']}/decision", {"decision": "APPROVE", "password": PW, "comment": "Approved for production"})

    # ---------------------------------------------------------------- delegation log & communication
    api.as_("admin@clinova.com")
    dl = api.get(f"{P}/delegation")
    for row in dl["rows"]:
        tasks = (["Informed consent", "Eligibility assessment", "Adverse event assessment", "Source document maintenance"]
                 if "Investigator" in row["role"] else
                 ["IP dispensing & accountability"] if "Pharmacist" in row["role"] else
                 ["eCRF data entry", "Query resolution", "Randomization (IWRS)", "Vital signs / physical exam"])
        api.put(f"{P}/delegation/{row['member_id']}", {"delegated_tasks": tasks, "delegation_start": "2026-10-01"})
        if row["site"].startswith("01"):
            api.as_("pi@clinova.com").post(f"{P}/delegation/{row['member_id']}/sign", {"password": PW})
            api.as_("admin@clinova.com")
    api.as_("dm@clinova.com").post(f"{P}/messages", {"text": "Welcome to the production environment of POLPARAPI-03. Please complete "
                                                          "screening CRFs within 48 hours of each visit.", "email": False})

    # ---------------------------------------------------------------- subjects & data
    today = date.today()
    crc = api.as_("crc@clinova.com")

    def visit_forms(subject_id):
        return {v["code"]: v for v in crc.get(f"{P}/subjects/{subject_id}")["visits"]}

    def fill(fi_id, values, submit=True, ok=True):
        return crc.put(f"{P}/forms/{fi_id}", {"values": values, "submit": submit}, ok=ok)

    people = [
        ("NHY", "M", "1961-04-12", 22, True), ("RJK", "F", "1968-09-03", 20, True), ("PRJ", "F", "1972-01-25", 16, True),
        ("TES", "M", "1958-11-30", 12, False), ("ABC", "M", "1965-06-18", 6, False), ("SVR", "F", "1970-02-14", 3, False),
    ]
    subjects = []
    for initials, sex, dob, days_ago, randomize in people:
        subj = crc.post(f"{P}/subjects", {"site_id": sites["01"], "initials": initials, "gender": sex})
        subjects.append(subj)
        scr_date = (today - timedelta(days=days_ago)).isoformat()
        v = visit_forms(subj["id"])["SCR"]
        crc.patch(f"{P}/visits/{v['id']}", {"visit_date": scr_date})
        fm = {f["short_name"]: f["id"] for f in v["forms"]}
        fill(fm["DOV"], {"DOVDAT": scr_date, "DOVTIM": "10:30"})
        fill(fm["ICF"], {"ICYN": "Y", "ICDAT": scr_date, "ICTIM": "09:15", "ICVER": "2.0", "ICCOPY": "Y"})
        fill(fm["IE"], {"IEINC": "Y", "IEEXC": "N"})
        dmg = {"DMGSL": sex, "DMGDOB": dob, "DMGH": "168" if sex == "M" else "156", "DMGETH": "NHL", "DMGRC": "IND"}
        if sex == "F":
            dmg.update({"DMGREP": "N", "DMGNCBP": "PM", "DMGPMDT": "2012-06-15"})
        fill(fm["DMG"], dmg)
        fill(fm["MH"], {"MHYN": "Y", "MHTERM": "Hypertension", "MHSTDAT": "2015-UN-UN", "MHONGO": "Y"} if initials != "TES" else {"MHYN": "N"})
        vs = {"VSPERF": "Y", "VSSYS": "128", "VSDIA": "82", "VSPULSE": "76", "VSTEMP": "36.8", "VSRESP": "16", "VSWT": "71.5", "VSHT": "168"}
        if initials == "RJK":
            vs.update({"VSSYS": "172", "VSDIA": "96"})  # out of range -> system query
        if initials == "ABC":
            vs.update({"VSDIA": "130", "VSSYS": "124"})  # diastolic > systolic -> edit check
        fill(fm["VS"], vs)
        if initials != "SVR":
            fill(fm["PE"], {"PEPERF": "Y", "PEGEN": "N", "PECV": "N", "PERESP": "N", "PEMSK": "ANCS", "PECOMM": "Crepitus right knee"})
            fill(fm["LB"], {"LBPERF": "Y", "LBDAT": scr_date, "LBHGB": "13.4", "LBWBC": "7.2", "LBALT": "31", "LBCREAT": "0.92"})
            fill(fm["CM"], {"CMYN": "Y", "CMTRT": "Amlodipine", "CMDOSE": "5 mg", "CMROUTE": "PO", "CMSTDAT": "2016-03-UN"})
        else:
            fill(fm["PE"], {"PEPERF": "Y", "PEGEN": "N"}, submit=False)  # saved incomplete -> missing-data queries
            fill(fm["LB"], {"LBPERF": "N", "LBREAS": "Sample haemolysed; recollection scheduled"})  # -> protocol deviation
        if randomize:
            crc.post(f"{P}/subjects/{subj['id']}/randomize")
            bl_date = (today - timedelta(days=days_ago - 6)).isoformat()
            bl = crc.post(f"{P}/subjects/{subj['id']}/visits", {"visit_def_id": visits["BL"]})
            crc.patch(f"{P}/visits/{bl['id']}", {"visit_date": bl_date})
            bfm = {f["short_name"]: f["id"] for f in bl["forms"]}
            kit = crc.get(f"{P}/subjects/{subj['id']}")["kit_number"]
            fill(bfm["DOV"], {"DOVDAT": bl_date, "DOVTIM": "11:00"})
            fill(bfm["IE"], {"IEINC": "Y", "IEEXC": "N"})
            fill(bfm["VS"], {"VSPERF": "Y", "VSSYS": "126", "VSDIA": "80", "VSPULSE": "74", "VSWT": "71.2", "VSHT": "168"})
            fill(bfm["NPRS"], {"NPRS": "7"})
            fill(bfm["EX"], {"EXKIT": kit, "EXDAT": bl_date})
            fill(bfm["AE"], {"AEYN": "N"})
            fill(bfm["CM"], {"CMYN": "N"})
            crc.patch(f"{P}/subjects/{subj['id']}/status", {"status": "ON_TREATMENT", "reason": "First dose administered"})
            if days_ago >= 20:
                v3 = crc.post(f"{P}/subjects/{subj['id']}/visits", {"visit_def_id": visits["V3"]})
                d3 = (today - timedelta(days=days_ago - 16)).isoformat()  # deliberately late -> out-of-window deviation
                crc.patch(f"{P}/visits/{v3['id']}", {"visit_date": d3})
                v3fm = {f["short_name"]: f["id"] for f in v3["forms"]}
                fill(v3fm["DOV"], {"DOVDAT": d3, "DOVTIM": "10:00"})
                fill(v3fm["NPRS"], {"NPRS": "4", "PGII": "2"})
                fill(v3fm["AE"], {"AEYN": "Y", "AETERM": "Dyspepsia", "AESTDAT": d3, "AESEV": "MILD", "AEREL": "POS", "AESER": "N"})

    crc2 = api.as_("crc2@clinova.com")
    crc2.post(f"{P}/subjects", {"site_id": sites["02"], "initials": "MKV", "gender": "M"})

    # ---------------------------------------------------------------- cleaning & review
    dm = api.as_("dm@clinova.com")
    first = crc.get(f"{P}/subjects/{subjects[0]['id']}")
    scr = next(v for v in first["visits"] if v["code"] == "SCR")
    dmg_id = next(f["id"] for f in scr["forms"] if f["short_name"] == "DMG")
    dmg = dm.get(f"{P}/forms/{dmg_id}")
    height = next(f for f in dmg["fields"] if f["column_name"] == "DMGH")
    q = dm.post(f"{P}/queries", {"form_instance_id": dmg_id, "field_id": height["id"],
                                 "text": "Height differs from the source document (167 cm). Kindly verify and update."})
    api.as_("crc@clinova.com").put(f"{P}/forms/{dmg_id}", {"values": {"DMGH": "167"}, "submit": True,
                                                         "reason": "Transcription error corrected per source document"})
    api.as_("crc@clinova.com").post(f"{P}/queries/{q['id']}/action", {"action": "RESPOND", "text": "Corrected to 167 cm as per source."})
    api.as_("dm@clinova.com").post(f"{P}/queries/{q['id']}/action", {"action": "CLOSE", "text": "Verified. Closing."})

    dov_id = next(f["id"] for f in scr["forms"] if f["short_name"] == "DOV")
    icf_id = next(f["id"] for f in scr["forms"] if f["short_name"] == "ICF")
    ie_id = next(f["id"] for f in scr["forms"] if f["short_name"] == "IE")
    cra = api.as_("cra@clinova.com")
    cra.post(f"{P}/review", {"form_instance_ids": [dov_id, icf_id, ie_id, dmg_id], "action": "SDV"})
    cra.post(f"{P}/queries", {"form_instance_id": icf_id, "text": "ICF version on source is 2.1 — please confirm the version captured."})
    pi = api.as_("pi@clinova.com")
    pi.post(f"{P}/review", {"form_instance_ids": [dov_id, ie_id, dmg_id], "action": "SIGN", "password": PW})
    api.as_("dm@clinova.com").post(f"{P}/review", {"form_instance_ids": [dov_id], "action": "FREEZE"})
    api.as_("dm@clinova.com").post(f"{P}/review", {"form_instance_ids": [dov_id], "action": "LOCK", "password": PW})

    api.as_("cra@clinova.com").post(f"{P}/deviations", {"subject_id": subjects[1]["id"], "category": "PROCEDURE", "severity": "MINOR",
                                                       "description": "Vital signs recorded 20 minutes before the protocol-specified rest period."})

    # ---------------------------------------------------------------- a second study, still in the Database Builder,
    # to try the CRF template library and AI drafting from the protocol
    api.as_("admin@clinova.com")
    s2 = api.post("/studies", {
        "code": "CLN/II/FEBRIX/04/2026", "number": "2611", "phase": "II", "blinding": "OPEN", "target_enrollment": 40,
        "title": "An open-label phase II study of Febrix 500 mg in adults (18–50 years) with acute febrile illness",
        "protocol_number": "FEBRIX-04", "sponsor": "Helix Therapeutics Pvt. Ltd.", "therapeutic_area": "Infectious disease",
        "indication": "Acute febrile illness", "design": "Single arm, open label",
    })
    P2 = f"/studies/{s2['id']}"
    api.post(f"{P2}/sites", {"site_number": "01", "name": "Sunrise Multispeciality Hospital", "principal_investigator": "Dr. Kavya Reddy",
                             "city": "Hyderabad", "target_enrollment": 20})
    api.post(f"{P2}/team", {"email": "dm@clinova.com", "role": "DATA_MANAGER", "access_basis": "User Access Form · study start-up"})


def upgrade_demo(db) -> list[str]:
    """Bring an existing demo study (seeded by an older version) up to the current Demographics design:
    Reproductive status Yes/No, contraception method + Other, If No reason, Postmenopausal / Surgical sterilization date.
    Idempotent and non-destructive: existing answers are converted, nothing is deleted."""
    done: list[str] = []
    study = db.execute(select(Study).where(Study.code == STUDY_CODE)).scalar()
    dmg = study and db.execute(select(FormDef).where(FormDef.study_id == study.id, FormDef.short_name == "DMG")).scalar()
    if not dmg:
        return done
    fields = {f.column_name: f for f in dmg.fields}
    changed = _upgrade_gender_age(db, fields)
    if "DMGNCBP" in fields:
        if changed:
            db.commit()
            done.append("Demographics upgraded: " + ", ".join(changed))
        return done

    def lov(name, items):
        cl = db.execute(select(CodeList).where(CodeList.study_id == study.id, CodeList.name == name)).scalar()
        if not cl:
            cl = CodeList(study_id=study.id, name=name, items=items)
            db.add(cl)
        else:
            cl.items = items
        db.flush()
        return cl

    repro = lov("REPRO", [{"code": "Y", "label": "Yes - of child-bearing potential"}, {"code": "N", "label": "No - not of child-bearing potential"}])
    ncbp = lov("NCBP", [{"code": "PM", "label": "Post-menopausal"}, {"code": "SS", "label": "Surgically sterile"}])
    rep_f = fields.get("DMGREP")
    con = fields.get("DMGCON")
    if rep_f:
        rep_f.code_list_id = repro.id
    if con:
        con.item_type, con.label, con.mandatory = "SELECT", "If Yes, specify the method of contraception", True
        con.visible_if = {"field": "DMGREP", "equals": "Y"}
    base = max(f.sequence for f in dmg.fields) + 10
    new = [
        dict(column_name="DMGCONOT", label="Other: If Other, please specify", item_type="TEXT", size=100, mandatory=True,
             visible_if={"field": "DMGCON", "equals": "OTH"}),
        dict(column_name="DMGNCBP", label="If No, select the reason", item_type="SELECT", code_list_id=ncbp.id, mandatory=True,
             visible_if={"field": "DMGREP", "equals": "N"}),
        dict(column_name="DMGPMDT", label="Postmenopausal date", item_type="DATE", mandatory=True,
             visible_if={"field": "DMGNCBP", "equals": "PM"}),
        dict(column_name="DMGSSDT", label="Surgical sterilization date", item_type="DATE", mandatory=True,
             visible_if={"field": "DMGNCBP", "equals": "SS"}),
    ]
    made = {}
    for i, kw in enumerate(new):
        if kw["column_name"] not in fields:
            fd = FieldDef(form_id=dmg.id, sequence=base + i * 10, **kw)
            db.add(fd)
            made[kw["column_name"]] = fd
    db.flush()
    # convert old answers: PM / SS -> No + reason (+ a demo date), CBP -> Yes
    if rep_f:
        for it in db.execute(select(ItemData).where(ItemData.field_id == rep_f.id)).scalars():
            old = it.value
            if old in ("PM", "SS"):
                it.value = "N"
                db.add(ItemData(form_instance_id=it.form_instance_id, field_id=made["DMGNCBP"].id, value=old))
                date_f = made["DMGPMDT" if old == "PM" else "DMGSSDT"]
                db.add(ItemData(form_instance_id=it.form_instance_id, field_id=date_f.id, value="2012-06-15"))
            elif old == "CBP":
                it.value = "Y"
    db.commit()
    done.append(f"Demographics upgraded: {', '.join([*made, *changed]) or 'no new items'}")
    return done


def _upgrade_gender_age(db, fields) -> list[str]:
    """Gender as a --Select-- list and Age calculated from Date of birth and today's date (portal layout)."""
    out = []
    if fields.get("DMGH") and fields["DMGH"].label == "Height":
        fields["DMGH"].label = "Height (cm)"
        out.append("Height (cm) label")
    g = fields.get("DMGSL")
    if g and g.item_type == "RADIO":
        g.item_type = "SELECT"
        out.append("Gender as select list")
    age = fields.get("DMGNM") or fields.get("DMGAGE")
    dob = fields.get("DMGDOB")
    if age and dob and age.derived_formula != f"AGE_TODAY:{dob.column_name}":
        from .services.edit_checks import _age
        age.derived_formula = f"AGE_TODAY:{dob.column_name}"
        age.help_text = "Auto-calculated from Date of birth and today's date"
        dobs = {it.form_instance_id: it.value for it in db.execute(select(ItemData).where(ItemData.field_id == dob.id)).scalars()}
        for it in db.execute(select(ItemData).where(ItemData.field_id == age.id)).scalars():
            it.value = _age(dobs.get(it.form_instance_id), None)
        out.append("Age from date of birth and today")
    db.flush()
    return out


def main():
    from .config import get_settings
    if "--if-enabled" in sys.argv and not get_settings().seed_demo_data:
        print("SEED_DEMO_DATA is off — skipping demo data.")
        return
    if "--reset" in sys.argv:
        if engine.dialect.name == "sqlite":
            engine.dispose()
            path = engine.url.database
            if path and os.path.exists(path):
                os.remove(path)
        else:
            Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with TestClient(app) as client:
        with SessionLocal() as db:
            if db.execute(select(Study).where(Study.code == STUDY_CODE)).scalar():
                for line in upgrade_demo(db) or ["Demo study already present and up to date — nothing to do."]:
                    print(line)
                return
            admin = db.execute(select(User).where(User.email == "admin@clinova.com")).scalar()
            admin.password_hash, admin.must_change_password = hash_password(PW), False
            db.commit()
        build(Api(client))
    print("Demo data ready. Sign in with any demo account, password:", PW)
    for email, name, role, site in [("admin@clinova.com", "System Administrator", "STUDY_ADMIN", None)] + USERS:
        print(f"  {email:24} {role:22} {('site ' + site) if site else ''}")


if __name__ == "__main__":
    main()
