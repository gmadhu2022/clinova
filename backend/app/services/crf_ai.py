"""Draft an eCRF book (forms, fields and visit schedule) from protocol / CRF-specification text.

The data manager uploads or pastes the protocol synopsis, schedule of activities or the paper
CRF (the Word document the cross-functional team reviewed) and gets proposed forms, fields and
visits to review before anything is created in the Database Builder.

* With GROQ_API_KEY set, the Groq-hosted model reads the document.
* Without a key, a parser reads paper-CRF conventions: CAPITALISED section headings, "(m)" for
  mandatory items, option lines under a question and "Visit 1 (Day 0): form, form" schedule lines.

Whichever engine drafts the forms, `enrich` then applies the same deterministic design rules,
so derived and auto-populated fields are always configured the same way:
  Age             derived: Informed Consent date − Date of birth (AGE:<DOB>,<ICF date>)
  BMI             derived: weight / height²
  Date of visit   auto-populated from the visit date
  Screening no. / initials / kit number   auto-populated from the subject record
  "Has X been performed?" = No           files a protocol deviation and raises a query
  "If no / not done, specify the reason" shown only when the indicator answer needs it
"""
from __future__ import annotations

import json
import logging
import re

from . import llm

log = logging.getLogger("clinova.ai")

TYPES = ["TEXT", "TEXTAREA", "NUMBER", "DATE", "PARTIAL_DATE", "TIME", "SELECT", "RADIO", "CHECKBOX", "YESNO"]
AUTOFILL = ["SCREENING_NUMBER", "SUBJECT_INITIALS", "VISIT_DATE", "TODAY", "KIT_NUMBER", "GENDER"]

SYSTEM = f"""You are a senior clinical data manager designing the eCRF book of a 21 CFR Part 11 EDC.
From the protocol, synopsis, schedule of activities or paper CRF you are given, propose:
1. forms: one per CRF panel/assessment (Date of Visit, Informed Consent, Inclusion/Exclusion, Demographics,
   Vital Signs, Physical Examination, Medical History, labs (Hematology, Biochemistry, Urinalysis), ECG, X-ray,
   Adverse Events, Concomitant Medications ...). Identification headers (subject number, initials) are NOT
   questions: the EDC shows them on every form.
2. visits: the visit schedule with the CRF short names collected at each visit.

Rules for each form: name; short_name 2-6 uppercase letters (DOV, ICF, IE, DMG, VS, PE, MH, HEM, BIO, UA, ECG,
XRAY, AE, CM); is_repeating true only for log forms (AE, CM).
Rules for each field:
- label: the question text; column_name: uppercase, starts with the short name, letters/digits/underscore, max 12.
- item_type one of {TYPES}. YESNO for yes/no; RADIO for 2-4 options; SELECT for longer lists; CHECKBOX for
  'tick all that apply'; DATE uses a calendar picker; TIME is 24-hour.
- mandatory: true when marked (m), M, mandatory or required.
- options: option labels for RADIO/SELECT/CHECKBOX (Gender: Male, Female, Transgender unless stated).
- unit, size (max characters/digits), decimals (digits after the decimal point) when known.
- derived_formula: Age is NEVER entered: use "AGE:<date of birth column>,<informed consent date column>".
  BMI uses "BMI:<weight column>,<height column>". Otherwise null.
- autofill (auto-populated default): one of {AUTOFILL} or null. Date of visit -> VISIT_DATE,
  informed consent date -> TODAY.
- An assessment form starts with an indicator question such as "Were vital signs performed?" (YESNO) with
  deviation_if "N", followed by "If no, specify the reason" with visible_if {{"field": <indicator column>,
  "equals": "N"}}. "If other, specify" fields use visible_if on the choice field with equals "Other".
- min_value / max_value: the expected range for numeric results when the protocol states it.
Visits: code (V1, V2 ... or SCR, BL, EOS), name, day_offset (study day), window_before, window_after,
is_randomization_visit, forms (list of short names).
Do not invent assessments the document does not mention, except the indicator/reason pair.
Reply with one JSON object only:
{{"forms": [{{"name": str, "short_name": str, "is_repeating": bool, "fields": [{{"label": str, "column_name": str,
"item_type": str, "mandatory": bool, "options": [str], "unit": str|null, "size": int|null, "decimals": int|null,
"derived_formula": str|null, "autofill": str|null, "deviation_if": str|null, "visible_if": object|null,
"min_value": number|null, "max_value": number|null}}]}}],
 "visits": [{{"code": str, "name": str, "day_offset": int, "window_before": int, "window_after": int,
"is_randomization_visit": bool, "forms": [str]}}]}}"""


