"""Data capture: subjects, IWRS randomization, visits, eCRF entry, AI-assisted entry and review workflow."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query as Q
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..database import get_db
from ..deps import StudyCtx, confirm_signature, study_ctx
from ..models import (AuditLog, Deviation, ESignature, FieldDef, FormComment, FormDef, FormInstance, ItemData, Query, QueryMessage,
                      Site, Subject, SubjectVisit, VisitDef)
from ..schemas import (AIExtractIn, ClearFormIn, CommentIn, FormSaveIn, ReviewIn, SubjectIn, SubjectStatusIn, VisitActivateIn, VisitUpdateIn)
from ..security import signature_manifest_hash
from ..services import ai_extract
from ..services.edit_checks import derive, formula_refs, is_visible, run_check, validate_value
from ..services.randomization import randomize_subject
from .design import field_out

router = APIRouter(prefix="/studies/{study_id}", tags=["Data capture"])

DONE = ("SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED")
OPEN_Q = ("OPEN", "REOPENED")
ACTIVE_Q = ("OPEN", "RESPONDED", "REOPENED")


def _now():
    return datetime.now(timezone.utc)


def _capture_allowed(ctx: StudyCtx):
    if ctx.study.status not in ("UAT", "LIVE"):
        env = {"DESIGN": "the design environment", "LOCKED": "a locked database"}.get(ctx.study.status, ctx.study.status)
        raise HTTPException(409, f"Data entry is not possible in {env}. Release the study to UAT or Production first.")


def _subject(db: Session, ctx: StudyCtx, subject_id: int) -> Subject:
    s = db.get(Subject, subject_id)
    if not s or s.study_id != ctx.study.id:
        raise HTTPException(404, "Subject not found")
    ctx.check_site(s.site_id)
    return s


def _fi(db: Session, ctx: StudyCtx, fi_id: int) -> FormInstance:
    fi = db.get(FormInstance, fi_id)
    if not fi:
        raise HTTPException(404, "Form not found")
    _subject(db, ctx, fi.subject_id)
    return fi


def _a(db, ctx: StudyCtx, action, entity, eid, subject_id=None, **kw):
    audit.record(db, user=ctx.user, action=action, entity_type=entity, entity_id=eid, study_id=ctx.study.id,
                 subject_id=subject_id, ip=ctx.ip, **kw)


# ============================================================== subjects
def _counts_out(rows) -> dict:
    """Totals plus the system (edit check) / user (DM, CRA, medical) split shown on the CRF Section table."""
    out = {"open": 0, "answered": 0, "closed": 0, "system_open": 0, "user_open": 0, "system_answered": 0, "user_answered": 0}
    for status, origin, n in rows:
        key = {"OPEN": "open", "REOPENED": "open", "RESPONDED": "answered", "CLOSED": "closed"}.get(status)
        if not key:
            continue
        out[key] += n
        if key != "closed":
            out[("system_" if origin == "SYSTEM" else "user_") + key] += n
    return out


def _query_counts(db: Session, **where) -> dict:
    q = select(Query.status, Query.origin, func.count()).group_by(Query.status, Query.origin)
    for k, v in where.items():
        q = q.where(getattr(Query, k) == v)
    return _counts_out(db.execute(q).all())


def subject_summary(s: Subject, ctx: StudyCtx, db: Session) -> dict:
    fis = db.execute(select(FormInstance.status).where(FormInstance.subject_id == s.id)).scalars().all()
    total = len(fis)
    return {
        "id": s.id, "screening_number": s.screening_number, "initials": s.initials, "status": s.status, "gender": s.gender,
        "site_id": s.site_id, "site": f"{s.site.site_number} - {s.site.name}", "is_test": s.is_test,
        "randomization_number": s.randomization_number,
        "arm": (s.arm.name if s.arm else None) if ctx.unblinded else ("Blinded" if s.arm_id else None),
        "kit_number": s.kit.kit_number if s.kit else None, "randomized_at": s.randomized_at, "created_at": s.created_at,
        "forms_total": total, "forms_done": sum(1 for x in fis if x in DONE),
        "forms_locked": sum(1 for x in fis if x == "LOCKED"),
        "progress": round(100 * sum(1 for x in fis if x in DONE) / total) if total else 0,
        "queries": _query_counts(db, subject_id=s.id),
    }


@router.get("/subjects")
def list_subjects(site_id: Optional[int] = None, status: Optional[str] = None, q: Optional[str] = None,
                  ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    stmt = select(Subject).where(Subject.study_id == ctx.study.id).order_by(Subject.id.desc())
    if site_id:
        stmt = stmt.where(Subject.site_id == site_id)
    if status:
        stmt = stmt.where(Subject.status == status)
    if q:
        like = f"%{q.upper()}%"
        stmt = stmt.where(func.upper(Subject.screening_number).like(like) | func.upper(Subject.initials).like(like))
    if ctx.site_ids is not None:
        stmt = stmt.where(Subject.site_id.in_(ctx.site_ids))
    return [subject_summary(s, ctx, db) for s in db.execute(stmt).scalars()]


def _activate(db: Session, ctx: StudyCtx, s: Subject, v: VisitDef) -> SubjectVisit:
    occ = 1
    if v.visit_type == "UNSCHEDULED":
        occ = 1 + db.execute(select(func.count()).where(SubjectVisit.subject_id == s.id, SubjectVisit.visit_def_id == v.id)).scalar()
    elif db.execute(select(SubjectVisit).where(SubjectVisit.subject_id == s.id, SubjectVisit.visit_def_id == v.id)).scalar():
        raise HTTPException(409, f"{v.name} is already active for this subject")
    sv = SubjectVisit(subject_id=s.id, visit_def_id=v.id, occurrence=occ)
    db.add(sv)
    db.flush()
    for vf in v.forms:
        db.add(FormInstance(subject_visit_id=sv.id, subject_id=s.id, form_id=vf.form_id))
    _a(db, ctx, "VISIT_ACTIVATED", "subject_visit", sv.id, s.id, new=f"{v.code} #{occ}")
    db.flush()
    return sv


@router.post("/subjects", status_code=201)
def create_subject(body: SubjectIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("subject.create")
    _capture_allowed(ctx)
    site = db.get(Site, body.site_id)
    if not site or site.study_id != ctx.study.id:
        raise HTTPException(400, "Site does not belong to this study")
    ctx.check_site(site.id)
    if site.status != "ACTIVE":
        raise HTTPException(409, "Site is not active for enrollment")
    prefix = f"{ctx.study.number}{site.site_number}S"
    last = db.execute(select(func.max(Subject.screening_number)).where(Subject.screening_number.like(f"{prefix}%"))).scalar()
    seq = int(last[len(prefix):]) + 1 if last else 1
    s = Subject(study_id=ctx.study.id, site_id=site.id, screening_number=f"{prefix}{seq:03d}",
                initials=body.initials.upper(), gender=body.gender, comments=body.comments,
                is_test=ctx.study.status == "UAT", created_by=ctx.user.id)
    db.add(s)
    db.flush()
    _a(db, ctx, "SUBJECT_CREATED", "subject", s.id, s.id, new=f"{s.screening_number} ({s.initials}) site {site.site_number}")
    first = db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id, VisitDef.visit_type == "SCHEDULED")
                       .order_by(VisitDef.sequence).limit(1)).scalar()
    if first:
        _activate(db, ctx, s, first)
    db.commit()
    db.refresh(s)
    return subject_summary(s, ctx, db)


def visit_out(sv: SubjectVisit, db: Session) -> dict:
    fis = sorted(sv.forms, key=lambda x: next((vf.sequence for vf in sv.visit_def.forms if vf.form_id == x.form_id), 999))
    statuses = [f.status for f in fis]
    n = len(fis) or 1

    def stage(st: tuple[str, ...]) -> str:
        hit = sum(1 for x in statuses if x in st)
        return "DONE" if fis and hit == len(fis) else ("PARTIAL" if hit else "WAITING")

    return {
        "id": sv.id, "visit_def_id": sv.visit_def_id, "code": sv.visit_def.code, "name": sv.visit_def.name,
        "occurrence": sv.occurrence, "status": sv.status, "visit_date": sv.visit_date, "not_done_reason": sv.not_done_reason,
        "is_randomization_visit": sv.visit_def.is_randomization_visit,
        "progress": round(100 * sum(1 for x in statuses if x in DONE) / n),
        "stages": {"submitted": stage(DONE), "sdv": stage(("SDV", "SIGNED", "FROZEN", "LOCKED")),
                   "signed": stage(("SIGNED", "FROZEN", "LOCKED")), "frozen": stage(("FROZEN", "LOCKED")), "locked": stage(("LOCKED",))},
        "queries": _query_counts_visit(db, sv.id),
        "forms": [{"id": f.id, "form_id": f.form_id, "name": f.form.name, "short_name": f.form.short_name,
                   "status": f.status, "queries": _query_counts(db, form_instance_id=f.id)} for f in fis],
    }


def _query_counts_visit(db: Session, sv_id: int) -> dict:
    ids = select(FormInstance.id).where(FormInstance.subject_visit_id == sv_id)
    return _counts_out(db.execute(select(Query.status, Query.origin, func.count()).where(Query.form_instance_id.in_(ids))
                                  .group_by(Query.status, Query.origin)).all())


@router.get("/subjects/{subject_id}")
def get_subject(subject_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    s = _subject(db, ctx, subject_id)
    out = subject_summary(s, ctx, db)
    active = sorted(s.visits, key=lambda v: (v.visit_def.sequence, v.occurrence))
    out["visits"] = [visit_out(v, db) for v in active]
    active_ids = {v.visit_def_id for v in s.visits}
    out["available_visits"] = [
        {"id": v.id, "code": v.code, "name": v.name, "visit_type": v.visit_type}
        for v in db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id).order_by(VisitDef.sequence)).scalars()
        if v.visit_type == "UNSCHEDULED" or v.id not in active_ids
    ]
    out["deviations"] = db.execute(select(func.count()).where(Deviation.subject_id == s.id, Deviation.status != "CLOSED")).scalar()
    out["comments"] = s.comments
    return out


@router.patch("/subjects/{subject_id}/status")
def change_status(subject_id: int, body: SubjectStatusIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    s = _subject(db, ctx, subject_id)
    if s.status == body.status:
        return subject_summary(s, ctx, db)
    _a(db, ctx, "SUBJECT_STATUS", "subject", s.id, s.id, field="status", old=s.status, new=body.status, reason=body.reason)
    s.status = body.status
    db.commit()
    return subject_summary(s, ctx, db)


@router.post("/subjects/{subject_id}/randomize")
def randomize(subject_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("subject.randomize")
    _capture_allowed(ctx)
    s = _subject(db, ctx, subject_id)
    slot, kit = randomize_subject(db, ctx.study, s)
    _a(db, ctx, "SUBJECT_RANDOMIZED", "subject", s.id, s.id, field="randomization_number", new=slot.randomization_number)
    if kit:
        _a(db, ctx, "KIT_ASSIGNED", "kit", kit.id, s.id, field="kit_number", new=kit.kit_number)
    db.commit()
    db.refresh(s)
    return subject_summary(s, ctx, db)


# ============================================================== visits
@router.post("/subjects/{subject_id}/visits", status_code=201)
def activate_visit(subject_id: int, body: VisitActivateIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    _capture_allowed(ctx)
    s = _subject(db, ctx, subject_id)
    v = db.get(VisitDef, body.visit_def_id)
    if not v or v.study_id != ctx.study.id:
        raise HTTPException(404, "Visit not found")
    sv = _activate(db, ctx, s, v)
    db.commit()
    return visit_out(sv, db)


def _auto_deviation(db: Session, ctx: StudyCtx, sv: SubjectVisit, category: str, severity: str, text: str,
                    per_text: bool = False):
    q = select(Deviation).where(Deviation.subject_visit_id == sv.id, Deviation.category == category, Deviation.is_auto)
    q = q.where(Deviation.description == text) if per_text else q.where(Deviation.status != "CLOSED")
    if db.execute(q).scalar():
        return
    d = Deviation(study_id=ctx.study.id, subject_id=sv.subject_id, subject_visit_id=sv.id, category=category,
                  severity=severity, description=text, is_auto=True)
    db.add(d)
    db.flush()
    audit.record(db, user=None, action="DEVIATION_AUTO_RAISED", entity_type="deviation", entity_id=d.id,
                 study_id=ctx.study.id, subject_id=sv.subject_id, new=text)


@router.patch("/visits/{sv_id}")
def update_visit(sv_id: int, body: VisitUpdateIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    _capture_allowed(ctx)
    sv = db.get(SubjectVisit, sv_id)
    if not sv:
        raise HTTPException(404, "Visit not found")
    s = _subject(db, ctx, sv.subject_id)
    if any(f.status in ("FROZEN", "LOCKED") for f in sv.forms):
        raise HTTPException(409, "Visit has frozen or locked forms")
    if sv.visit_date and body.visit_date != sv.visit_date and not body.reason:
        raise HTTPException(400, "A reason for change is required")
    if body.not_done:
        if not body.not_done_reason:
            raise HTTPException(400, "Specify why the visit was not done")
        _a(db, ctx, "VISIT_NOT_DONE", "subject_visit", sv.id, s.id, old=sv.status, new="NOT_DONE", reason=body.not_done_reason)
        sv.status, sv.not_done_reason, sv.visit_date = "NOT_DONE", body.not_done_reason, None
        _auto_deviation(db, ctx, sv, "VISIT_MISSED", "MAJOR",
                        f"{sv.visit_def.name} not done for {s.screening_number}: {body.not_done_reason}")
    else:
        if body.visit_date:
            try:
                d = date.fromisoformat(body.visit_date)
            except ValueError:
                raise HTTPException(400, "Visit date must be YYYY-MM-DD")
            if d > date.today():
                raise HTTPException(400, "Visit date cannot be in the future")
        _a(db, ctx, "VISIT_DATE", "subject_visit", sv.id, s.id, field="visit_date", old=sv.visit_date, new=body.visit_date, reason=body.reason)
        sv.visit_date = body.visit_date
        if sv.status == "NOT_DONE":
            sv.status, sv.not_done_reason = "ACTIVE", None
        _window_check(db, ctx, s, sv)
    db.commit()
    return visit_out(sv, db)


def _window_check(db: Session, ctx: StudyCtx, s: Subject, sv: SubjectVisit):
    v = sv.visit_def
    if v.visit_type != "SCHEDULED" or not sv.visit_date:
        return
    # Windows are measured from the randomization (Day 1) visit; screening and Day 1 itself are not window-checked.
    anchor = next((x for x in s.visits if x.visit_def.is_randomization_visit and x.visit_date and x.id != sv.id), None)
    if not anchor or v.sequence <= anchor.visit_def.sequence:
        return
    expected = date.fromisoformat(anchor.visit_date) + timedelta(days=v.day_offset - anchor.visit_def.day_offset)
    actual = date.fromisoformat(sv.visit_date)
    delta = (actual - expected).days
    if delta < -v.window_before or delta > v.window_after:
        _auto_deviation(db, ctx, sv, "OUT_OF_WINDOW", "MINOR",
                        f"{v.name} on {actual} is {delta:+d} days from target {expected} "
                        f"(window -{v.window_before}/+{v.window_after})")


# ============================================================== eCRF
def _values(fi: FormInstance) -> dict[str, Optional[str]]:
    return {it.field.column_name: it.value for it in fi.items}


def _context_values(db: Session, fi: FormInstance, cols: set[str]) -> dict[str, Optional[str]]:
    """Values of `cols` recorded on the subject's other forms: same visit first, then the earliest visit."""
    if not cols:
        return {}
    rows = db.execute(select(FieldDef.column_name, ItemData.value, FormInstance.subject_visit_id, SubjectVisit.visit_def_id)
                      .join(ItemData, ItemData.field_id == FieldDef.id)
                      .join(FormInstance, FormInstance.id == ItemData.form_instance_id)
                      .join(SubjectVisit, SubjectVisit.id == FormInstance.subject_visit_id)
                      .where(FormInstance.subject_id == fi.subject_id, FormInstance.id != fi.id,
                             FieldDef.column_name.in_(cols), ItemData.value.is_not(None))
                      .order_by(SubjectVisit.id)).all()
    out: dict[str, Optional[str]] = {}
    for col, val, sv_id, _ in rows:
        if sv_id == fi.subject_visit_id or col not in out:
            out[col] = val
    return out


