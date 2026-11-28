"""Clinova data model.

Covers study build (design environment), IWRS (arms, kits, randomization),
data capture (subjects, visits, eCRF instances, item data), data cleaning
(queries, deviations), review (SDV / PI e-signature / freeze / lock), release
management (Design -> UAT -> Production) and the 21 CFR Part 11 audit trail.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# --------------------------------------------------------------------------- identity
class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[Optional[str]] = mapped_column(String(40))
    organization: Mapped[Optional[str]] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    password_changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    password_history: Mapped[list] = mapped_column(JSON, default=list)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    memberships: Mapped[list["StudyMember"]] = relationship(back_populates="user", cascade="all, delete-orphan")


# --------------------------------------------------------------------------- study
class Study(TimestampMixin, Base):
    __tablename__ = "studies"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(80), unique=True)  # e.g. HCR/III/POLPARAPI/03/2023
    number: Mapped[str] = mapped_column(String(4))  # 4-digit study number used in screening IDs
    title: Mapped[str] = mapped_column(String(400))
    protocol_number: Mapped[Optional[str]] = mapped_column(String(80))
    phase: Mapped[str] = mapped_column(String(20), default="III")
    sponsor: Mapped[Optional[str]] = mapped_column(String(200))
    therapeutic_area: Mapped[Optional[str]] = mapped_column(String(120))
    indication: Mapped[Optional[str]] = mapped_column(String(200))
    design: Mapped[str] = mapped_column(String(60), default="Randomized, parallel")
    blinding: Mapped[str] = mapped_column(String(10), default="DOUBLE")  # OPEN | SINGLE | DOUBLE
    target_enrollment: Mapped[int] = mapped_column(Integer, default=100)
    # Lifecycle / environment: DESIGN (database builder) -> UAT -> LIVE (production) -> LOCKED
    status: Mapped[str] = mapped_column(String(10), default="DESIGN")
    version: Mapped[int] = mapped_column(Integer, default=1)
    randomization_block_size: Mapped[int] = mapped_column(Integer, default=4)
    randomization_seed: Mapped[Optional[str]] = mapped_column(String(64))
    description: Mapped[Optional[str]] = mapped_column(Text)
    # Dynamic workflow (study-wise): which review steps are required before lock
    workflow: Mapped[dict] = mapped_column(JSON, default=lambda: {"sdv": True, "pi_sign": True, "freeze": True})

    sites: Mapped[list["Site"]] = relationship(back_populates="study", cascade="all, delete-orphan")
    arms: Mapped[list["Arm"]] = relationship(back_populates="study", cascade="all, delete-orphan")


class Site(TimestampMixin, Base):
    __tablename__ = "sites"
    __table_args__ = (UniqueConstraint("study_id", "site_number"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    site_number: Mapped[str] = mapped_column(String(2))
    name: Mapped[str] = mapped_column(String(200))
    principal_investigator: Mapped[Optional[str]] = mapped_column(String(200))
    city: Mapped[Optional[str]] = mapped_column(String(120))
    country: Mapped[Optional[str]] = mapped_column(String(120), default="India")
    target_enrollment: Mapped[int] = mapped_column(Integer, default=20)
    status: Mapped[str] = mapped_column(String(20), default="ACTIVE")

    study: Mapped[Study] = relationship(back_populates="sites")


class StudyMember(TimestampMixin, Base):
    """Role-based access per study (and optionally per site)."""

    __tablename__ = "study_members"
    __table_args__ = (UniqueConstraint("study_id", "user_id", "role", "site_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(30))
    site_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Delegation of duties log
    delegated_tasks: Mapped[list] = mapped_column(JSON, default=list)
    delegation_start: Mapped[Optional[str]] = mapped_column(String(10))
    delegation_signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    delegation_signed_by: Mapped[Optional[str]] = mapped_column(String(200))
    # User Access Request / Revoke forms (auditors ask why and on what documentation a user got access)
    access_basis: Mapped[Optional[str]] = mapped_column(String(300))  # e.g. "SIV 12-Nov-2026, DDL v2"
    siv_date: Mapped[Optional[str]] = mapped_column(String(10))
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    revoke_reason: Mapped[Optional[str]] = mapped_column(String(300))

    user: Mapped[User] = relationship(back_populates="memberships")
    site: Mapped[Optional[Site]] = relationship()


class StudyDocument(TimestampMixin, Base):
    __tablename__ = "study_documents"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    doc_type: Mapped[str] = mapped_column(String(40))  # PROTOCOL | ICF | CRF_SPEC | UAT | DB_RELEASE | OTHER
    version: Mapped[str] = mapped_column(String(20), default="1.0")
    filename: Mapped[Optional[str]] = mapped_column(String(300))
    stored_path: Mapped[Optional[str]] = mapped_column(String(500))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[Optional[str]] = mapped_column(String(64))
    uploaded_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))


# --------------------------------------------------------------------------- IWRS
class Arm(TimestampMixin, Base):
    __tablename__ = "arms"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(10))  # T / R / P
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[Optional[str]] = mapped_column(String(400))
    allocation_ratio: Mapped[int] = mapped_column(Integer, default=1)
    is_placebo: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(20), default="ACTIVE")

    study: Mapped[Study] = relationship(back_populates="arms")


class KitType(TimestampMixin, Base):
    __tablename__ = "kit_types"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    arm_id: Mapped[int] = mapped_column(ForeignKey("arms.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[Optional[str]] = mapped_column(String(400))
    units_per_kit: Mapped[int] = mapped_column(Integer, default=1)

    arm: Mapped[Arm] = relationship()


class Kit(TimestampMixin, Base):
    __tablename__ = "kits"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    kit_type_id: Mapped[int] = mapped_column(ForeignKey("kit_types.id", ondelete="CASCADE"))
    kit_number: Mapped[str] = mapped_column(String(40), unique=True)
    batch: Mapped[Optional[str]] = mapped_column(String(40))
    site_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sites.id"))
    status: Mapped[str] = mapped_column(String(20), default="AVAILABLE")  # AVAILABLE | ASSIGNED | DISPENSED | DAMAGED
    subject_id: Mapped[Optional[int]] = mapped_column(ForeignKey("subjects.id"))
    assigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    kit_type: Mapped[KitType] = relationship()


class RandomizationSlot(Base):
    __tablename__ = "randomization_slots"
    __table_args__ = (UniqueConstraint("study_id", "sequence"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    sequence: Mapped[int] = mapped_column(Integer)
    block_number: Mapped[int] = mapped_column(Integer)
    randomization_number: Mapped[str] = mapped_column(String(20))
    arm_id: Mapped[int] = mapped_column(ForeignKey("arms.id"))
    subject_id: Mapped[Optional[int]] = mapped_column(ForeignKey("subjects.id"))
    used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


# --------------------------------------------------------------------------- CRF design
class VisitDef(TimestampMixin, Base):
    __tablename__ = "visit_defs"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(120))
    sequence: Mapped[int] = mapped_column(Integer, default=10)
    day_offset: Mapped[int] = mapped_column(Integer, default=0)
    window_before: Mapped[int] = mapped_column(Integer, default=0)
    window_after: Mapped[int] = mapped_column(Integer, default=0)
    visit_type: Mapped[str] = mapped_column(String(20), default="SCHEDULED")  # SCHEDULED | UNSCHEDULED | COMMON
    is_randomization_visit: Mapped[bool] = mapped_column(Boolean, default=False)

    forms: Mapped[list["VisitForm"]] = relationship(cascade="all, delete-orphan", order_by="VisitForm.sequence")


class CodeList(TimestampMixin, Base):
    """List of values (LOV) such as SEX, YN, RACE."""

    __tablename__ = "code_lists"
    __table_args__ = (UniqueConstraint("study_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[Optional[str]] = mapped_column(String(200))
    items: Mapped[list] = mapped_column(JSON, default=list)  # [{"code": "M", "label": "Male"}]


class FormDef(TimestampMixin, Base):
    __tablename__ = "form_defs"
    __table_args__ = (UniqueConstraint("study_id", "short_name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    short_name: Mapped[str] = mapped_column(String(12))
    form_type: Mapped[str] = mapped_column(String(20), default="SIMPLE")  # SIMPLE | PARENT | CHILD | LOG
    parent_form_id: Mapped[Optional[int]] = mapped_column(ForeignKey("form_defs.id"))
    description: Mapped[Optional[str]] = mapped_column(Text)
    is_repeating: Mapped[bool] = mapped_column(Boolean, default=False)
    parent_condition: Mapped[Optional[str]] = mapped_column(String(200))
    is_dropped: Mapped[bool] = mapped_column(Boolean, default=False)
    design_status: Mapped[str] = mapped_column(String(20), default="DRAFT")  # DRAFT | APPROVED
    version: Mapped[int] = mapped_column(Integer, default=1)
    sequence: Mapped[int] = mapped_column(Integer, default=10)

    fields: Mapped[list["FieldDef"]] = relationship(
        back_populates="form", cascade="all, delete-orphan", order_by="FieldDef.sequence"
    )


class FieldDef(TimestampMixin, Base):
    __tablename__ = "field_defs"
    __table_args__ = (UniqueConstraint("form_id", "column_name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    form_id: Mapped[int] = mapped_column(ForeignKey("form_defs.id", ondelete="CASCADE"), index=True)
    sequence: Mapped[int] = mapped_column(Integer, default=10)
    column_name: Mapped[str] = mapped_column(String(30))
    label: Mapped[str] = mapped_column(String(300))
    # TEXT | TEXTAREA | NUMBER | DATE | PARTIAL_DATE | TIME | SELECT | RADIO | CHECKBOX | YESNO | HEADER
    item_type: Mapped[str] = mapped_column(String(20), default="TEXT")
    size: Mapped[Optional[int]] = mapped_column(Integer)
    decimals: Mapped[Optional[int]] = mapped_column(Integer)
    code_list_id: Mapped[Optional[int]] = mapped_column(ForeignKey("code_lists.id"))
    mandatory: Mapped[bool] = mapped_column(Boolean, default=False)
    min_value: Mapped[Optional[float]] = mapped_column(Float)
    max_value: Mapped[Optional[float]] = mapped_column(Float)
    unit: Mapped[Optional[str]] = mapped_column(String(30))
    help_text: Mapped[Optional[str]] = mapped_column(String(400))
    sdv_required: Mapped[bool] = mapped_column(Boolean, default=True)
    derived_formula: Mapped[Optional[str]] = mapped_column(String(200))  # e.g. AGE_FROM:DMGDOB
    visible_if: Mapped[Optional[dict]] = mapped_column(JSON)  # {"field": "DMGRC", "equals": "OTH"}
    # Autofill: SCREENING_NUMBER | SUBJECT_INITIALS | VISIT_DATE | TODAY | KIT_NUMBER | GENDER
    autofill: Mapped[Optional[str]] = mapped_column(String(30))
    # Indicator question ("Has the X-ray been performed?"): this answer files a protocol deviation + query.
    deviation_if: Mapped[Optional[str]] = mapped_column(String(20))

    form: Mapped[FormDef] = relationship(back_populates="fields")
    code_list: Mapped[Optional[CodeList]] = relationship()


class VisitForm(Base):
    """Schedule of activities: which forms are collected at which visit."""

    __tablename__ = "visit_forms"
    __table_args__ = (UniqueConstraint("visit_def_id", "form_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    visit_def_id: Mapped[int] = mapped_column(ForeignKey("visit_defs.id", ondelete="CASCADE"))
    form_id: Mapped[int] = mapped_column(ForeignKey("form_defs.id", ondelete="CASCADE"))
    sequence: Mapped[int] = mapped_column(Integer, default=10)

    form: Mapped[FormDef] = relationship()


class EditCheck(TimestampMixin, Base):
    __tablename__ = "edit_checks"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    form_id: Mapped[int] = mapped_column(ForeignKey("form_defs.id", ondelete="CASCADE"))
    field_id: Mapped[int] = mapped_column(ForeignKey("field_defs.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(120))
    # RANGE | REQUIRED_IF | NOT_FUTURE | COMPARE | REGEX | EITHER_OR
    check_type: Mapped[str] = mapped_column(String(20))
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    message: Mapped[str] = mapped_column(String(400))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


# --------------------------------------------------------------------------- data capture
class Subject(TimestampMixin, Base):
    __tablename__ = "subjects"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id"), index=True)
    screening_number: Mapped[str] = mapped_column(String(20), unique=True)
    initials: Mapped[str] = mapped_column(String(4))
    # SCREENED | SCREEN_FAILED | ENROLLED | RANDOMIZED | ON_TREATMENT | COMPLETED | WITHDRAWN
    status: Mapped[str] = mapped_column(String(20), default="SCREENED")
    gender: Mapped[Optional[str]] = mapped_column(String(10))
    is_test: Mapped[bool] = mapped_column(Boolean, default=False)  # created in UAT
    randomization_number: Mapped[Optional[str]] = mapped_column(String(20))
    arm_id: Mapped[Optional[int]] = mapped_column(ForeignKey("arms.id"))
    kit_id: Mapped[Optional[int]] = mapped_column(ForeignKey("kits.id", use_alter=True))
    randomized_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    comments: Mapped[Optional[str]] = mapped_column(Text)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))

    site: Mapped[Site] = relationship()
    arm: Mapped[Optional[Arm]] = relationship()
    kit: Mapped[Optional[Kit]] = relationship(foreign_keys=[kit_id])
    visits: Mapped[list["SubjectVisit"]] = relationship(back_populates="subject", cascade="all, delete-orphan")


class SubjectVisit(TimestampMixin, Base):
    __tablename__ = "subject_visits"
    __table_args__ = (UniqueConstraint("subject_id", "visit_def_id", "occurrence"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"), index=True)
    visit_def_id: Mapped[int] = mapped_column(ForeignKey("visit_defs.id"))
    occurrence: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(20), default="ACTIVE")  # ACTIVE | COMPLETED | NOT_DONE
    visit_date: Mapped[Optional[str]] = mapped_column(String(10))  # ISO date
    not_done_reason: Mapped[Optional[str]] = mapped_column(String(400))

    subject: Mapped[Subject] = relationship(back_populates="visits")
    visit_def: Mapped[VisitDef] = relationship()
    forms: Mapped[list["FormInstance"]] = relationship(back_populates="subject_visit", cascade="all, delete-orphan")


class FormInstance(TimestampMixin, Base):
    __tablename__ = "form_instances"
    id: Mapped[int] = mapped_column(primary_key=True)
    subject_visit_id: Mapped[int] = mapped_column(ForeignKey("subject_visits.id", ondelete="CASCADE"), index=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"), index=True)
    form_id: Mapped[int] = mapped_column(ForeignKey("form_defs.id"))
    # NOT_STARTED | INCOMPLETE | SUBMITTED | SDV | SIGNED | FROZEN | LOCKED
    status: Mapped[str] = mapped_column(String(20), default="NOT_STARTED")
    ever_submitted: Mapped[bool] = mapped_column(Boolean, default=False)
    submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    sdv_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    sdv_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    signed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    frozen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    locked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    subject_visit: Mapped[SubjectVisit] = relationship(back_populates="forms")
    form: Mapped[FormDef] = relationship()
    items: Mapped[list["ItemData"]] = relationship(back_populates="form_instance", cascade="all, delete-orphan")


class ItemData(Base):
    __tablename__ = "item_data"
    __table_args__ = (UniqueConstraint("form_instance_id", "field_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    form_instance_id: Mapped[int] = mapped_column(ForeignKey("form_instances.id", ondelete="CASCADE"), index=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("field_defs.id"))
    value: Mapped[Optional[str]] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(10), default="MANUAL")  # MANUAL | AI | DERIVED
    updated_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    form_instance: Mapped[FormInstance] = relationship(back_populates="items")
    field: Mapped[FieldDef] = relationship()


class FormComment(Base):
    """Page-level comment on a CRF page ("Add Comment"), e.g. a note for the monitor. Audited, never edited."""
    __tablename__ = "form_comments"
    id: Mapped[int] = mapped_column(primary_key=True)
    form_instance_id: Mapped[int] = mapped_column(ForeignKey("form_instances.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    author: Mapped[Optional[User]] = relationship()


# --------------------------------------------------------------------------- data cleaning
class Query(TimestampMixin, Base):
    __tablename__ = "queries"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"), index=True)
    form_instance_id: Mapped[int] = mapped_column(ForeignKey("form_instances.id", ondelete="CASCADE"), index=True)
    field_id: Mapped[Optional[int]] = mapped_column(ForeignKey("field_defs.id"))
    edit_check_id: Mapped[Optional[int]] = mapped_column(ForeignKey("edit_checks.id", ondelete="SET NULL"))
    origin: Mapped[str] = mapped_column(String(10))  # SYSTEM | DM | CRA | MEDICAL
    status: Mapped[str] = mapped_column(String(10), default="OPEN")  # OPEN | RESPONDED | CLOSED | REOPENED | CANCELLED
    text: Mapped[str] = mapped_column(Text)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    messages: Mapped[list["QueryMessage"]] = relationship(
        back_populates="query", cascade="all, delete-orphan", order_by="QueryMessage.id"
    )
    field: Mapped[Optional[FieldDef]] = relationship()
    form_instance: Mapped[FormInstance] = relationship()
    subject: Mapped[Subject] = relationship()


class QueryMessage(Base):
    __tablename__ = "query_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    query_id: Mapped[int] = mapped_column(ForeignKey("queries.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(10))  # OPEN | RESPOND | CLOSE | REQUERY | CANCEL
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    query: Mapped[Query] = relationship(back_populates="messages")
    author: Mapped[Optional[User]] = relationship()


class Deviation(TimestampMixin, Base):
    __tablename__ = "deviations"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id", ondelete="CASCADE"), index=True)
    subject_visit_id: Mapped[Optional[int]] = mapped_column(ForeignKey("subject_visits.id", ondelete="SET NULL"))
    category: Mapped[str] = mapped_column(String(40))  # VISIT_MISSED | OUT_OF_WINDOW | ELIGIBILITY | IP | CONSENT | OTHER
    severity: Mapped[str] = mapped_column(String(10), default="MINOR")  # MINOR | MAJOR | CRITICAL
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="OPEN")  # OPEN | RESPONDED | CLOSED
    is_auto: Mapped[bool] = mapped_column(Boolean, default=False)
    raised_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    site_response: Mapped[Optional[str]] = mapped_column(Text)
    corrective_action: Mapped[Optional[str]] = mapped_column(Text)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    subject: Mapped[Subject] = relationship()


# --------------------------------------------------------------------------- Part 11
class ESignature(Base):
    __tablename__ = "e_signatures"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    signer_name: Mapped[str] = mapped_column(String(200))
    meaning: Mapped[str] = mapped_column(String(200))  # e.g. "Investigator approval of CRF data"
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[int] = mapped_column(Integer)
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    manifest_hash: Mapped[str] = mapped_column(String(64))


class AuditLog(Base):
    """Append-only, hash-chained audit trail (21 CFR 11.10(e))."""

    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    user_email: Mapped[Optional[str]] = mapped_column(String(255))
    study_id: Mapped[Optional[int]] = mapped_column(Integer, index=True)
    subject_id: Mapped[Optional[int]] = mapped_column(Integer, index=True)
    action: Mapped[str] = mapped_column(String(40))
    entity_type: Mapped[str] = mapped_column(String(40), index=True)
    entity_id: Mapped[Optional[int]] = mapped_column(Integer, index=True)
    field: Mapped[Optional[str]] = mapped_column(String(120))
    old_value: Mapped[Optional[str]] = mapped_column(Text)
    new_value: Mapped[Optional[str]] = mapped_column(Text)
    reason: Mapped[Optional[str]] = mapped_column(Text)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64))
    prev_hash: Mapped[str] = mapped_column(String(64))
    hash: Mapped[str] = mapped_column(String(64))


# --------------------------------------------------------------------------- release management
class ReleaseRequest(TimestampMixin, Base):
    __tablename__ = "release_requests"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    from_status: Mapped[str] = mapped_column(String(10))
    to_status: Mapped[str] = mapped_column(String(10))
    study_version: Mapped[int] = mapped_column(Integer)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    uat_summary: Mapped[Optional[str]] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="PENDING")  # PENDING | APPROVED | REJECTED
    required_approvals: Mapped[int] = mapped_column(Integer, default=2)
    requested_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))

    approvals: Mapped[list["ReleaseApproval"]] = relationship(cascade="all, delete-orphan")


class ReleaseApproval(Base):
    __tablename__ = "release_approvals"
    __table_args__ = (UniqueConstraint("release_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    release_id: Mapped[int] = mapped_column(ForeignKey("release_requests.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    role: Mapped[str] = mapped_column(String(30))
    decision: Mapped[str] = mapped_column(String(10))  # APPROVE | REJECT
    comment: Mapped[Optional[str]] = mapped_column(Text)
    signature_id: Mapped[Optional[int]] = mapped_column(ForeignKey("e_signatures.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    user: Mapped[User] = relationship()


class VisitAttachment(Base):
    __tablename__ = "visit_attachments"
    id: Mapped[int] = mapped_column(primary_key=True)
    subject_visit_id: Mapped[int] = mapped_column(ForeignKey("subject_visits.id", ondelete="CASCADE"), index=True)
    filename: Mapped[str] = mapped_column(String(300))
    description: Mapped[Optional[str]] = mapped_column(String(300))
    stored_path: Mapped[str] = mapped_column(String(500))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String(64))
    uploaded_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QueryTemplate(TimestampMixin, Base):
    """Query setup: standard query texts offered when raising a manual query."""

    __tablename__ = "query_templates"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(40), default="GENERAL")  # MISSING | INCONSISTENT | SOURCE | RANGE | GENERAL
    text: Mapped[str] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class LabRange(TimestampMixin, Base):
    """Lab pages declaration: site/sex specific normal ranges for lab fields."""

    __tablename__ = "lab_ranges"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    site_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"))
    field_id: Mapped[int] = mapped_column(ForeignKey("field_defs.id", ondelete="CASCADE"))
    sex: Mapped[str] = mapped_column(String(3), default="ALL")  # ALL | M | F
    low: Mapped[Optional[float]] = mapped_column(Float)
    high: Mapped[Optional[float]] = mapped_column(Float)
    unit: Mapped[Optional[str]] = mapped_column(String(30))
    lab_name: Mapped[Optional[str]] = mapped_column(String(120))


class InwardShipment(TimestampMixin, Base):
    """Inward details: IP batches received from the manufacturer into the depot."""

    __tablename__ = "inward_shipments"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    kit_type_id: Mapped[int] = mapped_column(ForeignKey("kit_types.id", ondelete="CASCADE"))
    batch_number: Mapped[str] = mapped_column(String(40))
    quantity: Mapped[int] = mapped_column(Integer)
    manufacturer: Mapped[Optional[str]] = mapped_column(String(200))
    manufactured_on: Mapped[Optional[str]] = mapped_column(String(10))
    expiry_on: Mapped[Optional[str]] = mapped_column(String(10))
    received_on: Mapped[str] = mapped_column(String(10))
    remarks: Mapped[Optional[str]] = mapped_column(String(400))
    received_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))


class StudyMessage(Base):
    """Communication centre: messages to the study team (also sent by e-mail)."""

    __tablename__ = "study_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    sender_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"))
    to_role: Mapped[Optional[str]] = mapped_column(String(30))  # None = whole team
    site_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sites.id"))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    sender: Mapped[Optional[User]] = relationship()


class EmailOutbox(Base):
    __tablename__ = "email_outbox"
    id: Mapped[int] = mapped_column(primary_key=True)
    to_address: Mapped[str] = mapped_column(String(255))
    subject: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="QUEUED")  # QUEUED | SENT | FAILED | LOGGED
    error: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    meta: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON)


class UatTestCase(TimestampMixin, Base):
    """UAT test-case log: written in the Database Builder, executed in UAT; part of the release documentation."""

    __tablename__ = "uat_test_cases"
    __table_args__ = (UniqueConstraint("study_id", "ref"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    study_id: Mapped[int] = mapped_column(ForeignKey("studies.id", ondelete="CASCADE"), index=True)
    ref: Mapped[str] = mapped_column(String(20))  # TC-001
    area: Mapped[str] = mapped_column(String(60), default="eCRF")  # Subject, eCRF, Edit check, IWRS, Query, Roles ...
    title: Mapped[str] = mapped_column(String(300))
    steps: Mapped[Optional[str]] = mapped_column(Text)
    expected: Mapped[str] = mapped_column(Text)
    actual: Mapped[Optional[str]] = mapped_column(Text)
    result: Mapped[str] = mapped_column(String(10), default="NOT_RUN")  # NOT_RUN | PASS | FAIL
    executed_by: Mapped[Optional[str]] = mapped_column(String(200))
    executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    study_version: Mapped[int] = mapped_column(Integer, default=1)

