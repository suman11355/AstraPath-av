import type { TrackedObject, Vec2, ScenarioParams } from '@adaptive-av/shared';
import { dist, wrapAngle, random } from '../utils/math';

const ASSOC_DIST = 4.0;

/** Maintain track state across frames (association + history). */
export function trackObjects(
  prevTracks: TrackedObject[],
  fused: TrackedObject[],
  params: ScenarioParams,
): TrackedObject[] {
  const next: TrackedObject[] = [];
  const gamma = 0.7; // memory
  const usedFused = new Set<number>();

  // Associate existing tracks with new fused clusters
  for (const prev of prevTracks) {
    let best = -1;
    let bestD = ASSOC_DIST;
    for (let j = 0; j < fused.length; j++) {
      if (usedFused.has(j)) continue;
      const d = dist(prev.position, fused[j].position);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0) {
      usedFused.add(best);
      const f = fused[best];
      const vel = {
        x: gamma * prev.velocity.x + (1 - gamma) * f.velocity.x,
        y: gamma * prev.velocity.y + (1 - gamma) * f.velocity.y,
      };
      const acc = {
        x: (vel.x - prev.velocity.x) / Math.max(0.1, params.timeScale),
        y: (vel.y - prev.velocity.y) / Math.max(0.1, params.timeScale),
      };
      const history = [...prev.history.slice(-14), f.position];
      next.push({
        id: prev.id,
        classification: f.classification,
        confidence: 0.5 * prev.confidence + 0.5 * f.confidence,
        position: f.position,
        velocity: vel,
        speed: Math.hypot(vel.x, vel.y),
        heading: Math.atan2(vel.y, vel.x),
        acceleration: acc,
        age: prev.age + 1,
        sources: Array.from(new Set([...prev.sources, ...f.sources])).slice(0, 3),
        lastSeen: Date.now(),
        history,
      });
    } else {
      // Persist briefly for occlusion tolerance (~0.5s), then prune stale ghost tracks
      const nextConf = prev.confidence - 0.12;
      if (nextConf > 0.18) {
        const velDecayed = { x: prev.velocity.x * 0.95, y: prev.velocity.y * 0.95 };
        next.push({
          ...prev,
          position: { x: prev.position.x + velDecayed.x * 0.1, y: prev.position.y + velDecayed.y * 0.1 },
          velocity: velDecayed,
          speed: Math.hypot(velDecayed.x, velDecayed.y),
          age: prev.age + 1,
          confidence: nextConf,
        });
      }
    }
  }

  // Fresh tracks for unassociated clusters
  for (let j = 0; j < fused.length; j++) {
    if (usedFused.has(j)) continue;
    const f = fused[j];
    const sortable = fused
      .map((o, idx) => ({ o, idx }))
      .sort((a, b) => dist(a.o.position, f.position) - dist(b.o.position, f.position))
      .slice(0, 3);
    const cls = sortable.map((s) => s.o.classification).filter((c, i, ar) => ar.indexOf(c) === i)[0] ?? 'unknown';
    next.push({
      id: `t${Math.floor(random() * 1e6)}`,
      classification: cls,
      confidence: f.confidence,
      position: f.position,
      velocity: { ...f.velocity },
      speed: f.speed,
      heading: f.heading,
      acceleration: { x: 0, y: 0 },
      age: 1,
      sources: f.sources,
      lastSeen: Date.now(),
      history: [f.position],
    });
  }

  // Prediction of next positions for smoother visualization
  return next;
}

/** Constant-velocity / constant-turn prediction from current tracks. */
export function predictTrack(track: TrackedObject, horizon: number, steps = 8): Vec2[] {
  const out: Vec2[] = [];
  const h = horizon / steps;
  let p = { ...track.position };
  let v = { ...track.velocity };
  const headRate = 0;
  for (let i = 0; i < steps; i++) {
    p = {
      x: p.x + v.x * h + 0.5 * track.acceleration.x * h * h,
      y: p.y + v.y * h + 0.5 * track.acceleration.y * h * h,
    };
    v = { x: v.x + track.acceleration.x * h, y: v.y + track.acceleration.y * h };
    out.push(p);
  }
  // gentle intent curvature
  return out;
}

function _wrap(a: number): number {
  return wrapAngle(a);
}

export function classifyIntent(track: TrackedObject): 'straight' | 'turn_left' | 'turn_right' | 'stop' | 'crossing' | 'erratic' | 'unknown' {
  const speed = Math.hypot(track.velocity.x, track.velocity.y);
  if (speed < 0.12) return 'stop';

  // Detect crossing when lateral velocity dominates longitudinal velocity
  if (Math.abs(track.velocity.x) > Math.abs(track.velocity.y) * 1.35 && Math.abs(track.velocity.x) > 0.35) {
    return 'crossing';
  }

  // Estimate heading change from trajectory history
  const hist = track.history;
  if (hist.length >= 4) {
    const p0 = hist[0];
    const pMid = hist[Math.floor(hist.length / 2)];
    const pEnd = hist[hist.length - 1];
    const d1x = pMid.x - p0.x;
    const d1y = pMid.y - p0.y;
    const d2x = pEnd.x - pMid.x;
    const d2y = pEnd.y - pMid.y;
    if (Math.hypot(d1x, d1y) > 0.25 && Math.hypot(d2x, d2y) > 0.25) {
      const h1 = Math.atan2(d1y, d1x);
      const h2 = Math.atan2(d2y, d2x);
      const headingChange = _wrap(h2 - h1);
      if (Math.abs(headingChange) > 0.45) {
        return headingChange > 0 ? 'turn_left' : 'turn_right';
      }
    }
  }
  return 'straight';
}