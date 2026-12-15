// PostgreSQL connection layer. If the DB is unavailable we gracefully fall
// back to an in-memory + JSON-file store so the platform still runs locally
// without external infrastructure.

import { Pool } from 'pg';
import { config } from '../config';
import { logger } from '../utils/logger';

export interface DbBackend {
  init(): Promise<void>;
  saveRun(run: RunRow): Promise<void>;
  saveMetrics(runId: string, metrics: MetricRow[]): Promise<void>;
  listRuns(limit?: number): Promise<RunRow[]>;
  listMetrics(runId: string): Promise<MetricRow[]>;
  saveEvent(runId: string, ev: EventRow): Promise<void>;
  health(): Promise<{ ok: boolean; backend: 'pg' | 'json'; detail: string }>;
  getBackend(): 'pg' | 'json';
}

export interface RunRow {
  id: string;
  scenario_id: string;
  scenario_name: string;
  started_at: number;
  completed_at: number;
  duration_ms: number;
  outcome: string;
  collision_count: number;
  min_ttc: number;
  safety_score: number;
  completed: boolean;
}

export interface MetricRow {
  run_id: string;
  metric: string;
  value: number;
  series: { t: number; v: number }[];
}

export interface EventRow {
  id: string;
  run_id: string;
  time: number;
  kind: string;
  level: string;
  source: string;
  message: string;
  data: Record<string, unknown>;
}

let pgPool: Pool | null = null;

export async function createDb(): Promise<DbBackend> {
  if (!config.pg.enabled) {
    return jsonBackend();
  }
  pgPool = new Pool({
    host: config.pg.host,
    port: config.pg.port,
    user: config.pg.user,
    password: config.pg.password,
    database: config.pg.database,
    max: 5,
    connectionTimeoutMillis: 3000,
  });
  try {
    await pgPool.query('SELECT 1');
    await setupPg();
    logger.info('PostgreSQL connected', { database: config.pg.database });
    return pgBackend(pgPool);
  } catch (err) {
    logger.warn('PostgreSQL unavailable; falling back to JSON file store', { err: (err as Error).message });
    pgPool = null;
    return jsonBackend();
  }
}

async function setupPg() {
  const sql = `
    CREATE TABLE IF NOT EXISTS sim_runs (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL,
      scenario_name TEXT NOT NULL,
      started_at BIGINT NOT NULL,
      completed_at BIGINT NOT NULL,
      duration_ms BIGINT NOT NULL,
      outcome TEXT NOT NULL,
      collision_count INT NOT NULL DEFAULT 0,
      min_ttc DOUBLE PRECISION NOT NULL DEFAULT 0,
      safety_score DOUBLE PRECISION NOT NULL DEFAULT 0,
      completed BOOLEAN NOT NULL DEFAULT false
    );
    CREATE TABLE IF NOT EXISTS sim_metrics (
      id SERIAL PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES sim_runs(id) ON DELETE CASCADE,
      metric TEXT NOT NULL,
      value DOUBLE PRECISION NOT NULL,
      series JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sim_events (
      id SERIAL PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES sim_runs(id) ON DELETE CASCADE,
      time DOUBLE PRECISION NOT NULL,
      kind TEXT NOT NULL,
      level TEXT NOT NULL,
      source TEXT NOT NULL,
      message TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT now()
    );
  `;
  await pgPool!.query(sql);
}

