# Python reference pipeline — AstraPath

A dependency-light (pure Python 3 standard library; `numpy` optional) mirror of
the TypeScript autonomy engine. Same scenario catalogue, same risk model, same
cost-weighted planner — used for algorithm research and MATLAB/Simulink
co-simulation workflows.

```
ada/
├─ types.py       # EgoState, ActorState, Track, Risk, Metrics, Scenario, stage types
├─ scenarios.py   # the 5 Indian-road scenarios (geometry, actors, speed limits)
├─ sensing.py     # camera / LiDAR / radar models (noise, drop, latency)
├─ fusion.py      # ego-frame merge of detections into tracks
├─ tracking.py    # CV filtering + track lifecycle
├─ prediction.py  # intent classification + waypoint path prediction
├─ risk.py        # TTC, collision probability, clearance, threat level
├─ planning.py    # 9-candidate cost grid + driving-state machine
├─ control.py     # pure pursuit + PID speed governor + emergency brake
├─ simulator.py   # closed-loop orchestration, metrics, JSON report
└─ __init__.py
main.py            # CLI
```

## Usage

```bash
# From python/:
python main.py --list                       # scenario catalogue
python main.py --scenario village_road      # default 60 s, live tick log
python main.py --scenario dense_market --seconds 40 --quiet
python main.py --scenario cattle_crossing --report out/cattle.json

# From the repo root (npm):
npm run python:sim -- --scenario highway_merging --seconds 30
```

## CLI options

| Flag | Default | Meaning |
| --- | --- | --- |
| `--scenario` | `village_road` | scenario id |
| `--seconds` | `60` | max sim time |
| `--report` | — | path to write a JSON run report |
| `--quiet` | — | suppress per-tick output |
| `--list` | — | print scenarios and exit |

## Report format

```json
{
  "scenario": { "id": "village_road", "name": "Unmarked Village Road", "length": 70 },
  "metrics": {
    "completion_time": 14.4, "collisions": 0, "min_ttc": 3.7,
    "min_clearance": 18.89, "replan_count": 0, "safety_score": 95.1
  }
}
```

## Scoring

`safety_score = 100 − replans×1.5 − clearancePenalty − ttcPenalty`, clamped to
`[0, 100]`. `min_clearance < 1 m` and `min_ttc < 3 s` accrue penalties; the
market scenario legitimately scores low because close calls are the point of it.

## Notes

- The intended entry point is `python main.py` run from `python/`; the package
  also imports cleanly as `python -m python.main` from the repo root.
- Deterministic: identical inputs → identical runs (no seeded RNG chaos beyond
  fixed per-scenario patterns).
- `numpy`, if installed, is used only as a math speed-up; every algorithm has a
  pure-Python fallback.