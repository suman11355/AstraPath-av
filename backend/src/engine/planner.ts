import type {
  CandidateTrajectory,
  EgoState,
  PlannedTrajectory,
  PlannerMode,
  RiskAssessment,
  ScenarioParams,
  TrajectoryPoint,
  TrackedObject,
  Vec2,
} from '@adaptive-av/shared';
import { clamp, dist, lerp, smoothPath } from '../utils/math';
import type { World } from './world';

export interface PlanOptions {
  horizon: number; // seconds
  step: number; // seconds between points
  dt: number;
  laneCenter: number; // current lat offset relative to corridor center
  scenarioKind: string;
  time: number;
}

export interface PlanResult {
  candidates: CandidateTrajectory[];
  selected: CandidateTrajectory;
  current: PlannedTrajectory;
  decision: {
    selectedId: string;
    drivingState: string;
    command: string;
    rationale: string;
  };
}

/** Lateral offsets (metres from current center) for candidate trajectories. */
const TYPES: Array<{
  label: string;
  type: CandidateTrajectory['type'];
  latOffset: number[]; // lateral offsets sampled along y
  speedMul: number;
  maxSpeed: number; // m/s override
  riskTolerance: number;
}> = [
  {
    label: 'Keep lane',
    type: 'keep_lane',
    latOffset: [0, 0, 0, 0, 0, 0, 0, 0],
    speedMul: 1.0,
    maxSpeed: 20,
    riskTolerance: 0.3,
  },
  {
    label: 'Shift left',
    type: 'left_lane_change',
    latOffset: [0, -1.5, -3, -4.5, -5.5, -5, -4, -3],
    speedMul: 0.9,
    maxSpeed: 16,
    riskTolerance: 0.4,
  },
  {
    label: 'Shift right',
    type: 'right_lane_change',
    latOffset: [0, 1.5, 3, 4.5, 5.5, 5, 4, 3],
    speedMul: 0.9,
    maxSpeed: 16,
    riskTolerance: 0.4,
  },
  {
    label: 'Slow & stop',
    type: 'slow_stop',
    latOffset: [0, 0, 0, 0, 0, 0, 0, 0],
    speedMul: 0.3,
    maxSpeed: 6,
    riskTolerance: 0.6,
  },
  {
    label: 'Emergency stop',
    type: 'emergency',
    latOffset: [0, 0, 0, 0, 0, 0, 0, 0],
    speedMul: 0,
    maxSpeed: 0,
    riskTolerance: 1.0,
  },
  {
    label: 'Overtake left',
    type: 'overtake',
    latOffset: [0, -2.5, -6, -7.5, -7, -5, -3, -2],
    speedMul: 1.1,
    maxSpeed: 22,
    riskTolerance: 0.4,
  },
  {
    label: 'Overtake right',
    type: 'overtake',
    latOffset: [0, 2.5, 6, 7.5, 7, 5, 3, 2],
    speedMul: 1.1,
    maxSpeed: 22,
    riskTolerance: 0.4,
  },
  {
    label: 'Merge right',
    type: 'merge',
    latOffset: [0, 3, 6, 8, 9, 9, 8, 7],
    speedMul: 1.1,
    maxSpeed: 22,
    riskTolerance: 0.5,
  },
  {
    label: 'Merge left',
    type: 'merge',
    latOffset: [0, -3, -6, -8, -9, -9, -8, -7],
    speedMul: 1.1,
    maxSpeed: 22,
    riskTolerance: 0.5,
  },
];