function pgBackend(pool: Pool): DbBackend {
  return {
    async init() {
      /* noop */
    },
    async saveRun(run) {
      await pool.query(
        `INSERT INTO sim_runs (id, scenario_id, scenario_name, started_at, completed_at, duration_ms, outcome, collision_count, min_ttc, safety_score, completed)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET outcome=EXCLUDED.outcome, collision_count=EXCLUDED.collision_count, min_ttc=EXCLUDED.min_ttc, safety_score=EXCLUDED.safety_score, completed=EXCLUDED.completed`,
        [run.id, run.scenario_id, run.scenario_name, run.started_at, run.completed_at, run.duration_ms, run.outcome, run.collision_count, run.min_ttc, run.safety_score, run.completed],
      );
    },
    async saveMetrics(runId, metrics) {
      for (const m of metrics) {
        await pool.query(
          `INSERT INTO sim_metrics (run_id, metric, value, series) VALUES ($1,$2,$3,$4)`,
          [runId, m.metric, m.value, JSON.stringify(m.series)],
        );
      }
    },
    async listRuns(limit = 50) {
      const res = await pool.query(`SELECT * FROM sim_runs ORDER BY started_at DESC LIMIT $1`, [limit]);
      return res.rows;
    },
    async listMetrics(runId) {
      const res = await pool.query(`SELECT metric, value, series FROM sim_metrics WHERE run_id=$1`, [runId]);
      return res.rows;
    },
    async saveEvent(runId, ev) {
      await pool.query(
        `INSERT INTO sim_events (run_id, time, kind, level, source, message, data) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [runId, ev.time, ev.kind, ev.level, ev.source, ev.message, JSON.stringify(ev.data)],
      );
    },
    async health() {
      return { ok: true, backend: 'pg', detail: 'PostgreSQL connected' };
    },
    getBackend(): 'pg' | 'json' {
      return 'pg';
    },
  };
}

// ---- JSON file fallback ----
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';

const DATA_DIR = join(__dirname, '..', '..', 'data', 'runs');

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

function pathFor(runId: string) {
  return join(DATA_DIR, `${runId}.json`);
}

interface JsonRun {
  run: RunRow;
  metrics: MetricRow[];
  events: EventRow[];
}

function jsonBackend(): DbBackend {
  ensureDir();
  return {
    async init() {},
    async saveRun(run) {
      ensureDir();
      const existing = existsSync(pathFor(run.id)) ? JSON.parse(readFileSync(pathFor(run.id), 'utf-8')) : { run, metrics: [], events: [] };
      existing.run = run;
      writeFileSync(pathFor(run.id), JSON.stringify(existing));
    },
    async saveMetrics(runId, metrics) {
      ensureDir();
      const p = pathFor(runId);
      const existing = existsSync(p) ? (JSON.parse(readFileSync(p, 'utf-8')) as JsonRun) : { run: { id: runId } as RunRow, metrics: [], events: [] };
      existing.metrics = metrics;
      writeFileSync(p, JSON.stringify(existing));
    },
    async listRuns(limit = 200) {
      ensureDir();
      const files = existsSync(DATA_DIR) ? readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')) : [];
      const runs = files.map((f) => {
        try {
          const j = JSON.parse(readFileSync(join(DATA_DIR, f), 'utf-8'));
          return j.run as RunRow;
        } catch {
          return null;
        }
      }).filter((r): r is RunRow => Boolean(r && r.id && r.outcome && r.scenario_id)).sort((a, b) => toNum(b.started_at) - toNum(a.started_at));
      return runs.slice(0, limit);
    },
    async listMetrics(runId) {
      const p = pathFor(runId);
      if (!existsSync(p)) return [];
      const j = JSON.parse(readFileSync(p, 'utf-8')) as JsonRun;
      return j.metrics;
    },
    async saveEvent(runId, ev) {
      ensureDir();
      const p = pathFor(runId);
      const j = existsSync(p) ? (JSON.parse(readFileSync(p, 'utf-8')) as JsonRun) : { run: { id: runId } as RunRow, metrics: [], events: [] };
      j.events.push(ev);
      writeFileSync(p, JSON.stringify(j));
    },
    async health() {
      return { ok: true, backend: 'json', detail: 'JSON file store (PostgreSQL not configured)' };
    },
    getBackend(): 'pg' | 'json' {
      return 'json';
    },
  };
}

import { readdirSync } from 'fs';

function toNum(v: string | number): number {
  return typeof v === 'string' ? parseInt(v, 10) || 0 : v;
}