import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config';
import { logger, httpError, AppError } from './utils/logger';
import { Simulator } from './engine/simulator';
import { RealtimeHub } from './ws/hub';
import { createDb, DbBackend } from './db';
import { SCENARIOS, getScenario } from './engine/scenarios';
import { runBenchmark } from './engine/benchmark';
import type { BenchmarkReport, SimulationControlCommand } from '@adaptive-av/shared';

export interface AppContext {
  sim: Simulator;
  hub: RealtimeHub;
  db: DbBackend;
}

export async function createApp(): Promise<{ app: express.Express; ctx: AppContext }> {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  const db = await createDb();
  let sim!: Simulator;
  const hub = new RealtimeHub(
    config.wsPort,
    (cmd) => {
      const res = validateCommand(cmd);
      if (!res.command) return;
      sim.command(res.command);
    },
    () => sim?.getFrame() ?? null,
  );
  sim = new Simulator(
    (frame) => hub.broadcastFrame(frame),
    (metrics, runId) => {
      hub.broadcastMetrics(metrics, runId);
      if (runId) {
        const rows = [
          { run_id: runId, metric: 'safetyScore', value: metrics.safetyScore, series: metrics.series.risk },
          { run_id: runId, metric: 'minTTC', value: metrics.minTTC ?? 0, series: metrics.series.ttc },
          { run_id: runId, metric: 'speed', value: metrics.completionTime, series: metrics.series.speed },
          { run_id: runId, metric: 'steering', value: metrics.meanSteerRate, series: metrics.series.steering },
          { run_id: runId, metric: 'planningLatency', value: metrics.planningTime, series: metrics.series.planningLatency },
          { run_id: runId, metric: 'clearance', value: metrics.minClearance ?? 0, series: metrics.series.clearance },
          { run_id: runId, metric: 'trajectoryCost', value: metrics.replanCount, series: metrics.series.trajectoryCost },
        ];
        void db.saveMetrics(runId, rows);
      }
    },
    (runStatus) => {
      hub.broadcastRunStatus(runStatus);
      void db.saveRun({
        id: runStatus.id,
        scenario_id: runStatus.scenarioId,
        scenario_name: runStatus.scenarioName,
        started_at: runStatus.startedAt,
        completed_at: runStatus.completedAt,
        duration_ms: runStatus.durationMs,
        outcome: runStatus.outcome,
        collision_count: runStatus.collisionCount,
        min_ttc: runStatus.minTTC ?? 0,
        safety_score: runStatus.safetyScore,
        completed: runStatus.completed,
      });
    },
  );

  const ctx: AppContext = { sim, hub, db };

  // ---- simulation loop ----
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    sim.tick(dt);
  }, 16);

  // ---- REST routes ----
  app.get('/health', async (_req, res) => {
    const dbHealth = await db.health();
    res.json({
      status: 'ok',
      time: Date.now(),
      version: config.version,
      simStatus: simSafeState(sim),
      db: dbHealth,
    });
  });

  app.get('/api/scenarios', (_req, res) => {
    res.json({ scenarios: SCENARIOS });
  });

  app.get('/api/scenarios/:id', (req, res) => {
    const s = getScenario(req.params.id);
    if (!s) return res.status(404).json(httpError(404, 'NOT_FOUND', 'Scenario not found'));
    res.json({ scenario: s });
  });

  // Simulation state & control
  app.get('/api/sim/state', (_req, res) => {
    const frame = sim.getFrame();
    res.json({ frame: frame ?? null });
  });

  app.get('/api/sim/health', (_req, res) => {
    res.json(simHealth(sim, hub));
  });

  app.post('/api/sim/command', (req, res) => {
    const cmd = validateCommand(req.body);
    if (cmd.error) return res.status(400).json(cmd.error);
    if (!cmd.command) return res.status(400).json({ code: 'BAD_REQUEST', message: 'command missing' });
    sim.command(cmd.command);
    res.json({ ok: true, command: cmd.command.action, status: simSafeState(sim) });
  });

  app.get('/api/vehicle', (_req, res) => {
    const f = sim.getFrame();
    res.json({ ego: f?.ego ?? null });
  });

  // Sensor data
  app.get('/api/sensors/live', (_req, res) => {
    const f = sim.getFrame();
    res.json({ sensors: f?.sensors ?? null });
  });

  // Detected objects / tracks / risks
  app.get('/api/objects', (_req, res) => {
    const f = sim.getFrame();
    res.json({ tracks: f?.fused ?? [], predictions: f?.predictions ?? [] });
  });
  app.get('/api/tracks', (_req, res) => {
    const f = sim.getFrame();
    res.json({ tracks: f?.fused ?? [] });
  });
  app.get('/api/predictions', (_req, res) => {
    const f = sim.getFrame();
    res.json({ predictions: f?.predictions ?? [] });
  });
  app.get('/api/risk', (_req, res) => {
    const f = sim.getFrame();
    const risk = f?.risks ?? [];
    risk.sort((a, b) => b.collisionProbability - a.collisionProbability);
    res.json({ risks: risk, safetyState: f?.safetyState });
  });
  app.get('/api/trajectory', (_req, res) => {
    const f = sim.getFrame();
    res.json({
      current: f?.currentTrajectory ?? null,
      candidates: f?.candidates ?? [],
      selectedId: f?.selectedTrajectoryId ?? '',
    });
  });

  // Results / analytics
  app.get('/api/results', async (_req, res) => {
    try {
      const runs = await db.listRuns(100);
      res.json({ runs: runs.map(mapRunForApi) });
    } catch (err) {
      logger.error('results listing failed', { err: (err as Error).message });
      res.json({ runs: [] });
    }
  });

  app.get('/api/results/:runId', async (req, res) => {
    try {
      const rows = await db.listMetrics(req.params.runId);
      res.json({ runId: req.params.runId, metrics: rows });
    } catch (err) {
      logger.error('run metrics listing failed', { err: (err as Error).message });
      res.json({ runId: req.params.runId, metrics: [] });
    }
  });
  // Headless seeded benchmark (adaptive vs baseline)
  let lastBenchmark: BenchmarkReport | null = null;
  app.get('/api/benchmark', (_req, res) => {
    res.json({ report: lastBenchmark });
  });
  app.post('/api/benchmark', (req, res) => {
    const body = (req.body ?? {}) as { seeds?: number[]; scenarioIds?: string[]; maxSimSeconds?: number };
    const seeds = Array.isArray(body.seeds)
      ? body.seeds.map((s) => Math.floor(Number(s))).filter((s) => Number.isFinite(s))
      : undefined;
    const scenarioIds = Array.isArray(body.scenarioIds) ? body.scenarioIds.map(String) : undefined;
    const maxSimSeconds = typeof body.maxSimSeconds === 'number' ? body.maxSimSeconds : undefined;
    lastBenchmark = runBenchmark({ seeds, scenarioIds, maxSimSeconds });
    res.json({ report: lastBenchmark });
  });

  app.get('/api/events', (_req, res) => {
    const f = sim.getFrame();
    res.json({ events: f?.events ?? [] });
  });

  // ---- error handling middleware ----
  app.use((err: AppError, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('unhandled error', { err: err.message, stack: err.stack });
    res.status(err.statusCode ?? 500).json({
      error: err.code ?? 'INTERNAL',
      message: err.message,
      details: err.details,
    });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' });
  });

  return { app, ctx };
}

