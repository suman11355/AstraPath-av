import type { SensorStatus, TrackedObject, SensorId, Vec2, ScenarioParams } from '@adaptive-av/shared';
import { gaussian, rotate, dist } from '../utils/math';

const MATCHING_DIST = 3.5;

/**
 * Simple probabilistic sensor fusion: nearest-neighbour association across
 * camera / lidar / radar, weighted confidence merge, noise-weighted position.
 */
export function fuseSensors(sensors: Record<SensorId, SensorStatus>, params: ScenarioParams): TrackedObject[] {
  const raw: Array<{ cls: string; pos: Vec2; vel: Vec2; conf: number; sensor: SensorId }> = [];
  const defaultNoise = 0.3 + params.sensorNoise * 0.5;

  (Object.keys(sensors) as SensorId[]).forEach((sid) => {
    const s = sensors[sid];
    if (!s?.detections) return;
    for (const d of s.detections) {
      // convert relative vel to world via ego heading produces a unit-vector approx; keep world vel direct
      const weight = weightFor(sid);
      raw.push({
        cls: d.class,
        pos: d.globalPosition,
        vel: { x: d.relativeVelocity.x, y: d.relativeVelocity.y },
        conf: d.confidence * weight,
        sensor: sid,
      });
    }
  });

  if (raw.length === 0) return [];

  // Simple greedy clustering by proximity
  const tracks: TrackedObject[] = [];
  const used = new Set<number>();
  let clusterId = 0;
  for (let i = 0; i < raw.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const cluster = [raw[i]];
    for (let j = i + 1; j < raw.length; j++) {
      if (used.has(j)) continue;
      if (dist(raw[j].pos, raw[i].pos) < MATCHING_DIST) {
        cluster.push(raw[j]);
        used.add(j);
      }
    }
    const sources = Array.from(new Set(cluster.map((c) => c.sensor)));
    const confidence = clamp01(cluster.reduce((a, c) => a + c.conf, 0) / (1 + cluster.length * defaultNoise));
    const pos = weightedMean(cluster.map((c) => c.pos), cluster.map((c) => c.conf));
    const vel = weightedMean(cluster.map((c) => c.vel), cluster.map((c) => c.conf));
    const speed = Math.hypot(vel.x, vel.y);
    const heading = Math.atan2(vel.y, vel.x);
    tracks.push({
      id: `t${++clusterId}`,
      classification: majorityClass(cluster),
      confidence,
      position: pos,
      velocity: vel,
      speed,
      heading,
      acceleration: { x: 0, y: 0 },
      age: 1,
      sources,
      lastSeen: Date.now(),
      history: [pos],
    });
  }
  return tracks;
}

function majorityClass(cluster: { cls: string }[]): TrackedObject['classification'] {
  const counts = new Map<string, number>();
  for (const c of cluster) counts.set(c.cls, (counts.get(c.cls) ?? 0) + 1);
  let best = 'unknown';
  let bestN = -1;
  for (const [k, v] of counts) {
    if (v > bestN) {
      best = k;
      bestN = v;
    }
  }
  return best as TrackedObject['classification'];
}

function weightFor(s: SensorId): number {
  switch (s) {
    case 'lidar':
      return 0.45;
    case 'camera':
      return 0.3;
    case 'radar':
      return 0.25;
    default:
      return 0.33;
  }
}

function weightedMean(pts: Vec2[], ws: number[]): Vec2 {
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i].x * ws[i];
    sy += pts[i].y * ws[i];
    sw += ws[i];
  }
  if (sw === 0) return { x: 0, y: 0 };
  return { x: sx / sw, y: sy / sw };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function gaussianJitter(v: number, std: number): number {
  return gaussian(v, std);
}

export function rotateVec(v: Vec2, theta: number): Vec2 {
  return rotate(v, theta);
}