def _with_ai(text: str, instructions: str | None) -> tuple[list[dict], list[dict]]:
    user = "<document>\n" + text[:120_000] + "\n</document>"
    if instructions:
        user = f"Design instructions from the data manager:\n{instructions}\n\n" + user
    data = llm.chat_json(SYSTEM, user, max_tokens=16000)
    forms = [f for f in data.get("forms") or [] if isinstance(f, dict) and f.get("fields")]
    visits = [v for v in data.get("visits") or [] if isinstance(v, dict) and v.get("name")]
    if not forms:
        raise llm.AIUnavailable("The model returned no forms")
    return forms, visits


# ------------------------------------------------------------------ rule-based parser
_HEADING = re.compile(r"^[A-Z][A-Z0-9 /&()\-,]{3,60}$")
_MAND = re.compile(r"\(\s*m\s*\)|\*|\bmandatory\b|\s\bM$", re.I)
_VISIT = re.compile(r"^((?:visit\s*\d+[a-z]?|screening(?:\s+visit)?|baseline|randomi[sz]ation|follow[\s-]?up(?:\s*\d+)?|"
                    r"end of (?:study|treatment)|day\s*-?\d+|week\s*\d+)\b[^:]*):\s*(.+)$", re.I)

KNOWN_SHORT = {"DATE OF VISIT": "DOV", "VISIT DATE": "DOV", "DEMOGRAPH": "DMG", "VITAL": "VS", "INFORMED CONSENT": "ICF",
               "INCLUSION": "IE", "ELIGIBILITY": "IE", "MEDICAL": "MH", "PHYSICAL": "PE", "HAEMATOLOGY": "HEM",
               "HEMATOLOGY": "HEM", "BIOCHEM": "BIO", "URIN": "UA", "LABORATORY": "LB", "ADVERSE": "AE",
               "CONCOMITANT": "CM", "ECG": "ECG", "ELECTROCARDIO": "ECG", "X-RAY": "XRAY", "XRAY": "XRAY",
               "RANDOMI": "IWRS", "DISPENS": "EX", "END OF STUDY": "EOS"}


def _short(name: str, used: set[str]) -> str:
    up = name.upper()
    base = next((v for k, v in KNOWN_SHORT.items() if k in up), None) \
        or "".join(w[0] for w in re.findall(r"[A-Z]+", up))[:6] or "FRM"
    short, n = base, 1
    while short in used:
        n += 1
        short = f"{base}{n}"
    used.add(short)
    return short


def _guess_type(label: str, options: list[str]) -> str:
    low = label.lower()
    opts = [o.lower() for o in options]
    if opts and set(opts) <= {"yes", "no", "na", "n/a", "not applicable"} and "yes" in opts:
        return "YESNO"
    if options:
        return "RADIO" if len(options) <= 4 else "SELECT"
    if re.search(r"\b(was|were|is|has|have|did|does|any)\b.*\?$", low) or low.endswith("(y/n)"):
        return "YESNO"
    if "time" in low:
        return "TIME"
    if "date" in low:
        return "DATE"
    if any(k in low for k in ("age", "height", "weight", "rate", "pressure", "temperature", "score", "count",
                              "number of", "(cm)", "(kg)", "bmi", "haemoglobin", "hemoglobin", "wbc", "rbc")):
        return "NUMBER"
    if any(k in low for k in ("comment", "description", "details")):
        return "TEXTAREA"
    return "TEXT"


