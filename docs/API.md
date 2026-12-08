# API Reference

Base URL: `http://localhost:4000` (env: `PORT`).
WebSocket: `ws://localhost:4001` (env: `WS_PORT`).

All REST responses are JSON. Errors use the pattern
`{ "error": "CODE", "message": "...", "details": ... }` with HTTP 4xx/5xx.

---

## 1. System

### `GET /health`
```json
{
  "status": "ok",
  "time": 1740000000000,
  "version": "1.0.0",
  "simStatus": { "status": "idle", "running": false, "scenarioId": "", "safety": "SAFE", "drivingState": "IDLE", "ttc": null, "speedMs": 0, "simClock": 0 },
  "db": { "ok": true, "backend": "json" }
}
```

### `GET /api/sim/health`
```json
{ "status": "ok", "memUsageMb": 42.3, "uptimeMs": 12345, "tickRate": 16, "wsClients": 1, "activeRun": true, "frameStepMs": 50, "simSpeed": 2 }
```

---

## 2. Scenarios

### `GET /api/scenarios`
```json
{
  "scenarios": [
    {
      "id": "dense_market",
      "name": "Dense Market Street",
      "difficulty": "extreme",
      "speedLimitMs": 5.5,
      "length": 130,
      "width": 8,
      "description": "Dense mixed traffic ...",
      "egoStart": { "x": 0, "y": 0, "yaw": 0 }
    }
  ]
}
```

### `GET /api/scenarios/:id`
Single scenario, `404 NOT_FOUND` if unknown.

---

## 3. Simulation control

### `POST /api/sim/command`
Body: `SimulationControlCommand`.

| action | payload | notes |
| --- | --- | --- |
| `start` | _(optional)_ `scenarioId` | start/restart a run |
| `pause` | — | freeze sim clock |
| `resume` | — | continue |
| `stop` | — | stop and finalize run |
| `reset` | — | clear state |
| `step` | — | advance one frame |
| `set_speed` | `simSpeed` (0.2–4) | sim speed multiplier |
| `set_scenario` | `scenarioId` | switch scenario |
| `set_params` | `params` (object) | module toggles |

Example:
```bash
curl -X POST localhost:4000/api/sim/command \
  -H 'Content-Type: application/json' \
  -d '{"action":"set_speed","simSpeed":2}'
```
Response: `{ "ok": true, "command": "set_speed", "status": { ...simSafeState } }`.

### `GET /api/sim/state`
```json
{
  "frame": {
    "clock": 12.83,
    "status": "running",
    "running": true,
    "scenarioId": "dense_market",
    "simSpeed": 1,
    "step": 50,
    "safetyState": "CAUTION",
    "drivingState": "EVASIVE",
    "ego": { "x": 0, "y": 21.4, "yaw": 0.02, "speedMs": 4.1, "steering": 0.7 },
    "sensors": { ...cameras/lidar/radar views },
    "fused": [ ...tracks ],
    "predictions": [ ...predicted trajectories ],
    "risks": [ ...risk entries ],
    "candidates": [ ...9 candidate trajectories ],
    "selectedTrajectoryId": 4,
    "currentTrajectory": { "id": 4, "points": [ {x,y} ], ... },
    "replans": 3,
    "moduleStates": { ...per-module latency/busy },
    "events": [ ...ShutdownEvent[] ]
  }
}
```

Frame field glossary:

| field | meaning |
| --- | --- |
| `clock` | sim time in **seconds** (not milliseconds) |
| `safetyState` | `SAFE` / `CAUTION` / `WARNING` / `CRITICAL` |
| `drivingState` | `IDLE` / `CRUISING` / `APPROACHING` / `EVASIVE` / `EMERGENCY_STOP` / `COMPLETE` |
| `risks[].ttc` | predicted time-to-collision in seconds (∞ when no threat) |
| `risks[].collisionProbability` | 0–1 |
| `risks[].riskLevel` | LOW/MEDIUM/HIGH/CRITICAL |
| `currentTrajectory.points` | polyline of `(lon, lat)` lookahead waypoints |

### `GET /api/vehicle`
```json
{ "ego": { "x": 0, "y": 21.4, "yaw": 0.02, "speedMs": 4.1, "steering": 0.7 } }
```

---

## 4. Perception & planning

| Endpoint | Returns |
| --- | --- |
| `GET /api/sensors/live` | raw per-sensor detections (`sensors`) |
| `GET /api/objects` | `{ tracks: fused, predictions }` |
| `GET /api/tracks` | fused multi-sensor tracks |
| `GET /api/predictions` | intent-classified predicted paths |
| `GET /api/risk` | risks sorted by `collisionProbability` desc + `safetyState` |
| `GET /api/trajectory` | `{ current, candidates, selectedId }` |

---

## 5. Results & events

### `GET /api/results`
```json
{ "runs": [ { "id": "...", "scenarioId": "cattle_crossing", "scenarioName": "...", "startedAt": 1740000000000, "completedAt": 1740000000000, "durationMs": 90000, "outcome": "completed", "collisionCount": 0, "minTTC": 2.1, "safetyScore": 64, "completed": true } ] }
```

### `GET /api/events`
Live-buffer of `ShutdownEvent[]` from the current frame:
`{ id, time, kind, level, source, message, data }` with `level` ∈ `info|warn|error`.

---

## 6. WebSocket protocol (`ws://localhost:4001`)

### Server → client messages (`WSMessage`)

| type | data | description |
| --- | --- | --- |
| `connected` | `{ serverTime, version }` | sent on connect (+ after `subscribe`) |
| `frame` | `SimulationFrame` | full frame, ~30 Hz |
| `metrics` | `MetricsBundle` (+ `runId`) | scored metrics + series |
| `run_status` | `SimRunSummary` | run lifecycle updates (persisted to DB) |
| `history` | `SimRunSummary[]` | full run history after each run |
| `log` | `ShutdownEvent` | hot event log entries |

### Client → server messages

```json
{ "type": "subscribe", "channels": ["frame","metrics","log"] }
{ "type": "command", "command": { "action": "set_speed", "simSpeed": 2 } }
```

Commands sent over WS go through the same validation as REST.

### Metrics bundle (`MetricsBundle`)

```json
{
  "runId": "...",
  "clock": 90.0,
  "safetyScore": 78.5,
  "collisions": 0,
  "minTTC": 3.4,
  "replans": 12,
  "series": { "speed": [ {t,v} ], "steering": [ {t,v} ], "ttc": [ {t,v} ] }
}
```

---

## Errors

```json
{ "error": "BAD_REQUEST", "message": "action must be one of start, pause, resume, reset, stop, set_speed, set_scenario, set_params, step" }
```
`400` validation · `404` not found · `500` internal.