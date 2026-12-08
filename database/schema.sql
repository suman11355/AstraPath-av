-- ============================================================================
-- AstraPath Autonomous Vehicle platform — PostgreSQL schema
-- Applies to database: adaptive_av
-- The Node backend mirrors this DDL at startup (backend/src/db/index.ts).
-- ============================================================================

CREATE TABLE IF NOT EXISTS sim_runs (
  id            TEXT PRIMARY KEY,
  scenario_id   TEXT NOT NULL,
  scenario_name TEXT NOT NULL,
  started_at    BIGINT NOT NULL,
  completed_at  BIGINT NOT NULL,
  duration_ms   BIGINT NOT NULL,
  outcome       TEXT NOT NULL CHECK (outcome IN ('completed','collided','aborted','in_progress')),
  collision_count INT NOT NULL DEFAULT 0,
  min_ttc       DOUBLE PRECISION NOT NULL DEFAULT 0,
  safety_score  DOUBLE PRECISION NOT NULL DEFAULT 0,
  completed     BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sim_runs_started ON sim_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS sim_metrics (
  id         SERIAL PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES sim_runs(id) ON DELETE CASCADE,
  metric     TEXT NOT NULL,
  value      DOUBLE PRECISION NOT NULL,
  series     JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sim_metrics_run ON sim_metrics (run_id);

CREATE TABLE IF NOT EXISTS sim_events (
  id         SERIAL PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES sim_runs(id) ON DELETE CASCADE,
  time       DOUBLE PRECISION NOT NULL,
  kind       TEXT NOT NULL,
  level      TEXT NOT NULL,
  source     TEXT NOT NULL,
  message    TEXT NOT NULL,
  data       JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sim_events_run ON sim_events (run_id);

-- Optional: seed an initial run so that analytics/UI have sample data.
INSERT INTO sim_runs (id, scenario_id, scenario_name, started_at, completed_at, duration_ms, outcome, collision_count, min_ttc, safety_score, completed)
SELECT 'seed_r01', 'dense_market', 'Dense Market Street', extract(epoch from now())::bigint * 1000 - 90000, extract(epoch from now())::bigint * 1000, 90000, 'completed', 0, 3.4, 78.5, true
WHERE NOT EXISTS (SELECT 1 FROM sim_runs WHERE id = 'seed_r01');