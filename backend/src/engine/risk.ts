import type { RiskAssessment, TrackedObject, SafetyState, EgoState, ObjectClass } from '@adaptive-av/shared';
import { INF_TTC, dist, dot, norm, sub } from '../utils/math';

const CLASS_SPEED_WEIGHT: Record<ObjectClass, number> = {
  car: 1.0,
  bus: 1.1,
  truck: 1.1,
  auto_rickshaw: 0.9,
  motorcycle: 1.3,
  bicycle: 1.0,
  pedestrian: 1.5,
  cattle: 1.4,
  pushcart: 1.2,
  pothole: 1.8,
  unknown: 1.0,
};

/**
 * Compute TTC between ego and a tracked object using closing speed along
 * the relative position vector. Collision probability derived from TTC,
 * relative speed and sensor/tracking confidence.
 */
export function assessRisks(ego: EgoState, tracks: TrackedObject[]): RiskAssessment[] {
  const risks: RiskAssessment[] = [];
  // limit to the 14 nearest relevant tracks within sensor range
  const inRange = tracks
    .filter((tr) => dist(ego.position, tr.position) < 85)
    .sort((a, b) => dist(ego.position, a.position) - dist(ego.position, b.position))
    .slice(0, 14);
  for (const tr of inRange) {
    const egoPos = ego.position;
    const rel = sub(tr.position, egoPos);
    const distance = dist(egoPos, tr.position);
    const relVel = sub(tr.velocity, ego.velocityVec);
    // closing speed along line-of-sight (positive = approaching)
    const relSpeed = -dot(relVel, rel) / (norm(rel) || 1);
    const ttc = relSpeed > 0.05 ? distance / relSpeed : INF_TTC;

    // risk factors
    const speedFactor = Math.max(0, tr.speed) * CLASS_SPEED_WEIGHT[tr.classification];
    const distanceFactor = Math.max(0, 1 - distance / 30);
    const confFactor = 1 - tr.confidence; // tracking uncertainty raises risk
    const raw = Math.min(1, ttc === INF_TTC ? 0 : Math.max(0, 1 - ttc / 5));
    let prob = clamp01(Math.pow(
      raw * 0.6 +
      distanceFactor * 0.25 +
      Math.min(0.2, confFactor * 0.2),
      speedFactor > 8 ? 0.8 : 1.2,
    ));

    const isPotholeAhead = tr.position.y > egoPos.y - 1;
    if (tr.classification === 'pothole' && isPotholeAhead && Math.abs(tr.position.x - egoPos.x) < 2.4 && distance < 25 && (relSpeed > 0.2 || distance < 12)) {
      prob = Math.max(prob, distance < 16 ? 0.9 : 0.7);
    }

    const { level, levelIndex } = toSafetyLevel(ttc, prob, distance);
    const reasons: string[] = [];
    if (ttc === INF_TTC) {
      reasons.push('No closing velocity along line of sight');
    } else if (ttc <= 1.2) {
      reasons.push(`TTC critical at ${ttc.toFixed(2)}s`);
    } else if (ttc <= 2.5) {
      reasons.push(`TTC warning at ${ttc.toFixed(2)}s`);
    } else if (ttc <= 5) {
      reasons.push(`TTC caution at ${ttc.toFixed(2)}s`);
    } else {
      reasons.push(`Approaching clearance ${ttc.toFixed(2)}s`);
    }
    if (distance < 5) reasons.push(`Close range ${distance.toFixed(1)}m`);
    if (relSpeed < -0.5) reasons.push(`Ego closing speed ${Math.abs(relSpeed).toFixed(1)} m/s`);
    if (tr.confidence < 0.6) reasons.push(`Low tracking confidence (${(tr.confidence * 100).toFixed(0)}%)`);
    if (tr.classification === 'pothole' && isPotholeAhead) {
      reasons.push('POTHOLE DETECTED , SLOW YOUR VEHICLE');
      reasons.push('Severe road surface hazard in travel path');
    } else if (tr.classification === 'pedestrian' || tr.classification === 'cattle' || tr.classification === 'bicycle' || tr.classification === 'motorcycle') {
      reasons.push(`Vulnerable/erratic class: ${tr.classification}`);
    }

    risks.push({
      trackId: tr.id,
      classification: tr.classification,
      ttc,
      distance,
      relativeSpeed: relSpeed,
      collisionProbability: prob,
      levelIndex,
      level,
      reason: reasons,
      dangerZone: prob > 0.5 ? 'critical' : prob > 0.2 ? 'warning' : 'safe',
    });
  }
  return risks.sort((a, b) => b.collisionProbability - a.collisionProbability);
}

export function toSafetyLevel(ttc: number, prob: number, distance: number): { level: SafetyState; levelIndex: number } {
  const critical = ttc !== INF_TTC && ttc < 1.4 && distance < 14;
  const warning = ttc !== INF_TTC && ttc < 3.0 && distance < 22;
  const caution = ttc !== INF_TTC && (ttc < 6.0 || distance < 8);
  const highProb = prob > 0.45;
  if (critical || (highProb && distance < 10)) {
    return { level: 'CRITICAL', levelIndex: 3 };
  }
  if (warning || (highProb && distance < 20)) {
    return { level: 'WARNING', levelIndex: 2 };
  }
  if (caution || prob > 0.15) {
    return { level: 'CAUTION', levelIndex: 1 };
  }
  return { level: 'SAFE', levelIndex: 0 };
}

export function overallSafety(risks: RiskAssessment[]): { state: SafetyState; maxProb: number } {
  if (risks.length === 0) return { state: 'SAFE', maxProb: 0 };
  const criticalCount = risks.filter((r) => r.level === 'CRITICAL').length;
  const warningCount = risks.filter((r) => r.level === 'WARNING').length;
  const cautionCount = risks.filter((r) => r.level === 'CAUTION').length;
  const maxProb = Math.max(...risks.map((r) => r.collisionProbability));
  if (criticalCount > 0 || maxProb > 0.6) return { state: 'CRITICAL', maxProb };
  if (warningCount > 0 || maxProb > 0.35) return { state: 'WARNING', maxProb };
  if (cautionCount > 0 || maxProb > 0.12) return { state: 'CAUTION', maxProb };
  return { state: 'SAFE', maxProb };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}