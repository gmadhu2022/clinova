"""Study setup extensions: dynamic workflow, query setup, lab pages, inward details, delegation log,
communication centre, visit attachments, CRF status, subject matrix and AI CRF drafting."""
from __future__ import annotations

import csv
import hashlib
import io
import os
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import ROLES, StudyCtx, confirm_signature, study_ctx
from ..models import (CodeList, FieldDef, FormDef, FormInstance, InwardShipment, KitType, LabRange, Query, QueryTemplate,
                      Site, StudyMember, StudyMessage, Subject, SubjectVisit, VisitAttachment, VisitDef)
from ..schemas import (CrfApplyIn, CrfDraftIn, DelegationIn, InwardIn, LabRangeIn, MessageIn, QueryTemplateIn, SignIn,
                       WorkflowIn)
from ..services import crf_ai, crf_templates
from ..services.mailer import send_mail
from .capture import _a, _fi, _subject
from .studies import _audit, ensure_design

router = APIRouter(prefix="/studies/{study_id}", tags=["Study setup (extended)"])
settings = get_settings()

DELEGABLE = ["Informed consent", "Eligibility assessment", "Randomization (IWRS)", "IP dispensing & accountability",
             "eCRF data entry", "Query resolution", "Adverse event assessment", "Source document maintenance",
             "Sample collection & shipment", "Vital signs / physical exam"]


# ----------------------------------------------------------------- dynamic workflow
@router.get("/workflow")
def get_workflow(ctx: StudyCtx = Depends(study_ctx)):
    return ctx.study.workflow or {"sdv": True, "pi_sign": True, "freeze": True}


