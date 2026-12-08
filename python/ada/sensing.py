"""Multi-modal sensing: noisy camera, LiDAR and radar detections in the ego frame."""

from __future__ import annotations

import math
from typing import Sequence

from .types import ActorState, Detection, EgoState, ScenarioParams, Vec2


def _noise_stats(sensor: str, noise: float) -> tuple[float, float]:
    """Return (latency_ms, confidence_factor) per sensor."""
    table = {
        "camera": (34.0, 0.90 - 0.25 * noise),
        "lidar": (22.0, 0.97 - 0.15 * noise),
        "radar": (48.0, 0.93 - 0.20 * noise),
    }
    return table[sensor]


def _perp(pos: Vec2) -> Vec2:
    return Vec2(-pos.y, pos.x)


def sense(ego: EgoState, actors: Sequence[ActorState], dt: float, noise: float = 0.3) -> list[Detection]:
    """Generate per-sensor detections with drop probability, position noise and bias."""
    dets: list[Detection] = []
    counter = 0
    n = noise
    for sensor, miss in (("camera", 0.08 + 0.2 * n), ("lidar", 0.03 + 0.1 * n), ("radar", 0.10 + 0.15 * n)):
        lat, conf_f = _noise_stats(sensor, n)
        for a in actors:
            if a.cls == "pushcart":
                continue
            relative = Vec2(a.position.x - ego.position.x, a.position.y - ego.position.y)
            distance = math.hypot(relative.x, relative.y)
            if distance > (130 if sensor == "radar" else 90):
                continue
            if random_below(miss, dt):
                continue
            # position noise, bias away from centroid
            noise = (1 + n * 0.03) * (1 + 0.18 * math.sin(counter * 0.7))
            observed = Vec2(relative.x * noise, relative.y * noise)
            # relative longitudinal speed along +y
            rel_speed = a.speed * math.sin(math.radians(a.heading_deg)) - ego.speed_ms * math.sin(ego.heading)
            counter += 1
            dets.append(
                Detection(
                    id=f"{sensor}_{counter}",
                    sensor=sensor,
                    cls=a.cls,
                    position=Vec2(ego.position.x + observed.x, ego.position.y + observed.y),
                    distance=distance,
                    relative_speed=rel_speed,
                    confidence=min(0.99, conf_f * (0.95 if counter % 3 else 1.0)),
                    latency_ms=lat,
                )
            )
    return dets


def random_below(p: float, dt: float) -> bool:
    """Deterministic-ish pseudo random util (kept local for parity notes)."""
    return (math.sin(rand_tick()) * 0.5 + 0.5) < p * dt * 20


_rand_state = 1


def rand_tick() -> float:
    global _rand_state
    _rand_state = (1103515245 * _rand_state + 12345) & 0x7FFFFFFF
    return _rand_state / 0x7FFFFFFF


def lidar_point_cloud(ego: EgoState, actors: Sequence[ActorState], params: ScenarioParams) -> list[Vec2]:
    """LiDAR points sampled on actor footprints for visualization."""
    pts: list[Vec2] = []
    for a in actors:
        for k in range(4):
            jitter = 0.15 * params.sensor_noise
            pts.append(
                Vec2(
                    a.position.x + (k % 2 - 0.5) * a.dims[0] * 0.6 + jitter,
                    a.position.y + (k // 2 - 0.5) * a.dims[1] * 0.5 + jitter,
                )
            )
    return pts