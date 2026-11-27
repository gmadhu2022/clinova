from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..config import get_settings
from ..database import get_db
from ..deps import ROLES, client_ip, get_current_user
from ..models import Study, StudyMember, User
from ..schemas import ChangePasswordIn, LoginIn
from ..security import create_access_token, hash_password, password_problems, verify_password

router = APIRouter(prefix="/auth", tags=["Authentication"])
settings = get_settings()


def _aware(dt):
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def user_out(user: User, db: Session) -> dict:
    rows = db.execute(
        select(StudyMember, Study).join(Study, Study.id == StudyMember.study_id)
        .where(StudyMember.user_id == user.id, StudyMember.is_active)
    ).all()
    studies: dict[int, dict] = {}
    for m, s in rows:
        entry = studies.setdefault(s.id, {"id": s.id, "code": s.code, "title": s.title, "status": s.status, "roles": [], "site_ids": []})
        if m.role not in entry["roles"]:
            entry["roles"].append(m.role)
        if m.site_id:
            entry["site_ids"].append(m.site_id)
    if user.is_superuser:
        for s in db.execute(select(Study)).scalars():
            studies.setdefault(s.id, {"id": s.id, "code": s.code, "title": s.title, "status": s.status, "roles": [], "site_ids": []})
    expiry = _aware(user.password_changed_at) + timedelta(days=settings.password_expiry_days)
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "organization": user.organization,
        "is_superuser": user.is_superuser,
        "must_change_password": user.must_change_password or expiry < datetime.now(timezone.utc),
        "password_expires_at": expiry,
        "last_login_at": user.last_login_at,
        "studies": list(studies.values()),
        "role_names": ROLES,
        "session_minutes": settings.access_token_minutes,
    }


def _login(db: Session, email: str, password: str, ip: str) -> dict:
    user = db.execute(select(User).where(User.email == email.lower())).scalar()
    now = datetime.now(timezone.utc)
    generic = HTTPException(401, "Invalid user name or password")
    if not user:
        audit.record(db, user=None, action="LOGIN_FAILED", entity_type="user", new=email, ip=ip)
        db.commit()
        raise generic
    if not user.is_active:
        raise HTTPException(403, "Account is deactivated. Contact your study administrator.")
    if user.locked_until and _aware(user.locked_until) > now:
        raise HTTPException(423, f"Account locked after repeated failed sign-ins. Try again after {settings.lockout_minutes} minutes or ask an administrator to unlock it.")
    if not verify_password(password, user.password_hash):
        user.failed_attempts += 1
        action = "LOGIN_FAILED"
        if user.failed_attempts >= settings.max_failed_logins:
            user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
            user.failed_attempts = 0
            action = "ACCOUNT_LOCKED"
        audit.record(db, user=user, action=action, entity_type="user", entity_id=user.id, ip=ip)
        db.commit()
        raise generic
    user.failed_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    audit.record(db, user=user, action="LOGIN", entity_type="user", entity_id=user.id, ip=ip)
    db.commit()
    token, exp = create_access_token(user.id)
    return {"access_token": token, "token_type": "bearer", "expires_at": exp, "user": user_out(user, db)}


@router.post("/token", summary="OAuth2 password flow (for API clients / Swagger)")
def token(request: Request, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    return _login(db, form.username, form.password, client_ip(request))


@router.post("/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    return _login(db, body.email, body.password, client_ip(request))


@router.post("/refresh", summary="Extend an active session")
def refresh(user: User = Depends(get_current_user)):
    token, exp = create_access_token(user.id)
    return {"access_token": token, "token_type": "bearer", "expires_at": exp}


@router.post("/logout")
def logout(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    audit.record(db, user=user, action="LOGOUT", entity_type="user", entity_id=user.id, ip=client_ip(request))
    db.commit()
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user_out(user, db)


@router.post("/change-password")
def change_password(body: ChangePasswordIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    history = [user.password_hash] + list(user.password_history or [])
    problems = password_problems(body.new_password, user.email, history[:5])
    if problems:
        raise HTTPException(400, "Password must contain " + ", ".join(problems))
    user.password_history = history[:5]
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = datetime.now(timezone.utc)
    user.must_change_password = False
    audit.record(db, user=user, action="PASSWORD_CHANGED", entity_type="user", entity_id=user.id, ip=client_ip(request))
    db.commit()
    return user_out(user, db)
