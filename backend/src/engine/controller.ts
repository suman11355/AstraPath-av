import type { EgoState, TrajectoryPoint, TrackedObject, Vec2, ScenarioParams } from '@adaptive-av/shared';
import { clamp, wrapAngle, dist } from '../utils/math';
import { sampleTrajectory } from './planner';

export interface ControlOutput {
  throttle: number;
  brake: number;
  steering: number;
  speedDesired: number;
  state: string;
  aebActive: boolean;
}

const ACTOR_HALF_L: Record<string, number> = {
  car: 2.2,
  bus: 5.75,
  truck: 4.5,
  auto_rickshaw: 1.4,
  motorcycle: 1.0,
  bicycle: 0.85,
  pedestrian: 0.35,
  cattle: 1.2,
  pushcart: 0.8,
  pothole: 1.1,
  unknown: 0.8,
};

/**
 * Lightweight synchronous Autonomous Emergency Braking (AEB) & TTC check.
 * Runs independently of the heavier path planner every 50 ms (20 Hz) tick.
 */
export function runFastAEB(
  ego: EgoState,
  risks: import('@adaptive-av/shared').RiskAssessment[],
  tracks: TrackedObject[],
  traj: TrajectoryPoint[] = [],
): boolean {
  const egoHalfW = ego.dimensions.width / 2;
  const egoHalfL = ego.dimensions.length / 2;
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const isBypassing =
    traj.length > 1 && traj.some((p) => Math.abs(p.x - ego.position.x) > 0.6);

  for (const r of risks) {
    const tr = trackMap.get(r.trackId);
    const dy = tr ? tr.position.y - ego.position.y : r.distance;
    const isPothole = r.classification === 'pothole';
    if (dy < -0.5) continue;

    // Evaluate lateral offset against the active swept trajectory (not just straight ahead)
    const tEst = ego.speedMs > 0.5 ? Math.min(2.5, Math.max(0, dy / ego.speedMs)) : 0.5;
    const pathPt = traj.length > 0 ? sampleTrajectory(traj, tEst) : ego.position;
    const refX = isBypassing ? pathPt.x : ego.position.x;
    const dx = tr ? Math.abs(tr.position.x - refX) : 0;
    const latCorridor = isPothole ? egoHalfW + 1.1 + 0.35 : egoHalfW + 1.0;

    if (dx > latCorridor) continue;

    const objHalfL = ACTOR_HALF_L[r.classification] ?? 1.2;
    const bumperDist = r.distance - egoHalfL - objHalfL;

    // Imminent swept-path danger zone: TTC < 1.1s or bumper-to-bumper < 2.5m
    if (r.ttc > 0 && r.ttc < 1.1 && bumperDist < 12 && r.relativeSpeed > 0.3) {
      return true;
    }

    const minBumperDist = ego.speedMs < 1.5 ? 0.6 : isPothole ? 1.5 : 2.5;
    if (dy > 0 && bumperDist < minBumperDist && ego.speedMs > 0.3) {
      return true;
    }
  }
  return false;
}

/**
 * Pure-pursuit style lateral controller + longitudinal PID over the
 * selected trajectory. Executes a smooth follow of waypoints and
 * respects speed constraints imposed by risk / nearby obstacles.
 */
const SCENARIO_SPEED_LIMITS: Record<string, number> = {
  dense_market: 5.5,
  village_road: 9,
  unsignalized_intersection: 7,
  highway_merging: 16,
  cattle_crossing: 12,
};

