"""Constant-velocity multi-target tracking with greedy association."""

from __future__ import annotations

import math
from typing import Sequence

from .types import Track, Vec2


def associate(prev: Sequence[Track], observed: Sequence[Track]) -> list[Track]:
    """Greedy nearest-neighbour association; renews or spawns tracks."""
    matched = [False] * len(observed)
    next_tracks: list[Track] = []

    for old in prev:
        best_i = -1
        best_dist = float("inf")
        for i, obs in enumerate(observed):
            if matched[i]:
                continue
            d = math.hypot(obs.position.x - old.position.x, obs.position.y - old.position.y)
            if d < best_dist:
                best_dist = d
                best_i = i
        if best_i >= 0 and best_dist < 4.0:
            matched[best_i] = True
            obs = observed[best_i]
            # blended estimate (constant velocity, alpha filter)
            alpha = 0.7
            vx = alpha * obs.velocity.x + (1 - alpha) * old.velocity.x
            vy = alpha * obs.velocity.y + (1 - alpha) * old.velocity.y
            conf = 0.5 * old.confidence + 0.5 * obs.confidence
            next_tracks.append(
                Track(
                    id=old.id,
                    classification=obs.classification,
                    confidence=conf,
                    position=obs.position,
                    velocity=Vec2(vx, vy),
                    speed_ms=math.hypot(vx, vy),
                    heading=math.atan2(vy, vx),
                    age=old.age + 1,
                    sources=sorted(set(old.sources + obs.sources)),
                )
            )
        else:
            # carried over but faded
            fade = Track(
                id=old.id,
                classification=old.classification,
                confidence=old.confidence * 0.7,
                position=Vec2(
                    old.position.x + old.velocity.x * 0.1,
                    old.position.y + old.velocity.y * 0.1,
                ),
                velocity=old.velocity,
                speed_ms=old.speed_ms,
                heading=old.heading,
                age=old.age,
                sources=old.sources,
            )
            if fade.confidence > 0.25:
                next_tracks.append(fade)

    for i, obs in enumerate(observed):
        if not matched[i]:
            next_tracks.append(obs)
    return next_tracks