def _external_refs(fields) -> set[str]:
    own = {f.column_name for f in fields}
    return {c for f in fields for c in formula_refs(f.derived_formula) if c not in own}


def _recalculate_dependents(db: Session, ctx: StudyCtx, fi: FormInstance, changed_cols: set[str]):
    """When e.g. the Informed Consent date changes, recompute Age on the subject's Demographics form."""
    if not changed_cols:
        return
    others = db.execute(select(FormInstance).where(FormInstance.subject_id == fi.subject_id, FormInstance.id != fi.id)).scalars()
    for other in others:
        dep = [f for f in other.form.fields if f.derived_formula and set(formula_refs(f.derived_formula)) & changed_cols]
        if not dep or other.status in ("FROZEN", "LOCKED"):
            continue
        vals = _values(other)
        if not any(vals.get(c) for f in dep for c in formula_refs(f.derived_formula)[:1]):
            continue
        ctxv = {**_context_values(db, other, _external_refs(other.form.fields)), **vals}
        items = {it.field_id: it for it in other.items}
        for f in dep:
            new = derive(f, ctxv, other.subject_visit.visit_date)
            it = items.get(f.id)
            old = it.value if it else None
            if new == old:
                continue
            if it:
                it.value, it.updated_by, it.updated_at, it.source = new, ctx.user.id, _now(), "DERIVED"
            else:
                other.items.append(ItemData(field_id=f.id, value=new, updated_by=ctx.user.id, source="DERIVED"))
            _a(db, ctx, "DATA_CHANGED" if old is not None else "DATA_ENTERED", "form_instance", other.id, other.subject_id,
               field=f.column_name, old=old, new=new,
               reason=f"Recalculated: {', '.join(sorted(changed_cols))} changed on {fi.form.short_name}")


