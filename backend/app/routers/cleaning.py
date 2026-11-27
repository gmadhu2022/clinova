"""Data cleaning: query management and protocol deviations."""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import StudyCtx, study_ctx
from ..models import Deviation, FormInstance, Query, QueryMessage, Subject, SubjectVisit, VisitDef
from ..schemas import DeviationActionIn, DeviationIn, QueryActionIn, QueryIn
from .capture import _a, _fi, _subject, query_out

router = APIRouter(prefix="/studies/{study_id}", tags=["Queries & deviations"])

ORIGIN_BY_ROLE = [("CRA", "CRA"), ("MEDICAL_MONITOR", "MEDICAL"), ("DATA_MANAGER", "DM")]


def _now():
    return datetime.now(timezone.utc)


def _aw(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _query_row(q: Query, db: Session) -> dict:
    out = query_out(q)
    fi = q.form_instance
    sv = fi.subject_visit
    out.update({"screening_number": q.subject.screening_number, "site_id": q.subject.site_id, "visit": sv.visit_def.name,
                "form": fi.form.name, "form_short": fi.form.short_name,
                "age_days": (_aw(q.closed_at or _now()) - _aw(q.created_at)).days})
    return out


@router.get("/queries")
def list_queries(status: Optional[str] = None, origin: Optional[str] = None, subject_id: Optional[int] = None,
                 site_id: Optional[int] = None, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    stmt = select(Query).join(Subject, Subject.id == Query.subject_id).where(Query.study_id == ctx.study.id).order_by(Query.id.desc())
    if status:
        stmt = stmt.where(Query.status.in_(status.split(",")))
    if origin:
        stmt = stmt.where(Query.origin == origin)
    if subject_id:
        stmt = stmt.where(Query.subject_id == subject_id)
    if site_id:
        stmt = stmt.where(Subject.site_id == site_id)
    if ctx.site_ids is not None:
        stmt = stmt.where(Subject.site_id.in_(ctx.site_ids))
    return [_query_row(q, db) for q in db.execute(stmt).scalars()]


@router.post("/queries", status_code=201)
def raise_query(body: QueryIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("query.raise")
    fi = _fi(db, ctx, body.form_instance_id)
    if fi.status == "LOCKED":
        raise HTTPException(409, "Unlock the form before raising a query")
    if body.field_id and not any(f.id == body.field_id for f in fi.form.fields):
        raise HTTPException(400, "Field does not belong to this form")
    origin = next((o for r, o in ORIGIN_BY_ROLE if r in ctx.roles), "DM")
    q = Query(study_id=ctx.study.id, subject_id=fi.subject_id, form_instance_id=fi.id, field_id=body.field_id,
              origin=origin, text=body.text, created_by=ctx.user.id)
    q.messages.append(QueryMessage(author_id=ctx.user.id, action="OPEN", text=body.text))
    db.add(q)
    db.flush()
    _a(db, ctx, "QUERY_RAISED", "query", q.id, fi.subject_id, new=body.text)
    db.commit()
    db.refresh(q)
    return _query_row(q, db)


@router.post("/queries/{query_id}/action")
def query_action(query_id: int, body: QueryActionIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    q = db.get(Query, query_id)
    if not q or q.study_id != ctx.study.id:
        raise HTTPException(404, "Query not found")
    _subject(db, ctx, q.subject_id)
    transitions = {
        "RESPOND": ("query.respond", ("OPEN", "REOPENED"), "RESPONDED"),
        "CLOSE": ("query.close", ("OPEN", "RESPONDED", "REOPENED"), "CLOSED"),
        "REQUERY": ("query.close", ("RESPONDED",), "REOPENED"),
        "CANCEL": ("query.close", ("OPEN", "REOPENED"), "CANCELLED"),
    }
    perm, allowed, to = transitions[body.action]
    ctx.require(perm)
    if q.status not in allowed:
        raise HTTPException(409, f"Cannot {body.action.lower()} a query that is {q.status}")
    old = q.status
    q.status = to
    if to in ("CLOSED", "CANCELLED"):
        q.closed_at = _now()
    q.messages.append(QueryMessage(author_id=ctx.user.id, action=body.action, text=body.text))
    _a(db, ctx, f"QUERY_{body.action}", "query", q.id, q.subject_id, field="status", old=old, new=to, reason=body.text)
    db.commit()
    db.refresh(q)
    return _query_row(q, db)


# ----------------------------------------------------------------- deviations
def dev_out(d: Deviation, db: Session) -> dict:
    visit = None
    if d.subject_visit_id:
        sv = db.get(SubjectVisit, d.subject_visit_id)
        visit = db.get(VisitDef, sv.visit_def_id).name if sv else None
    return {"id": d.id, "subject_id": d.subject_id, "screening_number": d.subject.screening_number, "site_id": d.subject.site_id,
            "visit": visit, "category": d.category, "severity": d.severity, "description": d.description, "status": d.status,
            "is_auto": d.is_auto, "site_response": d.site_response, "corrective_action": d.corrective_action,
            "created_at": d.created_at, "closed_at": d.closed_at}


@router.get("/deviations")
def list_deviations(status: Optional[str] = None, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    stmt = select(Deviation).join(Subject, Subject.id == Deviation.subject_id).where(Deviation.study_id == ctx.study.id).order_by(Deviation.id.desc())
    if status:
        stmt = stmt.where(Deviation.status == status)
    if ctx.site_ids is not None:
        stmt = stmt.where(Subject.site_id.in_(ctx.site_ids))
    return [dev_out(d, db) for d in db.execute(stmt).scalars()]


@router.post("/deviations", status_code=201)
def raise_deviation(body: DeviationIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("deviation.raise")
    s = _subject(db, ctx, body.subject_id)
    d = Deviation(study_id=ctx.study.id, raised_by=ctx.user.id, **body.model_dump())
    db.add(d)
    db.flush()
    _a(db, ctx, "DEVIATION_RAISED", "deviation", d.id, s.id, new=f"[{d.severity}] {d.category}: {d.description}")
    db.commit()
    db.refresh(d)
    return dev_out(d, db)


@router.post("/deviations/{dev_id}/action")
def deviation_action(dev_id: int, body: DeviationActionIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    d = db.get(Deviation, dev_id)
    if not d or d.study_id != ctx.study.id:
        raise HTTPException(404, "Deviation not found")
    _subject(db, ctx, d.subject_id)
    old = d.status
    if body.action == "RESPOND":
        ctx.require("deviation.respond")
        if d.status == "CLOSED":
            raise HTTPException(409, "Deviation is closed")
        d.site_response, d.corrective_action, d.status = body.text, body.corrective_action, "RESPONDED"
    elif body.action == "CLOSE":
        ctx.require("deviation.close")
        d.status, d.closed_at = "CLOSED", _now()
    else:
        ctx.require("deviation.close")
        d.status, d.closed_at = "OPEN", None
    _a(db, ctx, f"DEVIATION_{body.action}", "deviation", d.id, d.subject_id, field="status", old=old, new=d.status, reason=body.text)
    db.commit()
    return dev_out(d, db)
