"""Dashboards, reports, exports and the study audit trail."""
import csv
import io
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import StudyCtx, get_current_user, study_ctx
from ..models import (AuditLog, Deviation, FieldDef, FormDef, FormInstance, ItemData, Query, Site, Study, StudyMember,
                      Subject, SubjectVisit, User, VisitDef)
from .capture import audit_out

router = APIRouter(prefix="/studies/{study_id}", tags=["Reports"])
portfolio = APIRouter(prefix="/portfolio", tags=["Reports"])


def _aware(d):
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _subject_filter(ctx: StudyCtx, site_id: Optional[int]):
    conds = [Subject.study_id == ctx.study.id, Subject.is_test.is_(ctx.study.status in ("DESIGN", "UAT"))]
    if site_id:
        conds.append(Subject.site_id == site_id)
    if ctx.site_ids is not None:
        conds.append(Subject.site_id.in_(ctx.site_ids))
    return conds


@router.get("/dashboard")
def dashboard(site_id: Optional[int] = None, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    conds = _subject_filter(ctx, site_id)
    subjects = db.execute(select(Subject).where(*conds)).scalars().all()
    sids = [s.id for s in subjects] or [-1]
    fi_status = Counter(db.execute(select(FormInstance.status).where(FormInstance.subject_id.in_(sids))).scalars())
    visits = db.execute(select(func.count()).where(SubjectVisit.subject_id.in_(sids))).scalar()
    queries = db.execute(select(Query).where(Query.subject_id.in_(sids))).scalars().all()
    now = datetime.now(timezone.utc)
    q_age = {"closed": 0, "open_le_14": 0, "open_gt_14": 0}
    for q in queries:
        if q.status in ("CLOSED", "CANCELLED"):
            q_age["closed"] += 1
        elif (now - _aware(q.created_at)).days <= 14:
            q_age["open_le_14"] += 1
        else:
            q_age["open_gt_14"] += 1

    sites = [s for s in ctx.study.sites if (ctx.site_ids is None or s.id in ctx.site_ids) and (not site_id or s.id == site_id)]
    site_rows = []
    for site in sites:
        ss = [s.id for s in subjects if s.site_id == site.id] or [-1]
        sq = [q for q in queries if q.subject_id in ss]
        ready = db.execute(select(func.count()).where(FormInstance.subject_id.in_(ss), FormInstance.status == "SUBMITTED")).scalar()
        enrolled = len([x for x in ss if x != -1])
        site_rows.append({
            "site_id": site.id, "site": f"{site.site_number} - {site.name}", "pi": site.principal_investigator,
            "enrolled": enrolled, "target": site.target_enrollment,
            "open_queries": sum(1 for q in sq if q.status in ("OPEN", "REOPENED")),
            "answered_queries": sum(1 for q in sq if q.status == "RESPONDED"), "ready_for_sdv": ready,
            "left_to_enroll": max(site.target_enrollment - enrolled, 0),
        })

    # Enrollment by screening week (first visit date, falling back to the record date)
    first_dates = dict(db.execute(select(SubjectVisit.subject_id, func.min(SubjectVisit.visit_date))
                                  .where(SubjectVisit.subject_id.in_(sids)).group_by(SubjectVisit.subject_id)).all())
    by_week: dict[str, int] = defaultdict(int)
    for s in subjects:
        d = first_dates.get(s.id)
        day = date.fromisoformat(d) if d else _aware(s.created_at).date()
        by_week[(day - timedelta(days=day.weekday())).isoformat()] += 1
    cum, trend = 0, []
    for wk in sorted(by_week):
        cum += by_week[wk]
        trend.append({"month": datetime.fromisoformat(wk).strftime("%d %b"), "new": by_week[wk], "cumulative": cum})

    devs = db.execute(select(Deviation).where(Deviation.subject_id.in_(sids))).scalars().all()
    recent = db.execute(select(AuditLog).where(AuditLog.study_id == ctx.study.id).order_by(AuditLog.id.desc()).limit(12)).scalars()
    total_forms = sum(fi_status.values())
    done = sum(v for k, v in fi_status.items() if k in ("SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED"))
    my_studies = db.execute(select(func.count(func.distinct(StudyMember.study_id))).where(StudyMember.user_id == ctx.user.id, StudyMember.is_active)).scalar()
    return {
        "study": {"id": ctx.study.id, "code": ctx.study.code, "title": ctx.study.title, "status": ctx.study.status,
                  "target": ctx.study.target_enrollment, "blinding": ctx.study.blinding, "phase": ctx.study.phase},
        "kpis": {"studies": my_studies if not ctx.user.is_superuser else db.execute(select(func.count()).select_from(Study)).scalar(),
                 "sites": len(sites), "visits": visits, "enrolled": len(subjects),
                 "randomized": sum(1 for s in subjects if s.randomization_number),
                 "active_studies": db.execute(select(func.count()).where(Study.status == "LIVE")).scalar(),
                 "open_queries": sum(1 for q in queries if q.status in ("OPEN", "REOPENED")),
                 "open_deviations": sum(1 for d in devs if d.status != "CLOSED")},
        "form_status": {k: fi_status.get(k, 0) for k in ("NOT_STARTED", "INCOMPLETE", "SUBMITTED", "SDV", "SIGNED", "FROZEN", "LOCKED")},
        "completion": round(100 * done / total_forms) if total_forms else 0,
        "locked_pct": round(100 * fi_status.get("LOCKED", 0) / done) if done else 0,
        "site_queue": site_rows,
        "query_age": q_age,
        "queries_by_origin": dict(Counter(q.origin for q in queries)),
        "queries_by_status": dict(Counter(q.status for q in queries)),
        "subject_status": dict(Counter(s.status for s in subjects)),
        "deviations_by_severity": dict(Counter(d.severity for d in devs if d.status != "CLOSED")),
        "enrollment_trend": trend,
        "recent_activity": [audit_out(r) for r in recent],
    }


def _csv(rows: list[list], header: list[str], name: str) -> StreamingResponse:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    w.writerows(rows)
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/exports/data.csv", summary="Clinical data export (long / CDISC-like format)")
def export_data(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("report.export")
    stmt = (select(Subject.screening_number, Site.site_number, VisitDef.code, SubjectVisit.visit_date, FormDef.short_name,
                   FieldDef.column_name, FieldDef.label, ItemData.value, FormInstance.status, ItemData.updated_at)
            .join(FormInstance, FormInstance.id == ItemData.form_instance_id)
            .join(Subject, Subject.id == FormInstance.subject_id).join(Site, Site.id == Subject.site_id)
            .join(SubjectVisit, SubjectVisit.id == FormInstance.subject_visit_id)
            .join(VisitDef, VisitDef.id == SubjectVisit.visit_def_id).join(FormDef, FormDef.id == FormInstance.form_id)
            .join(FieldDef, FieldDef.id == ItemData.field_id)
            .where(Subject.study_id == ctx.study.id).order_by(Subject.screening_number, VisitDef.sequence, FormDef.sequence, FieldDef.sequence))
    rows = [list(r) for r in db.execute(stmt).all()]
    return _csv(rows, ["SUBJID", "SITEID", "VISIT", "VISITDT", "FORM", "ITEM", "LABEL", "VALUE", "FORM_STATUS", "UPDATED_AT"],
                f"{ctx.study.number}_data.csv")


@router.get("/exports/queries.csv")
def export_queries(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("report.export")
    rows = []
    for q in db.execute(select(Query).where(Query.study_id == ctx.study.id).order_by(Query.id)).scalars():
        rows.append([q.id, q.subject.screening_number, q.form_instance.form.short_name, q.field.column_name if q.field else "",
                     q.origin, q.status, q.text, q.created_at, q.closed_at or "",
                     " | ".join(f"{m.action}: {m.text}" for m in q.messages)])
    return _csv(rows, ["QUERY_ID", "SUBJID", "FORM", "ITEM", "ORIGIN", "STATUS", "TEXT", "CREATED", "CLOSED", "THREAD"],
                f"{ctx.study.number}_queries.csv")


def _audit_stmt(ctx: StudyCtx, action, user, subject_id, entity_type, entity_id=None):
    stmt = select(AuditLog).where(AuditLog.study_id == ctx.study.id).order_by(AuditLog.id.desc())
    if entity_id:
        stmt = stmt.where(AuditLog.entity_id == entity_id)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if user:
        stmt = stmt.where(AuditLog.user_email.ilike(f"%{user}%"))
    if subject_id:
        stmt = stmt.where(AuditLog.subject_id == subject_id)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    return stmt


@router.get("/audit")
def study_audit(action: Optional[str] = None, user: Optional[str] = None, subject_id: Optional[int] = None,
                entity_type: Optional[str] = None, entity_id: Optional[int] = None, limit: int = 300, offset: int = 0,
                ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("audit.view")
    stmt = _audit_stmt(ctx, action, user, subject_id, entity_type, entity_id)
    total = db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar()
    rows = db.execute(stmt.limit(min(limit, 1000)).offset(offset)).scalars()
    subjects = {s.id: s.screening_number for s in db.execute(select(Subject).where(Subject.study_id == ctx.study.id)).scalars()}
    out = []
    for r in rows:
        d = audit_out(r)
        d["subject"] = subjects.get(r.subject_id)
        out.append(d)
    actions = [a for a in db.execute(select(func.distinct(AuditLog.action)).where(AuditLog.study_id == ctx.study.id)).scalars()]
    return {"total": total, "rows": out, "actions": sorted(actions)}


@router.get("/exports/audit.csv")
def export_audit(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("report.export")
    rows = [[r.id, r.ts, r.user_email, r.action, r.entity_type, r.entity_id, r.subject_id or "", r.field or "",
             r.old_value or "", r.new_value or "", r.reason or "", r.ip_address or "", r.hash]
            for r in db.execute(_audit_stmt(ctx, None, None, None, None)).scalars()]
    return _csv(rows, ["ID", "TIMESTAMP_UTC", "USER", "ACTION", "ENTITY", "ENTITY_ID", "SUBJECT_ID", "FIELD", "OLD", "NEW",
                       "REASON", "IP", "SHA256"], f"{ctx.study.number}_audit_trail.csv")


@portfolio.get("")
def portfolio_view(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.is_superuser:
        studies = db.execute(select(Study)).scalars().all()
    else:
        ids = select(StudyMember.study_id).where(StudyMember.user_id == user.id, StudyMember.is_active)
        studies = db.execute(select(Study).where(Study.id.in_(ids))).scalars().all()
    out = []
    for s in studies:
        n = db.execute(select(func.count()).where(Subject.study_id == s.id, Subject.is_test.is_(False))).scalar()
        oq = db.execute(select(func.count()).where(Query.study_id == s.id, Query.status.in_(("OPEN", "REOPENED")))).scalar()
        out.append({"id": s.id, "code": s.code, "title": s.title, "status": s.status, "phase": s.phase,
                    "enrolled": n, "target": s.target_enrollment, "open_queries": oq, "sites": len(s.sites)})
    return out
