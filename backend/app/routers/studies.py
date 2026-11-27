"""Study setup: study information, documents, sites, study team, arms, kits and randomization."""
import hashlib
from datetime import datetime, timezone
import os
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..config import get_settings
from ..database import get_db
from ..deps import PERMISSIONS, ROLES, StudyCtx, client_ip, get_current_user, study_ctx
from ..models import (Arm, Kit, KitType, RandomizationSlot, Site, Study, StudyDocument, StudyMember, Subject, User)
from ..schemas import (ArmIn, KitGenerateIn, KitTypeIn, MemberIn, RandomizationIn, RevokeIn, SiteIn, StudyIn, StudyPatch)
from ..security import generate_temp_password, hash_password
from ..services.mailer import invite_body, send_mail
from ..services.randomization import generate_schedule

router = APIRouter(prefix="/studies", tags=["Study setup"])
settings = get_settings()


def study_out(s: Study, db: Session, ctx_roles: list[str] | None = None) -> dict:
    enrolled = db.execute(select(func.count()).where(Subject.study_id == s.id, Subject.is_test.is_(False))).scalar()
    return {
        "id": s.id, "code": s.code, "number": s.number, "title": s.title, "protocol_number": s.protocol_number,
        "phase": s.phase, "sponsor": s.sponsor, "therapeutic_area": s.therapeutic_area, "indication": s.indication,
        "design": s.design, "blinding": s.blinding, "target_enrollment": s.target_enrollment, "status": s.status,
        "version": s.version, "description": s.description, "randomization_block_size": s.randomization_block_size,
        "enrolled": enrolled, "site_count": len(s.sites), "created_at": s.created_at, "my_roles": ctx_roles or [],
    }


def ensure_design(ctx: StudyCtx):
    if ctx.study.status != "DESIGN":
        raise HTTPException(409, f"The study is in {ctx.study.status}. Design changes are only allowed in the DESIGN "
                                 "environment — raise a release request to return the study to design for an amendment.")


def _audit(db, ctx: StudyCtx, action, entity, eid, **kw):
    audit.record(db, user=ctx.user, action=action, entity_type=entity, entity_id=eid, study_id=ctx.study.id, ip=ctx.ip, **kw)


