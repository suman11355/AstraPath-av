# Setup guide

## Prerequisites

- **Node.js ≥ 20** (developed/tested on 22) and npm.
- **Python ≥ 3.10** (only required for the reference algorithm layer).
- **PostgreSQL ≥ 13** (optional — the platform runs on the JSON file store
  without any database).

## 1. Install and build

```bash
cd adaptive-av
npm install                 # workspaces: shared, backend, frontend
npm run build:shared        # compile the shared type contract package
```

> The `@adaptive-av/shared` workspace resolves to its `dist/` folder — always
> run `build:shared` before `npm run typecheck`, `npm run dev`, or `npm run build`.

## 2. Run

```bash
npm run dev                 # backend (4000/4001) + frontend (5173)
```

Then open <http://localhost:5173>.

| Command | What |
| --- | --- |
| `npm run dev` | backend + frontend concurrently |
| `npm run dev:backend` | backend only (Express + WS) |
| `npm run dev:frontend` | Vite only |
| `npm run build` | type-check + build all |
| `npm start` | serve built backend |
| `npm run python:sim` | Python reference pipeline |

### Environment variables (see `.env.example`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | REST API port |
| `WS_PORT` | `4001` | WebSocket push port |
| `HOST` | `0.0.0.0` | bind address |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS allowlist |
| `SIM_TICK_MS` | `16` | engine tick |
| `PG_ENABLED` | `false` | use PostgreSQL instead of JSON files |
| `PG_HOST` / `PG_PORT` / `PG_USER` / `PG_PASSWORD` / `PG_DATABASE` | `localhost/5432/postgres/postgres/adaptive_av` | PG connection |

Frontend env: `VITE_WS_URL` (WS endpoint; default `ws://localhost:4001`).

## 3. Try it

```bash
# REST health
curl localhost:4000/health

# Start the hardest scenario at high speed
curl -X POST localhost:4000/api/sim/command -H 'Content-Type: application/json' \
  -d '{"action":"start","scenarioId":"dense_market"}'
curl -X POST localhost:4000/api/sim/command -H 'Content-Type: application/json' \
  -d '{"action":"set_speed","simSpeed":3}'

# Inspect live state
curl localhost:4000/api/sim/state
curl localhost:4000/api/risk
curl localhost:4000/api/results
```

Or open the dashboard and press **Start (▶)** on the Simulation page.

## 4. PostgreSQL (optional)

```bash
psql -U postgres -c "CREATE DATABASE adaptive_av;"
psql -U postgres -d adaptive_av -f database/schema.sql
psql -U postgres -d adaptive_av -f database/seed.sql
```

Then set `PG_ENABLED=true` (± the `PG_*` overrides) and restart. The backend
probes the DB at startup and gracefully falls back to the JSON store if
unavailable (`/health → db.backend` reports which is active).

## 5. Python reference pipeline

```bash
cd python
python main.py --list
python main.py --scenario village_road --seconds 30
python main.py --scenario dense_market --seconds 40 --report out/market.json
```

Pure standard library — no install needed. If present, `numpy` accelerates the
vector math automatically.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Cannot find module '@adaptive-av/shared'` | run `npm run build:shared` |
| Port 4000/4001/5173 in use | set `PORT`, `WS_PORT`, or Vite `--port`; kill stale `node dist/server.js` |
| Dashboard has no data | confirm backend up (`curl localhost:4000/health`), open DevTools → Application → WS |
| WS error 1006 | mismatched WS host from another machine — set `VITE_WS_URL` if running remotely |
| Python module `ada` not found | run from the `python/` directory |
| Run history empty | results persist on run *completion*; check `backend/data/runs/*.json` |
| Frontend build slow/large | expected (Vite dev); `npm run build` is production-optimized |

## Notes

- Data directory is `backend/data/runs` (relative to the *process cwd* — run
  from the workspace root so `npm run dev` finds it consistently).
- The simulator is deterministic for a given scenario + command sequence.
- Collision/hard-brake tuning constants are documented in-engine and in
  `docs/ARCHITECTURE.md`.