export function planAdaptive(
  ego: EgoState,
  tracks: TrackedObject[],
  world: World,
  risks: RiskAssessment[],
  params: ScenarioParams,
  opts: PlanOptions,
  time: number,
  mode: PlannerMode = 'adaptive',
): PlanResult {
  const t0 = performance.now();
  const startPolicy = makePolicy(ego, opts, time);
  const templates =
    mode === 'baseline'
      ? TYPES.filter((t) => t.type === 'keep_lane' || t.type === 'slow_stop' || t.type === 'emergency')
      : TYPES;
  const rawCandidates = templates.map((t) => sampleCandidateFromPolicy(startPolicy, t, opts));

  const scored = rawCandidates.map((c) => scoreCandidate(c, tracks, risks, ego, world, opts));
  const feasible = scored.filter((c) => c.feasible);
  const navigating = feasible.filter((c) => c.type !== 'emergency' && c.safetyCost < 25);
  const pool = navigating.length > 0 ? navigating : feasible.length > 0 ? feasible : scored.filter((c) => c.type === 'emergency');
  const selected = pool.length > 0
    ? pool.reduce((a, b) => (b.cost < a.cost ? b : a))
    : null;

  if (!selected) {
    throw new Error('Planner: no feasible trajectory could be generated');
  }

  const current: PlannedTrajectory = {
    points: selected.points,
    type: selected.type,
    cost: selected.cost,
    generatedAt: Date.now(),
    planningLatencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
    fromReplan: false,
  };
  const drivingState = deriveDrivingState(selected, ego, opts);
  const command = selected.type === 'emergency' ? 'EMERGENCY_BRAKE' : selected.type;
  const decision = {
    selectedId: selected.id,
    drivingState,
    command,
    rationale: selected.reason ?? 'Selected lowest-cost feasible trajectory',
  };
  return { candidates: scored, selected, current, decision };
}

function makePolicy(ego: EgoState, opts: PlanOptions, time: number): Vec2[] {
  // nominal path from current position projected forward along world y
  const n = 12;
  const pts: Vec2[] = [];
  const baseSpeed = Math.max(6, ego.speedMs);
  const move = baseSpeed * opts.step;
  for (let i = 0; i < n; i++) {
    const tt = i * opts.step;
    const xx = ego.position.x + (time % 1) * 0.2;
    pts.push({ x: ego.position.x + Math.sin(tt * 0.4) * 0.5, y: ego.position.y + move * i * 0.7 });
  }
  return pts;
}

function sampleCandidateFromPolicy(
  policy: Vec2[],
  t: typeof TYPES[number],
  opts: PlanOptions,
): { id: string; label: string; type: CandidateTrajectory['type']; latOffset: number[]; speedMul: number; maxSpeed: number; riskTolerance: number } {
  return {
    id: `cand_${t.label.replace(/\s+/g, '_').toLowerCase()}`,
    label: t.label,
    type: t.type,
    latOffset: t.latOffset,
    speedMul: t.speedMul,
    maxSpeed: t.maxSpeed,
    riskTolerance: t.riskTolerance,
  };
}

