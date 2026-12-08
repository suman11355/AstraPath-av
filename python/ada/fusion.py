"""Early-fusion: cluster per-sensor detections into a single object list."""

from __future__ import annotations

import math
from typing import Sequence

from .types import Detection, Track, Vec2

MAX_LINK_M = 3.0


def fuse(detections: Sequence[Detection]) -> list[Track]:
    """Greedy clustering by spatial proximity; majority-vote classification."""
    unassigned = list(detections)
    tracks: list[Track] = []
    uid = 0
    while unassigned:
        seed = unassigned.pop(0)
        cluster = [seed]
        rest: list[Detection] = []
        for d in unassigned:
            if math.hypot(d.position.x - seed.position.x, d.position.y - seed.position.y) < MAX_LINK_M:
                cluster.append(d)
            else:
                rest.append(d)
        unassigned = rest

        xs = [d.position.x for d in cluster]
        ys = [d.position.y for d in cluster]
        pos = Vec2(sum(xs) / len(cluster), sum(ys) / len(cluster))
        conf = min(0.98, sum(d.confidence for d in cluster) / len(cluster) + 0.02 * (len(cluster) - 1))
        classes: dict[str, int] = {}
        for d in cluster:
            classes[d.cls] = classes.get(d.cls, 0) + 1
        cls = max(classes, key=lambda k: classes[k])
        vs = [d.relative_speed for d in cluster if d.relative_speed is not None]
        speed = sum(vs) / len(vs) if vs else 0.0
        sources = sorted({d.sensor for d in cluster})
        uid += 1
        tracks.append(
            Track(
                id=f"t{uid}",
                classification=cls,
                confidence=conf,
                position=pos,
                velocity=Vec2(0.0, speed),
                speed_ms=abs(speed),
                heading=math.pi / 2 if speed >= 0 else -math.pi / 2,
                age=1,
                sources=sources,
            )
        )
    return tracks