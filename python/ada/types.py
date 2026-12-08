"""Shared dataclasses for the Python simulation layer."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum


@dataclass(frozen=True)
class Vec2:
    x: float
    y: float

    def dist(self, other: "Vec2") -> float:
        return math.hypot(self.x - other.x, self.y - other.y)

    def as_tuple(self) -> tuple[float, float]:
        return (self.x, self.y)


@dataclass
class ScenarioParams:
    traffic_density: float = 0.5
    pedestrian_density: float = 0.5
    vehicle_speed: float = 0.5
    sensor_noise: float = 0.3
    obstacle_aggression: float = 0.5
    sim_speed: float = 1.0


@dataclass
class ActorState:
    id: str
    cls: str
    position: Vec2
    heading_deg: float
    speed: float
    behavior: str
    dims: tuple[float, float] = (2.0, 4.5)  # (width, length) metres


@dataclass
class EgoState:
    id: str = "ego"
    position: Vec2 = field(default_factory=lambda: Vec2(0.0, -8.0))
    heading: float = math.pi / 2
    speed_ms: float = 0.0
    speed_kmh: float = 0.0
    steering: float = 0.0
    throttle: float = 0.0
    brake: float = 0.0
    distance_covered: float = 0.0

    def update_speed(self) -> None:
        self.speed_kmh = self.speed_ms * 3.6


@dataclass
class Detection:
    id: str
    sensor: str
    cls: str
    position: Vec2  # global frame
    distance: float
    relative_speed: float
    confidence: float
    latency_ms: float


@dataclass
class Track:
    id: str
    classification: str
    confidence: float
    position: Vec2
    velocity: Vec2
    speed_ms: float
    heading: float
    age: int
    sources: list[str] = field(default_factory=list)
    parent_lateral_sway: float | None = None


@dataclass
class Prediction:
    track_id: str
    horizon: float
    waypoints: list[Vec2]
    confidence: float
    intent: str


@dataclass
class Risk:
    track_id: str
    classification: str
    ttc: float
    distance: float
    relative_speed: float
    collision_probability: float
    level: str  # SAFE / CAUTION / WARNING / CRITICAL


@dataclass
class TrajectoryPoint:
    x: float
    y: float
    t: float
    speed: float


@dataclass
class CandidateTrajectory:
    id: str
    label: str
    points: list[TrajectoryPoint]
    cost: float = 0.0
    safety_cost: float = 0.0
    clearance_cost: float = 0.0
    smoothness_cost: float = 0.0
    deviation_cost: float = 0.0
    efficiency_cost: float = 0.0
    feasible: bool = True


@dataclass
class Metrics:
    collisions: int = 0
    min_ttc: float = math.inf
    replan_count: int = 0
    min_clearance: float = math.inf
    safety_score: float = 100.0
    completion_time: float = 0.0

    def ttc_series(self) -> list[float]:
        """Kept for parity with the graph APIs."""
        return []