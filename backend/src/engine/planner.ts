import type {
  CandidateTrajectory,
  EgoState,
  ObjectClass,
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

const CLASS_HALF_DIMS: Record<ObjectClass, { hw: number; hl: number }> = {
  car: { hw: 0.9, hl: 2.2 },
  bus: { hw: 1.25, hl: 5.75 },
  truck: { hw: 1.15, hl: 4.5 },
  auto_rickshaw: { hw: 0.7, hl: 1.4 },
  motorcycle: { hw: 0.4, hl: 1.0 },
  bicycle: { hw: 0.3, hl: 0.85 },
  pedestrian: { hw: 0.35, hl: 0.35 },
  cattle: { hw: 0.6, hl: 1.25 },
  pushcart: { hw: 0.55, hl: 0.85 },
  pothole: { hw: 1.1, hl: 1.1 },
  unknown: { hw: 0.5, hl: 0.5 },
};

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
    latOffset: [0, -1.6, -2.8, -3.2, -3.0, -2.4, -1.6, -0.8],
    speedMul: 0.88,
    maxSpeed: 16,
    riskTolerance: 0.4,
  },
  {
    label: 'Shift right',
    type: 'right_lane_change',
    latOffset: [0, 1.6, 2.8, 3.2, 3.0, 2.4, 1.6, 0.8],
    speedMul: 0.88,
    maxSpeed: 16,
    riskTolerance: 0.4,
  },
  {
    label: 'Slow & stop',
    type: 'slow_stop',
    latOffset: [0, 0, 0, 0, 0, 0, 0, 0],
    speedMul: 0.3,
    maxSpeed: 5,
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
    latOffset: [0, -1.2, -2.8, -4.0, -4.4, -3.6, -2.4, -1.2],
    speedMul: 1.05,
    maxSpeed: 20,
    riskTolerance: 0.4,
  },
  {
    label: 'Overtake right',
    type: 'overtake',
    latOffset: [0, 1.2, 2.8, 4.0, 4.4, 3.6, 2.4, 1.2],
    speedMul: 1.05,
    maxSpeed: 20,
    riskTolerance: 0.4,
  },
  {
    label: 'Merge right',
    type: 'merge',
    latOffset: [0, 1.5, 3.2, 4.8, 5.4, 5.2, 4.5, 3.5],
    speedMul: 1.05,
    maxSpeed: 20,
    riskTolerance: 0.5,
  },
  {
    label: 'Merge left',
    type: 'merge',
    latOffset: [0, -1.5, -3.2, -4.8, -5.4, -5.2, -4.5, -3.5],
    speedMul: 1.05,
    maxSpeed: 20,
    riskTolerance: 0.5,
  },
];

