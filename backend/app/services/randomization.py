"""Permuted-block randomization schedule and IWRS kit allocation."""
from __future__ import annotations

import random
import secrets
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Arm, Kit, KitType, RandomizationSlot, Study, Subject


def generate_schedule(db: Session, study: Study, block_size: int, total: int, seed: str | None = None) -> int:
    arms = db.execute(select(Arm).where(Arm.study_id == study.id, Arm.status == "ACTIVE").order_by(Arm.id)).scalars().all()
    if len(arms) < 2:
        raise HTTPException(400, "Define at least two active study arms first")
    ratio_sum = sum(a.allocation_ratio for a in arms)
    if block_size % ratio_sum:
        ratio = ":".join(str(a.allocation_ratio) for a in arms)
        raise HTTPException(400, f"Block size must be a multiple of {ratio_sum} for a {ratio} allocation ratio")
    if db.execute(select(func.count()).where(RandomizationSlot.study_id == study.id, RandomizationSlot.subject_id.is_not(None))).scalar():
        raise HTTPException(409, "Subjects are already randomized; the schedule can no longer be regenerated")

    db.query(RandomizationSlot).filter(RandomizationSlot.study_id == study.id).delete()
    seed = seed or secrets.token_hex(16)
    rng = random.Random(seed)
    per_block = []
    for a in arms:
        per_block += [a.id] * (a.allocation_ratio * block_size // ratio_sum)
    seq = 0
    block = 0
    while seq < total:
        block += 1
        b = per_block[:]
        rng.shuffle(b)
        for arm_id in b:
            seq += 1
            db.add(RandomizationSlot(
                study_id=study.id, sequence=seq, block_number=block,
                randomization_number=f"R{study.number}{seq:04d}", arm_id=arm_id,
            ))
    study.randomization_block_size = block_size
    study.randomization_seed = seed
    db.flush()
    return seq


def randomize_subject(db: Session, study: Study, subject: Subject) -> tuple[RandomizationSlot, Kit | None]:
    if subject.randomization_number:
        raise HTTPException(409, "Subject is already randomized")
    if subject.status not in ("SCREENED", "ENROLLED"):
        raise HTTPException(400, f"A subject with status {subject.status} cannot be randomized")
    slot = db.execute(
        select(RandomizationSlot)
        .where(RandomizationSlot.study_id == study.id, RandomizationSlot.subject_id.is_(None))
        .order_by(RandomizationSlot.sequence)
        .limit(1)
        .with_for_update()
    ).scalar()
    if not slot:
        raise HTTPException(409, "Randomization schedule is exhausted or not generated")
    now = datetime.now(timezone.utc)
    slot.subject_id = subject.id
    slot.used_at = now

    kit = db.execute(
        select(Kit)
        .join(KitType, Kit.kit_type_id == KitType.id)
        .where(Kit.study_id == study.id, KitType.arm_id == slot.arm_id, Kit.status == "AVAILABLE",
               (Kit.site_id == subject.site_id) | Kit.site_id.is_(None))
        .order_by(Kit.site_id.is_(None), Kit.kit_number)
        .limit(1)
        .with_for_update()
    ).scalar()
    if kit:
        kit.status = "ASSIGNED"
        kit.subject_id = subject.id
        kit.site_id = subject.site_id
        kit.assigned_at = now
        subject.kit_id = kit.id
    subject.randomization_number = slot.randomization_number
    subject.arm_id = slot.arm_id
    subject.randomized_at = now
    subject.status = "RANDOMIZED"
    db.flush()
    return slot, kit
