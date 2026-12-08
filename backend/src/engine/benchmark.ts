import type {
  BenchmarkAggregate,
  BenchmarkReport,
  BenchmarkRunResult,
  PlannerMode,
} from '@adaptive-av/shared';
import { Simulator } from './simulator';
import { SCENARIOS, getScenario } from './scenarios';

export interface BenchmarkOptions {
  seeds?: number[];
  scenarioIds?: string[];
  maxSimSeconds?: number;
}

const DEFAULT_SEEDS = [101, 202, 303, 404, 505];
const MODES: PlannerMode[] = ['adaptive', 'baseline'];

/**
 * Run headless, deterministic trials comparing the adaptive candidate-manifold
 * planner against the lane-keeping baseline across scenarios and fixed seeds.
 */
export function runBenchmark(opts: BenchmarkOptions = {}): BenchmarkReport {
  const t0 = performance.now();
  const seeds = (opts.seeds && opts.seeds.length > 0 ? opts.seeds : DEFAULT_SEEDS).slice(0, 20);
  const scenarioIds =
    opts.scenarioIds && opts.scenarioIds.length > 0
      ? opts.scenarioIds.filter((id) => !!getScenario(id))
      : SCENARIOS.map((s) => s.id);
  const maxSimSeconds = Math.max(10, Math.min(120, opts.maxSimSeconds ?? 45));
  const dt = 0.05;
  const maxSteps = Math.ceil(maxSimSeconds / dt);

  const results: BenchmarkRunResult[] = [];

  for (const scenarioId of scenarioIds) {
    for (const mode of MODES) {
      for (const seed of seeds) {
        const sim = new Simulator();
        sim.command({ action: 'start', scenarioId, seed, plannerMode: mode });
        for (let i = 0; i < maxSteps && sim.running; i++) {
          sim.stepOnce(dt);
        }
        const m = sim.getMetrics();
        const { outcome: rawOutcome, collidedWith } = sim.getOutcome();
        const outcome: BenchmarkRunResult['outcome'] =
          rawOutcome === 'completed' ? 'completed' : rawOutcome === 'collided' ? 'collided' : 'timeout';

        results.push({
          scenarioId,
          seed,
          mode,
          outcome,
          collidedWith,
          simSeconds: round2(m.completionTime),
          minTTC: m.minTTC !== null ? round2(m.minTTC) : null,
          minClearance: m.minClearance !== null ? round2(m.minClearance) : null,
          replans: m.replanCount,
          meanSpeed: round2(m.meanSpeed),
          progress: round2(m.progress),
          pathDeviation: round2(m.pathDeviation),
          meanSteerRate: round2(m.meanSteerRate),
          trackingError: round2(m.trackingError),
          predictionError: round2(m.predictionError),
          planningMs: round3(m.planningTime),
          safetyScore: m.safetyScore,
        });
      }
    }
  }

  const aggregates: BenchmarkAggregate[] = [];
  for (const scenarioId of scenarioIds) {
    const scenarioName = getScenario(scenarioId)?.name ?? scenarioId;
    for (const mode of MODES) {
      const group = results.filter((r) => r.scenarioId === scenarioId && r.mode === mode);
      const n = group.length || 1;
      const ttcs = group.map((r) => r.minTTC).filter((v): v is number => v !== null);
      const clrs = group.map((r) => r.minClearance).filter((v): v is number => v !== null);
      aggregates.push({
        scenarioId,
        scenarioName,
        mode,
        runs: group.length,
        completionRate: round2(group.filter((r) => r.outcome === 'completed').length / n),
        collisionRate: round2(group.filter((r) => r.outcome === 'collided').length / n),
        timeoutRate: round2(group.filter((r) => r.outcome === 'timeout').length / n),
        meanMinTTC: ttcs.length ? round2(avg(ttcs)) : null,
        meanMinClearance: clrs.length ? round2(avg(clrs)) : null,
        meanSimSeconds: round2(avg(group.map((r) => r.simSeconds))),
        meanProgress: round2(avg(group.map((r) => r.progress))),
        meanReplans: round2(avg(group.map((r) => r.replans))),
        meanPlanningMs: round3(avg(group.map((r) => r.planningMs))),
        meanSafetyScore: round2(avg(group.map((r) => r.safetyScore))),
      });
    }
  }

  return {
    generatedAt: Date.now(),
    seeds,
    maxSimSeconds,
    wallTimeMs: Math.round(performance.now() - t0),
    results,
    aggregates,
  };
}

function avg(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
