"""Scenario definitions matching the backend scenario catalogue."""

from __future__ import annotations

from dataclasses import dataclass

from .types import ActorState, Vec2


@dataclass
class Scenario:
    id: str
    name: str
    kind: str
    difficulty: str
    corridor_length: float  # metres of +y travel before destination
    speed_limit: float
    description: str


SCENARIOS: list[Scenario] = [
    Scenario(
        id="village_road",
        name="Unmarked Village Road",
        kind="village_road",
        difficulty="medium",
        corridor_length=70,
        speed_limit=9.0,
        description="Narrow lane-less road with vendors, pedestrians and oncoming two-wheelers.",
    ),
    Scenario(
        id="unsignalized_intersection",
        name="Unsignalized Intersection",
        kind="unsignalized_intersection",
        difficulty="hard",
        corridor_length=70,
        speed_limit=7.0,
        description="Chaotic 4-way junction, crossing traffic from all directions, no signals.",
    ),
    Scenario(
        id="highway_merging",
        name="Highway Merging & Cut-ins",
        kind="highway_merging",
        difficulty="hard",
        corridor_length=110,
        speed_limit=16.0,
        description="High-speed merging with aggressive cut-ins and braking heavy vehicles.",
    ),
    Scenario(
        id="dense_market",
        name="Dense Market Street",
        kind="dense_market",
        difficulty="extreme",
        corridor_length=56,
        speed_limit=5.5,
        description="Congested market with pedestrians, pushcarts, weaving two-wheelers.",
    ),
    Scenario(
        id="cattle_crossing",
        name="Sudden Cattle Crossing",
        kind="cattle_crossing",
        difficulty="medium",
        corridor_length=84,
        speed_limit=12.0,
        description="Cattle herd suddenly crossing the road; tests emergency replanning.",
    ),
]


def get(id: str) -> Scenario | None:
    return next((s for s in SCENARIOS if s.id == id), None)


def seed_actors(scenario: Scenario, density: float = 0.5, ped: float = 0.5, speed_mul: float = 0.5) -> list[ActorState]:
    """Spawn a plausible set of road users for a scenario (deterministic-ish)."""
    egos = scenario.corridor_length
    actors: list[ActorState] = []
    n = 0

    def nid() -> str:
        nonlocal n
        n += 1
        return f"a{n}"

    # vehicles travelling with the ego (slower traffic)
    ahead = max(1, int(density * 5))
    for i in range(ahead):
        actors.append(
            ActorState(
                id=nid(),
                cls=["car", "auto_rickshaw", "motorcycle", "truck", "bus"][i % 5],
                position=Vec2(-2.5 + (i % 5), 10 + i * 9),
                heading_deg=90,
                speed=10 * speed_mul,
                behavior="follow",
                dims=(1.8, 4.4),
            )
        )

    if scenario.kind == "dense_market":
        for i in range(int(ped * 9)):
            side = 1 if i % 2 else -1
            actors.append(
                ActorState(
                    id=nid(),
                    cls="pedestrian",
                    position=Vec2(side * (5 + i % 6), 12 + i * 5),
                    heading_deg=270 if side > 0 else 90,
                    speed=1.3,
                    behavior="crossing",
                    dims=(0.5, 0.5),
                )
            )
        actors.append(
            ActorState(id=nid(), cls="auto_rickshaw", position=Vec2(0.5, 34), heading_deg=90, speed=0.3, behavior="stop", dims=(1.4, 2.8))
        )
        actors.append(
            ActorState(id=nid(), cls="auto_rickshaw", position=Vec2(-0.5, 60), heading_deg=270, speed=2.2, behavior="oncoming", dims=(1.4, 2.8))
        )
    elif scenario.kind == "highway_merging":
        actors.append(
            ActorState(id=nid(), cls="truck", position=Vec2(-14, -4), heading_deg=80, speed=13 * speed_mul, behavior="merge", dims=(2.3, 9.0))
        )
        actors.append(
            ActorState(id=nid(), cls="car", position=Vec2(3, 34), heading_deg=90, speed=15 * speed_mul, behavior="cut-in", dims=(1.8, 4.4))
        )
    elif scenario.kind == "cattle_crossing":
        for i in range(3):
            actors.append(
                ActorState(
                    id=nid(),
                    cls="cattle",
                    position=Vec2(-1 + i * 2.5, 40 + i * 1.8),
                    heading_deg=180 if i % 2 else 0,
                    speed=1.3,
                    behavior="crossing",
                    dims=(1.1, 2.4),
                )
            )
    elif scenario.kind == "unsignalized_intersection":
        actors.append(ActorState(id=nid(), cls="auto_rickshaw", position=Vec2(-18, 14), heading_deg=270, speed=9 * speed_mul, behavior="crossing", dims=(1.4, 2.8)))
        actors.append(ActorState(id=nid(), cls="motorcycle", position=Vec2(18, 14), heading_deg=90, speed=9 * speed_mul, behavior="crossing", dims=(0.8, 2.0)))
        actors.append(ActorState(id=nid(), cls="car", position=Vec2(12, -6), heading_deg=0, speed=8 * speed_mul, behavior="crossing", dims=(1.8, 4.4)))

    return actors