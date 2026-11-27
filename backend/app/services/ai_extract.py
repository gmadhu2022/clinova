"""AI-assisted eCRF entry: extract field values from source-document text.

With GROQ_API_KEY set, the Groq-hosted model reads the source notes and proposes a value for
each field. Without a key, a rule-based extractor matches "Label: value" lines.
Proposals are never saved automatically: the CRC reviews each one and saves the
form, so the audit trail records a human as the author of every value (source=AI).
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime
from typing import Optional

from . import llm
from ..models import FieldDef, FormDef

log = logging.getLogger("clinova.ai")

def _field_spec(fd: FieldDef) -> dict:
    spec = {"column_name": fd.column_name, "label": fd.label, "type": fd.item_type}
    if fd.unit:
        spec["unit"] = fd.unit
    if fd.item_type == "YESNO":
        spec["options"] = [{"code": "Y", "label": "Yes"}, {"code": "N", "label": "No"}]
    elif fd.code_list:
        spec["options"] = fd.code_list.items
    return spec


def _with_ai(form: FormDef, fields: list[FieldDef], source: str) -> list[dict]:
    system = (
        "You assist a clinical research coordinator with eCRF data entry in a 21 CFR Part 11 EDC. Read the source "
        "document and propose a value for each field of the case report form. Use only facts stated in the source; "
        "omit a field entirely when the source does not state it. Never guess. Format values as: DATE -> YYYY-MM-DD, "
        "TIME -> HH:MM (24h), NUMBER -> digits only in the field's unit, SELECT/RADIO/YESNO -> the option code, "
        "CHECKBOX -> option codes joined with '|'. Give a confidence from 0 to 1 and quote the exact source text you "
        'relied on as evidence. Reply with JSON only: {"values": [{"column_name": str, "value": str, '
        '"confidence": number, "evidence": str}]}'
    )
    user = (f"Form: {form.name}\nFields:\n{json.dumps([_field_spec(f) for f in fields], indent=1)}\n\n"
            f"<source_document>\n{source}\n</source_document>")
    data = llm.chat_json(system, user, max_tokens=4000)
    out = []
    for v in data.get("values") or []:
        if isinstance(v, dict) and v.get("column_name") and v.get("value") not in (None, ""):
            try:
                conf = float(v.get("confidence", 0.7))
            except (TypeError, ValueError):
                conf = 0.7
            out.append({"column_name": str(v["column_name"]).upper(), "value": str(v["value"]),
                        "confidence": max(0.0, min(conf, 1.0)), "evidence": str(v.get("evidence") or "")[:500]})
    return out


def _norm_date(s: str) -> Optional[str]:
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d-%b-%Y", "%d %b %Y", "%d %B %Y", "%m/%d/%Y"):
        try:
            return datetime.strptime(s.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _rule_based(fields: list[FieldDef], source: str) -> list[dict]:
    lines = [ln.strip() for ln in source.splitlines() if ln.strip()]
    out = []
    for fd in fields:
        if fd.item_type == "HEADER":
            continue
        keys = {fd.label.lower().rstrip(" :?*"), fd.column_name.lower()}
        short = re.sub(r"\(.*?\)", "", fd.label).strip().lower()
        keys.add(short)
        for ln in lines:
            m = re.match(r"^(.{2,120}?)\s*[:=\-–]\s*(.+)$", ln)
            if not m or m.group(1).strip().lower() not in keys:
                continue
            raw = m.group(2).strip()
            val: Optional[str] = raw
            if fd.item_type == "DATE":
                val = _norm_date(raw)
            elif fd.item_type == "NUMBER":
                n = re.search(r"-?\d+(\.\d+)?", raw)
                val = n.group(0) if n else None
            elif fd.item_type == "YESNO":
                val = "Y" if raw.lower().startswith("y") else "N" if raw.lower().startswith("n") else None
            elif fd.item_type in ("SELECT", "RADIO") and fd.code_list:
                val = next((i["code"] for i in fd.code_list.items
                            if raw.lower() in (i["code"].lower(), i["label"].lower())), None)
            if val:
                out.append({"column_name": fd.column_name, "value": val, "confidence": 0.6, "evidence": ln})
            break
    return out


def extract(form: FormDef, fields: list[FieldDef], source: str) -> tuple[str, list[dict]]:
    if llm.enabled():
        try:
            return llm.engine_name(), _with_ai(form, fields, source)
        except llm.AIUnavailable as exc:  # network / quota / bad output: fall back, never block data entry
            log.warning("AI extraction failed, using rule-based extractor: %s", exc)
    return "rules", _rule_based(fields, source)
