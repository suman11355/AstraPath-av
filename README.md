# AstraPath — Adaptive Autonomous Vehicle Platform

Theme: *Smart Vehicles · Autonomous Navigation*

> This project was used in the **Maruti Suzuki Innovation Challenge** for the **Finale**.

A complete, runnable demonstration platform for **adaptive path planning and
collision avoidance for autonomous vehicles on unstructured Indian roads**.
It combines a real-time closed-loop simulation engine (Node.js/TypeScript), a
full-featured React dashboard (8 pages), a multi-modal sensor model
(camera · LiDAR · radar), sensor fusion, multi-target tracking, motion
prediction, TTC/collision-probability risk assessment, cost-weighted adaptive
path planning with emergency replanning, and vehicle control — all visualized
live over WebSockets.

![stack](docs/assets/stack-overview.svg)

---

## Highlights

- **5 unstructured Indian-road scenarios** — unmarked village road, chaotic
  unsignalized intersection, highway merging & cut-ins, dense market street,
  and sudden cattle crossing.
- **10 mixed-traffic behaviours** — weaving auto-rickshaws, jaywalking
  pedestrians, pushcarts, mid-lane stopped vehicles, oncoming traffic,
  aggressive cut-ins, herding cattle, stop-and-go.
- **Full autonomy pipeline** executed at 20 Hz:
  `Sense → Fuse → Track → Predict → Assess Risk → Decide → Plan → Steer → Replan`.
- **Adaptive path planning** — 9 candidate trajectory templates scored by
  `cost = safety×3 + clearance×1.2 + smoothness×0.8 + deviation×0.6 + efficiency×1.5`,
  with CRITICAL-risk emergency replanning.
- **Single-source closed-loop 20 Hz engine** — both the 3D Split View and 2D Overhead View render directly from the Node.js backend `SimulationFrame` stream (no duplicate client-side animation).
- **Seeded reproducibility & frame replay** — Mulberry32 PRNG seeds make every run reproducible; recorded frames can be scrubbed on a timeline to inspect near-misses and replans.
- **Headless Adaptive vs. Baseline benchmark** (`POST /api/benchmark` & **Benchmark** page) — compares the 9-candidate lateral + longitudinal planner against a lane-keeping + braking baseline across fixed seeds on completion rate, collision rate, minimum TTC, clearance, replans, and measured wall-clock planning time.
- **Sensor fault injection & weather modeling** — toggle Camera, LiDAR, or Radar offline mid-run and switch between Clear, Rain, Fog, and Night conditions to observe sensor fusion and safety degradation.
- **Measured telemetry only** — per-module wall-clock latencies (`performance.now()`), ground-truth tracking error, ~1.2 s prediction displacement error, lateral deviation, and steering rate.
- **9-page dashboard** — Overview, Simulation console, Sensor Fusion, Tracking & Prediction, Risk Assessment, Path Planning, System architecture/monitoring, Results & Analytics, and Headless Benchmark.
- **Node.js backend** with Express + WebSocket push, JSON-file persistence with
  optional PostgreSQL fallback, or full PG mode.
- **Standalone Python algorithm layer** (`python/ada`) mirroring the same math
  for algorithm research / MATLAB-Simulink co-simulation.

---

## Quick start

Requires Node.js ≥ 20 (developed on Node 22) and Python ≥ 3.10 (optional).

```bash
# 1. Install all workspaces (shared, backend, frontend)
npm install

# 2. Build the shared type package (required before backend/frontend)
npm run build:shared

# 3. Launch backend (port 4000) + frontend (port 5173) together
npm run dev

# 4. Open the dashboard
#    http://localhost:5173
```

Backend REST runs on `http://localhost:4000`, WebSocket push on `ws://localhost:4001`.

> The platform runs with zero external infrastructure — simulations are stored
> in `backend/data/runs/*.json`. See [docs/SETUP.md](docs/SETUP.md) for
> PostgreSQL, environment variables and troubleshooting.

### Run a scenario from the terminal