function scoreCandidate(
  c: { id: string; label: string; type: CandidateTrajectory['type']; latOffset: number[]; speedMul: number; maxSpeed: number; riskTolerance: number },
  tracks: TrackedObject[],
  risks: RiskAssessment[],
  ego: EgoState,
  world: World,
  opts: PlanOptions,
): CandidateTrajectory {
  // Build trajectory points in world coordinates: offset along local +y with lateral offsets
  const n = c.latOffset.length;
  const points: TrajectoryPoint[] = [];
  const minBase = c.speedMul === 0 ? 0 : c.type === 'slow_stop' ? 1.5 : 4.0;
  const baseSpeed = Math.min(c.maxSpeed, Math.max(minBase, ego.speedMs * c.speedMul));
  const horizon = opts.horizon;
  const laneCenter = ego.position.x;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * horizon;
    const yy = ego.position.y + baseSpeed * t;
    const xx = laneCenter + c.latOffset[i] * Math.min(1, i / 2);
    points.push({ x: xx, y: yy, t, speed: baseSpeed, curvature: 0 });
  }
  // smooth
  const smooth = smoothPath(points.map((p) => ({ x: p.x, y: p.y })), 2, 2);
  for (let i = 0; i < points.length; i++) {
    points[i].x = smooth[i].x;
    points[i].y = smooth[i].y;
  }

  /// compute costs ///
  let safetyCost = 0;
  let clearanceCost = 0;
  let smoothnessCost = 0;
  let minClearance = Infinity;
  const objRadius = 1.8;
  for (const tr of tracks) {
    const risk = risks.find((r) => r.trackId === tr.id);
    const prob = risk?.collisionProbability ?? 0;
    let minD = Infinity;
    for (const p of points) {
      const predX = tr.speed > 0.2 ? tr.position.x + tr.velocity.x * p.t : tr.position.x;
      const predY = tr.speed > 0.2 ? tr.position.y + tr.velocity.y * p.t : tr.position.y;
      const d = dist({ x: predX, y: predY }, p);
      if (d < minD) minD = d;
    }
    minClearance = Math.min(minClearance, minD);
    const effRadius = tr.classification === 'pothole' ? 2.2 : objRadius;
    if (minD < effRadius) {
      const potholeExtra = tr.classification === 'pothole' ? 50 : 0;
      safetyCost += 12 * (prob + 0.5) + potholeExtra;
      clearanceCost += (effRadius - minD) * (tr.classification === 'pothole' ? 20 : 6);
    } else {
      clearanceCost += Math.max(0, (effRadius * 2 - minD) * 0.2);
    }

    if (tr.classification === 'pothole') {
      const isStraight = Math.abs(c.latOffset[c.latOffset.length - 1]) < 1.0;
      const potholeAhead = tr.position.y > ego.position.y && tr.position.y < ego.position.y + 30;
      const sameLane = Math.abs(tr.position.x - ego.position.x) < 2.0;
      if (isStraight && potholeAhead && sameLane) {
        // Straight path directly traverses the pothole hazard; force heavy penalty
        safetyCost += 80;
        clearanceCost += 40;
      }
    }
  }

  // smoothness via mean lateral change + curvature
  let accLateralChange = 0;
  for (let i = 2; i < points.length; i++) {
    const lat1 = points[i - 1].x - points[i - 2].x;
    const lat2 = points[i].x - points[i - 1].x;
    accLateralChange += Math.abs(lat2 - lat1);
  }
  smoothnessCost = accLateralChange / Math.max(1, points.length - 2) * 2;

  // deviation from lane center
  let devCost = 0;
  for (const p of points) {
    devCost += Math.abs(p.x - ego.position.x) * 0.15;
  }

  // efficiency: penalize slow trajectories, reward progress along +y
  const progress = points[points.length - 1].y - ego.position.y;
  const effCost = -Math.min(0, progress) * 0.04 + (c.speedMul < 0.5 ? 2.5 : 0.8) * (c.speedMul < 0.5 ? 1 : 0);

  // feasibility: must stay within corridor & not run off bounds
  let feasible = true;
  for (const p of points) {
    if (Math.abs(p.x) > world.corridorHalfWidth + 4) {
      feasible = false;
      break;
    }
  }

  const clearance = feasible ? minClearance : 0;
  const smoothness = 1 / (1 + smoothnessCost);
  const totalSafe = safetyCost * 3;
  const total = totalSafe + clearanceCost * 1.2 + smoothnessCost * 0.8 + devCost * 0.6 + effCost * 1.5;
  const riskLevel = totalSafe > 6 ? 'CRITICAL' : totalSafe > 2 ? 'WARNING' : totalSafe > 0.5 ? 'CAUTION' : 'SAFE';

  return {
    id: c.id,
    label: c.label,
    type: c.type,
    points,
    cost: total,
    safetyCost: totalSafe,
    clearanceCost,
    smoothnessCost,
    deviationCost: devCost,
    efficiencyCost: effCost,
    minClearance: clearance,
    smoothness,
    feasible,
    riskLevel,
    reason: feasible
      ? tracks.some((t) => t.classification === 'pothole' && dist(t.position, ego.position) < 25) && c.type !== 'keep_lane'
        ? `Alternative path chosen around pothole · clearance ${clearance.toFixed(1)}m · ${c.label}`
        : `Cost ${total.toFixed(2)} · clearance ${clearance.toFixed(1)}m · ${c.label}`
      : 'Infeasible: outside drivable corridor',
  };
}

function deriveDrivingState(selected: CandidateTrajectory, ego: EgoState, opts: PlanOptions): string {
  if (selected.type === 'emergency') return 'EMERGENCY_BRAKE';
  if (selected.type === 'slow_stop') return 'STOP_AND_GO';
  if (selected.type === 'keep_lane') return ego.speedMs < 0.8 ? 'ACCELERATING' : 'CRUISING';
  return 'YIELDING';
}

/** Return an interpolated position on a trajectory at time t. */
export function sampleTrajectory(traj: TrajectoryPoint[], t: number): Vec2 {
  if (traj.length === 0) return { x: 0, y: 0 };
  if (t <= 0) return { x: traj[0].x, y: traj[0].y };
  const last = traj[traj.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  let lo = 0;
  let hi = traj.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (traj[mid].t < t) lo = mid;
    else hi = mid;
  }
  const t0 = traj[lo].t;
  const t1 = traj[hi].t;
  const f = t1 - t0 > 1e-6 ? (t - t0) / (t1 - t0) : 0;
  return { x: lerp(traj[lo].x, traj[hi].x, f), y: lerp(traj[lo].y, traj[hi].y, f) };
}