def form_detail(fi: FormInstance, ctx: StudyCtx, db: Session) -> dict:
    fd: FormDef = fi.form
    vals = {it.field_id: it for it in fi.items}
    queries = db.execute(select(Query).where(Query.form_instance_id == fi.id).order_by(Query.id)).scalars().all()
    audit_counts = dict(db.execute(select(AuditLog.field, func.count()).where(
        AuditLog.entity_type == "form_instance", AuditLog.entity_id == fi.id).group_by(AuditLog.field)).all())
    sv = fi.subject_visit
    s = sv.subject
    siblings = sorted(sv.forms, key=lambda x: next((vf.sequence for vf in sv.visit_def.forms if vf.form_id == x.form_id), 999))
    fields = []
    autofill_src = {"SCREENING_NUMBER": s.screening_number, "SUBJECT_INITIALS": s.initials, "VISIT_DATE": sv.visit_date,
                    "TODAY": date.today().isoformat(), "KIT_NUMBER": s.kit.kit_number if s.kit else None, "GENDER": s.gender}
    context_values = _context_values(db, fi, _external_refs(fd.fields))
    for f in fd.fields:
        row = field_out(f)
        it = vals.get(f.id)
        row["value"] = it.value if it else None
        row["source"] = it.source if it else None
        row["autofilled"] = False
        if row["value"] in (None, "") and f.autofill and autofill_src.get(f.autofill) and fi.status in ("NOT_STARTED", "INCOMPLETE"):
            row["value"], row["autofilled"] = autofill_src[f.autofill], True
        fq = [q for q in queries if q.field_id == f.id]
        active = [q for q in fq if q.status in ACTIVE_Q]
        row["query_status"] = active[-1].status if active else ("CLOSED" if fq else None)
        row["audit_count"] = audit_counts.get(f.column_name, 0)
        fields.append(row)
    editable = (fi.status not in ("FROZEN", "LOCKED") and sv.status != "NOT_DONE" and ctx.can("data.entry")
                and ctx.study.status in ("UAT", "LIVE"))
    return {
        "id": fi.id, "status": fi.status, "ever_submitted": fi.ever_submitted, "editable": editable,
        "form": {"id": fd.id, "name": fd.name, "short_name": fd.short_name, "description": fd.description},
        "visit": {"id": sv.id, "name": sv.visit_def.name, "code": sv.visit_def.code, "status": sv.status,
                  "visit_date": sv.visit_date, "is_randomization_visit": sv.visit_def.is_randomization_visit},
        "subject": {"id": s.id, "screening_number": s.screening_number, "initials": s.initials, "gender": s.gender,
                    "status": s.status, "randomization_number": s.randomization_number,
                    "kit_number": s.kit.kit_number if s.kit else None},
        "siblings": [{"id": x.id, "short_name": x.form.short_name, "name": x.form.name, "status": x.status} for x in siblings],
        "fields": fields,
        "context_values": context_values,
        "queries": [query_out(q) for q in queries],
        "sdv_at": fi.sdv_at, "signed_at": fi.signed_at, "frozen_at": fi.frozen_at, "locked_at": fi.locked_at,
        "submitted_at": fi.submitted_at, "updated_at": fi.updated_at,
        "workflow": ctx.study.workflow or {"sdv": True, "pi_sign": True, "freeze": True},
    }


