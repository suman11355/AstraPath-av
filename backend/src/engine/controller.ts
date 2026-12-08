import type { EgoState, TrajectoryPoint, Vec2, ScenarioParams } from '@adaptive-av/shared';
import { clamp, wrapAngle, dist } from '../utils/math';
import { sampleTrajectory } from './planner';

export interface ControlOutput {
  throttle: number;
  brake: number;
  steering: number;
  speedDesired: number;
  state: string;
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
): { ego: EgoState; control: ControlOutput } {
  const speedLimit = SCENARIO_SPEED_LIMITS[scenarioKind] ?? 12; // m/s baseline
  const riskFactor = risks.reduce((m, r) => Math.max(m, (r.levelIndex ?? 0) * 0.28), 0);
  const maxSpeed = Math.max(0.8, speedLimit * (1 - riskFactor * 0.7));

  // Longitudinal speed command from risk: scale down progressively
  const worstRisk = risks.reduce((m, r) => Math.max(m, r.collisionProbability), 0);
  const riskSpeedCap = worstRisk > 0.45 ? 2.0 : worstRisk > 0.2 ? 6.0 : speedLimit;
  let effMax = Math.min(maxSpeed, riskSpeedCap);

  // Vehicle-following cap: slow to a crawl behind a lead obstacle in-corridor
  for (const r of risks) {
    const ahead = r.distance < 16 && r.relativeSpeed > -0.3;
    if (ahead) {
      const follow = Math.max(0, (r.distance - 3.2) * 0.9);
      effMax = Math.min(effMax, follow);
    }
  }

  const target = pickLookahead(traj, ego, 4.0);
  const look = pickLookahead(traj, ego, 8.0);

  const dx = target.x - ego.position.x;
  const dy = target.y - ego.position.y;
  const targetHeading = Math.atan2(dy, dx);
  const steer = clamp(wrapAngle(targetHeading - ego.heading) * 1.8, -0.6, 0.6);

  // Longitudinal
  const speedErr = effMax - ego.speedMs;
  const kp = 1.2;
  const desiredThrottle = clamp(speedErr * kp * dt * 8, 0, 1);
  const brakeGain = speedErr < 0 ? Math.min(1, Math.abs(speedErr) * 1.4) : 0;
  const potholeHazard = risks.find((r) => {
    if (r.classification !== 'pothole') return false;
    const isAhead = r.distance > 0.8 && r.relativeSpeed > 0;
    return isAhead && r.distance < 22 && r.collisionProbability >= 0.7;
  });
  const emergency = risks.some((r) => r.level === 'CRITICAL' && r.ttc < 2.0 && r.ttc > 0 && r.ttc < 1000) || !!potholeHazard;

  // Forward slow-obstacle brake: hard-stop if a much slower obstacle is
  // straight ahead and we are closing on it.
  const closingObstacle = risks.find((r) => {
    const dx = r.distance > 1e-6;
    return dx && r.collisionProbability > 0.2 && r.distance < 9 && r.relativeSpeed > 0.5;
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

  // integrate acceleration based on throttle/brake and speed
  const accel = (throttle * 4.5) - (brake * 9);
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