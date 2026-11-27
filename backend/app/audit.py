"""Hash-chained, append-only audit trail.

Every record carries the SHA-256 of its own content plus the previous record's
hash, so any edit or deletion made outside the application breaks the chain and
is reported by `verify_chain`.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .models import AuditLog, User

GENESIS = "0" * 64


def _norm_ts(ts: datetime) -> str:
    if ts.tzinfo is not None:
        ts = ts.astimezone(timezone.utc).replace(tzinfo=None)
    return ts.strftime("%Y-%m-%dT%H:%M:%S.%f")


def _digest(row: AuditLog) -> str:
    payload = {
        "ts": _norm_ts(row.ts),
        "user_id": row.user_id,
        "user_email": row.user_email,
        "study_id": row.study_id,
        "subject_id": row.subject_id,
        "action": row.action,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "field": row.field,
        "old_value": row.old_value,
        "new_value": row.new_value,
        "reason": row.reason,
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256((row.prev_hash + canonical).encode()).hexdigest()


def _s(v: Any) -> Optional[str]:
    if v is None:
        return None
    if isinstance(v, (dict, list)):
        return json.dumps(v, default=str)
    return str(v)


def record(
    db: Session,
    *,
    user: Optional[User],
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    study_id: Optional[int] = None,
    subject_id: Optional[int] = None,
    field: Optional[str] = None,
    old: Any = None,
    new: Any = None,
    reason: Optional[str] = None,
    ip: Optional[str] = None,
) -> AuditLog:
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        # serialise writers so the chain never forks
        db.execute(text("SELECT pg_advisory_xact_lock(110011)"))
    last = db.execute(select(AuditLog.hash).order_by(AuditLog.id.desc()).limit(1)).scalar()
    row = AuditLog(
        ts=datetime.now(timezone.utc),
        user_id=user.id if user else None,
        user_email=user.email if user else "system",
        study_id=study_id,
        subject_id=subject_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        field=field,
        old_value=_s(old),
        new_value=_s(new),
        reason=reason,
        ip_address=ip,
        prev_hash=last or GENESIS,
    )
    row.hash = _digest(row)
    db.add(row)
    db.flush()
    return row


def verify_chain(db: Session) -> dict:
    prev = GENESIS
    checked = 0
    for row in db.execute(select(AuditLog).order_by(AuditLog.id)).scalars():
        if row.prev_hash != prev or _digest(row) != row.hash:
            return {"valid": False, "checked": checked, "broken_at": row.id}
        prev = row.hash
        checked += 1
    return {"valid": True, "checked": checked, "broken_at": None}
