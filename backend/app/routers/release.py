"""Environment promotion: Design (database builder) -> UAT -> Production (LIVE) -> Locked."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import PERMISSIONS, ROLES, StudyCtx, confirm_signature, study_ctx
from ..models import (Arm, ESignature, FormDef, RandomizationSlot, ReleaseApproval, ReleaseRequest, StudyMember,
                      UatTestCase, User, VisitDef)
from ..schemas import ReleaseDecisionIn, ReleaseIn, UatCaseIn, UatResultIn
from ..security import signature_manifest_hash
from ..services.mailer import send_mail
from .studies import _audit

router = APIRouter(prefix="/studies/{study_id}/releases", tags=["Release management"])
settings = get_settings()

TRANSITIONS = {("DESIGN", "UAT"), ("UAT", "LIVE"), ("UAT", "DESIGN"), ("LIVE", "LOCKED"), ("LOCKED", "LIVE")}


def readiness(ctx: StudyCtx, db: Session) -> list[dict]:
    sid = ctx.study.id
    visits = db.execute(select(VisitDef).where(VisitDef.study_id == sid)).scalars().all()
    forms = db.execute(select(FormDef).where(FormDef.study_id == sid)).scalars().all()
    arms = db.execute(select(func.count()).where(Arm.study_id == sid, Arm.status == "ACTIVE")).scalar()
    slots = db.execute(select(func.count()).where(RandomizationSlot.study_id == sid)).scalar()
    cases = db.execute(select(UatTestCase.result).where(UatTestCase.study_id == sid)).scalars().all()
    uat = []
    if ctx.study.status == "UAT":
        uat = [{"check": "UAT test cases written", "ok": bool(cases)},
               {"check": f"All UAT test cases executed and passed ({sum(1 for c in cases if c == 'PASS')}/{len(cases)})",
                "ok": bool(cases) and all(c == "PASS" for c in cases)}]
    return uat + [
        {"check": "At least one active site", "ok": any(s.status == "ACTIVE" for s in ctx.study.sites)},
        {"check": "Visit schedule defined", "ok": bool(visits)},
        {"check": "Every scheduled visit has forms", "ok": bool(visits) and all(v.forms for v in visits if v.visit_type == "SCHEDULED")},
        {"check": "All CRFs approved", "ok": bool(forms) and all(f.design_status == "APPROVED" for f in forms)},
        {"check": "Study arms defined", "ok": arms >= 2 or ctx.study.blinding == "OPEN"},
        {"check": "Randomization schedule generated", "ok": slots > 0 or arms < 2},
    ]


def rel_out(r: ReleaseRequest, db: Session) -> dict:
    requester = db.get(User, r.requested_by) if r.requested_by else None
    return {"id": r.id, "from_status": r.from_status, "to_status": r.to_status, "study_version": r.study_version,
            "notes": r.notes, "uat_summary": r.uat_summary, "status": r.status, "required_approvals": r.required_approvals,
            "requested_by": requester.full_name if requester else None, "created_at": r.created_at, "completed_at": r.completed_at,
            "approvals": [{"user": a.user.full_name, "role": ROLES.get(a.role, a.role), "decision": a.decision,
                           "comment": a.comment, "created_at": a.created_at} for a in r.approvals]}


# ----------------------------------------------------------------- UAT test cases
def case_out(c: UatTestCase) -> dict:
    return {"id": c.id, "ref": c.ref, "area": c.area, "title": c.title, "steps": c.steps, "expected": c.expected,
            "actual": c.actual, "result": c.result, "executed_by": c.executed_by, "executed_at": c.executed_at,
            "study_version": c.study_version}


@router.get("/uat-cases", summary="UAT test-case log")
def list_cases(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(UatTestCase).where(UatTestCase.study_id == ctx.study.id).order_by(UatTestCase.id)).scalars()
    return [case_out(c) for c in rows]


@router.post("/uat-cases", status_code=201, summary="Write a UAT test case")
def add_case(body: UatCaseIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("release.request")
    if ctx.study.status not in ("DESIGN", "UAT"):
        raise HTTPException(409, "Test cases are written before go-live")
    n = (db.execute(select(func.count()).where(UatTestCase.study_id == ctx.study.id)).scalar() or 0) + 1
    c = UatTestCase(study_id=ctx.study.id, ref=f"TC-{n:03d}", study_version=ctx.study.version, **body.model_dump())
    db.add(c)
    db.flush()
    _audit(db, ctx, "UAT_CASE_WRITTEN", "uat_case", c.id, new=f"{c.ref} {c.title}")
    db.commit()
    return case_out(c)


@router.post("/uat-cases/{case_id}/result", summary="Record a UAT execution result")
def record_result(case_id: int, body: UatResultIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("release.request")
    c = db.get(UatTestCase, case_id)
    if not c or c.study_id != ctx.study.id:
        raise HTTPException(404, "Test case not found")
    if ctx.study.status != "UAT":
        raise HTTPException(409, "Test cases are executed in the UAT environment")
    if body.result == "FAIL" and not (body.actual and body.actual.strip()):
        raise HTTPException(400, "Describe the actual result of a failed test case")
    old = c.result
    c.result, c.actual = body.result, (body.actual or "").strip() or None
    c.executed_by, c.executed_at = ctx.user.full_name, datetime.now(timezone.utc)
    c.study_version = ctx.study.version
    _audit(db, ctx, "UAT_CASE_EXECUTED", "uat_case", c.id, field=c.ref, old=old, new=body.result, reason=c.actual)
    db.commit()
    return case_out(c)


@router.get("")
def list_releases(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(ReleaseRequest).where(ReleaseRequest.study_id == ctx.study.id).order_by(ReleaseRequest.id.desc())).scalars()
    return {"status": ctx.study.status, "version": ctx.study.version, "readiness": readiness(ctx, db),
            "releases": [rel_out(r, db) for r in rows]}


@router.post("", status_code=201)
def request_release(body: ReleaseIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("release.request")
    cur = ctx.study.status
    if (cur, body.to_status) not in TRANSITIONS:
        raise HTTPException(400, f"A study cannot move from {cur} to {body.to_status}")
    if db.execute(select(ReleaseRequest).where(ReleaseRequest.study_id == ctx.study.id, ReleaseRequest.status == "PENDING")).scalar():
        raise HTTPException(409, "Another release request is pending")
    if body.to_status in ("UAT", "LIVE"):
        failed = [c["check"] for c in readiness(ctx, db) if not c["ok"]]
        if failed:
            raise HTTPException(400, {"message": "The study is not ready for release", "errors": {str(i): f for i, f in enumerate(failed)}})
    if body.to_status == "LIVE" and not (body.uat_summary and len(body.uat_summary) > 10):
        raise HTTPException(400, "Summarise the user acceptance testing (UAT) results before requesting go-live")
    r = ReleaseRequest(study_id=ctx.study.id, from_status=cur, to_status=body.to_status, study_version=ctx.study.version,
                       notes=body.notes, uat_summary=body.uat_summary, requested_by=ctx.user.id,
                       required_approvals=1 if body.to_status == "DESIGN" else 2)
    db.add(r)
    db.flush()
    _audit(db, ctx, "RELEASE_REQUESTED", "release", r.id, old=cur, new=body.to_status, reason=body.notes)
    approvers = db.execute(select(StudyMember).where(StudyMember.study_id == ctx.study.id, StudyMember.is_active,
                                                     StudyMember.role.in_(PERMISSIONS["release.approve"]))).scalars()
    for m in {m.user_id: m for m in approvers}.values():
        send_mail(db, m.user.email, f"[{ctx.study.code}] Approval needed: {cur} → {body.to_status}",
                  f"Dear {m.user.full_name},\n\n{ctx.user.full_name} requested to move study {ctx.study.code} from {cur} to "
                  f"{body.to_status}.\n\nNotes: {body.notes or '-'}\n\nReview and sign at {settings.frontend_url}/release\n\n— Clinova EDC")
    db.commit()
    return rel_out(r, db)


@router.post("/{release_id}/decision")
def decide(release_id: int, body: ReleaseDecisionIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("release.approve")
    r = db.get(ReleaseRequest, release_id)
    if not r or r.study_id != ctx.study.id:
        raise HTTPException(404, "Release request not found")
    if r.status != "PENDING":
        raise HTTPException(409, "This request is already decided")
    if any(a.user_id == ctx.user.id for a in r.approvals):
        raise HTTPException(409, "You have already signed this request")
    if r.requested_by == ctx.user.id and r.required_approvals > 1:
        raise HTTPException(403, "The requester cannot approve their own release (segregation of duties)")
    confirm_signature(ctx.user, body.password)
    now = datetime.now(timezone.utc)
    meaning = f"{'Approval' if body.decision == 'APPROVE' else 'Rejection'} of release {r.from_status} → {r.to_status}"
    sig = ESignature(user_id=ctx.user.id, signer_name=ctx.user.full_name, meaning=meaning, entity_type="release",
                     entity_id=r.id, signed_at=now,
                     manifest_hash=signature_manifest_hash(ctx.user.id, ctx.user.full_name, meaning, "release", r.id, now))
    db.add(sig)
    db.flush()
    role = next((x for x in ("STUDY_ADMIN", "DATA_MANAGER", "SPONSOR", "MEDICAL_MONITOR") if x in ctx.roles), "STUDY_ADMIN")
    r.approvals.append(ReleaseApproval(user_id=ctx.user.id, role=role, decision=body.decision, comment=body.comment, signature_id=sig.id))
    _audit(db, ctx, f"RELEASE_{body.decision}", "release", r.id, reason=body.comment, new=meaning)
    if body.decision == "REJECT":
        r.status, r.completed_at = "REJECTED", now
    elif sum(1 for a in r.approvals if a.decision == "APPROVE") >= r.required_approvals:
        r.status, r.completed_at = "APPROVED", now
        s = ctx.study
        old = s.status
        s.status = r.to_status
        if r.to_status == "LIVE" and old == "UAT":
            s.version += 1
        _audit(db, ctx, "STUDY_ENVIRONMENT", "study", s.id, field="status", old=old, new=s.status, reason=f"Release #{r.id}")
        if r.to_status in ("UAT", "LIVE"):
            env = "Production" if r.to_status == "LIVE" else "UAT"
            team = db.execute(select(StudyMember).where(StudyMember.study_id == s.id, StudyMember.is_active)).scalars()
            for m in {m.user_id: m for m in team}.values():
                send_mail(db, m.user.email, f"{s.code} is now live in {env}",
                          f"Dear {m.user.full_name},\n\nStudy {s.code} — {s.title} has been released to {env} "
                          f"(version {s.version}).\n\nURL: {settings.frontend_url}\nUser name: {m.user.email}\n"
                          f"Your role: {ROLES.get(m.role, m.role)}\n\nUse your existing password. New users received a "
                          "separate e-mail with a temporary password.\n\n— Clinova EDC")
    db.commit()
    return rel_out(r, db)
