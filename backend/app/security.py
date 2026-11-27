"""Authentication, password controls and electronic signatures (21 CFR 11.100-11.300)."""
from __future__ import annotations

import hashlib
import re
import secrets
import string
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt

from .config import get_settings

settings = get_settings()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


def password_problems(password: str, email: str = "", history: list[str] | None = None) -> list[str]:
    problems = []
    if len(password) < settings.password_min_length:
        problems.append(f"at least {settings.password_min_length} characters")
    if not re.search(r"[A-Z]", password):
        problems.append("an uppercase letter")
    if not re.search(r"[a-z]", password):
        problems.append("a lowercase letter")
    if not re.search(r"\d", password):
        problems.append("a digit")
    if not re.search(r"[^A-Za-z0-9]", password):
        problems.append("a special character")
    local = email.split("@")[0].lower() if email else ""
    if local and len(local) >= 4 and local in password.lower():
        problems.append("no part of your user name")
    for old in history or []:
        if verify_password(password, old):
            problems.append("not one of your last 5 passwords")
            break
    return problems


def generate_temp_password() -> str:
    alphabet = string.ascii_letters + string.digits
    core = "".join(secrets.choice(alphabet) for _ in range(10))
    return f"Cl{core}#7"


def create_access_token(user_id: int) -> tuple[str, datetime]:
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    token = jwt.encode(
        {"sub": str(user_id), "exp": expires, "iat": datetime.now(timezone.utc), "jti": secrets.token_hex(8)},
        settings.secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return token, expires


def decode_token(token: str) -> int | None:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
        return int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        return None


def signature_manifest_hash(user_id: int, name: str, meaning: str, entity_type: str, entity_id: int, ts: datetime) -> str:
    raw = f"{user_id}|{name}|{meaning}|{entity_type}|{entity_id}|{ts.isoformat()}"
    return hashlib.sha256(raw.encode()).hexdigest()
