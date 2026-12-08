"""Vehicle control: pure-pursuit steer + risk-scaled longitudinal PID."""

from __future__ import annotations

import math
from typing import Sequence

from .types import CandidateTrajectory, EgoState, Risk, Vec2

SCENARIO_SPEED_LIMITS = {
    "village_road": 9.0,
    "unsignalized_intersection": 7.0,
    "highway_merging": 16.0,
    "dense_market": 5.5,
    "cattle_crossing": 12.0,
}


def control(
    ego: EgoState,
    selected: CandidateTrajectory,
    risks: Sequence[Risk],
    dt: float,
    scenario_kind: str,
) -> EgoState:
    limit = SCENARIO_SPEED_LIMITS.get(scenario_kind, 12.0)
    risk_factor = max((2 if r.level == "WARNING" else 3 if r.level == "CRITICAL" else 0) for r in risks) / 3 if risks else 0
    worst_prob = max((r.collision_probability for r in risks), default=0.0)
    eff_max = limit * (1 - risk_factor * 0.7)
    if worst_prob > 0.45:
        eff_max = min(eff_max, 2.0)
    elif worst_prob > 0.2:
        eff_max = min(eff_max, 6.0)

    # follow-distance cap
    for r in risks:
        if r.distance < 16 and r.relative_speed > -0.3:
            eff_max = min(eff_max, max(0.0, (r.distance - 3.2) * 0.9))

    # pure pursuit lookahead
    pts = selected.points
    target = pts[min(4, len(pts) - 1)] if pts else ego.position
    dx = target.x - ego.position.x
    dy = target.y - ego.position.y
    target_heading = math.atan2(dy, dx)
    steer = max(-0.6, min(0.6, math.atan2(math.sin(target_heading - ego.heading), math.cos(target_heading - ego.heading)) * 1.8))

    speed_err = eff_max - ego.speed_ms
    emergency = any(r.level == "CRITICAL" and r.ttc < 2.0 for r in risks)
    closing = any(r.collision_probability > 0.2 and r.distance < 9 and r.relative_speed > 0.5 and r.ttc < 3 for r in risks)

    throttle = max(0.0, min(1.0, speed_err * 1.2 * dt * 8))
    brake = min(1.0, abs(speed_err) * 1.4) if speed_err < 0 else 0.0
    if emergency or closing:
        throttle = 0.0
        brake = 1.0

    accel = throttle * 4.5 - brake * 9.0
    new_speed = max(0.0, ego.speed_ms + accel * dt)
    move = new_speed * dt
    new_heading = ego.heading + steer * dt
    new_pos = Vec2(ego.position.x + math.cos(new_heading) * move, ego.position.y + math.sin(new_heading) * move)

    ego.position = new_pos
    ego.heading = new_heading
    ego.speed_ms = new_speed
    ego.speed_kmh = new_speed * 3.6
    ego.steering = steer
    ego.throttle = throttle
    ego.brake = brake
    ego.distance_covered += move
    return ego