# ----------------------------------------------------------------- study
@router.get("")
def list_studies(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.is_superuser:
        studies = db.execute(select(Study).order_by(Study.id)).scalars().all()
    else:
        ids = select(StudyMember.study_id).where(StudyMember.user_id == user.id, StudyMember.is_active)
        studies = db.execute(select(Study).where(Study.id.in_(ids)).order_by(Study.id)).scalars().all()
    return [study_out(s, db) for s in studies]


@router.post("", status_code=201)
def create_study(body: StudyIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.is_superuser:
        raise HTTPException(403, "Only system administrators can create studies")
    if db.execute(select(Study).where(Study.code == body.code)).scalar():
        raise HTTPException(409, "Study code already exists")
    s = Study(**body.model_dump())
    db.add(s)
    db.flush()
    db.add(StudyMember(study_id=s.id, user_id=user.id, role="STUDY_ADMIN"))
    audit.record(db, user=user, action="STUDY_CREATED", entity_type="study", entity_id=s.id, study_id=s.id,
                 new=body.code, ip=client_ip(request))
    db.commit()
    return study_out(s, db)


@router.get("/{study_id}")
def get_study(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    out = study_out(ctx.study, db, sorted(ctx.roles))
    out["unblinded"] = ctx.unblinded
    out["permissions"] = sorted(p for p in PERMISSIONS if ctx.can(p))
    out["site_ids"] = sorted(ctx.site_ids) if ctx.site_ids is not None else None
    return out


@router.patch("/{study_id}")
def update_study(body: StudyPatch, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    s = ctx.study
    data = body.model_dump(exclude_unset=True, exclude={"reason"})
    if "blinding" in data and s.status != "DESIGN":
        raise HTTPException(409, "Blinding can only be changed in the DESIGN environment")
    for k, v in data.items():
        if getattr(s, k) != v:
            _audit(db, ctx, "STUDY_UPDATED", "study", s.id, field=k, old=getattr(s, k), new=v, reason=body.reason)
            setattr(s, k, v)
    db.commit()
    return study_out(s, db, sorted(ctx.roles))


# ----------------------------------------------------------------- documents
@router.get("/{study_id}/documents")
def list_documents(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    docs = db.execute(select(StudyDocument).where(StudyDocument.study_id == ctx.study.id).order_by(StudyDocument.id.desc())).scalars()
    return [{"id": d.id, "name": d.name, "doc_type": d.doc_type, "version": d.version, "filename": d.filename,
             "size_bytes": d.size_bytes, "sha256": d.sha256, "created_at": d.created_at} for d in docs]


@router.post("/{study_id}/documents", status_code=201)
async def upload_document(
    name: str = Form(...), doc_type: str = Form("OTHER"), version: str = Form("1.0"),
    file: UploadFile = File(...), ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db),
):
    ctx.require("study.setup")
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(413, "File exceeds 25 MB")
    os.makedirs(settings.upload_dir, exist_ok=True)
    stored = os.path.join(settings.upload_dir, f"{uuid.uuid4().hex}_{os.path.basename(file.filename or 'doc')}")
    with open(stored, "wb") as fh:
        fh.write(data)
    d = StudyDocument(study_id=ctx.study.id, name=name, doc_type=doc_type, version=version, filename=file.filename,
                      stored_path=stored, size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), uploaded_by=ctx.user.id)
    db.add(d)
    db.flush()
    _audit(db, ctx, "DOCUMENT_UPLOADED", "document", d.id, new=f"{name} v{version} ({d.sha256[:12]})")
    db.commit()
    return {"id": d.id}


@router.get("/{study_id}/documents/{doc_id}/download")
def download_document(doc_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    d = db.get(StudyDocument, doc_id)
    if not d or d.study_id != ctx.study.id or not d.stored_path or not os.path.exists(d.stored_path):
        raise HTTPException(404, "Document not found")
    return FileResponse(d.stored_path, filename=d.filename)


# ----------------------------------------------------------------- sites
def site_out(s: Site, db: Session) -> dict:
    enrolled = db.execute(select(func.count()).where(Subject.site_id == s.id, Subject.is_test.is_(False))).scalar()
    return {"id": s.id, "site_number": s.site_number, "name": s.name, "principal_investigator": s.principal_investigator,
            "city": s.city, "country": s.country, "target_enrollment": s.target_enrollment, "status": s.status, "enrolled": enrolled}


@router.get("/{study_id}/sites")
def list_sites(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    q = select(Site).where(Site.study_id == ctx.study.id).order_by(Site.site_number)
    return [site_out(s, db) for s in db.execute(q).scalars() if ctx.site_ids is None or s.id in ctx.site_ids]


@router.post("/{study_id}/sites", status_code=201)
def create_site(body: SiteIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    if db.execute(select(Site).where(Site.study_id == ctx.study.id, Site.site_number == body.site_number)).scalar():
        raise HTTPException(409, f"Site number {body.site_number} is already used in this study")
    s = Site(study_id=ctx.study.id, **body.model_dump())
    db.add(s)
    db.flush()
    _audit(db, ctx, "SITE_CREATED", "site", s.id, new=f"{s.site_number} - {s.name}")
    db.commit()
    return site_out(s, db)


@router.put("/{study_id}/sites/{site_id}")
def update_site(site_id: int, body: SiteIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    s = db.get(Site, site_id)
    if not s or s.study_id != ctx.study.id:
        raise HTTPException(404, "Site not found")
    for k, v in body.model_dump().items():
        if getattr(s, k) != v:
            _audit(db, ctx, "SITE_UPDATED", "site", s.id, field=k, old=getattr(s, k), new=v)
            setattr(s, k, v)
    db.commit()
    return site_out(s, db)


# ----------------------------------------------------------------- study team
@router.get("/{study_id}/team")
def list_team(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(StudyMember).where(StudyMember.study_id == ctx.study.id).order_by(StudyMember.id)).scalars()
    return [{"id": m.id, "user_id": m.user_id, "email": m.user.email, "full_name": m.user.full_name, "phone": m.user.phone,
             "role": m.role, "role_name": ROLES.get(m.role, m.role), "site_id": m.site_id,
             "site": f"{m.site.site_number} - {m.site.name}" if m.site else "All sites", "is_active": m.is_active,
             "access_basis": m.access_basis, "siv_date": m.siv_date, "revoked_at": m.revoked_at,
             "revoke_reason": m.revoke_reason, "granted_at": m.created_at,
             "last_login_at": m.user.last_login_at} for m in rows]


SITE_ROLES = {"CRC", "INVESTIGATOR"}


def check_access(db: Session, ctx: StudyCtx, body: MemberIn) -> Optional[User]:
    """Access rules: site roles need a site of this study, and a CRC works at exactly one site for the whole study."""
    if body.role not in ROLES:
        raise HTTPException(400, f"Unknown role {body.role}")
    if body.role in SITE_ROLES and not body.site_id:
        raise HTTPException(400, f"A {ROLES[body.role]} must be assigned to a site")
    if body.site_id:
        site = db.get(Site, body.site_id)
        if not site or site.study_id != ctx.study.id:
            raise HTTPException(400, "Site does not belong to this study")
    email = body.email.lower()
    user = db.execute(select(User).where(User.email == email)).scalar()
    if user and body.role == "CRC":
        other = db.execute(select(StudyMember).where(
            StudyMember.study_id == ctx.study.id, StudyMember.user_id == user.id, StudyMember.role == "CRC",
            StudyMember.is_active, StudyMember.site_id != body.site_id)).scalar()
        if other:
            raise HTTPException(409, f"{email} is already the CRC at site {other.site.site_number if other.site else '?'}. "
                                     "A CRC works at only one site per study — revoke that access first.")
    if not user and not body.full_name:
        raise HTTPException(400, "Full name is required to create a new user")
    return user


def grant_access(db: Session, ctx: StudyCtx, body: MemberIn) -> dict:
    """Create the user if needed (invited by e-mail) and grant the study role."""
    user = check_access(db, ctx, body)
    email = body.email.lower()
    temp = None
    mail_status = None
    if not user:
        temp = generate_temp_password()
        user = User(email=email, full_name=body.full_name, phone=body.phone, password_hash=hash_password(temp))
        db.add(user)
        db.flush()
        audit.record(db, user=ctx.user, action="USER_CREATED", entity_type="user", entity_id=user.id, new=email, ip=ctx.ip)
    exists = db.execute(select(StudyMember).where(StudyMember.study_id == ctx.study.id, StudyMember.user_id == user.id,
                                                  StudyMember.role == body.role, StudyMember.site_id == body.site_id)).scalar()
    if exists:
        exists.is_active, exists.revoked_at, exists.revoke_reason = True, None, None
        exists.access_basis, exists.siv_date = body.access_basis or exists.access_basis, body.siv_date or exists.siv_date
    else:
        db.add(StudyMember(study_id=ctx.study.id, user_id=user.id, role=body.role, site_id=body.site_id,
                           access_basis=body.access_basis, siv_date=body.siv_date))
    _audit(db, ctx, "ROLE_GRANTED", "study_member", user.id, field=body.role,
           new=f"{email} site={body.site_id or 'ALL'}" + (f" basis={body.access_basis}" if body.access_basis else ""))
    if temp:
        mail = send_mail(db, email, f"Access to {ctx.study.code} on Clinova EDC",
                         invite_body(user.full_name, email, temp, ctx.study.code), {"kind": "invite", "study_id": ctx.study.id})
        mail_status = mail.status
    elif ctx.study.status == "LIVE":
        send_mail(db, email, f"Access granted: {ctx.study.code}",
                  f"Dear {user.full_name},\n\nYou now have the role {ROLES[body.role]} in study {ctx.study.code}.\n"
                  f"Sign in at {settings.frontend_url}/login with your existing credentials.\n\n— Clinova EDC")
    return {"user_id": user.id, "email": email, "created": temp is not None,
            "temporary_password": temp if temp and mail_status != "SENT" else None, "mail_status": mail_status}


@router.post("/{study_id}/team", status_code=201)
def add_member(body: MemberIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("team.manage")
    out = grant_access(db, ctx, body)
    db.commit()
    return out


IMPORT_COLUMNS = ["email", "full_name", "role", "site_number", "phone", "siv_date", "access_basis"]


@router.get("/{study_id}/team/import-template", summary="User Access Form template (CSV)")
def access_form_template(ctx: StudyCtx = Depends(study_ctx)):
    import csv
    import io

    from fastapi.responses import StreamingResponse

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(IMPORT_COLUMNS)
    w.writerow(["crc.site01@hospital.org", "Asha Rao", "CRC", "01", "+91 90000 00000", "2026-11-20", "SIV 20-Nov-2026, DDL v1"])
    w.writerow(["pi.site01@hospital.org", "Dr K Menon", "INVESTIGATOR", "01", "", "2026-11-20", "SIV 20-Nov-2026, DDL v1"])
    w.writerow(["# roles: " + ", ".join(ROLES), "", "", "", "", "", ""])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{ctx.study.code}_user_access_form.csv"'})


@router.post("/{study_id}/team/import", summary="Import the User Access Form (CSV or XLSX)")
async def import_access_form(file: UploadFile = File(...), dry_run: bool = Form(False),
                             ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    """Each row grants one role. Users are created and invited by e-mail; site roles must name a site of the
    study. Rows are validated first; nothing is saved when dry_run is true or any row fails."""
    import csv
    import io

    ctx.require("team.manage")
    raw = await file.read()
    if len(raw) > 2_000_000:
        raise HTTPException(413, "The file is larger than 2 MB")
    rows: list[dict] = []
    name = (file.filename or "").lower()
    if name.endswith(".xlsx"):
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise HTTPException(400, "Save the form as CSV (Excel: File > Save as > CSV UTF-8) and upload it again")
        ws = load_workbook(io.BytesIO(raw), read_only=True, data_only=True).active
        it = ws.iter_rows(values_only=True)
        head = [str(h or "").strip().lower() for h in next(it, [])]
        rows = [{head[i]: ("" if c is None else str(c).strip()) for i, c in enumerate(r) if i < len(head)} for r in it]
    else:
        text = raw.decode("utf-8-sig", errors="replace")
        rows = [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(io.StringIO(text))]
    rows = [r for r in rows if r.get("email") and not r["email"].startswith("#")]
    if not rows:
        raise HTTPException(400, f"No rows found. Use the template columns: {', '.join(IMPORT_COLUMNS)}")
    sites = {s.site_number: s for s in db.execute(select(Site).where(Site.study_id == ctx.study.id)).scalars()}
    bodies, errors = [], []
    crc_site: dict[str, str] = {}
    for n, r in enumerate(rows, start=2):  # pass 1: validate every row; nothing is written or e-mailed
        role = r.get("role", "").upper().replace(" ", "_")
        role = {"PI": "INVESTIGATOR", "DM": "DATA_MANAGER", "MONITOR": "CRA"}.get(role, role)
        site_no = r.get("site_number", "").zfill(2) if r.get("site_number") else ""
        site = sites.get(site_no) if site_no else None
        if site_no and not site:
            errors.append({"row": n, "email": r["email"], "error": f"Site {site_no} is not enrolled in this study"})
            continue
        try:
            body = MemberIn(email=r["email"], full_name=r.get("full_name") or None, phone=r.get("phone") or None, role=role,
                            site_id=site.id if site else None, siv_date=r.get("siv_date") or None,
                            access_basis=r.get("access_basis") or "User Access Form import")
            check_access(db, ctx, body)
        except HTTPException as e:
            errors.append({"row": n, "email": r["email"], "error": e.detail if isinstance(e.detail, str) else str(e.detail)})
            continue
        except Exception as e:  # schema validation (bad e-mail, date format)
            errors.append({"row": n, "email": r.get("email"), "error": str(e).splitlines()[-1][:200]})
            continue
        if role == "CRC":
            key = body.email.lower()
            if crc_site.setdefault(key, site_no) != site_no:
                errors.append({"row": n, "email": key, "error": "The same CRC is listed for two sites"})
                continue
        bodies.append((n, body))
    if errors or dry_run:
        return {"imported": 0, "valid": len(bodies), "errors": errors, "dry_run": dry_run}
    results = [{"row": n, **grant_access(db, ctx, b)} for n, b in bodies]  # pass 2: grant and invite
    _audit(db, ctx, "ACCESS_FORM_IMPORTED", "study", ctx.study.id, new=f"{len(results)} role(s) from {file.filename}")
    db.commit()
    return {"imported": len(results), "results": results, "errors": []}


@router.delete("/{study_id}/team/{member_id}")
def revoke_member(member_id: int, reason: str = "", ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    """User Access Revoke: the reason (revoke request reference) is mandatory and kept with the record."""
    ctx.require("team.manage")
    body = RevokeIn(reason=reason) if len(reason.strip()) >= 5 else None
    if not body:
        raise HTTPException(400, "Enter the reason / revoke request reference (at least 5 characters)")
    m = db.get(StudyMember, member_id)
    if not m or m.study_id != ctx.study.id:
        raise HTTPException(404, "Member not found")
    if not m.is_active:
        raise HTTPException(409, "Access is already revoked")
    m.is_active = False  # never delete: the history of who had access is part of the record
    m.revoked_at, m.revoke_reason = datetime.now(timezone.utc), body.reason
    _audit(db, ctx, "ROLE_REVOKED", "study_member", m.user_id, field=m.role, old="active", new="revoked", reason=body.reason)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- arms
def arm_out(a: Arm) -> dict:
    return {"id": a.id, "code": a.code, "name": a.name, "description": a.description,
            "allocation_ratio": a.allocation_ratio, "is_placebo": a.is_placebo, "status": a.status}


@router.get("/{study_id}/arms")
def list_arms(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return [arm_out(a) for a in db.execute(select(Arm).where(Arm.study_id == ctx.study.id).order_by(Arm.id)).scalars()]


@router.post("/{study_id}/arms", status_code=201)
def create_arm(body: ArmIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    ensure_design(ctx)
    a = Arm(study_id=ctx.study.id, **body.model_dump())
    db.add(a)
    db.flush()
    _audit(db, ctx, "ARM_CREATED", "arm", a.id, new=f"{a.name}: {a.description}")
    db.commit()
    return arm_out(a)


@router.put("/{study_id}/arms/{arm_id}")
def update_arm(arm_id: int, body: ArmIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("study.setup")
    ensure_design(ctx)
    a = db.get(Arm, arm_id)
    if not a or a.study_id != ctx.study.id:
        raise HTTPException(404, "Arm not found")
    for k, v in body.model_dump().items():
        if getattr(a, k) != v:
            _audit(db, ctx, "ARM_UPDATED", "arm", a.id, field=k, old=getattr(a, k), new=v)
            setattr(a, k, v)
    db.commit()
    return arm_out(a)


# ----------------------------------------------------------------- kits
@router.get("/{study_id}/kit-types")
def list_kit_types(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    rows = db.execute(select(KitType).where(KitType.study_id == ctx.study.id).order_by(KitType.id)).scalars()
    show = ctx.unblinded or (ctx.can("iwrs.manage") and ctx.study.status == "DESIGN")
    return [{"id": k.id, "name": k.name if show else f"Kit type {i + 1}", "description": k.description if show else "Blinded",
             "units_per_kit": k.units_per_kit, "arm_id": k.arm_id if show else None, "arm": k.arm.name if show else "Blinded"}
            for i, k in enumerate(rows)]


@router.post("/{study_id}/kit-types", status_code=201)
def create_kit_type(body: KitTypeIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("iwrs.manage")
    arm = db.get(Arm, body.arm_id)
    if not arm or arm.study_id != ctx.study.id:
        raise HTTPException(400, "Arm does not belong to this study")
    k = KitType(study_id=ctx.study.id, **body.model_dump())
    db.add(k)
    db.flush()
    _audit(db, ctx, "KIT_DEFINED", "kit_type", k.id, new=f"{k.name}: {k.description}")
    db.commit()
    return {"id": k.id}


@router.post("/{study_id}/kits/generate")
def generate_kits(body: KitGenerateIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("iwrs.manage")
    import secrets as _secrets

    created = 0
    by_prefix: dict[str, list] = {}
    for row in body.rows:
        kt = db.get(KitType, row.kit_type_id)
        if not kt or kt.study_id != ctx.study.id:
            raise HTTPException(400, "Unknown kit definition")
        by_prefix.setdefault(row.prefix, []).append((row, kt))
    for prefix, rows in by_prefix.items():
        start = db.execute(select(func.count()).where(Kit.study_id == ctx.study.id, Kit.kit_number.like(f"{prefix}-%"))).scalar()
        total = sum(r.quantity for r, _ in rows)
        # Kit numbers are shuffled across kit types so a kit number never reveals the treatment arm.
        numbers = list(range(start + 1, start + total + 1))
        _secrets.SystemRandom().shuffle(numbers)
        it = iter(numbers)
        for row, kt in rows:
            for _ in range(row.quantity):
                db.add(Kit(study_id=ctx.study.id, kit_type_id=kt.id, kit_number=f"{prefix}-{next(it):05d}",
                           batch=row.batch, site_id=row.site_id))
            created += row.quantity
            _audit(db, ctx, "KITS_GENERATED", "kit_type", kt.id, new=f"{row.quantity} kits prefix {prefix} batch {row.batch}")
        db.flush()
    db.commit()
    return {"created": created}


@router.get("/{study_id}/kits")
def list_kits(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    show_arm = ctx.unblinded or (ctx.can("iwrs.manage") and ctx.study.status == "DESIGN")
    rows = db.execute(select(Kit).where(Kit.study_id == ctx.study.id).order_by(Kit.kit_number)).scalars()
    subjects = {s.id: s.screening_number for s in db.execute(select(Subject).where(Subject.study_id == ctx.study.id)).scalars()}
    sites = {s.id: s.site_number for s in ctx.study.sites}
    return [{"id": k.id, "kit_number": k.kit_number, "batch": k.batch, "status": k.status,
             "kit_type": k.kit_type.name if show_arm else "Blinded", "site": sites.get(k.site_id),
             "subject": subjects.get(k.subject_id), "assigned_at": k.assigned_at} for k in rows
            if ctx.site_ids is None or k.site_id in ctx.site_ids]


# ----------------------------------------------------------------- randomization
@router.get("/{study_id}/randomization")
def randomization_summary(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    total = db.execute(select(func.count()).where(RandomizationSlot.study_id == ctx.study.id)).scalar()
    used = db.execute(select(func.count()).where(RandomizationSlot.study_id == ctx.study.id, RandomizationSlot.subject_id.is_not(None))).scalar()
    out = {"total": total, "used": used, "block_size": ctx.study.randomization_block_size, "blinding": ctx.study.blinding,
           "can_view_list": ctx.can("iwrs.manage") and ctx.unblinded, "slots": []}
    if out["can_view_list"]:
        arms = {a.id: a.name for a in ctx.study.arms}
        rows = db.execute(select(RandomizationSlot).where(RandomizationSlot.study_id == ctx.study.id).order_by(RandomizationSlot.sequence).limit(500)).scalars()
        out["slots"] = [{"sequence": r.sequence, "block": r.block_number, "randomization_number": r.randomization_number,
                         "arm": arms.get(r.arm_id), "used": r.subject_id is not None} for r in rows]
    return out


@router.post("/{study_id}/randomization/generate")
def generate_randomization(body: RandomizationIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    ctx.require("iwrs.manage")
    n = generate_schedule(db, ctx.study, body.block_size, body.total, body.seed)
    _audit(db, ctx, "RANDOMIZATION_GENERATED", "study", ctx.study.id, new=f"{n} slots, block size {body.block_size}")
    db.commit()
    return {"generated": n}
