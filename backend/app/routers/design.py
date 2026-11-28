"""CRF design (database builder): visits, value lists, forms, fields, schedule of activities, edit checks."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import StudyCtx, study_ctx
from ..models import CodeList, EditCheck, FieldDef, FormDef, FormInstance, ItemData, VisitDef, VisitForm
from ..schemas import CodeListIn, EditCheckIn, FieldIn, FormIn, ScheduleIn, VisitIn
from .studies import _audit as _study_audit, ensure_design

router = APIRouter(prefix="/studies/{study_id}/design", tags=["CRF design"])


def _owned(obj, ctx: StudyCtx, what: str):
    sid = getattr(obj, "study_id", None) if obj else None
    if obj is None or sid != ctx.study.id:
        raise HTTPException(404, f"{what} not found")
    return obj


def _edit(ctx: StudyCtx, live_ok: bool = False):
    """Design changes. In UAT / Production, CRF pages, items, value lists and edit checks may still be changed as a
    post-production change (audited, and blocked where it would alter data already entered); the visit schedule is
    changed only in the DESIGN environment."""
    ctx.require("design.edit")
    if live_ok and ctx.study.status in ("UAT", "LIVE"):
        return
    ensure_design(ctx)


def _audit(db, ctx: StudyCtx, action, entity, eid, **kw):
    if ctx.study.status != "DESIGN":
        kw.setdefault("reason", f"Post-production change ({ctx.study.status} v{ctx.study.version})")
    _study_audit(db, ctx, action, entity, eid, **kw)


def _has_data(db: Session, field_id: int) -> bool:
    return db.execute(select(ItemData.id).where(ItemData.field_id == field_id, ItemData.value.is_not(None)).limit(1)).scalar() is not None


# ----------------------------------------------------------------- visits
def visit_out(v: VisitDef) -> dict:
    return {"id": v.id, "code": v.code, "name": v.name, "sequence": v.sequence, "day_offset": v.day_offset,
            "window_before": v.window_before, "window_after": v.window_after, "visit_type": v.visit_type,
            "is_randomization_visit": v.is_randomization_visit, "form_ids": [vf.form_id for vf in v.forms]}


@router.get("/visits")
def list_visits(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    q = select(VisitDef).where(VisitDef.study_id == ctx.study.id).order_by(VisitDef.sequence)
    return [visit_out(v) for v in db.execute(q).scalars()]


@router.post("/visits", status_code=201)
def create_visit(body: VisitIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx)
    v = VisitDef(study_id=ctx.study.id, **body.model_dump())
    db.add(v)
    db.flush()
    _audit(db, ctx, "VISIT_DEFINED", "visit_def", v.id, new=f"{v.code} {v.name}")
    db.commit()
    return visit_out(v)


@router.put("/visits/{visit_id}")
def update_visit(visit_id: int, body: VisitIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx)
    v = _owned(db.get(VisitDef, visit_id), ctx, "Visit")
    for k, val in body.model_dump().items():
        if getattr(v, k) != val:
            _audit(db, ctx, "VISIT_UPDATED", "visit_def", v.id, field=k, old=getattr(v, k), new=val)
            setattr(v, k, val)
    db.commit()
    return visit_out(v)


@router.delete("/visits/{visit_id}")
def delete_visit(visit_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx)
    v = _owned(db.get(VisitDef, visit_id), ctx, "Visit")
    _audit(db, ctx, "VISIT_DELETED", "visit_def", v.id, old=f"{v.code} {v.name}")
    db.delete(v)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- code lists
def cl_out(c: CodeList) -> dict:
    return {"id": c.id, "name": c.name, "description": c.description, "items": c.items}


@router.get("/code-lists")
def list_code_lists(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return [cl_out(c) for c in db.execute(select(CodeList).where(CodeList.study_id == ctx.study.id).order_by(CodeList.name)).scalars()]


@router.post("/code-lists", status_code=201)
def create_code_list(body: CodeListIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    if db.execute(select(CodeList).where(CodeList.study_id == ctx.study.id, CodeList.name == body.name)).scalar():
        raise HTTPException(409, "A value list with this name already exists")
    c = CodeList(study_id=ctx.study.id, **body.model_dump())
    db.add(c)
    db.flush()
    _audit(db, ctx, "LOV_CREATED", "code_list", c.id, new=body.items)
    db.commit()
    return cl_out(c)


@router.put("/code-lists/{cl_id}")
def update_code_list(cl_id: int, body: CodeListIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    c = _owned(db.get(CodeList, cl_id), ctx, "Value list")
    if ctx.study.status != "DESIGN":
        removed = {i["code"] for i in (c.items or [])} - {i["code"] for i in body.items}
        if removed:
            raise HTTPException(409, f"In {ctx.study.status} a value-list code cannot be removed (subject data may use it): "
                                     f"{', '.join(sorted(removed))}. Change its label or add new codes instead.")
    _audit(db, ctx, "LOV_UPDATED", "code_list", c.id, old=c.items, new=body.items)
    c.name, c.description, c.items = body.name, body.description, body.items
    db.commit()
    return cl_out(c)


# ----------------------------------------------------------------- forms & fields
def field_out(f: FieldDef) -> dict:
    return {"id": f.id, "form_id": f.form_id, "sequence": f.sequence, "column_name": f.column_name, "label": f.label,
            "item_type": f.item_type, "size": f.size, "decimals": f.decimals, "code_list_id": f.code_list_id,
            "code_list": f.code_list.name if f.code_list else None,
            "options": ([{"code": "Y", "label": "Yes"}, {"code": "N", "label": "No"}] if f.item_type == "YESNO"
                        else (f.code_list.items if f.code_list else [])),
            "mandatory": f.mandatory, "min_value": f.min_value, "max_value": f.max_value, "unit": f.unit,
            "help_text": f.help_text, "sdv_required": f.sdv_required, "derived_formula": f.derived_formula,
            "visible_if": f.visible_if, "autofill": f.autofill,
            "deviation_if": f.deviation_if}


def form_out(f: FormDef, with_fields: bool = False, db: Session | None = None) -> dict:
    out = {"id": f.id, "name": f.name, "short_name": f.short_name, "form_type": f.form_type,
           "parent_form_id": f.parent_form_id, "parent_condition": f.parent_condition, "is_dropped": f.is_dropped,
           "description": f.description, "is_repeating": f.is_repeating,
           "design_status": f.design_status, "version": f.version, "sequence": f.sequence, "field_count": len(f.fields)}
    if db is not None:
        out["visits"] = [v.code for v in db.execute(
            select(VisitDef).join(VisitForm, VisitForm.visit_def_id == VisitDef.id).where(VisitForm.form_id == f.id)
            .order_by(VisitDef.sequence)).scalars()]
    if with_fields:
        out["fields"] = [field_out(x) for x in f.fields]
        if db is not None:
            checks = dict(db.execute(select(EditCheck.field_id, func.count()).where(EditCheck.form_id == f.id)
                                     .group_by(EditCheck.field_id)).all())
            for row in out["fields"]:
                row["checks"] = checks.get(row["id"], 0)
    return out


@router.get("/forms")
def list_forms(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    q = select(FormDef).where(FormDef.study_id == ctx.study.id).order_by(FormDef.sequence, FormDef.id)
    return [form_out(f, db=db) for f in db.execute(q).scalars()]


@router.get("/forms/{form_id}")
def get_form(form_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return form_out(_owned(db.get(FormDef, form_id), ctx, "Form"), with_fields=True, db=db)


@router.post("/forms", status_code=201)
def create_form(body: FormIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    if db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id, FormDef.short_name == body.short_name)).scalar():
        raise HTTPException(409, "CRF short name already used")
    f = FormDef(study_id=ctx.study.id, **body.model_dump())
    db.add(f)
    db.flush()
    _audit(db, ctx, "FORM_CREATED", "form_def", f.id, new=f"{f.short_name} {f.name}")
    db.commit()
    return form_out(f, True, db)


@router.put("/forms/{form_id}")
def update_form(form_id: int, body: FormIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    for k, v in body.model_dump().items():
        if getattr(f, k) != v:
            _audit(db, ctx, "FORM_UPDATED", "form_def", f.id, field=k, old=getattr(f, k), new=v)
            setattr(f, k, v)
    f.design_status = "DRAFT"
    db.commit()
    return form_out(f, True, db)


@router.post("/forms/{form_id}/approve")
def approve_form(form_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    if not f.fields:
        raise HTTPException(400, "Add at least one field before approving the form")
    f.design_status = "APPROVED"
    _audit(db, ctx, "FORM_APPROVED", "form_def", f.id, new=f"v{f.version}")
    db.commit()
    return form_out(f, True, db)


@router.post("/forms/{form_id}/copy", status_code=201)
def copy_form(form_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    src = _owned(db.get(FormDef, form_id), ctx, "Form")
    short = (src.short_name[:9] + "_CP")
    n = 1
    while db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id, FormDef.short_name == short)).scalar():
        n += 1
        short = f"{src.short_name[:8]}_C{n}"
    f = FormDef(study_id=ctx.study.id, name=f"{src.name} (copy)", short_name=short, form_type=src.form_type,
                description=src.description, is_repeating=src.is_repeating, sequence=src.sequence + 1)
    db.add(f)
    db.flush()
    for x in src.fields:
        db.add(FieldDef(form_id=f.id, **{k: getattr(x, k) for k in FieldIn.model_fields}))
    _audit(db, ctx, "FORM_COPIED", "form_def", f.id, new=f"from {src.short_name}")
    db.commit()
    db.refresh(f)
    return form_out(f, True, db)


@router.delete("/forms/{form_id}")
def drop_form(form_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    """Drop a CRF: it leaves the schedule and is listed under Dropped CRFs, from where it can be restored."""
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    if db.execute(select(FormInstance.id).where(FormInstance.form_id == f.id).limit(1)).scalar():
        raise HTTPException(409, "This form already holds subject data and cannot be dropped")
    db.query(VisitForm).filter(VisitForm.form_id == f.id).delete()
    f.is_dropped = True
    _audit(db, ctx, "FORM_DROPPED", "form_def", f.id, old=f"{f.short_name} {f.name}")
    db.commit()
    return {"ok": True}


@router.post("/forms/{form_id}/restore")
def restore_form(form_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    f.is_dropped = False
    f.design_status = "DRAFT"
    _audit(db, ctx, "FORM_RESTORED", "form_def", f.id, new=f"{f.short_name} {f.name}")
    db.commit()
    return form_out(f, db=db)


def _check_field(body: FieldIn, ctx: StudyCtx, db: Session):
    if body.item_type in ("SELECT", "RADIO", "CHECKBOX") and not body.code_list_id:
        raise HTTPException(400, "Select, radio and checkbox items need a value list (LOV)")
    if body.code_list_id:
        _owned(db.get(CodeList, body.code_list_id), ctx, "Value list")


@router.post("/forms/{form_id}/fields", status_code=201)
def create_field(form_id: int, body: FieldIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    _check_field(body, ctx, db)
    if any(x.column_name == body.column_name for x in f.fields):
        raise HTTPException(409, "Column name already used in this form")
    fd = FieldDef(form_id=f.id, **body.model_dump())
    db.add(fd)
    f.design_status = "DRAFT"
    db.flush()
    _audit(db, ctx, "FIELD_CREATED", "field_def", fd.id, field=fd.column_name, new=body.model_dump())
    db.commit()
    db.refresh(fd)
    return field_out(fd)


@router.put("/forms/{form_id}/fields/{field_id}")
def update_field(form_id: int, field_id: int, body: FieldIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    fd = db.get(FieldDef, field_id)
    if not fd or fd.form_id != f.id:
        raise HTTPException(404, "Field not found")
    _check_field(body, ctx, db)
    if _has_data(db, fd.id):
        locked = [k for k in ("column_name", "item_type", "code_list_id") if getattr(fd, k) != getattr(body, k)]
        if locked:
            raise HTTPException(409, f"{fd.label}: subject data already exists for this item, so its "
                                     f"{', '.join(k.replace('_id', '').replace('_', ' ') for k in locked)} cannot change. "
                                     "Labels, mandatory flag, ranges, skip logic and help text can still be edited.")
    for k, v in body.model_dump().items():
        if getattr(fd, k) != v:
            _audit(db, ctx, "FIELD_UPDATED", "field_def", fd.id, field=f"{fd.column_name}.{k}", old=getattr(fd, k), new=v)
            setattr(fd, k, v)
    f.design_status = "DRAFT"
    db.commit()
    db.refresh(fd)
    return field_out(fd)


@router.delete("/forms/{form_id}/fields/{field_id}")
def delete_field(form_id: int, field_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    fd = db.get(FieldDef, field_id)
    if not fd or fd.form_id != f.id:
        raise HTTPException(404, "Field not found")
    if _has_data(db, fd.id):
        raise HTTPException(409, f"{fd.label}: subject data already exists for this item, so it cannot be deleted. "
                                 "Hide it with skip logic or make it non-mandatory instead.")
    _audit(db, ctx, "FIELD_DELETED", "field_def", fd.id, field=fd.column_name, old=fd.label)
    db.delete(fd)
    f.design_status = "DRAFT"
    db.commit()
    return {"ok": True}


@router.post("/forms/{form_id}/reorder")
def reorder_fields(form_id: int, order: list[int], ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, form_id), ctx, "Form")
    by_id = {x.id: x for x in f.fields}
    for i, fid in enumerate(order):
        if fid in by_id:
            by_id[fid].sequence = (i + 1) * 10
    _audit(db, ctx, "FIELDS_REORDERED", "form_def", f.id, new=order)
    db.commit()
    return {"ok": True}


# ----------------------------------------------------------------- schedule of activities
@router.get("/schedule")
def get_schedule(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    visits = db.execute(select(VisitDef).where(VisitDef.study_id == ctx.study.id).order_by(VisitDef.sequence)).scalars().all()
    forms = db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id, FormDef.is_dropped.is_(False))
                       .order_by(FormDef.sequence, FormDef.id)).scalars().all()
    return {"visits": [visit_out(v) for v in visits], "forms": [form_out(f) for f in forms],
            "matrix": {v.id: [vf.form_id for vf in v.forms] for v in visits}}


@router.put("/schedule")
def put_schedule(body: ScheduleIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx)
    form_ids = {f.id for f in db.execute(select(FormDef).where(FormDef.study_id == ctx.study.id)).scalars()}
    for vid, fids in body.matrix.items():
        v = _owned(db.get(VisitDef, int(vid)), ctx, "Visit")
        before = [vf.form_id for vf in v.forms]
        if before == fids:
            continue
        v.forms.clear()
        db.flush()
        for i, fid in enumerate(fids):
            if fid not in form_ids:
                raise HTTPException(400, f"Form {fid} is not part of this study")
            v.forms.append(VisitForm(form_id=fid, sequence=(i + 1) * 10))
        _audit(db, ctx, "SCHEDULE_UPDATED", "visit_def", v.id, field=v.code, old=before, new=fids)
    db.commit()
    return get_schedule(ctx, db)


# ----------------------------------------------------------------- edit checks
def ec_out(e: EditCheck, db: Session) -> dict:
    fd = db.get(FieldDef, e.field_id)
    fm = db.get(FormDef, e.form_id)
    return {"id": e.id, "form_id": e.form_id, "form": fm.short_name if fm else None, "field_id": e.field_id,
            "field": fd.column_name if fd else None, "name": e.name, "check_type": e.check_type, "params": e.params,
            "message": e.message, "is_active": e.is_active}


@router.get("/edit-checks")
def list_edit_checks(ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    return [ec_out(e, db) for e in db.execute(select(EditCheck).where(EditCheck.study_id == ctx.study.id).order_by(EditCheck.id)).scalars()]


@router.post("/edit-checks", status_code=201)
def create_edit_check(body: EditCheckIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    f = _owned(db.get(FormDef, body.form_id), ctx, "Form")
    if not any(x.id == body.field_id for x in f.fields):
        raise HTTPException(400, "Field does not belong to the form")
    e = EditCheck(study_id=ctx.study.id, **body.model_dump())
    db.add(e)
    db.flush()
    _audit(db, ctx, "EDIT_CHECK_CREATED", "edit_check", e.id, new=body.model_dump())
    db.commit()
    return ec_out(e, db)


@router.put("/edit-checks/{ec_id}")
def update_edit_check(ec_id: int, body: EditCheckIn, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    e = _owned(db.get(EditCheck, ec_id), ctx, "Edit check")
    _audit(db, ctx, "EDIT_CHECK_UPDATED", "edit_check", e.id, old={"params": e.params, "message": e.message}, new=body.model_dump())
    for k, v in body.model_dump().items():
        setattr(e, k, v)
    db.commit()
    return ec_out(e, db)


@router.delete("/edit-checks/{ec_id}")
def delete_edit_check(ec_id: int, ctx: StudyCtx = Depends(study_ctx), db: Session = Depends(get_db)):
    _edit(ctx, live_ok=True)
    e = _owned(db.get(EditCheck, ec_id), ctx, "Edit check")
    _audit(db, ctx, "EDIT_CHECK_DELETED", "edit_check", e.id, old=e.name)
    db.delete(e)
    db.commit()
    return {"ok": True}
