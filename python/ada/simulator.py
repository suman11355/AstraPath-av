"""Lightweight simulation loop composing the Python algorithm modules.

Runs the full Sense -> Fuse -> Track -> Predict -> Assess -> Plan -> Control
pipeline for a chosen scenario and emits a metric log (JSON) plus a console
summary — no GUI, no browser required.
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import asdict
from typing import Optional

from .control import control
from .fusion import fuse
from .planning import plan
from .prediction import predict_all
from .risk import assess, overall
from .scenarios import Scenario, get, seed_actors
from .sensing import sense
from .tracking import associate
from .types import EgoState, Metrics, Vec2


def _step_actors(actors, dt: float) -> None:
    """Advance simple actor behaviours (follow / crossing / oncoming / merge)."""
    for a in actors:
        if a.behavior == "follow":
            a.position = Vec2(a.position.x, a.position.y + a.speed * dt)
        elif a.behavior == "oncoming":
            a.position = Vec2(a.position.x, a.position.y - a.speed * dt)
        elif a.behavior == "crossing":
            d = 180.0 if a.heading_deg == 180 else 270 if a.heading_deg == 270 else 0 if a.heading_deg == 0 else 90
            a.position = Vec2(a.position.x + math.cos(math.radians(d)) * a.speed * dt, a.position.y + math.sin(math.radians(d)) * a.speed * dt)
        elif a.behavior == "merge":
            a.position = Vec2(a.position.x + 0.12 * a.speed * dt, a.position.y + a.speed * dt)


def simulate(scenario_id: str = "village_road", max_seconds: float = 60.0, dt: float = 0.05, quiet: bool = False) -> Metrics:
    scenario: Optional[Scenario] = get(scenario_id)
    if scenario is None:
        raise ValueError(f"Unknown scenario: {scenario_id}")

    ego = EgoState()
    actors = seed_actors(scenario)
    tracks: list = []
    prev_tracks: list = []
    metrics = Metrics()
    dest_y = scenario.corridor_length + ego.position.y
    sim_t = 0.0
    ticks = 0
    prev_safety = "SAFE"

    while sim_t < max_seconds:
        ticks += 1
        sim_t += dt

        # Sense
        dets = sense(ego, actors, dt, noise=0.3)
        # Fuse
        observed = fuse(dets)
        # Track
        tracks = associate(prev_tracks, observed)
        prev_tracks = tracks
        # Predict
        preds = predict_all(tracks)
        # Assess
        risks = assess(ego, tracks)
        safety = overall(risks)
        # Plan
        candidates, selected_id = plan(ego, tracks, risks, None, scenario.speed_limit)
        selected = next((c for c in candidates if c.id == selected_id), candidates[0])
        if safety == "CRITICAL" and prev_safety != "CRITICAL":
            metrics.replan_count += 1
        prev_safety = safety
        # Control
        ego = control(ego, selected, risks, dt, scenario.kind)
        _step_actors(actors, dt)

        metrics.min_ttc = min(metrics.min_ttc, min((r.ttc for r in risks), default=float("inf")))
        metrics.min_clearance = min(metrics.min_clearance, min((r.distance for r in risks), default=float("inf")))
        if ego.position.y > dest_y:
            metrics.completion_time = sim_t
            if not quiet:
                print(f"[sim] destination reached at t={sim_t:.1f}s")
            break

        metrics.safety_score = _compute_safety(metrics)
        if not quiet and ticks % 100 == 0:
            print(
                f"[sim] t={sim_t:6.1f}  y={ego.position.y:7.1f}  v={ego.speed_kmh:5.1f}km/h  "
                f"safety={safety:8s}  ttc={metrics.min_ttc if math.isfinite(metrics.min_ttc) else -1:8.2f}  tracks={len(tracks)}"
            )

    metrics.completion_time = metrics.completion_time or sim_t
    return metrics


def _compute_safety(metrics: Metrics) -> float:
    clear_penalty = 0.0 if metrics.min_clearance >= 1.0 else (1.0 - metrics.min_clearance) * 12
    ttc_penalty = 0.0 if not math.isfinite(metrics.min_ttc) or metrics.min_ttc >= 3 else (3 - metrics.min_ttc) * 12
    return round(max(0.0, 100 - metrics.replan_count * 1.5 - clear_penalty - ttc_penalty), 1)


def save_report(scenario: Scenario, metrics: Metrics, path: str) -> None:
    report = {
        "scenario": asdict(scenario),
        "metrics": asdict(metrics),
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "pipeline": "sense -> fuse -> track -> predict -> assess -> plan -> control (python/ada)",
    }
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2)