interface CandidateSpec {
  id: string;
  label: string;
  type: CandidateTrajectory['type'];
  xTarget: number;
  speedMul: number;
  maxSpeed: number;
}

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
  const egoHalfW = ego.dimensions.width / 2;
  const roadHalfWidth = world.corridorHalfWidth;
  const minX = -roadHalfWidth + egoHalfW + 0.25;
  const maxX = roadHalfWidth - egoHalfW - 0.25;

  const specs: CandidateSpec[] = [];
  if (mode === 'baseline') {
    specs.push(
      { id: 'cand_keep_lane', label: 'Keep lane', type: 'keep_lane', xTarget: 0, speedMul: 1.0, maxSpeed: 20 },
      { id: 'cand_slow_stop', label: 'Slow & stop', type: 'slow_stop', xTarget: ego.position.x, speedMul: 0.3, maxSpeed: 5 },
      { id: 'cand_emergency_stop', label: 'Emergency stop', type: 'emergency', xTarget: ego.position.x, speedMul: 0, maxSpeed: 0 },
    );
  } else {
    specs.push({ id: 'cand_keep_lane', label: 'Keep lane', type: 'keep_lane', xTarget: 0, speedMul: 1.0, maxSpeed: 20 });
    // Dense lateral sampling across full drivable width in 0.25m increments
    for (let x = Math.round(minX * 4) / 4; x <= maxX + 1e-6; x += 0.25) {
      const xt = Math.round(x * 100) / 100;
      if (Math.abs(xt) < 0.12) continue;
      const isLeft = xt < ego.position.x - 0.25;
      const isRight = xt > ego.position.x + 0.25;
      const type: CandidateTrajectory['type'] =
        Math.abs(xt) > 2.8 ? 'overtake' : isLeft ? 'left_lane_change' : isRight ? 'right_lane_change' : 'keep_lane';
      const label = isLeft ? 'Shift left' : isRight ? 'Shift right' : 'Keep lane';
      specs.push({
        id: `cand_lat_${xt.toFixed(2)}`,
        label,
        type,
        xTarget: xt,
        speedMul: Math.abs(xt) > 2.5 ? 0.85 : 0.92,
        maxSpeed: 16,
      });
    }
    specs.push(
      { id: 'cand_slow_stop', label: 'Slow & stop', type: 'slow_stop', xTarget: ego.position.x, speedMul: 0.3, maxSpeed: 5 },
      { id: 'cand_emergency_stop', label: 'Emergency stop', type: 'emergency', xTarget: ego.position.x, speedMul: 0, maxSpeed: 0 },
    );
  }

  // Pre-filter relevant tracks and index risks once per planning cycle for <35ms latency
  const relevantTracks = tracks.filter(
    (tr) =>
      tr.position.y >= ego.position.y - 10 &&
      tr.position.y <= ego.position.y + 65 &&
      Math.abs(tr.position.x - ego.position.x) < 18,
  );
  const riskMap = new Map<string, RiskAssessment>(risks.map((r) => [r.trackId, r]));
  const roadEdgeLimit = Math.max(roadHalfWidth - 0.25, Math.abs(ego.position.x) + 0.2);

  const scored = specs.map((c) =>
    scoreCandidate(c, relevantTracks, riskMap, ego, minX, maxX, roadEdgeLimit, opts),
  );
  const feasible = scored.filter((c) => c.feasible);
  const navigating = feasible.filter((c) => c.type !== 'emergency' && c.type !== 'slow_stop');
  const fallbackPool = feasible.filter((c) => c.type === 'slow_stop' || c.type === 'emergency');
  const pool =
    navigating.length > 0
      ? navigating
      : fallbackPool.length > 0
        ? fallbackPool
        : feasible.length > 0
          ? feasible
          : scored.filter((c) => c.type === 'emergency');
  const selected = pool.length > 0 ? pool.reduce((a, b) => (b.cost < a.cost ? b : a)) : null;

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

  // Expose a compact representative subset + selected for UI candidate overlay
  const uiCandidates = scored.filter(
    (c) =>
      c.id === selected.id ||
      c.id === 'cand_keep_lane' ||
      c.id === 'cand_slow_stop' ||
      c.id === 'cand_emergency_stop' ||
      (c.feasible && Math.abs(Math.round(Number(c.id.replace('cand_lat_', '')) / 1.5) * 1.5 - Number(c.id.replace('cand_lat_', ''))) < 0.15),
  );

  return { candidates: uiCandidates.slice(0, 12), selected, current, decision };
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
  c: CandidateSpec,
  tracks: TrackedObject[],
  riskMap: Map<string, RiskAssessment>,
  ego: EgoState,
  minX: number,
  maxX: number,
  roadEdgeLimit: number,
  opts: PlanOptions,
): CandidateTrajectory {
  // Build smooth cubic-spline trajectory points across horizon
  const n = 8;
  const points: TrajectoryPoint[] = [];
  const lowSpeedPullout = ego.speedMs < 2.0;
  const minBase = c.speedMul === 0 ? 0 : c.type === 'slow_stop' ? 1.0 : lowSpeedPullout ? 1.2 : 4.2;
  const baseSpeed = Math.min(c.maxSpeed, Math.max(minBase, ego.speedMs * c.speedMul));
  const horizon = opts.horizon;
  const startX = ego.position.x;
  const shiftDuration = lowSpeedPullout ? 0.9 : 2.0;

  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * horizon;
    const yy = ego.position.y + baseSpeed * t;
    let xx = startX;
    if (c.type === 'slow_stop' || c.type === 'emergency') {
      xx = startX;
    } else if (c.type === 'keep_lane') {
      const u = clamp(t / 3.5, 0, 1);
      const s = 3 * u * u - 2 * u * u * u;
      xx = lerp(startX, 0, s);
    } else {
      // Smooth transition to xTarget over shiftDuration, hold until 4.5s, gradual return toward center
      if (t <= shiftDuration) {
        const u = t / shiftDuration;
        const s = lowSpeedPullout ? Math.sin(u * Math.PI * 0.5) : 3 * u * u - 2 * u * u * u;
        xx = lerp(startX, c.xTarget, s);
      } else if (t <= 4.5) {
        xx = c.xTarget;
      } else {
        const u = clamp((t - 4.5) / 2.5, 0, 1);
        const s = 3 * u * u - 2 * u * u * u;
        xx = lerp(c.xTarget, 0, s * 0.65);
      }
      xx = clamp(xx, minX, maxX);
    }
    points.push({ x: xx, y: yy, t, speed: baseSpeed, curvature: 0 });
  }

  // Fallback stop logic: truncate slow_stop / emergency path before any in-path hazard (stopPoint = hazardDistance - 2.0m)
  const egoHalfW = ego.dimensions.width / 2;
  const egoHalfL = ego.dimensions.length / 2;
  if (c.type === 'slow_stop' || c.type === 'emergency') {
    let stopY = Infinity;
    for (const tr of tracks) {
      const dy = tr.position.y - ego.position.y;
      if (dy <= 0 || dy > 28) continue;
      const dims = CLASS_HALF_DIMS[tr.classification] ?? CLASS_HALF_DIMS.unknown;
      const latClear = tr.classification === 'pothole'
        ? dims.hw + egoHalfW + 0.5
        : dims.hw + egoHalfW + 0.8;
      if (Math.abs(tr.position.x - ego.position.x) < latClear) {
        const candidateStopY = tr.position.y - dims.hl - egoHalfL - 2.0;
        if (candidateStopY < stopY) stopY = candidateStopY;
      }
    }
    if (Number.isFinite(stopY)) {
      const clampedStopY = Math.max(ego.position.y, stopY);
      const distToStop = Math.max(0, clampedStopY - ego.position.y);
      const safeStopSpeed = distToStop <= 0.3 ? 0 : Math.min(baseSpeed, Math.sqrt(2 * 3.5 * distToStop));
      for (let i = 0; i < points.length; i++) {
        if (points[i].y > clampedStopY) points[i].y = clampedStopY;
        const frac = i / Math.max(1, points.length - 1);
        points[i].speed = i === 0 ? safeStopSpeed : safeStopSpeed * Math.max(0, 1 - frac * 1.2);
      }
    }
  }

  // Pre-sample candidate points across 0.0s..2.5s in 0.25s steps (11 steps)
  const subSteps = 10;
  const sampledPts: Array<{ t: number; x: number; y: number }> = [];
  for (let s = 0; s <= subSteps; s++) {
    const t = s * 0.25;
    const pos = sampleTrajectory(points, t);
    sampledPts.push({ t, x: pos.x, y: pos.y });
  }

  /// compute costs ///
  let safetyCost = 0;
  let clearanceCost = 0;
  let smoothnessCost = 0;
  let minClearance = Infinity;
  let hasNearCollision = false;
  let hitsPothole = false;

  for (const tr of tracks) {
    const risk = riskMap.get(tr.id);
    const prob = risk?.collisionProbability ?? 0;
    const dims = CLASS_HALF_DIMS[tr.classification] ?? CLASS_HALF_DIMS.unknown;
    const isPothole = tr.classification === 'pothole';
    const potholeClearance = dims.hw + egoHalfW + 0.5;
    const safeHalfW = isPothole ? potholeClearance : dims.hw + egoHalfW + (lowSpeedPullout ? 0.35 : 0.6);
    const safeHalfL = isPothole ? dims.hl + egoHalfL + 0.5 : dims.hl + egoHalfL + 0.4;

    let minD = Infinity;
    let intersects = false;

    for (let s = 1; s <= subSteps; s++) {
      const sp = sampledPts[s];
      const t = sp.t;
      const predX = tr.speed > 0.2 ? tr.position.x + tr.velocity.x * t : tr.position.x;
      const predY = tr.speed > 0.2 ? tr.position.y + tr.velocity.y * t : tr.position.y;
      const dx = Math.abs(sp.x - predX);
      const dy = Math.abs(sp.y - predY);
      const d = Math.hypot(dx, dy);
      if (d < minD) minD = d;
      if (isPothole) {
        if (d < potholeClearance) {
          intersects = true;
          break;
        }
      } else {
        const effHalfL = lowSpeedPullout && s <= 2 ? dims.hl + egoHalfL - 0.1 : safeHalfL;
        if (dx < safeHalfW && dy < effHalfL) {
          intersects = true;
          break;
        }
      }
    }

    minClearance = Math.min(minClearance, minD);
    if (intersects && c.type !== 'emergency' && c.type !== 'slow_stop') {
      if (isPothole) hitsPothole = true;
      hasNearCollision = true;
      safetyCost = 1e6;
      clearanceCost += 500;
      break;
    }

    const desiredBuffer = isPothole ? potholeClearance + 1.5 : safeHalfW + 1.5;
    if (minD < desiredBuffer) {
      clearanceCost += (desiredBuffer - minD) * (isPothole ? 12 : 8) + prob * 4;
    } else {
      clearanceCost += Math.max(0, 6.0 - minD) * 0.5;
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

  // deviation from lane center (prefer staying near road center when safe)
  let devCost = 0;
  for (const p of points) {
    devCost += Math.abs(p.x) * 0.12 + Math.abs(p.x - ego.position.x) * 0.1;
  }

  // efficiency: penalize slow trajectories, reward progress along +y
  const progress = points[points.length - 1].y - ego.position.y;
  const effCost = -Math.min(0, progress) * 0.04 + (c.speedMul < 0.5 ? 2.5 : 0);

  // feasibility: must stay within drivable corridor & avoid imminent collisions
  let feasible = !hasNearCollision;
  if (feasible) {
    for (const p of points) {
      if (Math.abs(p.x) > roadEdgeLimit) {
        feasible = false;
        break;
      }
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
      : hitsPothole
        ? 'Infeasible: intersects inflated pothole zone'
        : hasNearCollision
          ? 'Infeasible: imminent obstacle collision'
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