def _rule_based(text: str) -> tuple[list[dict], list[dict]]:
    forms: list[dict] = []
    visit_lines: list[tuple[str, str]] = []
    used: set[str] = set()
    current = None
    last_field = None
    for raw in text.splitlines():
        line = raw.strip().strip("|").strip()
        if not line:
            continue
        vm = _VISIT.match(line)
        if vm and "," in vm.group(2):
            visit_lines.append((vm.group(1), vm.group(2)))
            continue
        if _HEADING.match(line) and len(line.split()) <= 8 and not _MAND.search(line):
            current = {"name": line.title(), "short_name": _short(line, used), "fields": []}
            forms.append(current)
            last_field = None
            continue
        if current is None:
            current = {"name": "General", "short_name": _short("GENERAL", used), "fields": []}
            forms.append(current)
        opt = re.findall(r"(?:\[\s?\]|☐|○|◯|□|^-)\s*([A-Za-z][^\[☐○◯□]*)", line)
        if opt and last_field is not None and line[:1] in "[☐○◯□-":
            last_field["options"] += [o.strip(" ,;") for o in opt if o.strip(" ,;")]
            last_field["item_type"] = _guess_type(last_field["label"], last_field["options"])
            continue
        label = re.split(r"\s{2,}|\t|\|_|_{3,}|\[\s?\]|☐|○|◯|□", line)[0]
        label = _MAND.sub("", label).strip(" :-")
        if len(label) < 3:
            continue
        inline_opts = [o.strip(" ,;") for o in re.findall(r"(?:☐|○|◯|□|\[\s?\])\s*([A-Za-z][A-Za-z /\-]*)", line)]
        unit = ""
        m = re.search(r"\(([a-zA-Z°/%²µ³0-9^]+)\)\s*\??$", label)
        if m and m.group(1).lower() not in ("m", "y/n"):
            unit = m.group(1)
        col_base = current["short_name"] + re.sub(r"[^A-Z0-9]", "", "".join(w[:3] for w in label.upper().split()[:3]))
        col = col_base[:12] or current["short_name"]
        k = 2
        while any(f["column_name"] == col for f in current["fields"]):
            col = f"{col_base[:10]}{k}"
            k += 1
        last_field = {"label": label, "column_name": col, "item_type": _guess_type(label, inline_opts),
                      "mandatory": bool(_MAND.search(line)), "options": inline_opts, "unit": unit}
        current["fields"].append(last_field)
    forms = [f for f in forms if f["fields"]]
    if len(forms) > 1 and forms[0]["name"] == "General":  # preamble text before the first CRF heading
        forms = forms[1:]
    visits = []
    for i, (vname, flist) in enumerate(visit_lines):
        day = re.search(r"day\s*(-?\d+)", vname, re.I)
        win = re.search(r"[±+]\s*(\d+)", vname)
        name = re.sub(r",?\s*day\s*-?\d+|[±+]\s*\d+\s*(days?)?", "", vname, flags=re.I)
        name = re.sub(r"\(\s*\)", "", name).replace("( ", "(").replace(" )", ")").strip(" -:,")
        wanted = []
        for token in re.split(r"[,;/]| and ", flist):
            t = token.strip().upper()
            if not t:
                continue
            hit = next((f["short_name"] for f in forms if f["short_name"] == t or t in f["name"].upper()
                        or f["name"].upper() in t), None)
            hit = hit or next((v for k, v in KNOWN_SHORT.items() if k in t), None)
            if hit and hit not in wanted:
                wanted.append(hit)
        visits.append({"code": f"V{i + 1}", "name": name or f"Visit {i + 1}", "day_offset": int(day.group(1)) if day else 0,
                       "window_before": int(win.group(1)) if win else 0, "window_after": int(win.group(1)) if win else 0,
                       "is_randomization_visit": bool(re.search(r"randomi|baseline", vname, re.I)), "forms": wanted})
    return forms, visits


# ------------------------------------------------------------------ deterministic design rules
def _find(forms: list[dict], pred) -> str | None:
    for f in forms:
        for fd in f["fields"]:
            if pred(fd["label"].lower(), fd):
                return fd["column_name"]
    return None


INDICATOR = re.compile(r"^(has|have|was|were|is|did)\b.*\b(perform|done|collect|carried out|conduct|obtain|taken|record)", re.I)
REASON = re.compile(r"(if\s+(no|not)|not done|reason)", re.I)