@router.put("/workflow")
def put_workflow(body: WorkflowIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    new = {"sdv": body.sdv, "pi_sign": body.pi_sign, "freeze": body.freeze}
    _audit(db, ctx, "WORKFLOW_UPDATED", "study", ctx.study.id, old=ctx.study.workflow, new=new, reason=body.reason)
    ctx.study.workflow = new
    db.commit()
    return new


# ----------------------------------------------------------------- query setup
def qt_out(t: QueryTemplate) -> dict:
    return {"id": t.id, "category": t.category, "text": t.text, "is_active": t.is_active}


@router.get("/query-templates")
def list_templates(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return [qt_out(t) for t in db.execute(select(QueryTemplate).where(QueryTemplate.study_id == ctx.study.id).order_by(QueryTemplate.category, QueryTemplate.id)).scalars()]


@router.post("/query-templates", status_code=201)
def create_template(body: QueryTemplateIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    t = QueryTemplate(study_id=ctx.study.id, **body.model_dump())
    db.add(t)
    db.flush()
    _audit(db, ctx, "QUERY_TEMPLATE_CREATED", "query_template", t.id, new=body.text)
    db.commit()
    return qt_out(t)


@router.put("/query-templates/{tid}")
def update_template(tid: int, body: QueryTemplateIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    t = db.get(QueryTemplate, tid)
    if not t or t.study_id != ctx.study.id:
        raise HTTPException(404, "Template not found")
    _audit(db, ctx, "QUERY_TEMPLATE_UPDATED", "query_template", t.id, old=t.text, new=body.text)
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    db.commit()
    return qt_out(t)


# ----------------------------------------------------------------- lab pages declaration
def lr_out(r: LabRange, db: Session) -> dict:
    f = db.get(FieldDef, r.field_id)
    site = db.get(Site, r.site_id) if r.site_id else None
    return {"id": r.id, "field_id": r.field_id, "field": f.column_name if f else None, "label": f.label if f else None,
            "site_id": r.site_id, "site": f"{site.site_number} - {site.name}" if site else "All sites", "sex": r.sex,
            "low": r.low, "high": r.high, "unit": r.unit or (f.unit if f else None), "lab_name": r.lab_name}


@router.get("/lab-ranges")
def list_lab_ranges(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(LabRange).where(LabRange.study_id == ctx.study.id).order_by(LabRange.field_id, LabRange.site_id)).scalars()
    return [lr_out(r, db) for r in rows]


@router.post("/lab-ranges", status_code=201)
def create_lab_range(body: LabRangeIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    f = db.get(FieldDef, body.field_id)
    if not f or db.get(FormDef, f.form_id).study_id != ctx.study.id or f.item_type != "NUMBER":
        raise HTTPException(400, "Choose a numeric field of this study")
    r = LabRange(study_id=ctx.study.id, **body.model_dump())
    db.add(r)
    db.flush()
    _audit(db, ctx, "LAB_RANGE_CREATED", "lab_range", r.id, field=f.column_name, new=f"{body.sex} {body.low}-{body.high} site={body.site_id or 'ALL'}")
    db.commit()
    return lr_out(r, db)


@router.delete("/lab-ranges/{rid}")
def delete_lab_range(rid: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    r = db.get(LabRange, rid)
    if not r or r.study_id != ctx.study.id:
        raise HTTPException(404, "Range not found")
    _audit(db, ctx, "LAB_RANGE_DELETED", "lab_range", r.id, old=f"{r.sex} {r.low}-{r.high}")
    db.delete(r)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- inward details
@router.get("/inward")
def list_inward(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    show = ctx.unblinded or (ctx.can("iwrs.manage") and ctx.study.status == "DESIGN")
    rows = db.execute(select(InwardShipment).where(InwardShipment.study_id == ctx.study.id).order_by(InwardShipment.id.desc())).scalars()
    return [{"id": r.id, "kit_type": db.get(KitType, r.kit_type_id).name if show else "Blinded", "batch_number": r.batch_number,
             "quantity": r.quantity, "manufacturer": r.manufacturer, "manufactured_on": r.manufactured_on, "expiry_on": r.expiry_on,
             "received_on": r.received_on, "remarks": r.remarks} for r in rows]


@router.post("/inward", status_code=201)
def create_inward(body: InwardIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("iwrs.manage")
    kt = db.get(KitType, body.kit_type_id)
    if not kt or kt.study_id != ctx.study.id:
        raise HTTPException(400, "Unknown kit definition")
    r = InwardShipment(study_id=ctx.study.id, received_by=ctx.user.id, **body.model_dump())
    db.add(r)
    db.flush()
    _audit(db, ctx, "IP_INWARD", "inward", r.id, new=f"{body.quantity} x {kt.name} batch {body.batch_number} exp {body.expiry_on}")
    db.commit()
    return {"id": r.id}


# ----------------------------------------------------------------- delegation log
@router.get("/delegation")
def delegation_log(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(StudyMember).where(StudyMember.study_id == ctx.study.id, StudyMember.role.in_(("CRC", "INVESTIGATOR", "UNBLINDED_PHARMACIST")))
                      .order_by(StudyMember.site_id, StudyMember.id)).scalars()
    return {"tasks": DELEGABLE, "rows": [{
        "member_id": m.id, "name": m.user.full_name, "email": m.user.email, "phone": m.user.phone, "role": ROLES.get(m.role, m.role),
        "site": f"{m.site.site_number} - {m.site.name}" if m.site else "All sites", "tasks": m.delegated_tasks or [],
        "start": m.delegation_start, "signed_at": m.delegation_signed_at, "signed_by": m.delegation_signed_by, "is_active": m.is_active,
    } for m in rows]}


@router.put("/delegation/{member_id}")
def set_delegation(member_id: int, body: DelegationIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    if not (ctx.can("team.manage") or "INVESTIGATOR" in ctx.roles):
        raise HTTPException(403, "Only the study administrator or the investigator can delegate duties")
    m = db.get(StudyMember, member_id)
    if not m or m.study_id != ctx.study.id:
        raise HTTPException(404, "Member not found")
    bad = [t for t in body.delegated_tasks if t not in DELEGABLE]
    if bad:
        raise HTTPException(400, f"Unknown task: {bad[0]}")
    _audit(db, ctx, "DELEGATION_UPDATED", "study_member", m.id, field=m.user.email, old=m.delegated_tasks, new=body.delegated_tasks)
    m.delegated_tasks, m.delegation_start = body.delegated_tasks, body.delegation_start
    m.delegation_signed_at = m.delegation_signed_by = None  # changes need a fresh PI signature
    db.commit()
    return {"ok": True}


@router.post("/delegation/{member_id}/sign")
def sign_delegation(member_id: int, body: SignIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    if "INVESTIGATOR" not in ctx.roles:
        raise HTTPException(403, "The principal investigator signs the delegation log")
    confirm_signature(ctx.user, body.password)
    m = db.get(StudyMember, member_id)
    if not m or m.study_id != ctx.study.id:
        raise HTTPException(404, "Member not found")
    m.delegation_signed_at, m.delegation_signed_by = datetime.now(timezone.utc), ctx.user.full_name
    _audit(db, ctx, "DELEGATION_SIGNED", "study_member", m.id, field=m.user.email, new=m.delegated_tasks,
           reason="PI authorisation of delegated duties")
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- communication centre
@router.get("/messages")
def list_messages(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(StudyMessage).where(StudyMessage.study_id == ctx.study.id).order_by(StudyMessage.id.desc()).limit(100)).scalars()
    out = []
    for r in rows:
        if r.to_role and r.to_role not in ctx.roles and r.sender_id != ctx.user.id and not ctx.user.is_superuser:
            continue
        if r.site_id and ctx.site_ids is not None and r.site_id not in ctx.site_ids:
            continue
        out.append({"id": r.id, "text": r.text, "sender": r.sender.full_name if r.sender else "System", "to_role": r.to_role,
                    "to": ROLES.get(r.to_role, "Whole study team") if r.to_role else "Whole study team", "created_at": r.created_at,
                    "mine": r.sender_id == ctx.user.id})
    return out


@router.post("/messages", status_code=201)
def post_message(body: MessageIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    if body.to_role and body.to_role not in ROLES:
        raise HTTPException(400, "Unknown role")
    msg = StudyMessage(study_id=ctx.study.id, sender_id=ctx.user.id, to_role=body.to_role, site_id=body.site_id, text=body.text)
    db.add(msg)
    sent = 0
    if body.email:
        q = select(StudyMember).where(StudyMember.study_id == ctx.study.id, StudyMember.is_active)
        if body.to_role:
            q = q.where(StudyMember.role == body.to_role)
        seen = set()
        for m in db.execute(q).scalars():
            if m.user_id in seen or m.user_id == ctx.user.id or (body.site_id and m.site_id not in (None, body.site_id)):
                continue
            seen.add(m.user_id)
            send_mail(db, m.user.email, f"[{ctx.study.code}] Message from {ctx.user.full_name}",
                      f"{body.text}\n\n— sent via the Clinova communication centre\n{settings.frontend_url}")
            sent += 1
    db.commit()
    return {"id": msg.id, "emailed": sent}


# ----------------------------------------------------------------- visit attachments
def _visit(db: Session, ctx: StudyCtx, sv_id: int) -> SubjectVisit:
    sv = db.get(SubjectVisit, sv_id)
    if not sv:
        raise HTTPException(404, "Visit not found")
    _subject(db, ctx, sv.subject_id)
    return sv


@router.get("/visits/{sv_id}/attachments")
def list_attachments(sv_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _visit(db, ctx, sv_id)
    rows = db.execute(select(VisitAttachment).where(VisitAttachment.subject_visit_id == sv_id, VisitAttachment.is_deleted.is_(False))
                      .order_by(VisitAttachment.id.desc())).scalars()
    return [{"id": r.id, "filename": r.filename, "description": r.description, "size_bytes": r.size_bytes, "sha256": r.sha256,
             "created_at": r.created_at} for r in rows]


@router.post("/visits/{sv_id}/attachments", status_code=201)
async def upload_attachment(sv_id: int, description: str = Form(""), file: UploadFile = File(...),
                            ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    sv = _visit(db, ctx, sv_id)
    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "File exceeds 20 MB")
    os.makedirs(os.path.join(settings.upload_dir, "visits"), exist_ok=True)
    path = os.path.join(settings.upload_dir, "visits", f"{uuid.uuid4().hex}_{os.path.basename(file.filename or 'file')}")
    with open(path, "wb") as fh:
        fh.write(data)
    a = VisitAttachment(subject_visit_id=sv.id, filename=file.filename or "file", description=description or None, stored_path=path,
                        size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), uploaded_by=ctx.user.id)
    db.add(a)
    db.flush()
    _a(db, ctx, "ATTACHMENT_ADDED", "subject_visit", sv.id, sv.subject_id, field="attachment", new=f"{a.filename} ({a.sha256[:12]})")
    db.commit()
    return {"id": a.id}


@router.get("/attachments/{att_id}/download")
def download_attachment(att_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    a = db.get(VisitAttachment, att_id)
    if not a or a.is_deleted:
        raise HTTPException(404, "Attachment not found")
    _visit(db, ctx, a.subject_visit_id)
    return FileResponse(a.stored_path, filename=a.filename)


@router.delete("/attachments/{att_id}")
def delete_attachment(att_id: int, reason: str, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    a = db.get(VisitAttachment, att_id)
    if not a or a.is_deleted:
        raise HTTPException(404, "Attachment not found")
    sv = _visit(db, ctx, a.subject_visit_id)
    if len(reason.strip()) < 3:
        raise HTTPException(400, "A reason is required")
    a.is_deleted = True  # retained for the record
    _a(db, ctx, "ATTACHMENT_REMOVED", "subject_visit", sv.id, sv.subject_id, field="attachment", old=a.filename, reason=reason)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- query report (page-wise) CSV
@router.get("/forms/{fi_id}/queries.csv")
def form_queries_csv(fi_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    fi = _fi(db, ctx, fi_id)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Field", "Query description", "Query status", "Response", "Created by", "Created"])
    for q in db.execute(select(Query).where(Query.form_instance_id == fi.id).order_by(Query.id)).scalars():
        resp = " | ".join(m.text for m in q.messages if m.action == "RESPOND")
        creator = q.messages[0].author.full_name if q.messages and q.messages[0].author else "System"
        w.writerow([q.field.label if q.field else "Form", q.text, q.status, resp, creator, q.created_at])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="query_report_{fi.id}.csv"'})


# ----------------------------------------------------------------- subject matrix
LEGEND_ORDER = ["QUERY_DM", "QUERY_CRA", "INCOMPLETE", "SUBMITTED", "SDV", "PI_REVIEWED", "LOCKED"]


@router.get("/subject-matrix")
def subject_matrix(site_id: Optional[int] = None, status: Optional[str] = None, screening: Optional[str] = None,
                   initials: Optional[str] = None, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    visits = db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id).order_by(VisitDef.sequence)).scalars().all()
    q = select(Subject).where(Subject.study_id == ctx.study.id).order_by(Subject.screening_number)
    if site_id:
        q = q.where(Subject.site_id == site_id)
    if status:
        q = q.where(Subject.status == status)
    if screening:
        q = q.where(Subject.screening_number.ilike(f"%{screening}%"))
    if initials:
        q = q.where(Subject.initials.ilike(f"%{initials}%"))
    if ctx.site_ids is not None:
        q = q.where(Subject.site_id.in_(ctx.site_ids))
    rows = []
    for s in db.execute(q).scalars():
        cells = {}
        for sv in s.visits:
            st = [f.status for f in sv.forms]
            open_q = db.execute(select(Query.origin).where(Query.form_instance_id.in_([f.id for f in sv.forms] or [-1]),
                                                           Query.status.in_(("OPEN", "REOPENED")))).scalars().all()
            if any(o == "CRA" for o in open_q):
                code = "QUERY_CRA"
            elif open_q:
                code = "QUERY_DM"
            elif st and all(x == "LOCKED" for x in st):
                code = "LOCKED"
            elif st and all(x in ("SIGNED", "FROZEN", "LOCKED") for x in st):
                code = "PI_REVIEWED"
            elif st and all(x in ("SDV", "SIGNED", "FROZEN", "LOCKED") for x in st):
                code = "SDV"
            elif st and all(x in ("SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED") for x in st):
                code = "SUBMITTED"
            else:
                code = "INCOMPLETE"
            if sv.status == "NOT_DONE":
                code = "NOT_DONE"
            first = sorted(sv.forms, key=lambda f: next((vf.sequence for vf in sv.visit_def.forms if vf.form_id == f.form_id), 999))
            cells.setdefault(str(sv.visit_def_id), {"status": code, "subject_visit_id": sv.id, "first_form_id": first[0].id if first else None,
                                                    "visit_date": sv.visit_date, "count": 0})
            cells[str(sv.visit_def_id)]["count"] += 1
        rows.append({"id": s.id, "screening_number": s.screening_number, "initials": s.initials, "status": s.status,
                     "site": f"{s.site.site_number} - {s.site.name}", "randomization_number": s.randomization_number, "cells": cells})
    return {"visits": [{"id": v.id, "code": v.code, "name": v.name} for v in visits], "rows": rows}


# ----------------------------------------------------------------- CRF status
@router.get("/design/crf-status")
def crf_status(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    forms = db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id, FormDef.is_dropped.is_(False)).order_by(FormDef.sequence)).scalars().all()
    visits = db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id).order_by(VisitDef.sequence)).scalars().all()
    out = []
    for f in forms:
        counts = Counter(db.execute(select(FormInstance.status).where(FormInstance.form_id == f.id)).scalars())
        out.append({"id": f.id, "name": f.name, "short_name": f.short_name, "design_status": f.design_status, "version": f.version,
                    "fields": len(f.fields), "mandatory": sum(1 for x in f.fields if x.mandatory),
                    "visits": [v.code for v in visits if any(vf.form_id == f.id for vf in v.forms)],
                    "instances": dict(counts), "total": sum(counts.values())})
    return out


# ----------------------------------------------------------------- AI CRF drafting & template library
@router.post("/design/ai/draft", summary="Draft forms and visits from protocol text (Groq AI or parser)")
def ai_draft(body: CrfDraftIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("design.edit")
    engine, forms, visits = crf_ai.draft(body.text, body.instructions)
    existing = {f.short_name for f in db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id)).scalars()}
    existing_v = {v.code for v in db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id)).scalars()}
    for f in forms:
        f["exists"] = f["short_name"] in existing
    for v in visits:
        v["exists"] = v["code"] in existing_v
    _audit(db, ctx, "AI_CRF_DRAFT", "study", ctx.study.id, new=f"{len(forms)} forms, {len(visits)} visits via {engine}")
    db.commit()
    return {"engine": engine, "forms": forms, "visits": visits}


@router.get("/design/templates", summary="Standard CRF template library")
def crf_template_library(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    existing = {f.short_name for f in db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id)).scalars()}
    existing_v = {v.code for v in db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id)).scalars()}
    cat = crf_templates.catalogue()
    for t in cat["templates"]:
        t["exists"] = t["short_name"] in existing
    for v in cat["schedule"]:
        v["exists"] = v["code"] in existing_v
    return cat


def _option_items(options: list[str]) -> list[dict]:
    items, codes = [], set()
    for o in options:
        code = re.sub(r"[^A-Z0-9]", "", o.upper())[:8] or "OPT"
        while code in codes:
            code = code[:6] + str(len(codes))
        codes.add(code)
        items.append({"code": code, "label": o})
    return items


def _code_for(value, item_type: str, items: list[dict]) -> Optional[str]:
    """Translate an option label ("Other", "No") or code into the stored option code."""
    if value in (None, ""):
        return None
    v = str(value).strip()
    if item_type == "YESNO":
        return {"YES": "Y", "Y": "Y", "TRUE": "Y", "NO": "N", "N": "N", "FALSE": "N"}.get(v.upper(), v.upper()[:1])
    for i in items:
        if v.lower() in (i["code"].lower(), i["label"].lower()):
            return i["code"]
    return v


@router.post("/design/ai/apply", status_code=201, summary="Create reviewed draft / template forms and visits")
def ai_apply(body: CrfApplyIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    from ..models import VisitForm

    ctx.require("design.edit")
    ensure_design(ctx)
    forms_in = [f for f in body.forms if f.include]
    study_cols = set(db.execute(select(FieldDef.column_name).join(FormDef, FormDef.id == FieldDef.form_id)
                                .where(FormDef.study_id == ctx.study.id)).scalars())
    study_cols |= {fd.column_name.upper() for df in forms_in for fd in df.fields if fd.include}
    created, linked = [], []
    seq = (db.execute(select(func.max(FormDef.sequence)).where(FormDef.study_id == ctx.study.id)).scalar() or 0) + 10
    for df in forms_in:
        short = re.sub(r"[^A-Z0-9_]", "", df.short_name.upper())[:12]
        if not short:
            raise HTTPException(400, f"Form {df.name}: enter a CRF short name")
        if db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id, FormDef.short_name == short)).scalar():
            raise HTTPException(409, f"CRF short name {short} already exists — rename it or untick the form")
        form = FormDef(study_id=ctx.study.id, name=df.name, short_name=short, sequence=seq, is_repeating=df.is_repeating,
                       form_type="LOG" if df.is_repeating else "SIMPLE",
                       description="Created from the template library / AI draft — review before approval")
        db.add(form)
        db.flush()
        seq += 10
        used: set[str] = set()
        made: dict[str, tuple[FieldDef, list[dict]]] = {}
        pending_vis: list[tuple[FieldDef, dict]] = []
        for i, fd in enumerate([x for x in df.fields if x.include]):
            col = re.sub(r"[^A-Z0-9_]", "", fd.column_name.upper())[:30] or f"{short}F{i}"
            if not col[0].isalpha():
                col = ("F" + col)[:30]
            while col in used:
                col = col[:27] + str(i)
            used.add(col)
            itype = fd.item_type if fd.item_type in crf_ai.TYPES else "TEXT"
            cl_id, items = None, []
            if itype in ("SELECT", "RADIO", "CHECKBOX"):
                if not fd.options:
                    itype = "TEXT"
                else:
                    items = _option_items(fd.options)
                    cl = CodeList(study_id=ctx.study.id, name=f"{short}_{col}"[:60], items=items)
                    db.add(cl)
                    db.flush()
                    cl_id = cl.id
            formula = fd.derived_formula
            if formula:
                kind, _, args = formula.partition(":")
                cols = [c for c in args.split(",") if c]
                if kind == "AGE" and len(cols) == 2 and cols[1] not in study_cols:
                    formula = f"AGE_FROM:{cols[0]}"  # no Informed Consent date in this study: age at the visit date
                if not cols or cols[0] not in study_cols or (kind == "BMI" and (len(cols) != 2 or cols[1] not in study_cols)):
                    formula = None
            autofill = fd.autofill if fd.autofill in crf_ai.AUTOFILL else None
            row = FieldDef(form_id=form.id, sequence=(i + 1) * 10, column_name=col, label=fd.label, item_type=itype,
                           mandatory=fd.mandatory and not formula, unit=fd.unit or None, code_list_id=cl_id,
                           size=fd.size or (200 if itype == "TEXT" else 1000 if itype == "TEXTAREA" else None),
                           decimals=fd.decimals, derived_formula=formula, autofill=autofill,
                           deviation_if=_code_for(fd.deviation_if, itype, items) if itype in ("YESNO", "RADIO", "SELECT") else None,
                           help_text=fd.help_text, min_value=fd.min_value, max_value=fd.max_value)
            db.add(row)
            made[col] = (row, items)
            if fd.visible_if and fd.visible_if.get("field"):
                pending_vis.append((row, fd.visible_if))
        for row, vis in pending_vis:
            trig = made.get(str(vis["field"]).upper())
            if trig:
                row.visible_if = {"field": trig[0].column_name, "equals": _code_for(vis.get("equals"), trig[0].item_type, trig[1])}
        _audit(db, ctx, "FORM_CREATED", "form_def", form.id, new=f"{form.short_name} {form.name} ({len(made)} fields, template/AI)")
        created.append(form.short_name)
    db.flush()
    by_short = {f.short_name: f for f in db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id)).scalars()}
    vseq = (db.execute(select(func.max(VisitDef.sequence)).where(VisitDef.study_id == ctx.study.id)).scalar() or 0) + 10
    for dv in [v for v in body.visits if v.include]:
        code = re.sub(r"[^A-Z0-9_]", "", dv.code.upper())[:20]
        if not code:
            continue
        v = db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id, VisitDef.code == code)).scalar()
        if not v:
            v = VisitDef(study_id=ctx.study.id, code=code, name=dv.name, sequence=vseq, day_offset=dv.day_offset,
                         window_before=dv.window_before, window_after=dv.window_after,
                         is_randomization_visit=dv.is_randomization_visit)
            db.add(v)
            db.flush()
            vseq += 10
            _audit(db, ctx, "VISIT_CREATED", "visit_def", v.id, new=f"{code} {dv.name}")
        have = {vf.form_id for vf in v.forms}
        n = len(v.forms)
        for sname in dv.forms:
            fm = by_short.get(sname.upper())
            if fm and fm.id not in have:
                n += 1
                db.add(VisitForm(visit_def_id=v.id, form_id=fm.id, sequence=n * 10))
                have.add(fm.id)
                linked.append(f"{code}:{fm.short_name}")
    if linked:
        _audit(db, ctx, "SCHEDULE_UPDATED", "study", ctx.study.id, new=", ".join(linked)[:2000])
    db.commit()
    return {"created": created, "linked": linked}


# ----------------------------------------------------------------- print: whole visit
@router.get("/visits/{sv_id}/print")
def print_visit(sv_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    from .capture import form_detail

    sv = _visit(db, ctx, sv_id)
    order = {vf.form_id: vf.sequence for vf in sv.visit_def.forms}
    _a(db, ctx, "CRF_PRINTED", "subject_visit", sv.id, sv.subject_id, new=sv.visit_def.name)
    db.commit()
    return [form_detail(fi, ctx, db) for fi in sorted(sv.forms, key=lambda f: order.get(f.form_id, 999))]