export function vehicleControl(
  ego: EgoState,
  traj: TrajectoryPoint[],
  risks: import('@adaptive-av/shared').RiskAssessment[],
  dt: number,
  params: ScenarioParams,
  simV: number,
  scenarioKind: string,
  tracks: TrackedObject[] = [],
  fastAebActive = false,
): { ego: EgoState; control: ControlOutput } {
  const speedLimit = SCENARIO_SPEED_LIMITS[scenarioKind] ?? 12; // m/s baseline
  const target = pickLookahead(traj, ego, 3.2);
  const look = pickLookahead(traj, ego, 7.0);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  // Detect active lateral bypass if any waypoint in the maneuver horizon shifts >= 0.6m
  const isEvading = traj.length > 1 && traj.some((p) => Math.abs(p.x - ego.position.x) > 0.6);
  const isInPath = (trackId: string): boolean => {
    const tr = trackMap.get(trackId);
    if (!tr) return true;
    const dy = tr.position.y - ego.position.y;
    if (dy < -1.0) return false;
    const pathX = dy < 6 ? target.x : look.x;
    const latDist = isEvading
      ? Math.abs(tr.position.x - pathX)
      : Math.min(Math.abs(tr.position.x - ego.position.x), Math.abs(tr.position.x - pathX));
    return latDist < (isEvading ? 1.6 : 2.3);
  };

  const pathRisks = risks.filter((r) => isInPath(r.trackId));
  const riskFactor = pathRisks.reduce((m, r) => Math.max(m, (r.levelIndex ?? 0) * 0.22), 0);
  const maxSpeed = Math.max(isEvading ? 3.8 : 1.2, speedLimit * (1 - riskFactor * 0.5));

  // Modulate speed smoothly during lateral bypasses (12-18 km/h around potholes, 8-14 km/h near dynamic actors)
  const hasPotholeNearby = risks.some((r) => r.classification === 'pothole' && r.distance < 15);
  const hasCloseDynamic = pathRisks.some((r) => r.classification !== 'pothole' && r.distance < 8);
  const maneuverCap = isEvading
    ? hasCloseDynamic
      ? 3.4 // ~12.2 km/h
      : hasPotholeNearby
        ? 4.4 // ~15.8 km/h
        : speedLimit
    : speedLimit;

  // Longitudinal speed command from in-path risk
  const worstRisk = pathRisks.reduce((m, r) => Math.max(m, r.collisionProbability), 0);
  const riskSpeedCap = worstRisk > 0.6 ? (isEvading ? 4.2 : 2.5) : worstRisk > 0.3 ? 6.5 : speedLimit;
  const trajSpeed = traj.length > 0 ? traj[0].speed : speedLimit;
  const plannerBrakingCap = isEvading ? Math.max(3.0, trajSpeed) : trajSpeed < 3.5 ? trajSpeed : speedLimit;
  let effMax = Math.min(maxSpeed, riskSpeedCap, plannerBrakingCap, maneuverCap);

  // Vehicle-following cap: slow behind a lead obstacle in-path (accounting for actor half-length)
  for (const r of pathRisks) {
    if (scenarioKind === 'village_road' && isEvading && r.classification === 'pothole') {
      continue;
    }
    const objHalfL = ACTOR_HALF_L[r.classification] ?? 1.2;
    const ahead = r.distance < 18 + objHalfL && r.relativeSpeed > -0.3;
    if (ahead) {
      const stopMargin = r.classification === 'pothole'
        ? ego.dimensions.length / 2 + 1.1 + 2.0
        : ego.dimensions.length / 2 + objHalfL + 2.4;
      const distRemaining = Math.max(0, r.distance - stopMargin);
      const follow = distRemaining <= 0.15 ? 0 : Math.min(distRemaining * 0.9, Math.sqrt(2 * 3.5 * distRemaining));
      effMax = Math.min(effMax, isEvading ? Math.max(2.2, follow) : follow);
    }
  }

  const dx = target.x - ego.position.x;
  const dy = target.y - ego.position.y;
  const targetHeading = Math.atan2(dy, dx);
  const steer = clamp(wrapAngle(targetHeading - ego.heading) * 2.4, -0.85, 0.85);

  // Longitudinal
  const speedErr = effMax - ego.speedMs;
  const kp = 1.2;
  const desiredThrottle = clamp(speedErr * kp * dt * 8, 0, 1);
  const brakeGain = speedErr < 0 ? Math.min(1, Math.abs(speedErr) * 1.4) : 0;
  const potholeHazard = !isEvading && ego.speedMs > 0.3 && pathRisks.find((r) => {
    if (r.classification !== 'pothole') return false;
    const isAhead = r.distance > 0.5 && r.relativeSpeed >= 0;
    return isAhead && r.distance < 8.5 && r.collisionProbability >= 0.7;
  });
  const emergency =
    fastAebActive ||
    (!isEvading && pathRisks.some((r) => r.level === 'CRITICAL' && r.ttc < 1.2 && r.ttc > 0 && r.ttc < 1000)) ||
    !!potholeHazard;

  // Forward slow-obstacle brake: hard-stop if a much slower obstacle is
  // straight ahead and we are closing on it.
  const closingObstacle = pathRisks.find((r) => {
    if (scenarioKind === 'village_road' && isEvading && r.classification === 'pothole') return false;
    return r.distance > 1e-6 && r.collisionProbability > 0.25 && r.distance < 9 && r.relativeSpeed > 0.5;
  });

  let throttle = clamped(desiredThrottle, 0, 1);
  let brake = clamp(brakeGain, 0, 1);
  let state = emergency ? 'EMERGENCY_BRAKE' : speedErr > 0 ? 'ACCELERATING' : 'CRUISING';
  if (emergency) {
    throttle = 0;
    brake = 1;
    state = 'EMERGENCY_BRAKE';
  } else if (closingObstacle && closingObstacle.ttc < 3) {
    throttle = 0;
    brake = Math.max(brake, 0.8);
    state = 'STOP_AND_GO';
  }

  // integrate acceleration smoothly (bounded accel/decel & jerk for non-emergency maneuvers)
  const rawAccel = (throttle * 4.5) - (brake * 9);
  let accel = rawAccel;
  if (!emergency) {
    const prevAccel = ego.speedMs <= 0.05 && rawAccel > 0 ? 0 : (ego.acceleration ?? 0);
    const bounded = clamp(rawAccel, -3.2, 2.0);
    const maxDeltaA = 2.5 * Math.max(0.01, dt);
    accel = clamp(bounded, prevAccel - maxDeltaA, prevAccel + maxDeltaA);
  }
  let newSpeed = ego.speedMs + accel * dt * simV;
  newSpeed = Math.max(0, newSpeed);
  const move = newSpeed * dt * simV;

  const newHeading = ego.heading + steer * dt * simV;
  const newPos = {
    x: ego.position.x + Math.cos(newHeading) * move,
    y: ego.position.y + Math.sin(newHeading) * move,
  };

  const egoPosInit = ego.position;

  const next: EgoState = {
    ...ego,
    position: newPos,
    heading: newHeading,
    velocityVec: { x: Math.cos(newHeading) * newSpeed, y: Math.sin(newHeading) * newSpeed },
    speedMs: newSpeed,
    speedKmh: newSpeed * 3.6,
    steering: steer,
    throttle,
    brake,
    distanceCovered: ego.distanceCovered + move,
    odometer: ego.odometer + move,
    velocity: newSpeed,
    acceleration: accel * simV,
    isEgo: true,
  };

  // emit events deterministically for demo
  const _ = egoPosInit;
  return {
    ego: next,
    control: {
      throttle,
      brake: brake + (emergency ? 0.2 : 0),
      steering: steer,
      speedDesired: effMax,
      state,
      aebActive: emergency,
    },
  };
}

function clamped(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function pickLookahead(traj: TrajectoryPoint[], ego: EgoState, meters: number): Vec2 {
  if (traj.length === 0) return ego.position;
  for (const p of traj) {
    if (dist(ego.position, p) > meters) return p;
  }
  const last = traj[traj.length - 1];
  return { x: last.x, y: last.y };
}