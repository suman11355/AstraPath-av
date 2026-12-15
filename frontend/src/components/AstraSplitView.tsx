import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigation, Compass, ShieldCheck, AlertOctagon } from 'lucide-react';
import type { ActorState, RiskAssessment, SimulationFrame } from '@adaptive-av/shared';
import { SAFETY_COLORS, SAFETY_LEVELS, formatTtc, useIsDarkTheme } from '../lib/ui';
import { EgoCar3D } from './TeslaCarSvg';

interface AstraSplitViewProps {
  frame: SimulationFrame;
  showCandidates?: boolean;
  showSensorRing?: boolean;
  isReplaying?: boolean;
}

interface ProjectedPt {
  sx: number;
  sy: number;
  scale: number;
  forward: number;
  lateral: number;
}

const SCENARIO_SPEED_KMH: Record<string, number> = {
  village_road: 30,
  unsignalized_intersection: 25,
  highway_merging: 60,
  dense_market: 20,
  cattle_crossing: 45,
};

/** Transform world (wx, wy) into ego-local (forward ahead, lateral right-positive). */
function toEgoLocal(wx: number, wy: number, ego: { position: { x: number; y: number }; heading: number }) {
  const dx = wx - ego.position.x;
  const dy = wy - ego.position.y;
  const c = Math.cos(ego.heading);
  const s = Math.sin(ego.heading);
  return {
    forward: dx * c + dy * s,
    lateral: dx * s - dy * c,
  };
}

/** Clip a polygon in ego-local (forward, lateral) space against [minF, maxF]. */
function clipPolygonForward(
  pts: Array<{ forward: number; lateral: number }>,
  minF: number,
  maxF: number,
) {
  const clipEdge = (
    input: Array<{ forward: number; lateral: number }>,
    inside: (p: { forward: number; lateral: number }) => boolean,
    intersect: (
      a: { forward: number; lateral: number },
      b: { forward: number; lateral: number },
    ) => { forward: number; lateral: number },
  ) => {
    if (input.length === 0) return [];
    const out: Array<{ forward: number; lateral: number }> = [];
    for (let i = 0; i < input.length; i++) {
      const curr = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const currIn = inside(curr);
      const prevIn = inside(prev);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
    }
    return out;
  };

  const interpF = (
    a: { forward: number; lateral: number },
    b: { forward: number; lateral: number },
    targetF: number,
  ) => {
    const t = (targetF - a.forward) / (b.forward - a.forward || 1e-6);
    return { forward: targetF, lateral: a.lateral + (b.lateral - a.lateral) * t };
  };

  let res = clipEdge(pts, (p) => p.forward >= minF, (a, b) => interpF(a, b, minF));
  res = clipEdge(res, (p) => p.forward <= maxF, (a, b) => interpF(a, b, maxF));
  return res;
}

/** Smooth quadratic SVG polyline path from projected points. */
function smoothPolylineD(pts: Array<{ sx: number; sy: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0].sx.toFixed(1)},${pts[0].sy.toFixed(1)}`;
  if (pts.length === 2) {
    return `M${pts[0].sx.toFixed(1)},${pts[0].sy.toFixed(1)} L${pts[1].sx.toFixed(1)},${pts[1].sy.toFixed(1)}`;
  }
  const segs = [`M${pts[0].sx.toFixed(1)},${pts[0].sy.toFixed(1)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].sx + pts[i + 1].sx) * 0.5;
    const my = (pts[i].sy + pts[i + 1].sy) * 0.5;
    segs.push(`Q${pts[i].sx.toFixed(1)},${pts[i].sy.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`);
  }
  const last = pts[pts.length - 1];
  segs.push(`L${last.sx.toFixed(1)},${last.sy.toFixed(1)}`);
  return segs.join(' ');
}

/** Build a smooth path-normal ribbon and center curve from projected points. */
function buildSmoothRibbon(projected: ProjectedPt[], baseHalfW: number) {
  if (projected.length < 2) return { ribbon: '', center: '' };
  const leftPts: Array<{ sx: number; sy: number }> = [];
  const rightPts: Array<{ sx: number; sy: number }> = [];
  for (let i = 0; i < projected.length; i++) {
    const prev = projected[Math.max(0, i - 1)];
    const next = projected[Math.min(projected.length - 1, i + 1)];
    const tx = next.sx - prev.sx;
    const ty = next.sy - prev.sy;
    const len = Math.hypot(tx, ty) || 1;
    // Screen-space perpendicular normal
    let nx = -ty / len;
    let ny = tx / len;
    if (nx < 0) {
      nx = -nx;
      ny = -ny;
    }
    const hw = baseHalfW * projected[i].scale;
    leftPts.push({ sx: projected[i].sx - nx * hw, sy: projected[i].sy - ny * hw * 0.35 });
    rightPts.push({ sx: projected[i].sx + nx * hw, sy: projected[i].sy + ny * hw * 0.35 });
  }
  const rightRev = [...rightPts].reverse();
  const leftD = smoothPolylineD(leftPts);
  const rightD = smoothPolylineD(rightRev).replace(/^M/, 'L');
  return {
    ribbon: `${leftD} ${rightD} Z`,
    center: smoothPolylineD(projected),
  };
}