```bash
# Reset to a scenario and start at 2x speed
curl -X POST localhost:4000/api/sim/command -H 'Content-Type: application/json' \
  -d '{"action":"start","scenarioId":"dense_market"}'
curl -X POST localhost:4000/api/sim/command -H 'Content-Type: application/json' \
  -d '{"action":"set_speed","simSpeed":2}'
```

### Python reference pipeline

```bash
cd python
python main.py --scenario village_road --seconds 30
python main.py --list
```

---

## Repository layout

```
adaptive-av/
├─ package.json            # npm workspaces + root scripts
├─ shared/                 # cross-stack TypeScript contract (types)
│  ├─ src/index.ts
│  └─ dist/                # compiled (run npm run build:shared)
├─ backend/                # Node/Express simulation engine + WS + DB
│  └─ src/
│     ├─ engine/           # scenarios, world, actors, sensing, fusion,
│     │  #                #   tracking, prediction, risk, planner, controller,
│     │  #                #   metrics, simulator
│     ├─ db/               # PostgreSQL + JSON file backend
│     ├─ ws/               # WebSocket realtime hub
│     ├─ app.ts            # REST API + sim loop
│     └─ server.ts
├─ frontend/               # React + Vite + Tailwind dashboard (8 pages)
│  └─ src/
│     ├─ store/            # live global sim state (WS)
│     ├─ api/ lib/         # HTTP + WS clients, helpers
│     ├─ components/       # RoadSim (SVG world view), charts, event log, …
│     └─ pages/            # Dashboard, Simulation, Sensors, Tracking, Risk,
│        #                #   Planning, Architecture, Analytics
├─ python/                 # portable algorithm layer
│  ├─ ada/                 # sense → fuse → track → predict → risk → plan → control
│  └─ main.py              # CLI simulator
├─ database/               # optional Postgres schema + seed
├─ docs/                   # architecture, API, setup docs
└─ .env.example
```

## Scripts (root)

| Script | Description |
| --- | --- |
| `npm run dev` | run backend + frontend together (dev) |
| `npm run dev:backend` / `npm run dev:frontend` | run one side only |
| `npm run build` | build shared, backend, frontend |
| `npm run typecheck` | type-check all workspaces |
| `npm run start` | serve built backend (production) |
| `npm run python:sim` | run the Python reference pipeline |

## Scenario catalogue

| id | Difficulty | Speed limit | Focus |
| --- | --- | --- | --- |
| `village_road` | medium | 9 m/s | narrow lane-less road, vendors, oncoming 2-wheelers |
| `unsignalized_intersection` | hard | 7 m/s | chaotic 4-way junction, cross traffic |
| `highway_merging` | hard | 16 m/s | high-speed merging, cut-ins, braking trucks |
| `dense_market` | extreme | 5.5 m/s | dense pedestrians, pushcarts, weaving rickshaws |
| `cattle_crossing` | medium | 12 m/s | sudden herds crossing, emergency replanning |

## Requirement mapping

| Requirement | Implementation |
| --- | --- |
| Unstructured / no lane markings | All scenarios model a single unmarked carriageway; planner uses free-form lateral offsets |
| Adaptive path planning | Cost-weighted candidate manifold + replanning on CRITICAL risk |
| Collision avoidance | TTC + collision-probability risk engine, emergency brake, lateral evasion |
| Multi-modal sensing | Camera / LiDAR / radar models with noise, latency, FOV, drop-outs → fusion |
| Intent/prediction | CV tracking + intent classification (straight/turn/cross/stop/erratic) |
| Monitoring & analytics | 8-page live dashboard, run history, metrics ledger |
| Algorithm portability | Python layer mirrors the TS math; MATLAB/Simulink parity documented in `docs/` |

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data flow, module design, contracts
- [docs/API.md](docs/API.md) — REST endpoints, WebSocket protocol, message types
- [docs/SETUP.md](docs/SETUP.md) — installation, environment, PostgreSQL, troubleshooting
- [python/README.md](python/README.md) — Python algorithm layer

## License

Released under the MIT License. This is an academic demonstration project for
Smart India Hackathon 2026 (MathWorks problem statement 26-037).