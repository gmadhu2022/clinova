"""Field validation, derivations and edit checks (automatic system queries)."""
from __future__ import annotations

import re
from datetime import date
from typing import Optional

from ..models import EditCheck, FieldDef

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PARTIAL_DATE_RE = re.compile(r"^(\d{4}|UN|UK)-(\d{2}|UN|UK)-(\d{2}|UN|UK)$", re.I)
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def is_visible(fd: FieldDef, values: dict[str, Optional[str]]) -> bool:
    cond = fd.visible_if
    if not cond:
        return True
    other = values.get(cond.get("field", "")) or ""
    expected = cond.get("equals")
    if isinstance(expected, list):
        return any(e in other.split("|") for e in expected)
    return expected in other.split("|")


def validate_value(fd: FieldDef, value: Optional[str]) -> Optional[str]:
    """Return an error message if value is not acceptable for the field definition."""
    if value is None or value == "":
        return None
    t = fd.item_type
    if t == "NUMBER":
        try:
            num = float(value)
        except ValueError:
            return f"{fd.label}: enter a number"
        if fd.decimals is not None and "." in value and len(value.split(".")[1]) > fd.decimals:
            return f"{fd.label}: at most {fd.decimals} digits after the decimal point"
        if fd.size and len(value.split(".")[0].lstrip("-")) > fd.size:
            return f"{fd.label}: at most {fd.size} digits"
        if fd.min_value is not None and num < fd.min_value or fd.max_value is not None and num > fd.max_value:
            pass  # soft range -> query, not a hard error
    elif t == "DATE":
        if not DATE_RE.match(value):
            return f"{fd.label}: use the date picker (YYYY-MM-DD)"
        try:
            date.fromisoformat(value)
        except ValueError:
            return f"{fd.label}: not a valid calendar date"
    elif t == "PARTIAL_DATE":
        if not (DATE_RE.match(value) or PARTIAL_DATE_RE.match(value)):
            return f"{fd.label}: use YYYY-MM-DD, with UN for unknown parts"
    elif t == "TIME":
        if not TIME_RE.match(value):
            return f"{fd.label}: use 24-hour HH:MM"
    elif t in ("SELECT", "RADIO", "CHECKBOX", "YESNO"):
        allowed = {"Y", "N"} if t == "YESNO" else {i["code"] for i in (fd.code_list.items if fd.code_list else [])}
        parts = value.split("|") if t == "CHECKBOX" else [value]
        bad = [p for p in parts if allowed and p not in allowed]
        if bad:
            return f"{fd.label}: '{bad[0]}' is not an allowed option"
    elif t in ("TEXT", "TEXTAREA"):
        if fd.size and len(value) > fd.size:
            return f"{fd.label}: at most {fd.size} characters"
    return None


def formula_refs(formula: Optional[str]) -> list[str]:
    """Column names a derived formula reads (may live on other forms of the subject)."""
    if not formula or ":" not in formula:
        return []
    return [c for c in formula.split(":", 1)[1].split(",") if c]


def _age(dob: Optional[str], ref: Optional[str]) -> Optional[str]:
    if not dob or not DATE_RE.match(dob):
        return None
    try:
        b = date.fromisoformat(dob)
        r = date.fromisoformat(ref) if ref and DATE_RE.match(ref) else date.today()
    except ValueError:
        return None
    if r < b:
        return None
    return str(r.year - b.year - ((r.month, r.day) < (b.month, b.day)))


def derive(fd: FieldDef, values: dict[str, Optional[str]], ref_date: Optional[str]) -> Optional[str]:
    """Compute a derived field. `values` holds this form's values plus the subject's other forms.

    AGE:<DOB>,<ICF date>  age in completed years at the Informed Consent date (protocol definition);
                          falls back to the visit date, then today, until the ICF date is entered.
    AGE_FROM:<DOB>        age at the visit date.
    AGE_TODAY:<DOB>       age in completed years today (the day the page is saved).
    BMI:<weight>,<height> kg / m², one decimal.
    """
    f = fd.derived_formula or ""
    if f.startswith("AGE:"):
        cols = formula_refs(f)
        ref = values.get(cols[1]) if len(cols) > 1 else None
        return _age(values.get(cols[0]), ref if ref and DATE_RE.match(ref) else ref_date)
    if f.startswith("AGE_FROM:"):
        return _age(values.get(f.split(":", 1)[1]), ref_date)
    if f.startswith("AGE_TODAY:"):
        return _age(values.get(f.split(":", 1)[1]), None)
    if f.startswith("BMI:"):
        w_col, h_col = f.split(":", 1)[1].split(",")
        try:
            w = float(values.get(w_col) or "")
            h = float(values.get(h_col) or "") / 100
            return f"{w / (h * h):.1f}"
        except (ValueError, ZeroDivisionError):
            return None
    return None


def _num(v: Optional[str]) -> Optional[float]:
    try:
        return float(v) if v not in (None, "") else None
    except ValueError:
        return None


def _cmp(a: str, b: str, op: str) -> bool:
    na, nb = _num(a), _num(b)
    x, y = (na, nb) if na is not None and nb is not None else (a, b)
    return {"<": x < y, "<=": x <= y, ">": x > y, ">=": x >= y, "==": x == y, "!=": x != y}[op]


def run_check(chk: EditCheck, col: str, values: dict[str, Optional[str]]) -> bool:
    """Return True when the check FAILS (i.e. a query should be raised)."""
    v = values.get(col)
    p = chk.params or {}
    t = chk.check_type
    if t == "RANGE":
        n = _num(v)
        if n is None:
            return False
        lo, hi = p.get("min"), p.get("max")
        return (lo is not None and n < lo) or (hi is not None and n > hi)
    if t == "NOT_FUTURE":
        return bool(v and DATE_RE.match(v) and v > date.today().isoformat())
    if t == "COMPARE":
        other = values.get(p.get("other", ""))
        if not v or not other:
            return False
        return not _cmp(v, other, p.get("op", "<="))
    if t == "REQUIRED_IF":
        trigger = values.get(p.get("other", "")) or ""
        return p.get("equals") in trigger.split("|") and not v
    if t == "REGEX":
        return bool(v) and not re.fullmatch(p.get("pattern", ".*"), v)
    if t == "EITHER_OR":
        return not v and not values.get(p.get("other", ""))
    return False