/** Perspective or orthographic 2D projection onto an SVG viewport (metres -> pixels). */
function project3D(
  forward: number,
  lateral: number,
  W: number,
  horizonY: number,
  groundY: number,
  lateralGain: number,
  depthMax = 55,
  tiltFactor = 4.2,
  ortho2d = false,
): ProjectedPt | null {
  if (ortho2d) {
    if (forward < -10 || forward > depthMax + 15) return null;
    const pxPerM = 5.4;
    const sy = groundY - 68 - forward * pxPerM;
    const sx = W * 0.5 + lateral * pxPerM;
    return { sx, sy, scale: 0.55, forward, lateral };
  }
  if (forward < -6) return null;
  const z = Math.max(0, (forward + 5) / depthMax);
  const scale = 1 / (1 + z * tiltFactor);
  const sy = horizonY + (groundY - horizonY) * scale;
  const sx = W * 0.5 + lateral * lateralGain * scale;
  return { sx, sy, scale, forward, lateral };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  return a + diff * t;
}

export function AstraSplitView({
  frame,
  showCandidates = true,
  showSensorRing = true,
  isReplaying = false,
}: AstraSplitViewProps) {
  const [navTilt, setNavTilt] = useState<'3d' | '2d'>('3d');
  const isDarkTheme = useIsDarkTheme();
  const isNight = frame.weather === 'night' || (frame.weather !== 'fog' && frame.weather !== 'rain' && isDarkTheme);
  const rawEgo = frame.ego;
  const rawActors = frame.actors ?? [];

  // 60fps temporal smoothing for BOTH ego and actors between ~15-20Hz backend frames
  const targetRef = useRef({ ego: rawEgo, actors: rawActors, live: frame.running && !isReplaying });
  targetRef.current = { ego: rawEgo, actors: rawActors, live: frame.running && !isReplaying };
  const [smoothState, setSmoothState] = useState({ ego: rawEgo, actors: rawActors });
  const smoothRef = useRef({ ego: rawEgo, actors: rawActors });

  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const tgt = targetRef.current;
      const cur = smoothRef.current;
      const jumpDist = Math.hypot(tgt.ego.position.x - cur.ego.position.x, tgt.ego.position.y - cur.ego.position.y);
      if (!tgt.live || jumpDist > 12) {
        if (
          cur.ego !== tgt.ego ||
          cur.actors !== tgt.actors
        ) {
          smoothRef.current = { ego: tgt.ego, actors: tgt.actors };
          setSmoothState({ ego: tgt.ego, actors: tgt.actors });
        }
      } else {
        // Velocity-predicted dead-reckoning + soft error correction eliminates 15Hz sawtooth ripple
        const alpha = 1 - Math.exp(-dt * 9);
        const headingAlpha = 1 - Math.exp(-dt * 12);
        const egoVx = tgt.ego.speedMs * Math.cos(cur.ego.heading);
        const egoVy = tgt.ego.speedMs * Math.sin(cur.ego.heading);
        const predEx = cur.ego.position.x + egoVx * dt;
        const predEy = cur.ego.position.y + egoVy * dt;
        const nx = predEx + (tgt.ego.position.x - predEx) * alpha;
        const ny = predEy + (tgt.ego.position.y - predEy) * alpha;
        const nh = lerpAngle(cur.ego.heading, tgt.ego.heading, headingAlpha);
        const ns = cur.ego.steering + (tgt.ego.steering - cur.ego.steering) * headingAlpha;
        const predDist = cur.ego.distanceCovered + tgt.ego.speedMs * dt;
        const nd = predDist + (tgt.ego.distanceCovered - predDist) * alpha;

        const prevActorMap = new Map(cur.actors.map((a) => [a.id, a]));
        let changed =
          Math.abs(nx - cur.ego.position.x) > 0.0005 ||
          Math.abs(ny - cur.ego.position.y) > 0.0005 ||
          Math.abs(nh - cur.ego.heading) > 0.0002 ||
          cur.actors.length !== tgt.actors.length;

        const nextActors = tgt.actors.map((ta) => {
          const ca = prevActorMap.get(ta.id);
          if (!ca || Math.hypot(ta.position.x - ca.position.x, ta.position.y - ca.position.y) > 10) {
            changed = true;
            return ta;
          }
          const spd = ta.velocity ?? 0;
          const predAx = ca.position.x + spd * Math.cos(ca.heading) * dt;
          const predAy = ca.position.y + spd * Math.sin(ca.heading) * dt;
          const ax = predAx + (ta.position.x - predAx) * alpha;
          const ay = predAy + (ta.position.y - predAy) * alpha;
          const ah = lerpAngle(ca.heading, ta.heading, headingAlpha);
          if (Math.abs(ax - ca.position.x) > 0.0005 || Math.abs(ay - ca.position.y) > 0.0005) {
            changed = true;
          }
          return { ...ta, position: { x: ax, y: ay }, heading: ah };
        });

        if (changed) {
          const next = {
            ego: {
              ...tgt.ego,
              position: { x: nx, y: ny },
              heading: nh,
              steering: ns,
              distanceCovered: nd,
            },
            actors: nextActors,
          };
          smoothRef.current = next;
          setSmoothState(next);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const ego = smoothState.ego;
  const smoothActors = smoothState.actors;
  const speedKmh = Math.round(ego.speedKmh);
  const speedLimit = SCENARIO_SPEED_KMH[frame.scenarioId] ?? 40;
  const startY = frame.startY ?? -8;
  const goalY = frame.goalY ?? 96;
  const totalDist = Math.max(1, goalY - startY);
  const remainingM = Math.max(0, Math.round(goalY - ego.position.y));
  const completion = Math.max(0, Math.min(100, Math.round(((ego.position.y - startY) / totalDist) * 100)));
  const isEmergency = frame.drivingState === 'EMERGENCY_BRAKE' || frame.safetyState === 'CRITICAL';
  const isBraking = isEmergency || ego.brake > 0.25 || ego.speedMs < 0.4;
  const scrollM = ego.distanceCovered % 8;
  const steerDeg = Math.max(-10, Math.min(10, -((ego.steering * 180) / Math.PI) * 0.45));

  const selectedCand = frame.candidates.find((c) => c.id === frame.selectedTrajectoryId);
  const minTtc = useMemo(() => {
    const ttcs = (frame.risks ?? []).map((r) => r.ttc).filter((v) => Number.isFinite(v) && v < 1e6);
    return ttcs.length ? Math.min(...ttcs) : Infinity;
  }, [frame.risks]);

  // Risk lookup by nearest actor position (tracks have independent IDs)
  const riskLevelByActorId = useMemo(() => {
    const map = new Map<string, RiskAssessment['level']>();
    const tracksById = new Map(frame.fused.map((t) => [t.id, t]));
    for (const r of frame.risks ?? []) {
      const tr = tracksById.get(r.trackId);
      if (!tr) continue;
      let bestId = '';
      let bestD = 3.5;
      for (const a of frame.actors) {
        if (a.isEgo) continue;
        const d = Math.hypot(a.position.x - tr.position.x, a.position.y - tr.position.y);
        if (d < bestD) {
          bestD = d;
          bestId = a.id;
        }
      }
      if (bestId) map.set(bestId, r.level);
    }
    return map;
  }, [frame.actors, frame.fused, frame.risks]);

  // ---- Left Pane: 3D Ego Chase View (380x430) ----
  const LW = 380;
  const LH = 430;
  const L_HORIZON = 108;
  const L_GROUND = 408;

  const fsdPath = useMemo(() => {
    const pts = frame.currentTrajectory?.points ?? [];
    const projected: ProjectedPt[] = [];
    for (const p of pts) {
      const loc = toEgoLocal(p.x, p.y, ego);
      if (loc.forward >= 0.5 && loc.forward <= 54) {
        const pr = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
        if (pr) projected.push(pr);
      }
    }
    if (projected.length === 0 || projected[0].forward > 3.5) {
      const anchor = project3D(1.8, 0, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
      if (anchor) projected.unshift(anchor);
    }
    return buildSmoothRibbon(projected, 18);
  }, [frame.currentTrajectory, ego]);

  const fsdCandidateLines = useMemo(() => {
    if (!showCandidates) return [] as string[];
    return (frame.candidates ?? [])
      .filter((c) => c.feasible && c.id !== frame.selectedTrajectoryId && c.points.length > 1)
      .slice(0, 6)
      .map((c) => {
        const pts: ProjectedPt[] = [];
        for (const p of c.points) {
          const loc = toEgoLocal(p.x, p.y, ego);
          if (loc.forward > 0.8 && loc.forward < 52) {
            const pr = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
            if (pr) pts.push(pr);
          }
        }
        return smoothPolylineD(pts);
      })
      .filter(Boolean);
  }, [frame.candidates, frame.selectedTrajectoryId, ego, showCandidates]);

  const fsdLanePolys = useMemo(() => {
    return (frame.lanes ?? []).map((lane) => {
      const left = lane.edges?.[0] ?? [];
      const right = [...(lane.edges?.[1] ?? [])].reverse();
      const ring = [...left, ...right].map((p) => toEgoLocal(p.x, p.y, ego));
      const clipped = clipPolygonForward(ring, -2, 54);
      const pts: ProjectedPt[] = [];
      for (const loc of clipped) {
        const pr = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
        if (pr) pts.push(pr);
      }
      if (pts.length < 3) return { id: lane.id, d: '' };
      return {
        id: lane.id,
        d: pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.sx.toFixed(1)},${pt.sy.toFixed(1)}`).join(' ') + ' Z',
      };
    });
  }, [frame.lanes, ego]);

  const fsdActors = useMemo(() => {
    const out: Array<{ actor: ActorState; proj: ProjectedPt; riskLevel?: RiskAssessment['level'] }> = [];
    for (const a of smoothActors) {
      if (a.isEgo) continue;
      const loc = toEgoLocal(a.position.x, a.position.y, ego);
      if (loc.forward < -2 || loc.forward > 52) continue;
      const proj = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
      if (proj) out.push({ actor: a, proj, riskLevel: riskLevelByActorId.get(a.id) });
    }
    return out.sort((a, b) => b.proj.forward - a.proj.forward);
  }, [smoothActors, ego, riskLevelByActorId]);

  // ---- Right Pane: 3D Perspective / 2D Ortho Navigation Map (540x430) ----
  const RW = 540;
  const RH = 430;
  const is2d = navTilt === '2d';
  const R_HORIZON = is2d ? 12 : 84;
  const R_GROUND = 408;
  const tiltFactor = is2d ? 1.0 : 4.0;

  const navLanePolys = useMemo(() => {
    return (frame.lanes ?? []).map((lane) => {
      const left = lane.edges?.[0] ?? [];
      const right = [...(lane.edges?.[1] ?? [])].reverse();
      const ring = [...left, ...right].map((p) => toEgoLocal(p.x, p.y, ego));
      const clipped = clipPolygonForward(ring, is2d ? -10 : -5, 72);
      const pts: ProjectedPt[] = [];
      for (const loc of clipped) {
        const pr = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 15, 70, tiltFactor, is2d);
        if (pr) pts.push(pr);
      }
      if (pts.length < 3) return { id: lane.id, d: '' };
      return {
        id: lane.id,
        d: pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.sx.toFixed(1)},${pt.sy.toFixed(1)}`).join(' ') + ' Z',
      };
    });
  }, [frame.lanes, ego, R_HORIZON, tiltFactor, is2d]);

  const navRoute = useMemo(() => {
    const pts = frame.currentTrajectory?.points ?? [];
    const projected: ProjectedPt[] = [];
    for (const p of pts) {
      const loc = toEgoLocal(p.x, p.y, ego);
      if (loc.forward >= 0 && loc.forward <= 70) {
        const pr = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 15, 70, tiltFactor, is2d);
        if (pr) projected.push(pr);
      }
    }
    if (projected.length === 0 || projected[0].forward > 2.5) {
      const anchor = project3D(0, 0, RW, R_HORIZON, R_GROUND, 15, 70, tiltFactor, is2d);
      if (anchor) projected.unshift(anchor);
    }
    const { ribbon, center } = buildSmoothRibbon(projected, is2d ? 14 : 18);
    return {
      ribbon,
      center,
      chevrons: projected.filter((_, i) => i > 0 && i % 2 === 0),
    };
  }, [frame.currentTrajectory, ego, R_HORIZON, tiltFactor, is2d]);

  const navActors = useMemo(() => {
    const out: Array<{ actor: ActorState; proj: ProjectedPt; riskLevel?: RiskAssessment['level']; relHeadingDeg: number }> = [];
    for (const a of smoothActors) {
      if (a.isEgo) continue;
      const loc = toEgoLocal(a.position.x, a.position.y, ego);
      if (loc.forward < -6 || loc.forward > 68) continue;
      const proj = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 15, 70, tiltFactor, is2d);
      if (proj) {
        const relHeadingDeg = ((a.heading - ego.heading) * 180) / Math.PI;
        out.push({ actor: a, proj, riskLevel: riskLevelByActorId.get(a.id), relHeadingDeg });
      }
    }
    return out;
  }, [smoothActors, ego, R_HORIZON, tiltFactor, is2d, riskLevelByActorId]);

  const navBuildings = useMemo(() => {
    const blocks: Array<{ sx: number; sy: number; w: number; h: number; d: number; side: number }> = [];
    const baseY = Math.floor(ego.position.y / 14) * 14;
    for (let k = -1; k <= 5; k++) {
      const wy = baseY + k * 14;
      for (const side of [-1, 1]) {
        const wx = side * 14.5;
        const loc = toEgoLocal(wx, wy, ego);
        if (loc.forward < 2 || loc.forward > 65) continue;
        const pr = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 15, 70, tiltFactor, is2d);
        if (pr) {
          blocks.push({ sx: pr.sx, sy: pr.sy, w: 50 * pr.scale, h: 36 * pr.scale, d: 12 * pr.scale, side });
        }
      }
    }
    return blocks.sort((a, b) => a.sy - b.sy);
  }, [ego, R_HORIZON, tiltFactor, is2d]);

  return (
    <div className="grid overflow-hidden rounded-xl border border-stroke bg-panel shadow-md lg:grid-cols-12">
      {/* ================= LEFT PANE: 3D EGO CHASE VIEW ================= */}
      <div
        className={`relative flex flex-col justify-between border-b border-stroke lg:col-span-5 lg:border-b-0 lg:border-r ${
          isNight ? 'bg-[#0d111a] text-slate-100' : 'bg-gradient-to-b from-[#f8fafc] to-[#e9eff6]'
        }`}
      >
        {/* Top HUD */}
        <div className="z-10 flex items-start justify-between px-4 pt-3">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-widest text-slate-400">
              {(['P', 'R', 'N', 'D'] as const).map((g) => (
                <span
                  key={g}
                  className={
                    ego.gear === g
                      ? isNight
                        ? 'rounded bg-blue-600 px-1.5 py-0.5 text-[10px] text-white'
                        : 'rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white'
                      : ''
                  }
                >
                  {g}
                </span>
              ))}
              <span
                className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                style={{
                  color: SAFETY_COLORS[frame.safetyState],
                  background: `${SAFETY_COLORS[frame.safetyState]}18`,
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: SAFETY_COLORS[frame.safetyState] }} />
                {SAFETY_LEVELS[frame.safetyState]}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className={`font-mono text-[40px] font-light leading-none tracking-tight ${isNight ? 'text-slate-100' : 'text-slate-900'}`}>
                {speedKmh}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">km/h</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className={`flex items-center gap-1.5 font-mono text-[10px] font-semibold ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
              <span className={`rounded px-1.5 py-0.5 uppercase ${isNight ? 'bg-slate-800 text-slate-200' : 'bg-slate-200/80 text-slate-700'}`}>
                {frame.plannerMode ?? 'adaptive'}
              </span>
              <span>seed #{frame.seed ?? 42}</span>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full border-[2.5px] border-red-500 bg-white text-xs font-extrabold text-slate-900 shadow-sm">
              {speedLimit}
            </div>
          </div>
        </div>

        {isEmergency && (
          <div className="z-10 mx-4 mt-1 flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-1 text-[10.5px] font-bold uppercase tracking-wider text-white shadow">
            <AlertOctagon className="h-3.5 w-3.5" />
            <span>{frame.drivingState.replace('_', ' ')} · Min TTC {formatTtc(minTtc)}</span>
          </div>
        )}

        {/* 3D Perspective Ego View */}
        <svg viewBox={`0 0 ${LW} ${LH}`} className="h-[340px] w-full select-none sm:h-[380px]" preserveAspectRatio="xMidYMax meet">
          <defs>
            <linearGradient id="astraSkyFog" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isNight ? '#0d111a' : '#f8fafc'} stopOpacity="1" />
              <stop offset="65%" stopColor={isNight ? '#0d111a' : '#f1f5f9'} stopOpacity="0.92" />
              <stop offset="100%" stopColor={isNight ? '#0d111a' : '#e9eff6'} stopOpacity="0" />
            </linearGradient>
            <linearGradient id="astraPathRibbon" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={isEmergency ? 'rgba(239,68,68,0.82)' : 'rgba(37,99,235,0.82)'} />
              <stop offset="55%" stopColor={isEmergency ? 'rgba(239,68,68,0.40)' : 'rgba(56,189,248,0.42)'} />
              <stop offset="100%" stopColor="rgba(56,189,248,0)" />
            </linearGradient>
            <linearGradient id="astraEgoBody" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="24%" stopColor="#334155" />
              <stop offset="50%" stopColor="#475569" />
              <stop offset="76%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width={LW} height={LH} fill={isNight ? '#0f1623' : '#e6ecf4'} />

          {/* Real projected backend road lanes in 3D Chase View */}
          {fsdLanePolys.map((l) =>
            l.d ? (
              <path
                key={l.id}
                d={l.d}
                fill={isNight ? '#1b2537' : '#d7e0ec'}
                stroke={isNight ? '#334155' : '#b6c4d6'}
                strokeWidth="1.2"
              />
            ) : null,
          )}

          {/* Scrolling 3D center lane dashes */}
          {[-2.2, 2.2].map((lat, li) =>
            Array.from({ length: 8 }).map((_, k) => {
              const f0 = k * 8 - scrollM;
              const f1 = f0 + 3.4;
              if (f1 < 0 || f0 > 50) return null;
              const p0 = project3D(Math.max(0, f0), lat, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
              const p1 = project3D(Math.min(50, f1), lat, LW, L_HORIZON, L_GROUND, 16, 52, 4.4);
              if (!p0 || !p1) return null;
              return (
                <line
                  key={`d-${li}-${k}`}
                  x1={p0.sx}
                  y1={p0.sy}
                  x2={p1.sx}
                  y2={p1.sy}
                  stroke="#94a3b8"
                  strokeWidth={Math.max(1.1, 2.6 * p0.scale)}
                  strokeLinecap="round"
                  opacity="0.7"
                />
              );
            }),
          )}

          {/* Alternate feasible candidates */}
          {fsdCandidateLines.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="4 4" opacity="0.55" />
          ))}

          {/* Selected planned trajectory ribbon */}
          {fsdPath.ribbon && (
            <g>
              <path d={fsdPath.ribbon} fill="url(#astraPathRibbon)" />
              <path
                d={fsdPath.center}
                fill="none"
                stroke={isEmergency ? '#ef4444' : '#2563eb'}
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.65"
              />
            </g>
          )}

          {/* Sensor ring */}
          {showSensorRing && (
            <ellipse
              cx={LW * 0.5}
              cy={L_GROUND - 22}
              rx="108"
              ry="24"
              fill="none"
              stroke="rgba(37,99,235,0.22)"
              strokeWidth="1.2"
              strokeDasharray="4 6"
            />
          )}

          {/* 3D Perspective Actors from backend frame */}
          {fsdActors.map(({ actor, proj, riskLevel }) => (
            <Actor3D
              key={actor.id}
              type={actor.class}
              sx={proj.sx}
              sy={proj.sy}
              scale={proj.scale}
              distM={proj.forward > 1 && proj.forward < 45 ? Math.round(proj.forward) : undefined}
              isHazard={riskLevel === 'CRITICAL' || riskLevel === 'WARNING'}
            />
          ))}

          {/* Horizon Fog Mask */}
          <rect x="0" y="0" width={LW} height={L_HORIZON + 38} fill="url(#astraSkyFog)" pointerEvents="none" />

          {/* Rear-chase Ego Sedan (tilts with steering) */}
          <g transform={`translate(${(LW * 0.5 + steerDeg * 0.8).toFixed(1)}, ${L_GROUND - 26}) rotate(${steerDeg.toFixed(1)})`}>
            <EgoCar3D isBraking={isBraking} isEmergency={isEmergency} />
          </g>
        </svg>

        {/* Bottom Measured Telemetry Strip */}
        <div
          className={`flex items-center justify-between border-t px-4 py-2 text-xs ${
            isNight ? 'border-slate-800 bg-[#111622] text-slate-300' : 'border-slate-200/80 bg-white/90 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-sky-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className={`text-[11px] font-bold leading-tight ${isNight ? 'text-slate-100' : 'text-slate-900'}`}>
                {frame.scenarioName}
              </div>
              <div className={`text-[10px] ${isNight ? 'text-slate-400' : 'text-slate-500'}`}>
                {frame.drivingState} · {frame.fused.length} tracks · {frame.replans.length} replans
              </div>
            </div>
          </div>
          <div className={`text-right font-mono text-[10px] ${isNight ? 'text-slate-300' : 'text-slate-600'}`}>
            <div>Plan: {(frame.currentTrajectory?.planningLatencyMs ?? 0).toFixed(2)} ms</div>
            <div>TTC: {formatTtc(minTtc)}</div>
          </div>
        </div>
      </div>

      {/* ================= RIGHT PANE: 3D NAVIGATION MAP ================= */}
      <div className={`relative overflow-hidden lg:col-span-7 ${isNight ? 'bg-[#0b1120]' : 'bg-[#e6ecf4]'}`}>
        <svg viewBox={`0 0 ${RW} ${RH}`} className="h-full min-h-[380px] w-full select-none" preserveAspectRatio="xMidYMax meet">
          <defs>
            <linearGradient id="astraNavGround" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isNight ? '#0b1120' : '#dce5f0'} />
              <stop offset="28%" stopColor={isNight ? '#162033' : '#e6edf6'} />
              <stop offset="100%" stopColor={isNight ? '#0f172a' : '#dce4ee'} />
            </linearGradient>
            <linearGradient id="astraNavMist" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isNight ? '#0b1120' : '#e6ecf4'} stopOpacity="1" />
              <stop offset="60%" stopColor={isNight ? '#0b1120' : '#e6ecf4'} stopOpacity="0.72" />
              <stop offset="100%" stopColor={isNight ? '#0b1120' : '#e6ecf4'} stopOpacity="0" />
            </linearGradient>
            <linearGradient id="astraRouteBlue" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#2563eb" />
              <stop offset="65%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#60a5fa" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width={RW} height={RH} fill="url(#astraNavGround)" />

          {/* Subtle extruded roadside architectural blocks */}
          {navBuildings.map((b, i) => (
            <g key={i} opacity={isNight ? 0.45 : 0.65}>
              <rect
                x={b.sx - b.w / 2}
                y={b.sy - b.h}
                width={b.w}
                height={b.h}
                fill={isNight ? '#252e3f' : '#cbd5e1'}
                stroke={isNight ? '#313c52' : '#94a3b8'}
                strokeWidth="0.6"
              />
              <polygon
                points={`${b.sx + (b.side < 0 ? b.w / 2 : -b.w / 2)},${b.sy - b.h} ${b.sx + (b.side < 0 ? b.w / 2 + b.d : -b.w / 2 - b.d)},${b.sy - b.h + b.d * 0.6} ${b.sx + (b.side < 0 ? b.w / 2 + b.d : -b.w / 2 - b.d)},${b.sy + b.d * 0.6} ${b.sx + (b.side < 0 ? b.w / 2 : -b.w / 2)},${b.sy}`}
                fill={isNight ? '#1d2534' : '#b4c2d4'}
              />
              <rect
                x={b.sx - b.w / 2}
                y={b.sy - b.h}
                width={b.w}
                height={b.h * 0.22}
                fill={isNight ? '#323e54' : '#e2e8f0'}
              />
            </g>
          ))}

          {/* Projected real road lanes from backend world */}
          {navLanePolys.map((l) =>
            l.d ? (
              <path
                key={l.id}
                d={l.d}
                fill={isNight ? '#293346' : '#cbd5e1'}
                stroke={isNight ? '#475569' : '#94a3b8'}
                strokeWidth="1.2"
              />
            ) : null,
          )}

          {/* Selected planned route ribbon */}
          {navRoute.ribbon && (
            <g>
              <path d={navRoute.ribbon} fill="url(#astraRouteBlue)" opacity="0.92" />
              <path d={navRoute.center} fill="none" stroke="#93c5fd" strokeWidth="2" strokeDasharray="7 12" strokeLinecap="round" />
              {navRoute.chevrons.map((ch, idx) => (
                <path
                  key={idx}
                  d={`M ${(ch.sx - 4.5 * ch.scale).toFixed(1)},${(ch.sy + 3 * ch.scale).toFixed(1)} L ${ch.sx.toFixed(1)},${(ch.sy - 3 * ch.scale).toFixed(1)} L ${(ch.sx + 4.5 * ch.scale).toFixed(1)},${(ch.sy + 3 * ch.scale).toFixed(1)}`}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={Math.max(1.2, 2 * ch.scale)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.9"
                />
              ))}
            </g>
          )}

          {/* Actors on navigation map (oriented footprints for vehicles) */}
          {navActors.map(({ actor, proj, riskLevel, relHeadingDeg }) => {
            const s = Math.max(0.45, proj.scale);
            const col =
              riskLevel === 'CRITICAL'
                ? '#ef4444'
                : riskLevel === 'WARNING'
                ? '#f59e0b'
                : actor.class === 'pothole'
                ? '#ef4444'
                : '#cbd5e1';
            const isVehicle =
              actor.class === 'car' ||
              actor.class === 'truck' ||
              actor.class === 'bus' ||
              actor.class === 'auto_rickshaw';
            if (isVehicle) {
              const w = (actor.class === 'truck' || actor.class === 'bus' ? 14 : 10) * s;
              const h = (actor.class === 'truck' || actor.class === 'bus' ? 26 : 18) * s;
              return (
                <g
                  key={actor.id}
                  transform={`translate(${proj.sx.toFixed(1)}, ${proj.sy.toFixed(1)}) rotate(${(-relHeadingDeg).toFixed(1)})`}
                >
                  <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={2.5 * s} fill={col} stroke="#0f172a" strokeWidth="1" />
                </g>
              );
            }
            return <circle key={actor.id} cx={proj.sx} cy={proj.sy} r={Math.max(3, 5.5 * s)} fill={col} stroke="#0f172a" strokeWidth="1" />;
          })}

          {/* Horizon Fog */}
          {!is2d && <rect x="0" y="0" width={RW} height={R_HORIZON + 28} fill="url(#astraNavMist)" pointerEvents="none" />}

          {/* Remaining Distance Pill */}
          <g transform={`translate(${RW * 0.5}, ${R_HORIZON + 16})`}>
            <rect x="-24" y="-11" width="48" height="22" rx="11" fill="#15803d" stroke="#ffffff" strokeWidth="1.8" />
            <text x="0" y="3.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
              {remainingM}m
            </text>
          </g>

          {/* Ego Navigation Puck */}
          <g transform={`translate(${RW * 0.5}, ${R_GROUND - 16})`}>
            <ellipse cx="0" cy="6" rx="16" ry="5.5" fill="rgba(0,0,0,0.45)" />
            <path d="M 0 -16 L 13 9 L 0 4 L -13 9 Z" fill="#ef4444" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" />
          </g>
        </svg>

        {/* Top-Left Maneuver & Corridor Card */}
        <div className="absolute left-3.5 top-3.5 w-60 rounded-xl bg-white/95 p-3 text-slate-900 shadow-lg backdrop-blur">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-800">
              <Navigation className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-xl font-bold leading-none text-slate-900">{remainingM} m</div>
              <div className="mt-1 truncate text-xs font-semibold text-slate-700">{frame.scenarioName}</div>
              <div className="truncate text-[10px] text-slate-500">
                Maneuver: {selectedCand?.label ?? frame.currentTrajectory?.type ?? 'Keep lane'}
              </div>
            </div>
          </div>
          {frame.sensorFaults && frame.sensorFaults.length > 0 && (
            <div className="mt-2 rounded bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">
              Sensor fault: {frame.sensorFaults.join(', ')} offline
            </div>
          )}
        </div>

        {/* Interactive 3D / 2D Tilt Toggle */}
        <div className="absolute right-3.5 top-3.5 flex flex-col items-center gap-1.5 rounded-xl bg-white/90 p-1.5 text-[10px] font-bold text-slate-700 shadow-md backdrop-blur">
          <button
            onClick={() => setNavTilt((t) => (t === '3d' ? '2d' : '3d'))}
            className="rounded-md bg-blue-600 px-2 py-0.5 text-white transition hover:bg-blue-700"
            title="Toggle 3D / 2D map perspective"
          >
            {navTilt.toUpperCase()}
          </button>
          <Compass className="h-4 w-4 text-slate-600" />
        </div>

        {/* Bottom-Left Real Run Progress Card */}
        <div className="absolute bottom-3.5 left-3.5 w-56 rounded-xl bg-white/95 p-3 text-slate-900 shadow-lg backdrop-blur">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-base font-bold text-slate-900">{frame.clock.toFixed(1)} s</span>
            <span className="text-xs font-medium text-slate-500">
              {Math.round(ego.distanceCovered)} m · {frame.weather ?? 'clear'}
            </span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">Corridor progress · {completion}%</div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-blue-600 transition-all duration-150" style={{ width: `${completion}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Actor3D({
  type,
  sx,
  sy,
  scale,
  distM,
  isHazard,
}: {
  type: string;
  sx: number;
  sy: number;
  scale: number;
  distM?: number;
  isHazard: boolean;
}) {
  const s = Math.max(0.26, scale * 1.15);
  const strokeCol = isHazard ? '#ef4444' : '#475569';
  const hazardTag = isHazard && distM !== undefined ? (
    <g transform={`translate(${sx.toFixed(1)}, ${(sy - 30 * s).toFixed(1)})`}>
      <rect x="-15" y="-12" width="30" height="12" rx="3" fill="rgba(220,38,38,0.9)" />
      <text x="0" y="-3.5" textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="monospace" fill="#ffffff">
        {distM}m
      </text>
    </g>
  ) : null;

  if (type === 'pothole') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="0" rx="22" ry="7" fill="#334155" stroke="#ef4444" strokeWidth="1.8" strokeDasharray="4 3" />
        <ellipse cx="0" cy="0" rx="13" ry="4" fill="#0f172a" />
      </g>
    );
  }
  if (type === 'pedestrian') {
    return (
      <>
        <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
          <ellipse cx="0" cy="5" rx="8" ry="2.8" fill="rgba(15,23,42,0.18)" />
          <path d="M -3 -5 L -4 5 M 3 -5 L 4 5" stroke={isHazard ? '#dc2626' : '#475569'} strokeWidth="2.5" strokeLinecap="round" />
          <rect x="-5" y="-18" width="10" height="14" rx="4" fill={isHazard ? '#ef4444' : '#64748b'} />
          <circle cx="0" cy="-23" r="4.2" fill={isHazard ? '#fca5a5' : '#94a3b8'} />
        </g>
        {hazardTag}
      </>
    );
  }
  if (type === 'motorcycle' || type === 'bicycle') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="7" rx="9" ry="3.2" fill="rgba(15,23,42,0.2)" />
        <rect x="-2.5" y="-4" width="5" height="11" rx="2" fill="#0f172a" />
        <path d="M -5 -16 L 5 -16 L 6 -3 L -6 -3 Z" fill={isHazard ? '#ef4444' : '#334155'} />
        <circle cx="0" cy="-21" r="4.2" fill={isHazard ? '#fca5a5' : '#64748b'} />
      </g>
    );
  }
  if (type === 'cattle') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="7" rx="16" ry="4" fill="rgba(15,23,42,0.18)" />
        <path d="M -10 0 L -10 7 M -4 0 L -4 7 M 5 0 L 5 7 M 11 0 L 11 7" stroke="#78350f" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="-14" y="-14" width="28" height="15" rx="6" fill={isHazard ? '#ef4444' : '#92400e'} />
        <circle cx="15" cy="-12" r="5" fill={isHazard ? '#fca5a5' : '#78350f'} />
      </g>
    );
  }
  if (type === 'pushcart') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="7" rx="16" ry="4" fill="rgba(15,23,42,0.2)" />
        <rect x="-14" y="-15" width="28" height="13" rx="2.5" fill={isHazard ? '#ef4444' : '#7c3aed'} stroke="#4c1d95" strokeWidth="1" />
        <rect x="-12" y="-20" width="24" height="5" rx="1.5" fill="#a78bfa" />
        <circle cx="-9" cy="3" r="4" fill="#1e293b" />
        <circle cx="9" cy="3" r="4" fill="#1e293b" />
      </g>
    );
  }
  if (type === 'auto_rickshaw') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="9" rx="18" ry="5" fill="rgba(15,23,42,0.22)" />
        <rect x="-13" y="-22" width="26" height="28" rx="6" fill={isHazard ? '#ef4444' : '#16a34a'} stroke="#14532d" strokeWidth="1.1" />
        <path d="M -11 -22 L 11 -22 L 12 -10 L -12 -10 Z" fill="#facc15" />
        <rect x="-9" y="-8" width="18" height="8" rx="1.5" fill="#0f172a" />
        <circle cx="-9" cy="3" r="2" fill="#ef4444" />
        <circle cx="9" cy="3" r="2" fill="#ef4444" />
      </g>
    );
  }
  if (type === 'truck' || type === 'bus') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="11" rx="30" ry="7" fill="rgba(15,23,42,0.24)" />
        <rect x="-24" y="2" width="8" height="9" rx="2" fill="#0f172a" />
        <rect x="16" y="2" width="8" height="9" rx="2" fill="#0f172a" />
        <rect x="-25" y="-36" width="50" height="42" rx="4" fill="#cbd5e1" stroke={strokeCol} strokeWidth="1.4" />
        <rect x="-22" y="-33" width="44" height="10" rx="2" fill="#e2e8f0" />
        <rect x="-20" y="-20" width="40" height="16" rx="2" fill="#334155" />
        <rect x="-22" y="1" width="9" height="3" fill="#ef4444" />
        <rect x="13" y="1" width="9" height="3" fill="#ef4444" />
      </g>
    );
  }
  return (
    <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
      <ellipse cx="0" cy="10" rx="24" ry="6" fill="rgba(15,23,42,0.22)" />
      <rect x="-21" y="1" width="6" height="8" rx="1.5" fill="#0f172a" />
      <rect x="15" y="1" width="6" height="8" rx="1.5" fill="#0f172a" />
      <path
        d="M -21 6 C -22 -4, -18 -15, -13 -20 C -7 -23, 7 -23, 13 -20 C 18 -15, 22 -4, 21 6 Z"
        fill={isHazard ? '#fca5a5' : '#cbd5e1'}
        stroke={strokeCol}
        strokeWidth="1.2"
      />
      <path d="M -13 -16 L 13 -16 L 15 -4 L -15 -4 Z" fill="#1e293b" />
      <rect x="-18" y="1" width="7" height="2.8" rx="1" fill="#ef4444" />
      <rect x="11" y="1" width="7" height="2.8" rx="1" fill="#ef4444" />
    </g>
  );
}