function simSafeState(sim: Simulator) {
  const f = sim.getFrame();
  return {
    status: f?.status ?? 'idle',
    running: f?.running ?? false,
    scenarioId: f?.scenarioId ?? '',
    safety: f?.safetyState ?? 'SAFE',
    drivingState: f?.drivingState ?? 'IDLE',
    ttc: f?.risks?.length ? Math.min(...f.risks.map((r) => r.ttc)) : null,
    speedMs: f?.ego?.speedMs ?? 0,
    simClock: f?.clock ?? 0,
  };
}

function simHealth(sim: Simulator, hub: RealtimeHub) {
  const f = sim.getFrame();
  return {
    status: 'ok',
    memUsageMb: Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10,
    uptimeMs: process.uptime() * 1000,
    tickRate: 16,
    wsClients: hub.clientCount,
    activeRun: f?.running ?? false,
    frameStepMs: f?.step ?? 50,
    simSpeed: f?.simSpeed ?? 1,
  };
}

function validateCommand(body: unknown): { command?: SimulationControlCommand; error?: { code: string; message: string; details?: unknown } } {
  const b = body as Partial<SimulationControlCommand> | undefined;
  const actions = ['start', 'pause', 'resume', 'reset', 'stop', 'set_speed', 'set_scenario', 'set_params', 'step'];
  if (!b || typeof b !== 'object') return { error: { code: 'BAD_REQUEST', message: 'Invalid body' } };
  if (!b.action || !actions.includes(b.action)) return { error: { code: 'BAD_REQUEST', message: `action must be one of ${actions.join(', ')}` } };
  if (b.action === 'set_scenario' && !getScenario(b.scenarioId ?? '')) {
    return { error: { code: 'BAD_REQUEST', message: 'Unknown scenario' } };
  }
  if (b.action === 'set_speed' && (typeof b.simSpeed !== 'number' || b.simSpeed < 0.2 || b.simSpeed > 4)) {
    return { error: { code: 'BAD_REQUEST', message: 'simSpeed must be between 0.2 and 4' } };
  }
  return {
    command: {
      action: b.action,
      scenarioId: b.scenarioId,
      params: b.params,
      simSpeed: b.simSpeed,
      seed: typeof b.seed === 'number' ? Math.floor(b.seed) : undefined,
      plannerMode: b.plannerMode === 'adaptive' || b.plannerMode === 'baseline' ? b.plannerMode : undefined,
    } as SimulationControlCommand,
  };
}

function mapRunForApi(run: { id: string; scenario_id: string; scenario_name: string; started_at: string | number; completed_at: string | number; duration_ms: number; outcome: string; collision_count: number; min_ttc: number; safety_score: number; completed: boolean }) {
  return {
    id: run.id,
    scenarioId: run.scenario_id,
    scenarioName: run.scenario_name,
    startedAt: typeof run.started_at === 'string' ? parseInt(run.started_at, 10) : run.started_at,
    completedAt: typeof run.completed_at === 'string' ? parseInt(run.completed_at, 10) : run.completed_at,
    durationMs: run.duration_ms,
    outcome: run.outcome,
    collisionCount: run.collision_count,
    minTTC: run.min_ttc,
    safetyScore: run.safety_score,
    completed: run.completed,
  };
}