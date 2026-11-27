"""Request dependencies: current user, study context and role-based permissions."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_db
from .models import Study, StudyMember, User
from .security import decode_token, verify_password

oauth2 = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/token")

ROLES = {
    "STUDY_ADMIN": "Study Administrator",
    "DATA_MANAGER": "Data Manager",
    "CRC": "Clinical Research Coordinator",
    "INVESTIGATOR": "Principal Investigator",
    "CRA": "Clinical Research Associate (Monitor)",
    "MEDICAL_MONITOR": "Medical Monitor",
    "SPONSOR": "Sponsor Representative",
    "AUDITOR": "Auditor (read-only)",
    "UNBLINDED_PHARMACIST": "Unblinded Pharmacist",
}

PERMISSIONS: dict[str, set[str]] = {
    "study.view": set(ROLES),
    "study.setup": {"STUDY_ADMIN", "DATA_MANAGER"},
    "team.manage": {"STUDY_ADMIN"},
    "design.edit": {"STUDY_ADMIN", "DATA_MANAGER"},
    "iwrs.manage": {"STUDY_ADMIN", "DATA_MANAGER", "UNBLINDED_PHARMACIST"},
    "subject.create": {"CRC", "INVESTIGATOR"},
    "subject.randomize": {"CRC", "INVESTIGATOR"},
    "data.entry": {"CRC", "INVESTIGATOR"},
    "query.raise": {"DATA_MANAGER", "CRA", "MEDICAL_MONITOR"},
    "query.respond": {"CRC", "INVESTIGATOR"},
    "query.close": {"DATA_MANAGER", "CRA", "MEDICAL_MONITOR"},
    "review.sdv": {"CRA"},
    "review.sign": {"INVESTIGATOR"},
    "review.freeze": {"DATA_MANAGER"},
    "review.lock": {"DATA_MANAGER"},
    "deviation.raise": {"DATA_MANAGER", "CRA", "CRC", "MEDICAL_MONITOR", "INVESTIGATOR"},
    "deviation.respond": {"CRC", "INVESTIGATOR"},
    "deviation.close": {"DATA_MANAGER", "CRA", "MEDICAL_MONITOR"},
    "release.request": {"STUDY_ADMIN", "DATA_MANAGER"},
    "release.approve": {"STUDY_ADMIN", "DATA_MANAGER", "SPONSOR", "MEDICAL_MONITOR"},
    "report.export": {"STUDY_ADMIN", "DATA_MANAGER", "SPONSOR", "MEDICAL_MONITOR", "AUDITOR", "CRA"},
    "audit.view": set(ROLES),
}

UNBLINDED_ROLES = {"UNBLINDED_PHARMACIST"}


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "")


def get_current_user(token: str = Depends(oauth2), db: Session = Depends(get_db)) -> User:
    uid = decode_token(token)
    user = db.get(User, uid) if uid else None
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired or invalid", {"WWW-Authenticate": "Bearer"})
    return user


def require_superuser(user: User = Depends(get_current_user)) -> User:
    if not user.is_superuser:
        raise HTTPException(403, "System administrator access required")
    return user


@dataclass
class StudyCtx:
    study: Study
    user: User
    roles: set[str]
    site_ids: Optional[set[int]]  # None = all sites
    ip: str = ""
    extra: dict = field(default_factory=dict)

    def can(self, perm: str) -> bool:
        return self.user.is_superuser or bool(self.roles & PERMISSIONS.get(perm, set()))

    def require(self, perm: str) -> None:
        if not self.can(perm):
            needed = ", ".join(sorted(ROLES[r] for r in PERMISSIONS.get(perm, set())))
            raise HTTPException(403, f"Your study role does not permit this action. Allowed: {needed}")

    @property
    def unblinded(self) -> bool:
        if self.study.blinding == "OPEN":
            return True
        if self.study.blinding == "SINGLE":
            # site staff and sponsor may know the arm; the subject is blinded
            return True
        return bool(self.roles & UNBLINDED_ROLES)

    def check_site(self, site_id: int) -> None:
        if self.site_ids is not None and site_id not in self.site_ids:
            raise HTTPException(403, "You are not assigned to this site")


def study_ctx(study_id: int, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> StudyCtx:
    study = db.get(Study, study_id)
    if not study:
        raise HTTPException(404, "Study not found")
    members = db.execute(
        select(StudyMember).where(StudyMember.study_id == study_id, StudyMember.user_id == user.id, StudyMember.is_active)
    ).scalars().all()
    if not members and not user.is_superuser:
        raise HTTPException(403, "You are not a member of this study")
    roles = {m.role for m in members}
    if user.is_superuser or any(m.site_id is None for m in members):
        site_ids = None
    else:
        site_ids = {m.site_id for m in members if m.site_id}
    return StudyCtx(study=study, user=user, roles=roles, site_ids=site_ids, ip=client_ip(request))


def confirm_signature(user: User, password: str) -> None:
    """Re-authenticate for an electronic signature (11.200(a)(1))."""
    if not verify_password(password, user.password_hash):
        raise HTTPException(401, "Electronic signature failed: password is incorrect")
