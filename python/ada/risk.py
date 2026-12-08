"""Risk assessment: TTC, collision probability and 4-level safety classification."""

from __future__ import annotations

import math
from typing import Sequence

from .types import EgoState, Risk, Track

CRITICAL_TTC = 2.5
WARNING_TTC = 4.0
CAUTION_TTC = 7.0


def assess(ego: EgoState, tracks: Sequence[Track], max_tracks: int = 14) -> list[Risk]:
    risks: list[Risk] = []
    for t in tracks[:max_tracks]:
        rel = (
            t.position.x - ego.position.x,
            t.position.y - ego.position.y,
        )
        distance = math.hypot(*rel)
        if distance > 85:
            continue

        # relative speed along the ego heading (v_rel = speed of obstacle toward ego, positive = closing)
        ego_v = math.cos(ego.heading) * ego.speed_ms, math.sin(ego.heading) * ego.speed_ms
        obj_v = t.velocity.x, t.velocity.y
        rel_v = (obj_v[0] - ego_v[0], obj_v[1] - ego_v[1])
        closing = rel_v[0] * -rel[0] / max(distance, 1e-6) + rel_v[1] * -rel[1] / max(distance, 1e-6)
        rel_speed = max(0.0, round(closing, 3))

        # time to collision along the closing vector
        if rel_speed > 0.05:
            ttc = distance / rel_speed
        else:
            ttc = float("inf")

        # pedestrian/cattle get a hazard inflator
        inflation = 1.25 if t.classification in ("pedestrian", "cattle") else 1.0
        p_collision = min(0.97, (1.0 / max(ttc, 1.0)) * 0.42 * inflation) if math.isfinite(ttc) else 0.0

        level = level_of(ttc, t.classification, distance)
        risks.append(
            Risk(
                track_id=t.id,
                classification=t.classification,
                ttc=ttc if math.isfinite(ttc) else 999.0,
                distance=round(distance, 2),
                relative_speed=rel_speed,
                collision_probability=round(p_collision, 3),
                level=level,
            )
        )
    risks.sort(key=lambda r: r.ttc)
    return risks


def level_of(ttc: float, cls: str, distance: float) -> str:
    if math.isfinite(ttc) and ttc < CRITICAL_TTC:
        return "CRITICAL"
    if cls in ("pedestrian", "cattle") and distance < 10:
        return "WARNING"
    if math.isfinite(ttc) and ttc < WARNING_TTC:
        return "WARNING"
    if math.isfinite(ttc) and ttc < CAUTION_TTC:
        return "CAUTION"
    return "SAFE"


def overall(risks: Sequence[Risk]) -> str:
    worst = {"CRITICAL": 3, "WARNING": 2, "CAUTION": 1, "SAFE": 0}
    best = max((worst[r.level] for r in risks), default=0)
    for lvl, idx in worst.items():
        if best == idx:
            return lvl
    return "SAFE"