-- Seed data: a couple of demo runs + metric series for the dashboard.
-- Run after schema.sql with psql -U postgres -d adaptive_av -f seed.sql

INSERT INTO sim_runs (id, scenario_id, scenario_name, started_at, completed_at, duration_ms, outcome, collision_count, min_ttc, safety_score, completed)
VALUES
  ('seed_r01', 'dense_market', 'Dense Market Street', extract(epoch from now())::bigint * 1000 - 90000, extract(epoch from now())::bigint * 1000 - 0, 90000, 'completed', 0, 3.4, 78.5, true),
  ('seed_r02', 'highway_merging', 'Highway Merging & Cut-ins', extract(epoch from now())::bigint * 1000 - 180000, extract(epoch from now())::bigint * 1000 - 90000, 90000, 'completed', 0, 4.2, 82.0, true),
  ('seed_r03', 'cattle_crossing', 'Sudden Cattle Crossing', extract(epoch from now())::bigint * 1000 - 270000, extract(epoch from now())::bigint * 1000 - 180000, 90000, 'completed', 0, 2.1, 64.0, true)
ON CONFLICT (id) DO NOTHING;

WITH t AS (
  SELECT generate_series(0, 60) AS i
)
INSERT INTO sim_metrics (run_id, metric, value, series)
SELECT 'seed_r01', 'speed', 4.8,
       jsonb_agg(jsonb_build_object('t', i * 1.5, 'v', 1.2 + 0.06 * i + 0.8 * (sin(i / 4.0)::double precision)) ORDER BY i)
FROM t
WHERE NOT EXISTS (SELECT 1 FROM sim_metrics WHERE run_id = 'seed_r01' AND metric = 'speed');

INSERT INTO sim_metrics (run_id, metric, value, series)
SELECT 'seed_r01', 'ttc', 3.4,
       jsonb_agg(jsonb_build_object('t', i * 1.5, 'v', 6.0 - 0.05 * i + 1.5 * (sin(i / 3.0)::double precision)) ORDER BY i)
FROM t
WHERE NOT EXISTS (SELECT 1 FROM sim_metrics WHERE run_id = 'seed_r01' AND metric = 'ttc');