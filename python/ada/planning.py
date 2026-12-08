"""Adaptive path planning: safety-weighted candidate manifold + cost evaluation.

Produces lateral-offset trajectories and scores them with

  cost = safety*3 + clearance*1.2 + smoothness*0.8 + deviation*0.6 + efficiency*1.5

mirroring the TypeScript planner in the backend engine.
"""

from __future__ import annotations

import math
from typing import Sequence

from .types import (
    CandidateTrajectory,
    EgoState,
    Risk,
    TrajectoryPoint,
    Vec2,
)

# (label, lateral_offset_array)
TEMPLATES = [
    ("keep lane", [0] * 9),
    ("shift left", [0, 0.6, 1.2, 1.8, 2.2, 2.6, 3.0, 3.0, 3.0]),
    ("shift right", [0, -0.6, -1.2, -1.8, -2.2, -2.6, -3.0, -3.0, -3.0]),
    ("slow stop", [0] * 9),
    ("emergency stop", [0] * 9),
    ("overtake left", [0, 0.5, 1.4, 2.6, 3.4, 3.2, 2.6, 1.6, 0.4]),
    ("overtake right", [0, -0.5, -1.4, -2.6, -3.4, -3.2, -2.6, -1.6, -0.4]),
    ("merge left", [1.4, 1.4, 1.4, 0.8, 0.0, -0.2, 0.0, 0.2, 0.0]),
    ("merge right", [-1.4, -1.4, -1.4, -0.8, 0.0, 0.2, 0.0, -0.2, 0.0]),
]

HORIZON = 7.0
STEP = 0.5
N = int(HORIZON / STEP) + 1  # 15 points


def plan(
    ego: EgoState,
    tracks: Sequence[object],
    risks: Sequence[Risk],
    params: object,
    scenario_limit: float,
) -> tuple[list[CandidateTrajectory], str]:
    """Generate + score candidates; return (candidates, selected_id)."""
    candidates: list[CandidateTrajectory] = []
    for idx, (label, lat_offsets) in enumerate(TEMPLATES):
        pts: list[TrajectoryPoint] = []
        for i in range(N):
            t = i * STEP
            frac = i / (N - 1)
            lat = lat_offsets[min(i, len(lat_offsets) - 1)]
            x = ego.position.x + lat * (0.0 if i == 0 else 1.0)
            y = ego.position.y + ego.speed_ms * t + 0.5 * 0.6 * t * t
            # slow_stop / emergency reduce the speed profile
            speed = scenario_limit if label not in ("slow stop", "emergency stop") else max(0.2, scenario_limit * (1 - frac))
            # emergency stop targets zero near the end
            if label == "emergency stop":
                speed = max(0.0, scenario_limit * (1 - frac * 1.6))
            pts.append(TrajectoryPoint(x=x, y=y, t=t, speed=speed))

        costs = evaluate(ego, pts, risks, label)
        feasible = costs["min_clearance"] > 0.6 or label in ("slow stop", "emergency stop")
        candidates.append(
            CandidateTrajectory(
                id=f"c{idx}",
                label=label,
                points=pts,
                safety_cost=costs["safety"],
                clearance_cost=costs["clearance"],
                smoothness_cost=costs["smoothness"],
                deviation_cost=costs["deviation"],
                efficiency_cost=costs["efficiency"],
                cost=costs["total"],
                feasible=feasible,
            )
        )

    feasible_cands = [c for c in candidates if c.feasible]
    pool = feasible_cands or list(reversed(candidates))
    best = min(pool, key=lambda c: c.cost)
    return candidates, best.id


def evaluate(
    ego: EgoState,
    pts: list[TrajectoryPoint],
    risks: Sequence[Risk],
    label: str,
) -> dict[str, float]:
    safety = 0.0
    clearance = 0.0
    for r in risks:
        risk_pt = min(pts, key=lambda p: math.hypot(p.x - ego.position.x * 1.0, p.y - ego.position.y * 1.0))
        # predominant point: mid trajectory
        mid = pts[len(pts) // 2]
        for probe in (mid, risk_pt):
            heading_dx = math.cos(ego.heading)
            heading_dy = math.sin(ego.heading)
            # lateral offset of the risk point relative to probe
            rel_x = probe.x - mid.x
            rel_y = probe.y - mid.y
            lateral = abs(rel_x * heading_dy - rel_y * heading_dx)
            if lateral < 4.0:
                clearance = max(clearance, 1.0 / max(r.distance, 0.5))
                safety += risk(r)
    smoothness = sum_for_smoothness(pts)
    deviation = abs(pts[-1].x - ego.position.x) * 0.06
    efficiency = pts[-1].y - ego.position.y + safety
    return {
        "safety": safety,
        "clearance": clearance,
        "smoothness": smoothness * 0.04,
        "deviation": deviation,
        "efficiency": efficiency * 0.02,
        "min_clearance": 1.0 / max(clearance, 1e-6),
        "total": safety * 3.0 + clearance * 1.2 + smoothness * 0.8 + deviation * 0.6 + efficiency * 1.5,
    }


def risk(r: Risk) -> float:
    weight = {"CRITICAL": 1.0, "WARNING": 0.6, "CAUTION": 0.25, "SAFE": 0.0}
    return weight[r.level]


def sum_for_smoothness(pts: list[TrajectoryPoint]) -> float:
    s = 0.0
    for i in range(2, len(pts)):
        a = pts[i - 2], pts[i - 1], pts[i]
        d1 = (a[1].x - a[0].x, a[1].y - a[0].y)
        d2 = (a[2].x - a[1].x, a[2].y - a[1].y)
        s += abs(d2[0] - d1[0]) + abs(d2[1] - d1[1])
    return s