def query_out(q: Query) -> dict:
    return {"id": q.id, "subject_id": q.subject_id, "form_instance_id": q.form_instance_id, "field_id": q.field_id,
            "field": q.field.column_name if q.field else None, "field_label": q.field.label if q.field else None,
            "origin": q.origin, "status": q.status, "text": q.text, "created_at": q.created_at, "closed_at": q.closed_at,
            "messages": [{"id": m.id, "action": m.action, "text": m.text, "created_at": m.created_at,
                          "author": m.author.full_name if m.author else "System"} for m in q.messages]}


@router.get("/forms/{fi_id}")
def get_form_instance(fi_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return form_detail(_fi(db, ctx, fi_id), ctx, db)


def _raise_system_query(db: Session, ctx: StudyCtx, fi: FormInstance, field_id: int, text: str, ec_id: Optional[int],
                        once: bool = False):
    statuses = ACTIVE_Q + ("CLOSED",) if once else ACTIVE_Q
    q = select(Query).where(Query.form_instance_id == fi.id, Query.field_id == field_id, Query.origin == "SYSTEM",
                            Query.status.in_(statuses))
    q = q.where(Query.edit_check_id == ec_id) if ec_id else q.where(Query.edit_check_id.is_(None), Query.text == text)
    if db.execute(q).scalar():
        return
    query = Query(study_id=ctx.study.id, subject_id=fi.subject_id, form_instance_id=fi.id, field_id=field_id,
                  edit_check_id=ec_id, origin="SYSTEM", text=text)
    query.messages.append(QueryMessage(action="OPEN", text=text))
    db.add(query)
    db.flush()
    audit.record(db, user=None, action="QUERY_AUTO_RAISED", entity_type="query", entity_id=query.id,
                 study_id=ctx.study.id, subject_id=fi.subject_id, new=text)


def _auto_close(db: Session, ctx: StudyCtx, fi: FormInstance, still_failing: set[tuple]):
    for q in db.execute(select(Query).where(Query.form_instance_id == fi.id, Query.origin == "SYSTEM",
                                            Query.status.in_(ACTIVE_Q))).scalars():
        key = (q.field_id, q.edit_check_id, None if q.edit_check_id else q.text)
        if key not in still_failing:
            q.status, q.closed_at = "CLOSED", _now()
            q.messages.append(QueryMessage(action="CLOSE", text="Auto-closed: the data now satisfies the check."))
            audit.record(db, user=None, action="QUERY_AUTO_CLOSED", entity_type="query", entity_id=q.id,
                         study_id=ctx.study.id, subject_id=fi.subject_id)


def missing_text(f: FieldDef) -> str:
    return f"Response for {f.label} missing. Please verify and update."


def _run_checks(db: Session, ctx: StudyCtx, fi: FormInstance, values: dict, fields: dict[str, FieldDef]):
    from ..models import EditCheck

    from ..models import LabRange

    failing: set[tuple] = set()
    by_id = {f.id: f for f in fields.values()}
    subj = db.get(Subject, fi.subject_id)
    ranges: dict[int, LabRange] = {}
    for r in db.execute(select(LabRange).where(LabRange.field_id.in_(list(by_id) or [-1]))).scalars():
        if r.site_id not in (None, subj.site_id) or r.sex not in ("ALL", subj.gender):
            continue
        prev = ranges.get(r.field_id)
        # the most specific range wins: site-specific over study-wide, sex-specific over ALL
        if not prev or (bool(r.site_id), r.sex != "ALL") > (bool(prev.site_id), prev.sex != "ALL"):
            ranges[r.field_id] = r
    for f in fields.values():
        v = values.get(f.column_name)
        if f.item_type == "NUMBER" and v not in (None, "") and is_visible(f, values):
            try:
                n = float(v)
            except ValueError:
                continue
            lo, hi, unit, src = f.min_value, f.max_value, f.unit, "expected range"
            if f.id in ranges:
                r = ranges[f.id]
                lo, hi, unit = r.low, r.high, r.unit or f.unit
                src = "laboratory normal range" + (f" ({r.lab_name})" if r.lab_name else "")
            if (lo is not None and n < lo) or (hi is not None and n > hi):
                text = f"{f.label} = {v}{' ' + unit if unit else ''} is outside the {src} " \
                       f"{lo if lo is not None else '−∞'}–{hi if hi is not None else '∞'}. Please verify."
                failing.add((f.id, None, text))
                _raise_system_query(db, ctx, fi, f.id, text, None)
    sv = fi.subject_visit
    for f in fields.values():
        if not is_visible(f, values) or f.derived_formula:
            continue
        v = values.get(f.column_name)
        if f.mandatory and v in (None, ""):
            text = missing_text(f)
            failing.add((f.id, None, text))
            _raise_system_query(db, ctx, fi, f.id, text, None, once=True)
        if f.deviation_if and v not in (None, "") and v == f.deviation_if:
            shown = {"Y": "Yes", "N": "No"}.get(v, v)
            text = (f"{f.label} — answered '{shown}'. A protocol deviation has been filed; "
                    f"confirm the deviation and give the reason.")
            failing.add((f.id, None, text))
            _raise_system_query(db, ctx, fi, f.id, text, None, once=True)
            _auto_deviation(db, ctx, sv, "ASSESSMENT_NOT_DONE", "MAJOR",
                            f"{sv.visit_def.name} · {fi.form.name}: '{f.label}' answered '{shown}'", per_text=True)
    checks = db.execute(select(EditCheck).where(EditCheck.form_id == fi.form_id, EditCheck.is_active)).scalars()
    for chk in checks:
        f = by_id.get(chk.field_id)
        if f and is_visible(f, values) and run_check(chk, f.column_name, values):
            failing.add((f.id, chk.id, None))
            _raise_system_query(db, ctx, fi, f.id, chk.message, chk.id)
    _auto_close(db, ctx, fi, failing)


@router.put("/forms/{fi_id}")
def save_form(fi_id: int, body: FormSaveIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    _capture_allowed(ctx)
    fi = _fi(db, ctx, fi_id)
    sv = fi.subject_visit
    if fi.status in ("FROZEN", "LOCKED"):
        raise HTTPException(409, f"The form is {fi.status.lower()} and cannot be changed")
    if sv.status == "NOT_DONE":
        raise HTTPException(409, "The visit is marked not done")

    fields = {f.column_name: f for f in fi.form.fields if f.item_type != "HEADER"}
    errors: dict[str, str] = {}
    for col, val in body.values.items():
        f = fields.get(col)
        if not f:
            errors[col] = "Unknown field"
            continue
        if f.derived_formula:
            continue
        err = validate_value(f, (val or "").strip() or None)
        if err:
            errors[col] = err
    if errors:
        raise HTTPException(422, {"message": "Please correct the highlighted fields", "errors": errors})

    current = _values(fi)
    merged = dict(current)
    for col, val in body.values.items():
        if not fields[col].derived_formula:
            merged[col] = (val or "").strip() or None
    ctxv = _context_values(db, fi, _external_refs(fields.values()))
    for f in fields.values():
        if f.derived_formula:
            merged[f.column_name] = derive(f, {**ctxv, **merged}, sv.visit_date)
    for f in fields.values():
        if not is_visible(f, merged):
            merged[f.column_name] = None

    changed = {c: v for c, v in merged.items() if c in fields and v != current.get(c)}
    if body.submit:
        # A mandatory field may stay empty only when the site has answered its missing-data query
        # ("not done as per source document") or the data manager has closed it.
        answered = {q.field_id for q in db.execute(select(Query).where(
            Query.form_instance_id == fi.id, Query.status.in_(("RESPONDED", "CLOSED")))).scalars()}
        missing = {c: f"{f.label} is mandatory" for c, f in fields.items()
                   if f.mandatory and not f.derived_formula and is_visible(f, merged) and not merged.get(c)
                   and f.id not in answered}
        if missing:
            raise HTTPException(422, {"message": f"There is missing data in {len(missing)} mandatory field(s). Go back and fill "
                                                 "it, or save and answer the missing-data query with the reason.",
                                      "errors": missing, "missing": True})
    if changed and fi.ever_submitted and not (body.reason and len(body.reason.strip()) >= 3):
        raise HTTPException(400, {"message": "This form was already submitted. Enter a reason for change.",
                                  "reason_required": True, "fields": list(changed)})

    items = {it.field.column_name: it for it in fi.items}
    for col, val in changed.items():
        f = fields[col]
        it = items.get(col)
        old = it.value if it else None
        src = "DERIVED" if f.derived_formula else body.source
        if it:
            it.value, it.updated_by, it.updated_at, it.source = val, ctx.user.id, _now(), src
        else:
            fi.items.append(ItemData(field_id=f.id, value=val, updated_by=ctx.user.id, source=src))
        _a(db, ctx, "DATA_ENTERED" if old is None else "DATA_CHANGED", "form_instance", fi.id, fi.subject_id,
           field=col, old=old, new=val, reason=body.reason if fi.ever_submitted else (f"AI-assisted entry" if src == "AI" else None))
        if f.code_list and f.code_list.name.upper() in ("SEX", "GENDER") and val in ("M", "F", "T", "O"):
            sv.subject.gender = val

    if changed and fi.status in ("SDV", "SIGNED"):
        _a(db, ctx, "REVIEW_RESET", "form_instance", fi.id, fi.subject_id, field="status", old=fi.status, new="SUBMITTED",
           reason="Data changed after review; SDV and investigator signature must be repeated")
        fi.status, fi.sdv_at, fi.sdv_by, fi.signed_at, fi.signed_by = "SUBMITTED", None, None, None, None

    if body.submit:
        if fi.status in ("NOT_STARTED", "INCOMPLETE"):
            _a(db, ctx, "FORM_SUBMITTED", "form_instance", fi.id, fi.subject_id, field="status", old=fi.status, new="SUBMITTED")
            fi.status, fi.submitted_at = "SUBMITTED", _now()
        fi.ever_submitted = True
    elif changed and fi.status == "NOT_STARTED":
        fi.status = "INCOMPLETE"
    if body.submit or changed or fi.status != "NOT_STARTED":
        db.flush()
        _run_checks(db, ctx, fi, merged, fields)
    _recalculate_dependents(db, ctx, fi, set(changed))

    if sv.forms and all(x.status in DONE for x in sv.forms) and sv.status == "ACTIVE":
        sv.status = "COMPLETED"
    db.commit()
    db.refresh(fi)
    return form_detail(fi, ctx, db)


@router.get("/forms/{fi_id}/audit")
def form_audit(fi_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    fi = _fi(db, ctx, fi_id)
    query_ids = [q.id for q in db.execute(select(Query.id).where(Query.form_instance_id == fi.id)).scalars()]
    rows = db.execute(select(AuditLog).where(
        ((AuditLog.entity_type == "form_instance") & (AuditLog.entity_id == fi.id))
        | ((AuditLog.entity_type == "query") & AuditLog.entity_id.in_(query_ids or [-1]))
    ).order_by(AuditLog.id.desc())).scalars()
    return [audit_out(r) for r in rows]


@router.get("/visits/{sv_id}/audit")
def visit_audit(sv_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    """Visit Status Audit: activation, visit date, not-done and status changes of one subject visit."""
    sv = db.get(SubjectVisit, sv_id)
    if not sv:
        raise HTTPException(404, "Visit not found")
    _subject(db, ctx, sv.subject_id)
    fi_ids = [f.id for f in sv.forms]
    rows = db.execute(select(AuditLog).where(
        ((AuditLog.entity_type == "subject_visit") & (AuditLog.entity_id == sv.id))
        | ((AuditLog.entity_type == "form_instance") & AuditLog.entity_id.in_(fi_ids or [-1]) & (AuditLog.field == "status"))
    ).order_by(AuditLog.id.desc())).scalars()
    return [audit_out(r) for r in rows]


@router.get("/forms/{fi_id}/comments")
def list_comments(fi_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    fi = _fi(db, ctx, fi_id)
    rows = db.execute(select(FormComment).where(FormComment.form_instance_id == fi.id).order_by(FormComment.id.desc())).scalars()
    return [{"id": c.id, "text": c.text, "author": c.author.full_name if c.author else None,
             "author_email": c.author.email if c.author else None, "created_at": c.created_at} for c in rows]


@router.post("/forms/{fi_id}/comments", status_code=201)
def add_comment(fi_id: int, body: CommentIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    fi = _fi(db, ctx, fi_id)
    if ctx.study.status == "LOCKED":
        raise HTTPException(409, "The database is locked")
    c = FormComment(form_instance_id=fi.id, author_id=ctx.user.id, text=body.text.strip())
    db.add(c)
    db.flush()
    _a(db, ctx, "COMMENT_ADDED", "form_instance", fi.id, fi.subject_id, field="comment", new=c.text)
    db.commit()
    return {"id": c.id}


@router.post("/forms/{fi_id}/clear")
def clear_form(fi_id: int, body: ClearFormIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    """Delete: remove the data of a page entered by mistake (e.g. wrong subject). Only before the first submission;
    every removed value stays in the audit trail with the reason."""
    ctx.require("data.entry")
    _capture_allowed(ctx)
    fi = _fi(db, ctx, fi_id)
    if fi.ever_submitted or fi.status not in ("NOT_STARTED", "INCOMPLETE"):
        raise HTTPException(409, "Only a page that has never been submitted can be deleted. Change submitted data with a reason instead.")
    for it in list(fi.items):
        if it.value is not None:
            _a(db, ctx, "DATA_DELETED", "form_instance", fi.id, fi.subject_id, field=it.field.column_name, old=it.value, new=None,
               reason=body.reason)
        fi.items.remove(it)
    for q in db.execute(select(Query).where(Query.form_instance_id == fi.id, Query.status.in_(("OPEN", "REOPENED", "RESPONDED")))).scalars():
        q.status = "CLOSED"
        q.messages.append(QueryMessage(author_id=ctx.user.id, action="CLOSE", text=f"Page data deleted: {body.reason}"))
        _a(db, ctx, "QUERY_CLOSED", "query", q.id, fi.subject_id, field="status", old="OPEN", new="CLOSED", reason="Page data deleted")
    _a(db, ctx, "FORM_DELETED", "form_instance", fi.id, fi.subject_id, field="status", old=fi.status, new="NOT_STARTED", reason=body.reason)
    fi.status = "NOT_STARTED"
    db.commit()
    db.refresh(fi)
    return form_detail(fi, ctx, db)


def audit_out(r: AuditLog) -> dict:
    return {"id": r.id, "ts": r.ts, "user": r.user_email, "action": r.action, "entity_type": r.entity_type,
            "entity_id": r.entity_id, "subject_id": r.subject_id, "field": r.field, "old_value": r.old_value,
            "new_value": r.new_value, "reason": r.reason, "ip": r.ip_address, "hash": r.hash}


@router.post("/ai/extract")
def ai_extract_values(body: AIExtractIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("data.entry")
    fi = _fi(db, ctx, body.form_instance_id)
    fields = [f for f in fi.form.fields if f.item_type != "HEADER" and not f.derived_formula]
    engine, proposals = ai_extract.extract(fi.form, fields, body.source_text)
    by_col = {f.column_name: f for f in fields}
    out = []
    for p in proposals:
        f = by_col.get(p.get("column_name"))
        if not f or p.get("value") in (None, ""):
            continue
        err = validate_value(f, str(p["value"]))
        out.append({"column_name": f.column_name, "label": f.label, "value": str(p["value"]),
                    "confidence": float(p.get("confidence", 0.5)), "evidence": p.get("evidence", ""), "valid": err is None, "error": err})
    _a(db, ctx, "AI_EXTRACTION", "form_instance", fi.id, fi.subject_id, new=f"{len(out)} proposals via {engine}")
    db.commit()
    return {"engine": engine, "proposals": out}


# ============================================================== review workflow
MEANINGS = {
    "SIGN": "Investigator signature: I have reviewed the data in this CRF and confirm it is accurate and complete",
    "LOCK": "Data manager approval: this CRF is final and locked for analysis",
    "UNLOCK": "Data manager authorisation to unlock this CRF",
}


@router.post("/review")
def review(body: ReviewIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    perm = {"SDV": "review.sdv", "UNSDV": "review.sdv", "SIGN": "review.sign", "FREEZE": "review.freeze",
            "UNFREEZE": "review.freeze", "LOCK": "review.lock", "UNLOCK": "review.lock"}[body.action]
    ctx.require(perm)
    if body.action in MEANINGS:
        if not body.password:
            raise HTTPException(400, "This action requires your electronic signature (password)")
        confirm_signature(ctx.user, body.password)
    if body.action in ("UNSDV", "UNFREEZE", "UNLOCK") and not (body.reason and len(body.reason) >= 3):
        raise HTTPException(400, "A reason is required")

    # Dynamic workflow: the study decides which review steps sit between submission and lock
    wf = ctx.study.workflow or {"sdv": True, "pi_sign": True, "freeze": True}
    steps = ["SUBMITTED"] + (["SDV"] if wf.get("sdv", True) else []) + (["SIGNED"] if wf.get("pi_sign", True) else []) \
        + (["FROZEN"] if wf.get("freeze", True) else []) + ["LOCKED"]

    def prev(st: str) -> str:
        if st not in steps:
            raise HTTPException(400, f"The study workflow does not include the {st.lower()} step")
        return steps[steps.index(st) - 1]

    target = {"SDV": "SDV", "SIGN": "SIGNED", "FREEZE": "FROZEN", "LOCK": "LOCKED"}
    if body.action in target:
        to = target[body.action]
        allowed = (prev(to),)
    else:
        frm = {"UNSDV": "SDV", "UNFREEZE": "FROZEN", "UNLOCK": "LOCKED"}[body.action]
        allowed, to = (frm,), prev(frm)
    results = []
    for fid in body.form_instance_ids:
        try:
            fi = _fi(db, ctx, fid)
        except HTTPException as e:
            results.append({"id": fid, "ok": False, "error": e.detail})
            continue
        if fi.status not in allowed:
            results.append({"id": fid, "ok": False, "error": f"Form is {fi.status}; {body.action} needs {'/'.join(allowed)}"})
            continue
        if body.action in ("SIGN", "FREEZE", "LOCK"):
            open_q = db.execute(select(func.count()).where(Query.form_instance_id == fi.id, Query.status.in_(ACTIVE_Q))).scalar()
            if open_q:
                results.append({"id": fid, "ok": False, "error": f"{open_q} unresolved queries"})
                continue
        now = _now()
        if body.action == "SDV":
            fi.sdv_at, fi.sdv_by = now, ctx.user.id
        elif body.action == "UNSDV":
            fi.sdv_at = fi.sdv_by = None
        elif body.action == "SIGN":
            fi.signed_at, fi.signed_by = now, ctx.user.id
        elif body.action == "FREEZE":
            fi.frozen_at = now
        elif body.action == "UNFREEZE":
            fi.frozen_at = None
        elif body.action == "LOCK":
            fi.locked_at = now
        elif body.action == "UNLOCK":
            fi.locked_at = None
        if body.action in MEANINGS:
            sig = ESignature(user_id=ctx.user.id, signer_name=ctx.user.full_name, meaning=MEANINGS[body.action],
                             entity_type="form_instance", entity_id=fi.id, signed_at=now)
            sig.manifest_hash = signature_manifest_hash(ctx.user.id, ctx.user.full_name, sig.meaning, "form_instance", fi.id, now)
            db.add(sig)
        _a(db, ctx, f"FORM_{body.action}", "form_instance", fi.id, fi.subject_id, field="status", old=fi.status, new=to,
           reason=body.reason or MEANINGS.get(body.action))
        fi.status = to
        results.append({"id": fid, "ok": True})
    db.commit()
    return {"results": results, "done": sum(1 for r in results if r["ok"])}


@router.get("/review/queue")
def review_queue(status: Optional[str] = Q(None), site_id: Optional[int] = None, ctx: StudyCtx = Depends(study_ctx),
                 db: Session = Depends(get_db)):
    stmt = (select(FormInstance, Subject, SubjectVisit, VisitDef, FormDef)
            .join(Subject, Subject.id == FormInstance.subject_id)
            .join(SubjectVisit, SubjectVisit.id == FormInstance.subject_visit_id)
            .join(VisitDef, VisitDef.id == SubjectVisit.visit_def_id)
            .join(FormDef, FormDef.id == FormInstance.form_id)
            .where(Subject.study_id == ctx.study.id, FormInstance.status.in_(DONE))
            .order_by(Subject.screening_number, VisitDef.sequence, FormDef.sequence))
    if status:
        stmt = stmt.where(FormInstance.status == status)
    if site_id:
        stmt = stmt.where(Subject.site_id == site_id)
    if ctx.site_ids is not None:
        stmt = stmt.where(Subject.site_id.in_(ctx.site_ids))
    out = []
    for fi, s, sv, vd, fd in db.execute(stmt).all():
        qc = _query_counts(db, form_instance_id=fi.id)
        out.append({"id": fi.id, "status": fi.status, "subject_id": s.id, "screening_number": s.screening_number,
                    "site_id": s.site_id, "visit": vd.name, "form": fd.name, "short_name": fd.short_name,
                    "open_queries": qc["open"] + qc["answered"], "submitted_at": fi.submitted_at, "updated_at": fi.updated_at})
    return out


@router.get("/signatures")
def signatures(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ids = select(FormInstance.id).join(Subject, Subject.id == FormInstance.subject_id).where(Subject.study_id == ctx.study.id)
    rows = db.execute(select(ESignature).where(ESignature.entity_type == "form_instance", ESignature.entity_id.in_(ids))
                      .order_by(ESignature.id.desc()).limit(500)).scalars()
    return [{"id": r.id, "signer": r.signer_name, "meaning": r.meaning, "entity_id": r.entity_id, "signed_at": r.signed_at,
             "manifest_hash": r.manifest_hash} for r in rows]
