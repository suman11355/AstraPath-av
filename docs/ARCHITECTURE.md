# Architecture

## System overview

```
┌─────────────────────────────┐        REST /api/* (Express, :4000)
│  React dashboard (Vite)     │◄──────────────────────────────┐
│  :5173                      │                                │
│  8 pages · SVG road view    │        WS :4001 (30 Hz frames) │
│  live store (SimContext)    │──────────────────────────────►│
└─────────────────────────────┘                                │
                                                               │
┌─────────────────────────────────────────────────────────────────┐
│  Node.js backend                              sim loop @16 ms   │
│                                                                │
│  ┌──────────────┐   ┌─────────────────┐   ┌─────────────────┐  │
│  │  simulator   │──►│  engine steps   │──►│  WS hub + REST  │  │
│  │  orchestrator │   │  (see pipeline) │   │  + metrics/event │  │
│  └──────┬───────┘   └─────────────────┘   └────────┬────────┘  │
│         │                                          │            │
│         ▼                                          ▼            │
│  db (createDb)  ◄─ run_status / metrics / events ─┘            │
│    ├─ PostgreSQL (PG_ENABLED=true)                              │
│    └─ JSON file store (backend/data/runs/*.json) [default]      │
└─────────────────────────────────────────────────────────────────┘
```

The backend is a single process: an Express HTTP server, a WebSocket hub, and a
deterministic simulation loop. The simulation advances on a fixed tick
(`SIM_TICK_MS=16`), and each tick emits a full `SimulationFrame`. A separate
`step` (default 50 ms of sim time) controls how much virtual time elapses per
engine pass (`set_speed` multiplies the effective consume rate).

## Autonomy pipeline (per engine step)

1. **Sense** (`engine/sensing.ts`) — synthetic camera/LiDAR/radar views of the
   world: ray-cast cone coverage, per-sensor noise, drop-out probability,
   latency and field-of-view limits. Outputs `Detection[]` per sensor.
2. **Fuse** (`engine/sensorFusion.ts`) — detections converted to ego frame and
   merged; duplicate targets reconciled; confidence fused. Outputs `Track[]`.
3. **Track** (`engine/tracking.ts`) — constant-velocity recursive filters update
   each track from the fused detections; tracks are created on persistence and
   pruned after disappearance. Outputs stable `Track[]` with `id`, state vector
   and confidence.
4. **Predict** (`engine/prediction.ts`) — classifies each track’s intent
   (`straight` / `turn` / `cross` / `stop` / `erratic`) and projects forward
   paths using kinematic waypoints. Outputs `Prediction[]`.
5. **Assess risk** (`engine/risk.ts`) — computes time-to-collision (TTC) against
   predicted paths, projected-cone collision probability, clearance and threat
   level; raises the global `safetyState` (`SAFE → CAUTION → WARNING → CRITICAL`).
6. **Decide** (`engine/planner.ts` `selectState`) — a state machine maps threat
   level to `drivingState`: `CRUISING`, `APPROACHING`, `EVASIVE`,
   `EMERGENCY_STOP` (brake), or `COMPLETE` at destination.
7. **Plan** — 9 candidate trajectory templates (center, ±lane offsets, ±evasion
   offsets, emergency decel, focus lane shift). Each is scored:

   ```
   cost = safety×3 + clearance×1.2 + smoothness×0.8 + deviation×0.6 + efficiency×1.5
   ```

   A CRITICAL situation (TTC < 2.5 s, pedestrian/cattle near) triggers an
   immediate **replan** across the full manifold.
8. **Steer** (`engine/controller.ts`) — pure-pursuit lookahead along the chosen
   path with a PID speed governor, speed limits per scenario, and hard
   emergency-brake overlays. Outputs `speedMs`, `steering` and refreshes the ego.

The collision check is axial box overlap against every actor
(`COLLISION_FACTOR=0.78`). Every threshold, gain and penalty lives at the top of
each engine module or in `shared` types so judges can point to the “adaptive”
tuning knobs.

## Key design decisions

- **Deterministic simulation** — identical scenario + commands produce an
  identical run, so the platform is demoable/reproducible for evaluation.
- **Type contract in `shared`** — `shared/src/index.ts` defines
  `SimulationFrame`, sensors, tracks, predictions, risks, trajectories,
  `MetricsBundle`, `ShutdownEvent`, `WSMessage`, and control commands. Backend
  and frontend compile against the same types.
- **JSON-file DB by default** — zero-infrastructure local deployment; flip
  `PG_ENABLED=true` for PostgreSQL (see `database/schema.sql`, mirrored by
  `backend/src/db/index.ts`).
- **Frontend state** — `SimContext` owns the live sim store fed by a
  reconnecting WS client; pages are pure views over it. REST is used for
  history and manual completeness.
- **HashRouter** — the SPA works when opened from disk or behind a static host
  without rewrites.

## Module map (backend)

| Module | Responsibility |
| --- | --- |
| `engine/scenarios.ts` | 5 scenario definitions: layout, actors, speed limits, difficulty |
| `engine/world.ts` | road geometry (unmarked carriageway, corridor), environment facts |
| `engine/actors.ts` | 10 mixed-traffic behaviours + spawning (including rickshaw weave) |
| `engine/sensing.ts` | camera/LiDAR/radar models |
| `engine/sensorFusion.ts` | ego-frame merge of detections into tracks |
| `engine/tracking.ts` | CV filters, track lifecycle |
| `engine/prediction.ts` | intent classification + path prediction |
| `engine/risk.ts` | TTC, collision probability, threat/clearance, safety state |
| `engine/planner.ts` | candidate manifold, cost scoring, replanning, driving state |
| `engine/controller.ts` | pure pursuit + PID governor + emergency brake |
| `engine/metrics.ts` | safety score, min TTC, collision counter, series recording |
| `engine/simulator.ts` | orchestration loop, frame assembly, run lifecycle |
| `db/index.ts`, `ws/hub.ts`, `app.ts`, `server.ts`, `config.ts` | outer services |

## Frontend map (frontend/src)

| Path | Purpose |
| --- | --- |
| `store/SimContext.tsx` | global WS-fed sim store + actions |
| `api/index.ts` | typed REST client |
| `lib/ws.ts` | reconnecting WebSocket wrapper |
| `lib/ui.ts` | formatting helpers (km/h, colors, badges) |
| `components/RoadSim.tsx` | SVG top-down world (ego, tracks, risks, trajectories) |
| `components/charts.tsx` | dependency-free SVG sparklines |
| `components/EventLog.tsx`, `Sidebar.tsx`, `Header.tsx`, `ui.tsx` | chrome |
| `pages/*` | Dashboard, Simulation, Sensors, Tracking, Risk, Planning, Architecture, Analytics |

## Python parity layer

`python/ada/` mirrors the pipeline 1:1 in portable Python (pure stdlib; numpy
optional) with a CLI `python main.py --scenario <id>`. It shares the same
scenario catalogue, risk model (TTC / P(collision)), cost grid and reports a
`safety_score`. This is the research/verification surface for MATLAB-MathWorks
co-simulation workflows.

## Persistence

`RunRow`, `MetricRow`, `EventRow` are written on run completion (and metrics are
streamed live). PostgreSQL schema in `database/schema.sql`, JSON fallback in
`backend/data/runs/`.

## Security & hygiene

- Helmet defaults + CORS restricted to `CLIENT_ORIGIN`.
- No secrets in the repo — all config via env (see `.env.example`).
- Input validation on every command endpoint (whitelisted actions, bounded
  `simSpeed`).