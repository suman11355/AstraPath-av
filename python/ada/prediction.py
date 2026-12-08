"""Motion prediction: constant-velocity waypoints + intent classification."""

from __future__ import annotations

import math
from typing import Sequence

from .types import Prediction, Track, Vec2

INTENT_LABELS = ("straight", "turn_left", "turn_right", "stop", "crossing", "erratic")


def classify_intent(track: Track, dt: float = 0.1) -> str:
    """Heuristic intent from heading dynamics and speed."""
    vx, vy = track.velocity.x, track.velocity.y
    speed = math.hypot(vx, vy)
    if speed < 0.35:
        return "stop"
    if track.parent_lateral_sway is not None and track.parent_lateral_sway > 1.5:
        return "erratic"
    heading = math.atan2(vy, vx)
    if 0.55 < math.fmod(abs(heading), math.pi) < 1.95 and speed > 1.0:
        return "crossing"
    return "straight"


def predict(track: Track, horizon: float = 3.5, steps: int = 7) -> Prediction:
    intent = classify_intent(track)
    waypoints: list[Vec2] = []
    for i in range(steps + 1):
        t = (i / steps) * horizon
        # a slight curve for turning intents
        curve = 0.0
        if intent == "turn_left":
            curve = -0.35
        elif intent == "turn_right":
            curve = 0.35
        elif intent == "erratic":
            curve = 1.2 * math.sin(i)
        vx, vy = track.velocity.x, track.velocity.y
        x = track.position.x + vx * t + 0.5 * curve * t * t
        y = track.position.y + vy * t
        waypoints.append(Vec2(x, y))
    conf = min(0.98, track.confidence * (1.0 if intent == "straight" else 0.88))
    return Prediction(track_id=track.id, horizon=horizon, waypoints=waypoints, confidence=conf, intent=intent)


def predict_all(tracks: Sequence[Track]) -> list[Prediction]:
    return [predict(t) for t in tracks if t.speed_ms > 0.01 or t.age > 2]