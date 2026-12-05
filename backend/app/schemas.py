"""Request bodies for the public REST API."""
from __future__ import annotations

import re
from typing import Any, Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


class UserIn(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=200)
    phone: Optional[str] = None
    organization: Optional[str] = None
    is_superuser: bool = False
    send_invite: bool = True


class UserPatch(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    organization: Optional[str] = None
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None
    reason: str = Field(min_length=3)


class SignIn(BaseModel):
    """Electronic signature: password re-entry + reason/meaning."""

    password: str
    meaning: Optional[str] = None
    reason: Optional[str] = None


# ---------------------------------------------------------------- study setup
class StudyIn(BaseModel):
    code: str = Field(min_length=3, max_length=80)
    number: str = Field(pattern=r"^\d{4}$")
    title: str
    protocol_number: Optional[str] = None
    phase: str = "III"
    sponsor: Optional[str] = None
    therapeutic_area: Optional[str] = None
    indication: Optional[str] = None
    design: str = "Randomized, parallel"
    blinding: Literal["OPEN", "SINGLE", "DOUBLE"] = "DOUBLE"
    target_enrollment: int = Field(100, ge=1)
    description: Optional[str] = None


class StudyPatch(BaseModel):
    title: Optional[str] = None
    protocol_number: Optional[str] = None
    phase: Optional[str] = None
    sponsor: Optional[str] = None
    therapeutic_area: Optional[str] = None
    indication: Optional[str] = None
    design: Optional[str] = None
    blinding: Optional[Literal["OPEN", "SINGLE", "DOUBLE"]] = None
    target_enrollment: Optional[int] = None
    description: Optional[str] = None
    reason: Optional[str] = None


class SiteIn(BaseModel):
    site_number: str = Field(pattern=r"^\d{2}$")
    name: str
    principal_investigator: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = "India"
    target_enrollment: int = 20
    status: str = "ACTIVE"


class MemberIn(BaseModel):
    email: EmailStr
    full_name: Optional[str] = None
    phone: Optional[str] = None
    role: str
    site_id: Optional[int] = None
    access_basis: Optional[str] = Field(default=None, max_length=300)
    siv_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class RevokeIn(BaseModel):
    reason: str = Field(min_length=5, max_length=300)


class ArmIn(BaseModel):
    code: str = Field(max_length=10)
    name: str
    description: Optional[str] = None
    allocation_ratio: int = Field(1, ge=1, le=10)
    is_placebo: bool = False
    status: str = "ACTIVE"


class KitTypeIn(BaseModel):
    arm_id: int
    name: str
    description: Optional[str] = None
    units_per_kit: int = 1


class KitGenerateRow(BaseModel):
    kit_type_id: int
    quantity: int = Field(ge=1, le=1000)
    prefix: str = Field(min_length=1, max_length=10)
    batch: Optional[str] = None
    site_id: Optional[int] = None


class KitGenerateIn(BaseModel):
    rows: list[KitGenerateRow]


class RandomizationIn(BaseModel):
    block_size: int = Field(ge=2, le=24)
    total: int = Field(ge=2, le=5000)
    seed: Optional[str] = None


# ---------------------------------------------------------------- design
class VisitIn(BaseModel):
    code: str = Field(max_length=20)
    name: str
    sequence: int = 10
    day_offset: int = 0
    window_before: int = 0
    window_after: int = 0
    visit_type: Literal["SCHEDULED", "UNSCHEDULED", "COMMON"] = "SCHEDULED"
    is_randomization_visit: bool = False


class CodeListIn(BaseModel):
    name: str = Field(pattern=r"^[A-Za-z0-9_]{1,60}$")
    description: Optional[str] = None
    items: list[dict[str, str]]

    @field_validator("items")
    @classmethod
    def _items(cls, v):
        codes = [i.get("code") for i in v]
        if not v or any(not c or not i.get("label") for c, i in zip(codes, v)):
            raise ValueError("every option needs a code and a label")
        if len(set(codes)) != len(codes):
            raise ValueError("option codes must be unique")
        return v


class FormIn(BaseModel):
    name: str
    short_name: str = Field(pattern=r"^[A-Z0-9_]{2,12}$")
    form_type: Literal["SIMPLE", "PARENT", "CHILD", "LOG"] = "SIMPLE"
    parent_form_id: Optional[int] = None
    parent_condition: Optional[str] = None
    description: Optional[str] = None
    is_repeating: bool = False
    sequence: int = 10


ITEM_TYPES = Literal["TEXT", "TEXTAREA", "NUMBER", "DATE", "PARTIAL_DATE", "TIME", "SELECT", "RADIO", "CHECKBOX", "YESNO", "HEADER"]


class FieldIn(BaseModel):
    sequence: int = 10
    column_name: str = Field(pattern=r"^[A-Z][A-Z0-9_]{1,29}$")
    label: str
    item_type: ITEM_TYPES = "TEXT"
    size: Optional[int] = None
    decimals: Optional[int] = None
    code_list_id: Optional[int] = None
    mandatory: bool = False
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    unit: Optional[str] = None
    help_text: Optional[str] = None
    sdv_required: bool = True
    derived_formula: Optional[str] = None
    visible_if: Optional[dict[str, Any]] = None
    autofill: Optional[Literal["SCREENING_NUMBER", "SUBJECT_INITIALS", "VISIT_DATE", "TODAY", "KIT_NUMBER", "GENDER"]] = None
    deviation_if: Optional[str] = Field(default=None, max_length=20)

    @field_validator("derived_formula")
    @classmethod
    def _formula(cls, v: Optional[str]) -> Optional[str]:
        if v and not re.fullmatch(r"(AGE_FROM:[A-Z][A-Z0-9_]*|AGE_TODAY:[A-Z][A-Z0-9_]*|AGE:[A-Z][A-Z0-9_]*(,[A-Z][A-Z0-9_]*)?|BMI:[A-Z][A-Z0-9_]*,[A-Z][A-Z0-9_]*)", v):
            raise ValueError("Use AGE_TODAY:<DOB column>, AGE:<DOB column>,<reference date column>, AGE_FROM:<DOB column> or BMI:<weight>,<height>")
        return v or None


class ScheduleIn(BaseModel):
    """visit_def_id -> ordered list of form ids."""

    matrix: dict[int, list[int]]


class EditCheckIn(BaseModel):
    form_id: int
    field_id: int
    name: str
    check_type: Literal["RANGE", "REQUIRED_IF", "NOT_FUTURE", "COMPARE", "REGEX", "EITHER_OR"]
    params: dict[str, Any] = {}
    message: str
    is_active: bool = True


# ---------------------------------------------------------------- capture
class SubjectIn(BaseModel):
    site_id: int
    initials: str = Field(pattern=r"^[A-Za-z]{2,4}$", description="Alphabetic only, 2-4 letters")
    gender: Optional[Literal["M", "F", "T", "O"]] = None
    comments: Optional[str] = None


class SubjectStatusIn(BaseModel):
    status: Literal["SCREENED", "SCREEN_FAILED", "ENROLLED", "ON_TREATMENT", "COMPLETED", "WITHDRAWN"]
    reason: str = Field(min_length=3)


class VisitActivateIn(BaseModel):
    visit_def_id: int


class VisitUpdateIn(BaseModel):
    visit_date: Optional[str] = None
    not_done: bool = False
    not_done_reason: Optional[str] = None
    reason: Optional[str] = None


class FormSaveIn(BaseModel):
    values: dict[str, Optional[str]]  # column_name -> value
    submit: bool = False
    reason: Optional[str] = None  # reason for change, required once data was submitted
    source: Literal["MANUAL", "AI"] = "MANUAL"


class AIExtractIn(BaseModel):
    form_instance_id: int
    source_text: str = Field(min_length=10, max_length=100_000)


class ReviewIn(BaseModel):
    form_instance_ids: list[int]
    action: Literal["SDV", "UNSDV", "SIGN", "FREEZE", "UNFREEZE", "LOCK", "UNLOCK"]
    password: Optional[str] = None
    reason: Optional[str] = None


# ---------------------------------------------------------------- cleaning
class QueryIn(BaseModel):
    form_instance_id: int
    field_id: Optional[int] = None
    text: str = Field(min_length=3)


class QueryActionIn(BaseModel):
    action: Literal["RESPOND", "CLOSE", "REQUERY", "CANCEL"]
    text: str = Field(min_length=2)


class DeviationIn(BaseModel):
    subject_id: int
    subject_visit_id: Optional[int] = None
    category: Literal["VISIT_MISSED", "OUT_OF_WINDOW", "ELIGIBILITY", "IP", "CONSENT", "PROCEDURE", "OTHER"]
    severity: Literal["MINOR", "MAJOR", "CRITICAL"] = "MINOR"
    description: str = Field(min_length=5)


class DeviationActionIn(BaseModel):
    action: Literal["RESPOND", "CLOSE", "REOPEN"]
    text: str = Field(min_length=2)
    corrective_action: Optional[str] = None


# ---------------------------------------------------------------- release
class ReleaseIn(BaseModel):
    to_status: Literal["UAT", "LIVE", "LOCKED", "DESIGN"]
    notes: Optional[str] = None
    uat_summary: Optional[str] = None


class UatCaseIn(BaseModel):
    area: str = Field(default="eCRF", max_length=60)
    title: str = Field(min_length=3, max_length=300)
    steps: Optional[str] = None
    expected: str = Field(min_length=3)


class UatResultIn(BaseModel):
    result: Literal["PASS", "FAIL", "NOT_RUN"]
    actual: Optional[str] = None


class ReleaseDecisionIn(BaseModel):
    decision: Literal["APPROVE", "REJECT"]
    password: str
    comment: Optional[str] = None


# ---------------------------------------------------------------- study setup extensions
class WorkflowIn(BaseModel):
    sdv: bool = True
    pi_sign: bool = True
    freeze: bool = True
    reason: str = Field(min_length=3)


class QueryTemplateIn(BaseModel):
    category: Literal["MISSING", "INCONSISTENT", "SOURCE", "RANGE", "GENERAL"] = "GENERAL"
    text: str = Field(min_length=5, max_length=500)
    is_active: bool = True


class LabRangeIn(BaseModel):
    field_id: int
    site_id: Optional[int] = None
    sex: Literal["ALL", "M", "F"] = "ALL"
    low: Optional[float] = None
    high: Optional[float] = None
    unit: Optional[str] = None
    lab_name: Optional[str] = None


class InwardIn(BaseModel):
    kit_type_id: int
    batch_number: str = Field(min_length=1, max_length=40)
    quantity: int = Field(ge=1, le=100000)
    manufacturer: Optional[str] = None
    manufactured_on: Optional[str] = None
    expiry_on: Optional[str] = None
    received_on: str
    remarks: Optional[str] = None


class DelegationIn(BaseModel):
    delegated_tasks: list[str]
    delegation_start: Optional[str] = None


class MessageIn(BaseModel):
    text: str = Field(min_length=2, max_length=4000)
    to_role: Optional[str] = None
    site_id: Optional[int] = None
    email: bool = True


class CrfDraftIn(BaseModel):
    text: str = Field(min_length=20, max_length=200_000)
    instructions: Optional[str] = Field(default=None, max_length=4000)  # prompt: how the forms should be designed


class DraftField(BaseModel):
    label: str
    column_name: str
    item_type: str = "TEXT"
    mandatory: bool = False
    options: list[str] = []
    unit: Optional[str] = None
    size: Optional[int] = None
    decimals: Optional[int] = None
    derived_formula: Optional[str] = None
    autofill: Optional[str] = None
    deviation_if: Optional[str] = None
    visible_if: Optional[dict[str, Any]] = None  # {"field": COLUMN, "equals": option label or code}
    help_text: Optional[str] = None
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    include: bool = True


class DraftForm(BaseModel):
    name: str
    short_name: str
    fields: list[DraftField]
    is_repeating: bool = False
    include: bool = True


class DraftVisit(BaseModel):
    code: str = Field(max_length=20)
    name: str = Field(max_length=120)
    day_offset: int = 0
    window_before: int = 0
    window_after: int = 0
    is_randomization_visit: bool = False
    forms: list[str] = []  # CRF short names
    include: bool = True


class CrfApplyIn(BaseModel):
    forms: list[DraftForm]
    visits: list[DraftVisit] = []


class CommentIn(BaseModel):
    text: str = Field(min_length=2, max_length=2000)


class ClearFormIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)
