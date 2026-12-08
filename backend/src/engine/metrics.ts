import type { MetricsBundle, MetricSeries, PlannerMode, SafetyState } from '@adaptive-av/shared';

/**
 * Per-run metric accumulator. Every number here is measured from the
 * simulation state (ego, ground-truth actors, tracks, planner timing).
 */
export interface MetricCtx {
  collisions: number;
  minTTC: number; // Infinity until a finite TTC is seen
  minClearance: number; // Infinity until something is tracked
  replanCount: number;
  replanLatencies: number[];
  // running sums for means
  devSum: number;
  devN: number;
  steerRateSum: number;
  steerRateN: number;
  lastSteer: number | null;
  trackErrSum: number;
  trackErrN: number;
  predErrSum: number;
  predErrN: number;
  speedSum: number;
  speedN: number;
  planMsSum: number;
  planMsN: number;
  riskySteps: number;
  totalSteps: number;
  seriesSafe: MetricSeries[];
  seriesTTC: MetricSeries[];
  seriesRisk: MetricSeries[];
  seriesPlanningLatency: MetricSeries[];
  seriesClearance: MetricSeries[];
  seriesTrajectoryCost: MetricSeries[];
  seriesSpeed: MetricSeries[];
  seriesSteering: MetricSeries[];
}

export function createMetricCtx(): MetricCtx {
  return {
    collisions: 0,
    minTTC: Infinity,
    minClearance: Infinity,
    replanCount: 0,
    replanLatencies: [],
    devSum: 0,
    devN: 0,
    steerRateSum: 0,
    steerRateN: 0,
    lastSteer: null,
    trackErrSum: 0,
    trackErrN: 0,
    predErrSum: 0,
    predErrN: 0,
    speedSum: 0,
    speedN: 0,
    planMsSum: 0,
    planMsN: 0,
    riskySteps: 0,
    totalSteps: 0,
    seriesSafe: [],
    seriesTTC: [],
    seriesRisk: [],
    seriesPlanningLatency: [],
    seriesClearance: [],
    seriesTrajectoryCost: [],
    seriesSpeed: [],
    seriesSteering: [],
  };
}

/** Keep chart series bounded (~every 0.25 s at 20 Hz). */
const SERIES_EVERY = 5;

export function recordTick(
  ctx: MetricCtx,
  t: number,
  dt: number,
  info: {
    safety: SafetyState;
    ttc: number; // Infinity if none
    risk: number;
    planningLatency: number;
    minClearance: number; // Infinity if none
    cost: number;
    speed: number;
    steering: number;
    lateralDeviation: number;
  },
) {
  ctx.totalSteps++;
  if (info.safety === 'WARNING' || info.safety === 'CRITICAL') ctx.riskySteps++;
  if (Number.isFinite(info.ttc) && info.ttc < ctx.minTTC) ctx.minTTC = info.ttc;
  if (Number.isFinite(info.minClearance) && info.minClearance < ctx.minClearance) ctx.minClearance = info.minClearance;

  ctx.devSum += Math.abs(info.lateralDeviation);
  ctx.devN++;
  ctx.speedSum += info.speed;
  ctx.speedN++;
  ctx.planMsSum += info.planningLatency;
  ctx.planMsN++;
  if (ctx.lastSteer !== null && dt > 0) {
    ctx.steerRateSum += Math.abs(info.steering - ctx.lastSteer) / dt;
    ctx.steerRateN++;
  }
  ctx.lastSteer = info.steering;

  if (ctx.totalSteps % SERIES_EVERY === 1) {
    ctx.seriesSafe.push({ t, v: safetyIndex(info.safety) });
    ctx.seriesTTC.push({ t, v: Number.isFinite(info.ttc) ? Math.min(info.ttc, 20) : 20 });
    ctx.seriesRisk.push({ t, v: info.risk });
    ctx.seriesPlanningLatency.push({ t, v: info.planningLatency });
    ctx.seriesClearance.push({ t, v: Number.isFinite(info.minClearance) ? Math.min(info.minClearance, 60) : 60 });
    ctx.seriesTrajectoryCost.push({ t, v: info.cost });
    ctx.seriesSpeed.push({ t, v: info.speed });
    ctx.seriesSteering.push({ t, v: info.steering });
  }
}

function safetyIndex(s: SafetyState): number {
  switch (s) {
    case 'CAUTION':
      return 1;
    case 'WARNING':
      return 2;
    case 'CRITICAL':
      return 3;
    default:
      return 0;
  }
}

function mean(sum: number, n: number): number {
  return n > 0 ? sum / n : 0;
}

export function safetyScoreOf(collisions: number, minTTC: number, riskFraction: number): number {
  const ttcPenalty = Number.isFinite(minTTC) && minTTC < 3 ? (3 - minTTC) * 10 : 0;
  return Math.max(0, Math.min(100, Math.round(100 - collisions * 30 - ttcPenalty - riskFraction * 15)));
}

export function buildMetrics(
  ctx: MetricCtx,
  simSeconds: number,
  progress: number,
  completed: boolean,
  seed: number,
  plannerMode: PlannerMode,
): MetricsBundle {
  const riskFraction = ctx.totalSteps > 0 ? ctx.riskySteps / ctx.totalSteps : 0;
  return {
    collisions: ctx.collisions,
    minTTC: Number.isFinite(ctx.minTTC) ? ctx.minTTC : null,
    pathDeviation: mean(ctx.devSum, ctx.devN),
    planningTime: mean(ctx.planMsSum, ctx.planMsN),
    replanCount: ctx.replanCount,
    trackingError: mean(ctx.trackErrSum, ctx.trackErrN),
    completionTime: simSeconds,
    safetyScore: safetyScoreOf(ctx.collisions, ctx.minTTC, riskFraction),
    collisionRate: ctx.collisions > 0 ? 1 : 0,
    scenarioCompletionRate: completed ? 1 : 0,
    replanningLatency: ctx.replanLatencies.length ? ctx.replanLatencies.reduce((a, b) => a + b, 0) / ctx.replanLatencies.length : 0,
    minClearance: Number.isFinite(ctx.minClearance) ? ctx.minClearance : null,
    meanSteerRate: (mean(ctx.steerRateSum, ctx.steerRateN) * 180) / Math.PI,
    predictionError: mean(ctx.predErrSum, ctx.predErrN),
    progress,
    meanSpeed: mean(ctx.speedSum, ctx.speedN),
    seed,
    plannerMode,
    series: {
      speed: ctx.seriesSpeed,
      ttc: ctx.seriesTTC,
      risk: ctx.seriesRisk,
      steering: ctx.seriesSteering,
      planningLatency: ctx.seriesPlanningLatency,
      clearance: ctx.seriesClearance,
      trajectoryCost: ctx.seriesTrajectoryCost,
    },
  };
}