def enrich(forms: list[dict]) -> list[dict]:
    dob = _find(forms, lambda lab, fd: "birth" in lab and fd.get("item_type") in ("DATE", "PARTIAL_DATE"))
    icf = _find(forms, lambda lab, fd: "consent" in lab and "date" in lab and fd.get("item_type") == "DATE")
    for f in forms:
        f.setdefault("is_repeating", f["short_name"] in ("AE", "CM"))
        fields = f["fields"]
        cols = {fd["column_name"] for fd in fields}
        weight = next((fd["column_name"] for fd in fields if "weight" in fd["label"].lower()), None)
        height = next((fd["column_name"] for fd in fields if "height" in fd["label"].lower()), None)
        prev = None
        for fd in fields:
            for k in ("options",):
                fd[k] = [str(o) for o in (fd.get(k) or []) if str(o).strip()]
            for k in ("unit", "derived_formula", "autofill", "deviation_if", "visible_if", "help_text"):
                fd.setdefault(k, None)
            fd["item_type"] = fd.get("item_type") if fd.get("item_type") in TYPES else _guess_type(fd["label"], fd["options"])
            if fd["autofill"] not in AUTOFILL:
                fd["autofill"] = None
            lab = fd["label"].lower()
            # Age: always derived — Informed Consent date minus Date of birth (never typed)
            if re.match(r"^age\b", lab) and dob:
                fd.update(item_type="NUMBER", size=3, decimals=None, mandatory=False, unit=fd.get("unit") or "years",
                          derived_formula=f"AGE:{dob},{icf}" if icf else f"AGE_FROM:{dob}",
                          help_text="Auto-calculated: Informed Consent date − Date of birth" if icf
                          else "Auto-calculated from date of birth and the visit date")
            elif re.match(r"^(bmi|body mass index)", lab) and weight and height:
                fd.update(item_type="NUMBER", size=2, decimals=1, mandatory=False, unit="kg/m²",
                          derived_formula=f"BMI:{weight},{height}", help_text="Auto-calculated: weight (kg) / height (m)²")
            elif fd["derived_formula"] and not re.fullmatch(r"(AGE|AGE_FROM|BMI):[A-Z0-9_,]+", str(fd["derived_formula"])):
                fd["derived_formula"] = None
            # auto-populated defaults
            if fd["item_type"] == "DATE" and re.search(r"(date of visit|visit date)", lab):
                fd["autofill"] = "VISIT_DATE"
            elif fd["item_type"] == "DATE" and "consent" in lab and not fd["autofill"]:
                fd["autofill"] = "TODAY"
            elif "screening number" in lab or "subject number" in lab:
                fd["autofill"] = "SCREENING_NUMBER"
            elif "initials" in lab:
                fd["autofill"] = "SUBJECT_INITIALS"
            elif "kit number" in lab or "kit no" in lab:
                fd["autofill"] = "KIT_NUMBER"
            if re.fullmatch(r"(gender|sex)", lab.strip(" ?:")) and not fd["options"]:
                fd["item_type"], fd["options"] = "RADIO", ["Male", "Female", "Transgender"]
            # indicator question -> protocol deviation, and the reason question shown only when needed
            if fd["item_type"] == "YESNO" and INDICATOR.search(fd["label"]):
                fd["deviation_if"] = fd.get("deviation_if") or "N"
                fd["mandatory"] = True
            if prev and prev["item_type"] == "YESNO" and REASON.search(lab) and not fd.get("visible_if"):
                trigger = "Y" if "not done" in prev["label"].lower() else "N"
                fd["visible_if"] = {"field": prev["column_name"], "equals": trigger}
                fd["mandatory"] = True
                fd["item_type"] = "TEXT" if fd["item_type"] not in ("TEXT", "TEXTAREA") else fd["item_type"]
            if re.search(r"if other", lab) and prev and prev.get("options") and not fd.get("visible_if"):
                other = next((o for o in prev["options"] if o.lower().startswith("other")), None)
                if other:
                    fd["visible_if"] = {"field": prev["column_name"], "equals": other}
            vi = fd.get("visible_if")
            if vi and (not isinstance(vi, dict) or vi.get("field") not in cols):
                fd["visible_if"] = None
            if fd["item_type"] in ("TEXT", "TEXTAREA") and not fd.get("size"):
                fd["size"] = 1000 if fd["item_type"] == "TEXTAREA" else 200
            if fd["item_type"] not in ("RADIO", "SELECT", "CHECKBOX"):
                fd["options"] = []
            prev = fd
    return forms


def _clean_visits(visits: list[dict], forms: list[dict]) -> list[dict]:
    shorts = {f["short_name"] for f in forms}
    out, codes = [], set()
    for i, v in enumerate(visits):
        code = re.sub(r"[^A-Z0-9_]", "", str(v.get("code") or f"V{i + 1}").upper())[:20] or f"V{i + 1}"
        while code in codes:
            code = f"{code[:17]}{i}"
        codes.add(code)

        def _int(x):
            try:
                return int(x or 0)
            except (TypeError, ValueError):
                return 0
        out.append({"code": code, "name": str(v.get("name"))[:120], "day_offset": _int(v.get("day_offset")),
                    "window_before": abs(_int(v.get("window_before"))), "window_after": abs(_int(v.get("window_after"))),
                    "is_randomization_visit": bool(v.get("is_randomization_visit")),
                    "forms": [s for s in (str(x).upper() for x in v.get("forms") or []) if s in shorts]})
    return out


def draft(text: str, instructions: str | None = None) -> tuple[str, list[dict], list[dict]]:
    engine = "parser"
    forms: list[dict] = []
    visits: list[dict] = []
    if llm.enabled():
        try:
            forms, visits = _with_ai(text, instructions)
            engine = llm.engine_name()
        except (llm.AIUnavailable, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            log.warning("AI CRF drafting failed, using parser: %s", exc)
    if not forms:
        forms, visits = _rule_based(text)
    for f in forms:
        f["name"] = str(f.get("name") or "Form")[:160]
        f["short_name"] = re.sub(r"[^A-Z0-9_]", "", str(f.get("short_name") or "FRM").upper())[:12] or "FRM"
        f["fields"] = [fd for fd in f.get("fields") or [] if isinstance(fd, dict) and fd.get("label")]
        for fd in f["fields"]:
            col = re.sub(r"[^A-Z0-9_]", "", str(fd.get("column_name") or f["short_name"]).upper())[:30] or "FLD"
            fd["column_name"] = col if col[0].isalpha() else ("F" + col)[:30]
            fd["label"] = str(fd["label"])[:300]
            fd["mandatory"] = bool(fd.get("mandatory"))
    return engine, enrich(forms), _clean_visits(visits, forms)
