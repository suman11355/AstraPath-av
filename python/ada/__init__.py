"""AstraPath — Python algorithm layer (Smart Vehicles).

A self-contained, dependency-light implementation of the autonomy pipeline:
  Sense -> Fuse -> Track -> Predict -> Assess Risk -> Plan -> Control

Mirrors the TypeScript engine contract (see ../../shared/src/index.ts) so the
same math can be developed, validated and deployed in MATLAB/Simulink later.
"""

from .types import (
    Vec2,
    ScenarioParams,
    ActorState,
    EgoState,
    Track,
    Prediction,
    Risk,
    TrajectoryPoint,
    CandidateTrajectory,
    Metrics,
)

__all__ = [
    "Vec2",
    "ScenarioParams",
    "ActorState",
    "EgoState",
    "Track",
    "Prediction",
    "Risk",
    "TrajectoryPoint",
    "CandidateTrajectory",
    "Metrics",
]

__version__ = "1.0.0"