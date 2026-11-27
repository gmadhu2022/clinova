from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..database import get_db
from ..deps import client_ip, require_superuser
from ..models import EmailOutbox, StudyMember, User
from ..schemas import UserIn, UserPatch
from ..security import generate_temp_password, hash_password
from ..services.mailer import invite_body, send_mail

router = APIRouter(prefix="/admin", tags=["System administration"])


def user_row(u: User, db: Session) -> dict:
    memberships = db.execute(select(StudyMember).where(StudyMember.user_id == u.id)).scalars().all()
    return {
        "id": u.id, "email": u.email, "full_name": u.full_name, "phone": u.phone, "organization": u.organization,
        "is_active": u.is_active, "is_superuser": u.is_superuser, "must_change_password": u.must_change_password,
        "locked": bool(u.locked_until), "last_login_at": u.last_login_at, "created_at": u.created_at,
        "memberships": [{"study_id": m.study_id, "role": m.role, "site_id": m.site_id, "is_active": m.is_active} for m in memberships],
    }


@router.get("/users")
def list_users(db: Session = Depends(get_db), _: User = Depends(require_superuser)):
    return [user_row(u, db) for u in db.execute(select(User).order_by(User.full_name)).scalars()]


@router.post("/users", status_code=201)
def create_user(body: UserIn, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_superuser)):
    email = body.email.lower()
    if db.execute(select(User).where(User.email == email)).scalar():
        raise HTTPException(409, "A user with this e-mail already exists. User names are unique and never reused.")
    temp = generate_temp_password()
    u = User(email=email, full_name=body.full_name, phone=body.phone, organization=body.organization,
             is_superuser=body.is_superuser, password_hash=hash_password(temp), must_change_password=True)
    db.add(u)
    db.flush()
    audit.record(db, user=admin, action="USER_CREATED", entity_type="user", entity_id=u.id, new=email, ip=client_ip(request))
    mail = None
    if body.send_invite:
        mail = send_mail(db, email, "Your Clinova EDC account", invite_body(u.full_name, email, temp), {"kind": "invite", "user_id": u.id})
    db.commit()
    out = user_row(u, db)
    out["temporary_password"] = temp if not mail or mail.status != "SENT" else None
    out["mail_status"] = mail.status if mail else None
    return out


@router.patch("/users/{user_id}")
def update_user(user_id: int, body: UserPatch, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_superuser)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u.id == admin.id and body.is_active is False:
        raise HTTPException(400, "You cannot deactivate your own account")
    for k, v in body.model_dump(exclude_unset=True, exclude={"reason"}).items():
        old = getattr(u, k)
        if old != v:
            setattr(u, k, v)
            audit.record(db, user=admin, action="USER_UPDATED", entity_type="user", entity_id=u.id, field=k, old=old, new=v,
                         reason=body.reason, ip=client_ip(request))
    db.commit()
    return user_row(u, db)


@router.post("/users/{user_id}/unlock")
def unlock(user_id: int, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_superuser)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    u.locked_until = None
    u.failed_attempts = 0
    audit.record(db, user=admin, action="ACCOUNT_UNLOCKED", entity_type="user", entity_id=u.id, ip=client_ip(request))
    db.commit()
    return user_row(u, db)


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: int, request: Request, db: Session = Depends(get_db), admin: User = Depends(require_superuser)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    temp = generate_temp_password()
    u.password_history = ([u.password_hash] + list(u.password_history or []))[:5]
    u.password_hash = hash_password(temp)
    u.must_change_password = True
    u.locked_until = None
    audit.record(db, user=admin, action="PASSWORD_RESET", entity_type="user", entity_id=u.id, ip=client_ip(request))
    mail = send_mail(db, u.email, "Clinova EDC password reset", invite_body(u.full_name, u.email, temp), {"kind": "reset"})
    db.commit()
    return {"temporary_password": temp if mail.status != "SENT" else None, "mail_status": mail.status}


@router.get("/outbox")
def outbox(db: Session = Depends(get_db), _: User = Depends(require_superuser)):
    rows = db.execute(select(EmailOutbox).order_by(EmailOutbox.id.desc()).limit(200)).scalars()
    return [{"id": r.id, "to": r.to_address, "subject": r.subject, "body": r.body, "status": r.status,
             "error": r.error, "created_at": r.created_at} for r in rows]


@router.get("/audit/verify", summary="Verify integrity of the hash-chained audit trail")
def verify(db: Session = Depends(get_db), _: User = Depends(require_superuser)):
    return audit.verify_chain(db)
