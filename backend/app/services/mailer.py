"""Outbound e-mail through SMTP, with every message kept in the outbox table."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import EmailOutbox

log = logging.getLogger("clinova.mail")
settings = get_settings()


def send_mail(db: Session, to: str, subject: str, body: str, meta: dict | None = None) -> EmailOutbox:
    row = EmailOutbox(to_address=to, subject=subject, body=body, meta=meta or {})
    db.add(row)
    if not settings.smtp_host:
        row.status = "LOGGED"
        db.flush()
        log.info("SMTP not configured; mail to %s kept in outbox", to)
        return row
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            if settings.smtp_tls:
                smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        row.status = "SENT"
    except (OSError, smtplib.SMTPException) as exc:
        row.status = "FAILED"
        row.error = str(exc)
        log.warning("SMTP send to %s failed: %s", to, exc)
    db.flush()
    return row


def invite_body(name: str, email: str, temp_password: str, study: str | None = None) -> str:
    where = f" for study {study}" if study else ""
    return (
        f"Dear {name},\n\n"
        f"An account has been created for you on Clinova EDC{where}.\n\n"
        f"Sign in: {settings.frontend_url}/login\n"
        f"User name: {email}\n"
        f"Temporary password: {temp_password}\n\n"
        "You must change this password the first time you sign in. Your user name and password are\n"
        "your electronic signature in Clinova (21 CFR Part 11); do not share them.\n\n"
        "— Clinova EDC"
    )
