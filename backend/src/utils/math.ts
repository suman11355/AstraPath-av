import type { Vec2 } from '@adaptive-av/shared';

/** Constants for handling very large TTC (no collision). */
export const INF_TTC = 1e9;

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function norm(p: Vec2): number {
  return Math.hypot(p.x, p.y);
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function scale(a: Vec2, s: number): Vec2 {
  return { x: a.x * s, y: a.y * s };
}

export function rotate(v: Vec2, theta: number): Vec2 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function deg2rad(d: number): number {
  return (d * Math.PI) / 180;
}

export function rad2deg(r: number): number {
  return (r * 180) / Math.PI;
}

/* ------------------------------------------------------------------ */
/* Seeded PRNG (mulberry32). All simulation randomness goes through    */
/* random() so that a run is fully reproducible from its seed.         */
/* ------------------------------------------------------------------ */

let rngState = 0x9e3779b9;

export function setSeed(seed: number): void {
  rngState = (seed >>> 0) || 0x9e3779b9;
}

export function random(): number {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function gaussian(mean: number, std: number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = random();
  while (v === 0) v = random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return mean + z * std;
}

/** Perpendicular distance from point p to segment a->b. */
export function pointSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return dist(p, a);
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
  t = clamp(t, 0, 1);
  const cx = a.x + t * abx;
  const cy = a.y + t * aby;
  return Math.hypot(p.x - cx, p.y - cy);
}

/** Arc-length parameterisation of a polyline; returns array of cumulative lengths. */
export function pathLengths(points: Vec2[]): { lengths: number[]; total: number } {
  const lengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += dist(points[i - 1], points[i]);
    lengths.push(total);
  }
  return { lengths, total };
}

/** Sample a polyline at fractional distance [0..1]. */
export function samplePath(points: Vec2[], fraction: number): Vec2 {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  const { lengths, total } = pathLengths(points);
  if (total === 0) return points[0];
  const target = fraction * total;
  for (let i = 1; i < points.length; i++) {
    if (lengths[i] >= target) {
      const t = (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
      return {
        x: lerp(points[i - 1].x, points[i].x, t),
        y: lerp(points[i - 1].y, points[i].y, t),
      };
    }
  }
  return points[points.length - 1];
}

/** Smooth a polyline with a simple moving-average window (odd radius >= 1). */
export function smoothPath(points: Vec2[], iterations = 1, radius = 2): Vec2[] {
  let out = points.map((p) => ({ ...p }));
  for (let iter = 0; iter < iterations; iter++) {
    const next: Vec2[] = [out[0]];
    for (let i = 1; i < out.length - 1; i++) {
      let sx = 0;
      let sy = 0;
      let cnt = 0;
      for (let k = -radius; k <= radius; k++) {
        const idx = clamp(i + k, 0, out.length - 1);
        sx += out[idx].x;
        sy += out[idx].y;
        cnt++;
      }
      next.push({ x: sx / cnt, y: sy / cnt });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

/** Curvature at each interior point (1/m). */
export function pathCurvature(points: Vec2[]): number[] {
  const curv: number[] = [];
  for (let i = 0; i < points.length; i++) {
    if (i === 0 || i === points.length - 1) {
      curv.push(0);
      continue;
    }
    const p0 = points[i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const d1 = norm(sub(p1, p0));
    const d2 = norm(sub(p2, p1));
    if (d1 < 1e-6 || d2 < 1e-6) {
      curv.push(0);
      continue;
    }
    const a = scale(normalize(sub(p1, p0)), 1 / d1);
    const b = scale(normalize(sub(p2, p1)), 1 / d2);
    const dotAB = dot(a, b);
    const angle = Math.acos(clamp(dotAB, -1, 1));
    curv.push(angle / Math.max(d1, d2));
  }
  return curv;
}

function normalize(p: Vec2): Vec2 {
  const n = norm(p);
  return n === 0 ? { x: 0, y: 0 } : { x: p.x / n, y: p.y / n };
}

/** Length of a polyline path in metres. */
export function pathLength(points: Vec2[]): number {
  return pathLengths(points).total;
}

/** Smoothness score: lower is better. Based on mean curvature and average angular change. */
export function pathSmoothness(points: Vec2[]): number {
  if (points.length < 3) return 0;
  const curv = pathCurvature(points);
  const meanCurv = curv.reduce((a, b) => a + b, 0) / curv.length;
  return meanCurv;
}

/** Center of a set of points. */
export function centroid(points: Vec2[]): Vec2 {
  if (points.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

export function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

export function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}