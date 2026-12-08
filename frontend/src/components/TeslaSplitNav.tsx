import React, { useMemo, useState } from 'react';
import { Navigation, Compass, BatteryCharging, ShieldCheck, AlertOctagon, CloudRain, CloudFog, Moon } from 'lucide-react';
import type { WeatherCondition } from '@adaptive-av/shared';

export interface SplitNavActor {
  id: string;
  type: string;
  label?: string;
  pos: { x: number; y: number; angle: number };
}

interface TeslaSplitNavProps {
  scenarioId: string;
  scenarioName: string;
  roadType: string;
  egoPos: { x: number; y: number; angle: number };
  egoT: number;
  speedKph: number;
  completion: number;
  decisionState: string;
  decisionReason?: string;
  isRunning: boolean;
  plannedSamples: Array<{ x: number; y: number }>;
  visibleActors: SplitNavActor[];
  passingActorIds: string[];
  showLidar?: boolean;
  showPlanned?: boolean;
  trafficLight?: 'RED' | 'YELLOW' | 'GREEN';
  countdownSec?: number;
  weather?: WeatherCondition;
  tick?: number;
}

interface ProjectedPt {
  sx: number;
  sy: number;
  scale: number;
  forward: number;
  lateral: number;
}

const SCENARIO_META: Record<
  string,
  { speedLimit: number; roadName: string; nextTurn: string; distTotalM: number; lanes: Array<'left' | 'straight' | 'right'> }
> = {
  village: {
    speedLimit: 32,
    roadName: 'Unmarked Village Road',
    nextTurn: 'Hold center · Watch road edges',
    distTotalM: 450,
    lanes: ['left', 'straight', 'straight'],
  },
  intersection: {
    speedLimit: 25,
    roadName: '4-Way Unsignalized Junction',
    nextTurn: 'Yield to cross traffic',
    distTotalM: 600,
    lanes: ['left', 'straight', 'straight', 'right'],
  },
  highway: {
    speedLimit: 58,
    roadName: 'NH-48 Merge Corridor',
    nextTurn: 'Merge left · Watch cut-ins',
    distTotalM: 900,
    lanes: ['straight', 'straight', 'right'],
  },
  market: {
    speedLimit: 20,
    roadName: 'Dense Market Street',
    nextTurn: 'Creep · Pedestrian priority',
    distTotalM: 350,
    lanes: ['left', 'straight', 'right'],
  },
  cattle: {
    speedLimit: 43,
    roadName: 'Rural Cattle Crossing',
    nextTurn: 'Slow · Herd crossing ahead',
    distTotalM: 550,
    lanes: ['left', 'straight', 'right'],
  },
};

function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

function toEgoLocal(wx: number, wy: number, ego: { x: number; y: number; angle: number }) {
  const rad = (ego.angle * Math.PI) / 180;
  const dx = wx - ego.x;
  const dy = wy - ego.y;
  const forward = dx * Math.cos(rad) + dy * Math.sin(rad);
  const lateral = -dx * Math.sin(rad) + dy * Math.cos(rad);
  return { forward, lateral };
}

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

function buildOffsetStrip(pts: ProjectedPt[], offsetPx: number): Array<{ sx: number; sy: number }> {
  return pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const tx = next.sx - prev.sx;
    const ty = next.sy - prev.sy;
    const len = Math.hypot(tx, ty) || 1;
    let nx = -ty / len;
    let ny = tx / len;
    if (nx < 0) {
      nx = -nx;
      ny = -ny;
    }
    const off = offsetPx * pt.scale;
    return { sx: pt.sx + nx * off, sy: pt.sy + ny * off * 0.35 };
  });
}

function buildSmoothRibbon(pts: ProjectedPt[], halfW: number) {
  if (pts.length < 2) return { ribbon: '', center: '' };
  const left = buildOffsetStrip(pts, -halfW);
  const right = buildOffsetStrip(pts, halfW).reverse();
  return {
    ribbon: `${smoothPolylineD(left)} ${smoothPolylineD(right).replace(/^M/, 'L')} Z`,
    center: smoothPolylineD(pts),
  };
}

function project3D(
  forward: number,
  lateral: number,
  W: number,
  horizonY: number,
  groundY: number,
  lateralGain: number,
  depthMax = 380,
  tiltFactor = 4.2,
  ortho2d = false,
): ProjectedPt | null {
  if (ortho2d) {
    if (forward < -45 || forward > depthMax + 40) return null;
    const pxPerUnit = 0.86;
    const sy = groundY - 72 - forward * pxPerUnit;
    const sx = W * 0.5 + lateral * pxPerUnit;
    return { sx, sy, scale: 0.52, forward, lateral };
  }
  if (forward < -36) return null;
  const z = Math.max(0, (forward + 30) / depthMax);
  const scale = 1 / (1 + z * tiltFactor);
  const sy = horizonY + (groundY - horizonY) * scale;
  const sx = W * 0.5 + lateral * lateralGain * scale;
  return { sx, sy, scale, forward, lateral };
}

export function TeslaSplitNav({
  scenarioId,
  scenarioName,
  roadType,
  egoPos,
  egoT,
  speedKph,
  completion,
  decisionState,
  decisionReason,
  isRunning,
  plannedSamples,
  visibleActors,
  passingActorIds,
  showLidar = true,
  showPlanned = true,
  trafficLight,
  countdownSec,
  weather = 'clear',
  tick = 0,
}: TeslaSplitNavProps) {
  const [navTilt, setNavTilt] = useState<'3d' | '2d'>('3d');
  const meta = SCENARIO_META[scenarioId] ?? SCENARIO_META.village;
  const remainingM = Math.max(10, Math.round(meta.distTotalM * (1 - egoT)));
  const remainingKm = (remainingM / 1000).toFixed(1);
  const etaMins = Math.max(1, Math.ceil(remainingM / Math.max(120, speedKph * 16)));
  const isEmergency = decisionState === 'EmergencyBrake';
  const isBraking = isEmergency || decisionState === 'Stop' || speedKph < 2;
  const scrollDist = (egoT * 720) % 44;
  const isNight = weather === 'night';
  const isRain = weather === 'rain';
  const isFog = weather === 'fog';
  const blinkerOn = Math.floor(tick / 3) % 2 === 0;

  // Steering lean + upcoming road curve estimation
  const { steerDeg, roadCenterLat } = useMemo(() => {
    const startIdx = Math.max(0, Math.floor(egoT * (plannedSamples.length - 1)));
    const curvePts: Array<{ f: number; l: number }> = [{ f: 0, l: 0 }];
    for (let i = startIdx; i < plannedSamples.length; i++) {
      const loc = toEgoLocal(plannedSamples[i].x, plannedSamples[i].y, egoPos);
      if (loc.forward > 4 && loc.forward < 360) {
        curvePts.push({ f: loc.forward, l: loc.lateral });
      }
    }
    const ahead = curvePts[Math.min(curvePts.length - 1, 2)];
    const steer = ahead ? Math.max(-9, Math.min(9, ahead.l * 0.16)) : 0;

    // Piecewise linear interpolation of road lateral offset at forward distance f
    const sampleCurve = (f: number): number => {
      if (curvePts.length < 2) return 0;
      for (let i = 1; i < curvePts.length; i++) {
        if (curvePts[i].f >= f) {
          const prev = curvePts[i - 1];
          const curr = curvePts[i];
          const t = (f - prev.f) / Math.max(1, curr.f - prev.f);
          return prev.l + (curr.l - prev.l) * t;
        }
      }
      return curvePts[curvePts.length - 1].l;
    };
    return { steerDeg: steer, roadCenterLat: sampleCurve };
  }, [plannedSamples, egoT, egoPos]);

  // Suspension pitch & roll
  const pitchY = isEmergency ? 3.5 : isBraking ? 2 : speedKph > 25 ? -1 : 0;
  const pitchScaleY = isEmergency ? 0.96 : 1;
  const turnLeft = steerDeg < -2.2;
  const turnRight = steerDeg > 2.2;

  // ---- Left Pane (3D Chase View, 380x440) ----
  const LW = 380;
  const LH = 440;
  const L_HORIZON = 112;
  const L_GROUND = 418;

  const fsdPathD = useMemo(() => {
    const startIdx = Math.max(0, Math.floor(egoT * (plannedSamples.length - 1)));
    const aheadPts: ProjectedPt[] = [];
    for (let i = startIdx; i < plannedSamples.length; i++) {
      const p = plannedSamples[i];
      const loc = toEgoLocal(p.x, p.y, egoPos);
      if (loc.forward >= 10 && loc.forward <= 340) {
        const pr = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
        if (pr) aheadPts.push(pr);
      }
    }
    if (aheadPts.length === 0 || aheadPts[0].forward > 22) {
      const anchor = project3D(14, 0, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
      if (anchor) aheadPts.unshift(anchor);
    }
    return buildSmoothRibbon(aheadPts, 22);
  }, [plannedSamples, egoT, egoPos]);

  // Curved road edges & boundaries sampled along roadCenterLat
  const curvedRoadLines = useMemo(() => {
    const samples = [0, 35, 75, 125, 185, 255, 340];
    const buildLine = (latOffset: number) =>
      samples
        .map((f, i) => {
          const pr = project3D(f, roadCenterLat(f) + latOffset, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
          return pr ? `${i === 0 ? 'M' : 'L'}${pr.sx.toFixed(1)},${pr.sy.toFixed(1)}` : '';
        })
        .filter(Boolean)
        .join(' ');
    return {
      leftEdge: buildLine(-96),
      rightEdge: buildLine(96),
    };
  }, [roadCenterLat]);

  const fsdActors = useMemo(() => {
    const out: Array<SplitNavActor & { proj: ProjectedPt; relAngle: number }> = [];
    for (const a of visibleActors) {
      const loc = toEgoLocal(a.pos.x, a.pos.y, egoPos);
      if (loc.forward < -16 || loc.forward > 340) continue;
      const proj = project3D(loc.forward, loc.lateral, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
      if (proj) {
        out.push({ ...a, proj, relAngle: normalizeAngleDeg(a.pos.angle - egoPos.angle) });
      }
    }
    return out.sort((a, b) => b.proj.forward - a.proj.forward);
  }, [visibleActors, egoPos]);

  // ---- Right Pane (3D Tilted / 2D Ortho Navigation Map, 540x440) ----
  const RW = 540;
  const RH = 440;
  const is2d = navTilt === '2d';
  const R_HORIZON = is2d ? 10 : 88;
  const R_GROUND = 420;
  const tiltFactor = is2d ? 1.0 : 4.1;

  const navRoadData = useMemo(() => {
    const startIdx = Math.max(0, Math.floor(egoT * (plannedSamples.length - 1)));
    const pts: ProjectedPt[] = [];
    for (let i = startIdx; i < plannedSamples.length; i++) {
      const p = plannedSamples[i];
      const loc = toEgoLocal(p.x, p.y, egoPos);
      if (loc.forward >= -10 && loc.forward <= 430) {
        const pr = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d);
        if (pr) pts.push(pr);
      }
    }
    if (pts.length === 0 || pts[0].forward > 12) {
      const egoStart = project3D(-10, 0, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d);
      if (egoStart) pts.unshift(egoStart);
    }
    if (pts.length < 2) {
      return { roadPoly: '', routeRibbon: '', routeCenter: '', laneLines: [] as string[], chevrons: [] as ProjectedPt[] };
    }
    const { ribbon: roadPoly } = buildSmoothRibbon(pts, 112);
    const { ribbon: routeRibbon, center: routeCenter } = buildSmoothRibbon(pts, 21);
    const lDivider = smoothPolylineD(buildOffsetStrip(pts, -37));
    const rDivider = smoothPolylineD(buildOffsetStrip(pts, 37));
    const chevrons = pts.filter((_, i) => i > 0 && i % 3 === 0);
    return {
      roadPoly,
      routeRibbon,
      routeCenter,
      laneLines: [lDivider, rDivider],
      chevrons,
    };
  }, [plannedSamples, egoT, egoPos, R_HORIZON, tiltFactor, is2d]);

  const crossRoadPoly = useMemo(() => {
    if (roadType !== 'intersection') return '';
    const corners = [
      { wx: -40, wy: 205 },
      { wx: 840, wy: 205 },
      { wx: 840, wy: 295 },
      { wx: -40, wy: 295 },
    ].map((c) => toEgoLocal(c.wx, c.wy, egoPos));
    const clipped = clipPolygonForward(corners, is2d ? -40 : -20, 440);
    const proj = clipped
      .map((loc) => project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d))
      .filter((p): p is ProjectedPt => p !== null);
    if (proj.length < 3) return '';
    return proj.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ') + ' Z';
  }, [roadType, egoPos, R_HORIZON, tiltFactor, is2d]);

  const mergeRampPoly = useMemo(() => {
    if (roadType !== 'highway') return '';
    const corners = [
      { wx: 420, wy: 320 },
      { wx: 640, wy: 320 },
      { wx: 740, wy: 490 },
      { wx: 620, wy: 490 },
    ].map((c) => toEgoLocal(c.wx, c.wy, egoPos));
    const clipped = clipPolygonForward(corners, is2d ? -40 : -25, 440);
    const proj = clipped
      .map((loc) => project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d))
      .filter((p): p is ProjectedPt => p !== null);
    if (proj.length < 3) return '';
    return proj.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ') + ' Z';
  }, [roadType, egoPos, R_HORIZON, tiltFactor, is2d]);

  const navActors = useMemo(() => {
    const out: Array<{ id: string; proj: ProjectedPt; isHazard: boolean }> = [];
    for (const a of visibleActors) {
      const loc = toEgoLocal(a.pos.x, a.pos.y, egoPos);
      if (loc.forward < -10 || loc.forward > 410) continue;
      const proj = project3D(loc.forward, loc.lateral, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d);
      if (proj) out.push({ id: a.id, proj, isHazard: passingActorIds.includes(a.id) });
    }
    return out;
  }, [visibleActors, egoPos, R_HORIZON, tiltFactor, is2d, passingActorIds]);

  const navBuildings = useMemo(() => {
    const blocks: Array<{ sx: number; sy: number; w: number; h: number; d: number; side: number }> = [];
    for (let step = 0; step < 6; step++) {
      const f = step * 68 + 20 - ((egoT * 240) % 68);
      if (f < 8 || f > 390) continue;
      for (const side of [-1, 1]) {
        const lat = side * (roadType === 'market' ? 148 : 168);
        const pr = project3D(f, lat, RW, R_HORIZON, R_GROUND, 2.05, 440, tiltFactor, is2d);
        if (pr) {
          blocks.push({ sx: pr.sx, sy: pr.sy, w: 56 * pr.scale, h: 42 * pr.scale, d: 14 * pr.scale, side });
        }
      }
    }
    return blocks.sort((a, b) => a.sy - b.sy);
  }, [egoT, roadType, R_HORIZON, tiltFactor, is2d]);

  // Colors adapt cleanly for Night / Rain / Fog / Clear
  const chaseGround = isNight
    ? '#0d1424'
    : isRain
    ? '#dce4ee'
    : roadType === 'village' || roadType === 'cattle'
    ? '#e6ede2'
    : roadType === 'highway'
    ? '#e2e8f0'
    : '#eef2f7';
  const fogColor = isNight ? '#0b1120' : isFog ? '#e2e8f0' : '#f8fafc';
  const fogDepth = isFog ? L_HORIZON + 115 : L_HORIZON + 38;

  return (
    <div className="grid overflow-hidden rounded-xl border border-slate-300/90 bg-white shadow-lg lg:grid-cols-12">
      {/* ================= LEFT PANE: 3D CHASE VIEW ================= */}
      <div
        className={`relative flex flex-col justify-between border-b border-slate-200 lg:col-span-5 lg:border-b-0 lg:border-r ${
          isNight ? 'bg-[#0b1120] text-slate-100' : 'bg-gradient-to-b from-[#f8fafc] to-[#eef2f7]'
        }`}
      >
        {/* Top HUD */}
        <div className="z-10 flex items-start justify-between px-4 pt-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-widest text-slate-400">
              <span>P</span>
              <span>R</span>
              <span>N</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] ${isNight ? 'bg-sky-500 text-slate-950' : 'bg-slate-900 text-white'}`}>D</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                  isEmergency
                    ? 'bg-red-100 text-red-600'
                    : isRunning
                    ? 'bg-sky-100 text-sky-700'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isEmergency ? 'bg-red-600 animate-ping' : isRunning ? 'bg-sky-600' : 'bg-slate-400'}`} />
                {isEmergency ? 'AEB Active' : isRunning ? 'Autopilot' : 'Ready'}
              </span>
              {weather !== 'clear' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-800/80 px-2 py-0.5 text-[9px] font-semibold uppercase text-sky-300">
                  {isRain && <CloudRain className="h-3 w-3" />}
                  {isFog && <CloudFog className="h-3 w-3" />}
                  {isNight && <Moon className="h-3 w-3" />}
                  {weather}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className={`font-sans text-[42px] font-light leading-none tracking-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>
                {speedKph}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">km/h</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className={`flex items-center gap-1 text-[11px] font-semibold ${isNight ? 'text-slate-300' : 'text-slate-600'}`}>
              <span>{completion}%</span>
              <BatteryCharging className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-red-500 bg-white text-xs font-extrabold text-slate-900 shadow-sm">
              {meta.speedLimit}
            </div>
          </div>
        </div>

        {/* Emergency Alert */}
        {isEmergency && (
          <div className="z-10 mx-4 mt-1 flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-1 text-[10.5px] font-bold uppercase tracking-wider text-white shadow">
            <AlertOctagon className="h-3.5 w-3.5" />
            <span>Emergency Brake · {decisionReason ?? 'Obstacle Ahead'}</span>
          </div>
        )}

        {/* 3D Perspective FSD SVG */}
        <svg viewBox={`0 0 ${LW} ${LH}`} className="h-[310px] w-full select-none sm:h-[340px]" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="fsdSkyFog" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={fogColor} stopOpacity="1" />
              <stop offset="65%" stopColor={fogColor} stopOpacity={isFog ? '0.96' : '0.92'} />
              <stop offset="100%" stopColor={fogColor} stopOpacity="0" />
            </linearGradient>
            <linearGradient id="fsdDriveRibbon" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={isEmergency ? 'rgba(239,68,68,0.82)' : 'rgba(37,99,235,0.82)'} />
              <stop offset="55%" stopColor={isEmergency ? 'rgba(239,68,68,0.42)' : 'rgba(56,189,248,0.42)'} />
              <stop offset="100%" stopColor="rgba(56,189,248,0)" />
            </linearGradient>
            <linearGradient id="headlightBeam" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={isNight ? 'rgba(224,242,254,0.48)' : 'rgba(224,242,254,0.18)'} />
              <stop offset="100%" stopColor="rgba(224,242,254,0)" />
            </linearGradient>
            <linearGradient id="egoBody" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="22%" stopColor="#334155" />
              <stop offset="50%" stopColor="#475569" />
              <stop offset="78%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>

          {/* Ground */}
          <rect x="0" y="0" width={LW} height={LH} fill={chaseGround} />

          {/* Gravel shoulders for village & cattle */}
          {(roadType === 'village' || roadType === 'cattle') &&
            [-1, 1].map((side) => {
              const n1 = project3D(0, side * 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              const n2 = project3D(0, side * 124, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              const f2 = project3D(340, roadCenterLat(340) + side * 124, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              const f1 = project3D(340, roadCenterLat(340) + side * 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              if (!n1 || !n2 || !f2 || !f1) return null;
              return (
                <polygon
                  key={'sh-' + side}
                  points={`${n1.sx.toFixed(1)},${n1.sy.toFixed(1)} ${n2.sx.toFixed(1)},${n2.sy.toFixed(1)} ${f2.sx.toFixed(1)},${f2.sy.toFixed(1)} ${f1.sx.toFixed(1)},${f1.sy.toFixed(1)}`}
                  fill={isNight ? '#292524' : '#d8c3a5'}
                  opacity="0.7"
                />
              );
            })}

          {/* Scrolling curved road surface bands */}
          {Array.from({ length: 6 }).map((_, k) => {
            const f0 = Math.max(0, k * 64 - (scrollDist * 1.45) % 64);
            const f1 = Math.min(340, f0 + 32);
            if (f1 <= f0) return null;
            const c0 = roadCenterLat(f0);
            const c1 = roadCenterLat(f1);
            const p0L = project3D(f0, c0 - 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
            const p0R = project3D(f0, c0 + 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
            const p1R = project3D(f1, c1 + 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
            const p1L = project3D(f1, c1 - 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
            if (!p0L || !p0R || !p1R || !p1L) return null;
            return (
              <polygon
                key={`band-${k}`}
                points={`${p0L.sx.toFixed(1)},${p0L.sy.toFixed(1)} ${p0R.sx.toFixed(1)},${p0R.sy.toFixed(1)} ${p1R.sx.toFixed(1)},${p1R.sy.toFixed(1)} ${p1L.sx.toFixed(1)},${p1L.sy.toFixed(1)}`}
                fill={isNight ? '#162033' : roadType === 'highway' ? '#cbd5e1' : '#dce3ec'}
                opacity="0.6"
              />
            );
          })}

          {/* Curved outer road boundaries */}
          {curvedRoadLines.leftEdge && (
            <path d={curvedRoadLines.leftEdge} fill="none" stroke={isNight ? '#334155' : roadType === 'highway' ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" />
          )}
          {curvedRoadLines.rightEdge && (
            <path d={curvedRoadLines.rightEdge} fill="none" stroke={isNight ? '#334155' : roadType === 'highway' ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" />
          )}

          {/* Scrolling curved 3D lane dashes */}
          {roadType !== 'village' &&
            (roadType === 'highway' ? [-0.45, 0, 0.45] : [-0.36, 0.36]).map((lane, li) =>
              Array.from({ length: 9 }).map((_, k) => {
                const f0 = k * 44 - scrollDist;
                const f1 = f0 + 22;
                if (f1 < 0 || f0 > 340) return null;
                const fa = Math.max(0, f0);
                const fb = Math.min(340, f1);
                const p0 = project3D(fa, roadCenterLat(fa) + lane * 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
                const p1 = project3D(fb, roadCenterLat(fb) + lane * 96, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
                if (!p0 || !p1) return null;
                return (
                  <line
                    key={`dash-${li}-${k}`}
                    x1={p0.sx}
                    y1={p0.sy}
                    x2={p1.sx}
                    y2={p1.sy}
                    stroke={isNight ? '#475569' : roadType === 'highway' ? '#f8fafc' : '#64748b'}
                    strokeWidth={Math.max(1.4, 3.8 * p0.scale)}
                    strokeLinecap="round"
                    opacity={0.85}
                  />
                );
              }),
            )}

          {/* Scenario-specific scrolling 3D roadside props (follow road curve) */}
          {Array.from({ length: 7 }).map((_, k) => {
            const f = k * 54 - (scrollDist * 1.22) % 54;
            if (f < 4 || f > 330) return null;
            const cLat = roadCenterLat(f);
            return [-122, 122].map((lat, si) => {
              const pr = project3D(f, cLat + lat, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              if (!pr) return null;
              const s = pr.scale;
              if (roadType === 'market') {
                const colors = ['#dc2626', '#7c3aed', '#ea580c', '#2563eb', '#16a34a'];
                return (
                  <g key={`mk-${k}-${si}`} transform={`translate(${pr.sx.toFixed(1)},${pr.sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
                    <rect x="-18" y="-22" width="36" height="22" rx="2" fill="#fef3c7" stroke="#92400e" strokeWidth="1.2" />
                    <path d="M -21 -22 L -16 -32 L 16 -32 L 21 -22 Z" fill={colors[(k + si) % colors.length]} stroke="#1e293b" strokeWidth="1" />
                  </g>
                );
              }
              if (roadType === 'village' || roadType === 'cattle') {
                if (k % 2 === 0 && si === 1 && roadType === 'village') {
                  return (
                    <g key={`hut-${k}-${si}`} transform={`translate(${pr.sx.toFixed(1)},${pr.sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
                      <rect x="-16" y="-20" width="32" height="20" fill="#f5ebe0" stroke="#5c4033" strokeWidth="1.2" />
                      <polygon points="-20,-20 0,-34 20,-20" fill="#d97757" stroke="#5c4033" strokeWidth="1.2" />
                    </g>
                  );
                }
                return (
                  <g key={`tree-${k}-${si}`} transform={`translate(${pr.sx.toFixed(1)},${pr.sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
                    <rect x="-2.5" y="-12" width="5" height="12" fill="#78350f" />
                    <circle cx="0" cy="-22" r="13" fill="#65a30d" stroke="#365314" strokeWidth="1.2" />
                  </g>
                );
              }
              if (roadType === 'highway' && si === 1) {
                return (
                  <g key={`hw-${k}-${si}`} transform={`translate(${pr.sx.toFixed(1)},${pr.sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
                    <polygon points="0,-16 6,0 -6,0" fill="#f97316" stroke="#ffffff" strokeWidth="1.2" />
                  </g>
                );
              }
              return (
                <rect
                  key={`post-${k}-${si}`}
                  x={pr.sx - 2.5 * s}
                  y={pr.sy - 10 * s}
                  width={Math.max(1.5, 5 * s)}
                  height={Math.max(2, 10 * s)}
                  rx="1"
                  fill="#64748b"
                  opacity={0.55}
                />
              );
            });
          })}

          {/* Crosswalk lines in intersection */}
          {roadType === 'intersection' &&
            [-32, -19, -6, 6, 19, 32].map((lat, i) => {
              const p1 = project3D(95, lat, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              const p2 = project3D(115, lat, LW, L_HORIZON, L_GROUND, 1.9, 360, 4.4);
              if (!p1 || !p2) return null;
              return <line key={i} x1={p1.sx} y1={p1.sy} x2={p2.sx} y2={p2.sy} stroke="#cbd5e1" strokeWidth="4.5" />;
            })}

          {/* Traffic light HUD in FSD view */}
          {roadType === 'intersection' && trafficLight && (
            <g transform={`translate(${LW * 0.5}, ${L_HORIZON + 8})`}>
              <rect x="-22" y="-12" width="44" height="22" rx="11" fill="#0f172a" />
              <circle
                cx="-6"
                cy="-1"
                r="5.5"
                fill={trafficLight === 'RED' ? '#ef4444' : trafficLight === 'YELLOW' ? '#f59e0b' : '#10b981'}
              />
              {countdownSec !== undefined && (
                <text x="8" y="3" fontSize="10" fontWeight="700" fill="#e2e8f0">
                  {countdownSec}s
                </text>
              )}
            </g>
          )}

          {/* Autopilot blue driving ribbon */}
          {showPlanned && fsdPathD.ribbon && (
            <g>
              <path d={fsdPathD.ribbon} fill="url(#fsdDriveRibbon)" />
              <path
                d={fsdPathD.center}
                fill="none"
                stroke={isEmergency ? '#ef4444' : '#3b82f6'}
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.6"
              />
            </g>
          )}

          {/* Headlight projection cones (extra bright at night/fog) */}
          {(isNight || isFog || speedKph > 0) && (
            <g opacity={isNight ? 0.95 : isFog ? 0.65 : 0.45} pointerEvents="none">
              <polygon
                points={`${LW * 0.5 - 16},${L_GROUND - 42} ${LW * 0.5 - 75},${L_HORIZON + 65} ${LW * 0.5 - 5},${L_HORIZON + 65}`}
                fill="url(#headlightBeam)"
              />
              <polygon
                points={`${LW * 0.5 + 16},${L_GROUND - 42} ${LW * 0.5 + 5},${L_HORIZON + 65} ${LW * 0.5 + 75},${L_HORIZON + 65}`}
                fill="url(#headlightBeam)"
              />
            </g>
          )}

          {/* LiDAR wave ring */}
          {showLidar && (
            <ellipse
              cx={LW * 0.5}
              cy={L_GROUND - 22}
              rx="112"
              ry="26"
              fill="none"
              stroke="rgba(59,130,246,0.25)"
              strokeWidth="1.2"
              strokeDasharray="4 6"
            />
          )}

          {/* Heading-Aware 3D Actors + Detection Bounding Boxes + Distance Tags */}
          {fsdActors.map((a) => (
            <FsdActor3D
              key={a.id}
              type={a.type}
              sx={a.proj.sx}
              sy={a.proj.sy}
              scale={a.proj.scale}
              relAngle={a.relAngle}
              distM={a.proj.forward > 8 && a.proj.forward < 210 ? Math.max(1, Math.round(a.proj.forward / 13)) : undefined}
              isHazard={passingActorIds.includes(a.id)}
            />
          ))}

          {/* Animated Rain Streaks */}
          {isRain &&
            Array.from({ length: 26 }).map((_, i) => {
              const rx = ((i * 37 + tick * 7) % (LW + 40)) - 20;
              const ry = ((i * 53 + tick * 29) % LH);
              return (
                <line
                  key={'rain-' + i}
                  x1={rx}
                  y1={ry}
                  x2={rx - 5}
                  y2={ry + 16}
                  stroke="#93c5fd"
                  strokeWidth="1.1"
                  opacity="0.45"
                />
              );
            })}

          {/* Horizon Fog Fade Mask */}
          <rect x="0" y="0" width={LW} height={fogDepth} fill="url(#fsdSkyFog)" pointerEvents="none" />

          {/* Detailed 3D Rear-Chase Ego Sedan (pitch, steering roll, brake glow, turn signals) */}
          <g
            transform={`translate(${(LW * 0.5 + steerDeg * 0.85).toFixed(1)}, ${(L_GROUND - 28 + pitchY).toFixed(1)}) rotate(${steerDeg.toFixed(1)}) scale(1, ${pitchScaleY})`}
          >
            {/* Red brake light ground reflection */}
            {isBraking && <ellipse cx="0" cy="22" rx="36" ry="11" fill="rgba(239,68,68,0.28)" />}
            <ellipse cx="0" cy="22" rx="34" ry="8.5" fill="rgba(15,23,42,0.24)" />
            <rect x="-29" y="6" width="8" height="14" rx="2" fill="#090d16" />
            <rect x="21" y="6" width="8" height="14" rx="2" fill="#090d16" />
            <path
              d="M -29 14 C -31 2, -27 -15, -20 -23 C -12 -27, 12 -27, 20 -23 C 27 -15, 31 2, 29 14 C 27 19, -27 19, -29 14 Z"
              fill="url(#egoBody)"
              stroke={isEmergency ? '#ef4444' : '#1e293b'}
              strokeWidth="1.2"
            />
            <path
              d="M -18 -19 C -10 -24, 10 -24, 18 -19 L 21 -2 C 12 -5, -12 -5, -21 -2 Z"
              fill="#0f172a"
              stroke="#64748b"
              strokeWidth="0.7"
            />
            <path d="M -22 2 Q 0 -1 22 2" fill="none" stroke="#64748b" strokeWidth="1" opacity="0.7" />
            <ellipse cx="-26" cy="-10" rx="4.5" ry="2.2" fill="#1e293b" />
            <ellipse cx="26" cy="-10" rx="4.5" ry="2.2" fill="#1e293b" />
            {/* Taillight bar + amber turn indicators */}
            <path d="M -26 7 L -13 8" stroke={isBraking ? '#ff1e1e' : '#ef4444'} strokeWidth={isBraking ? '3.5' : '2.4'} strokeLinecap="round" />
            <path d="M 13 8 L 26 7" stroke={isBraking ? '#ff1e1e' : '#ef4444'} strokeWidth={isBraking ? '3.5' : '2.4'} strokeLinecap="round" />
            {turnLeft && blinkerOn && <circle cx="-25" cy="9" r="3" fill="#f59e0b" />}
            {turnRight && blinkerOn && <circle cx="25" cy="9" r="3" fill="#f59e0b" />}
            <rect x="-7" y="10" width="14" height="4" rx="1" fill="#e2e8f0" opacity="0.9" />
          </g>
        </svg>

        {/* Bottom Autopilot Telemetry Bar */}
        <div
          className={`flex items-center justify-between border-t px-4 py-2 text-xs backdrop-blur ${
            isNight ? 'border-slate-800 bg-slate-900/90 text-slate-300' : 'border-slate-200/80 bg-white/90 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-sky-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className={`text-[11px] font-bold leading-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>{scenarioName}</div>
              <div className="text-[10px] text-slate-400">
                {decisionState} · {visibleActors.length} tracked · {completion}%
              </div>
            </div>
          </div>
          <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] font-semibold text-slate-700">
            AstraPath 3D
          </span>
        </div>
      </div>

      {/* ================= RIGHT PANE: 3D TILTED NAVIGATION MAP ================= */}
      <div className="relative overflow-hidden bg-[#242c3d] lg:col-span-7">
        <svg viewBox={`0 0 ${RW} ${RH}`} className="h-full min-h-[380px] w-full select-none" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="navGroundGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#cbd5e1" />
              <stop offset="22%" stopColor="#334155" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
            <linearGradient id="navHorizonMist" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isNight ? '#0b1120' : '#dbe4f0'} stopOpacity="1" />
              <stop offset="65%" stopColor={isNight ? '#0b1120' : '#dbe4f0'} stopOpacity="0.85" />
              <stop offset="100%" stopColor={isNight ? '#0b1120' : '#dbe4f0'} stopOpacity="0" />
            </linearGradient>
            <linearGradient id="navRouteBlue" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#1d4ed8" />
              <stop offset="60%" stopColor="#2563eb" />
              <stop offset="100%" stopColor="#60a5fa" />
            </linearGradient>
          </defs>

          {/* Ground */}
          <rect
            x="0"
            y="0"
            width={RW}
            height={RH}
            fill={
              isNight
                ? '#0b1120'
                : roadType === 'village' || roadType === 'cattle'
                ? '#2d3b2f'
                : roadType === 'highway'
                ? '#0f172a'
                : 'url(#navGroundGrad)'
            }
          />

          {/* Extruded 3D Roadside Props */}
          {navBuildings.map((b, i) => {
            const stallCols = ['#dc2626', '#7c3aed', '#ea580c', '#2563eb', '#16a34a'];
            const roofCol =
              roadType === 'market'
                ? stallCols[i % stallCols.length]
                : roadType === 'village' || roadType === 'cattle'
                ? '#ca8a04'
                : '#94a3b8';
            const wallCol = roadType === 'village' || roadType === 'cattle' ? '#a16207' : '#64748b';
            return (
              <g key={i} opacity={0.9}>
                <rect x={b.sx - b.w / 2} y={b.sy - b.h} width={b.w} height={b.h} fill={wallCol} stroke="#475569" strokeWidth="0.7" />
                <polygon
                  points={`${b.sx + (b.side < 0 ? b.w / 2 : -b.w / 2)},${b.sy - b.h} ${b.sx + (b.side < 0 ? b.w / 2 + b.d : -b.w / 2 - b.d)},${b.sy - b.h + b.d * 0.6} ${b.sx + (b.side < 0 ? b.w / 2 + b.d : -b.w / 2 - b.d)},${b.sy + b.d * 0.6} ${b.sx + (b.side < 0 ? b.w / 2 : -b.w / 2)},${b.sy}`}
                  fill="#475569"
                />
                <rect x={b.sx - b.w / 2} y={b.sy - b.h} width={b.w} height={b.h * 0.28} fill={roofCol} />
              </g>
            );
          })}

          {crossRoadPoly && <path d={crossRoadPoly} fill="#364156" stroke="#64748b" strokeWidth="1.2" />}
          {mergeRampPoly && <path d={mergeRampPoly} fill="#2b374d" stroke="#94a3b8" strokeWidth="1.4" />}

          {navRoadData.roadPoly && (
            <path d={navRoadData.roadPoly} fill="#364156" stroke="#64748b" strokeWidth="1.5" />
          )}

          {/* Scrolling lane dividers (positive offset = flows toward ego puck) */}
          {navRoadData.laneLines.map((d, i) =>
            d ? (
              <path
                key={i}
                d={d}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="1.6"
                strokeDasharray="10 10"
                strokeDashoffset={scrollDist * 2.2}
                opacity="0.7"
              />
            ) : null,
          )}

          {/* Glowing Blue Route Ribbon */}
          {navRoadData.routeRibbon && (
            <g>
              <path d={navRoadData.routeRibbon} fill="url(#navRouteBlue)" opacity="0.94" />
              <path
                d={navRoadData.routeCenter}
                fill="none"
                stroke="#93c5fd"
                strokeWidth="2.2"
                strokeDasharray="7 13"
                strokeDashoffset={scrollDist * 2.4}
                strokeLinecap="round"
              />
              {navRoadData.chevrons.map((ch, idx) => (
                <path
                  key={idx}
                  d={`M ${(ch.sx - 5 * ch.scale).toFixed(1)},${(ch.sy + 3 * ch.scale).toFixed(1)} L ${ch.sx.toFixed(1)},${(ch.sy - 3 * ch.scale).toFixed(1)} L ${(ch.sx + 5 * ch.scale).toFixed(1)},${(ch.sy + 3 * ch.scale).toFixed(1)}`}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={Math.max(1.2, 2.2 * ch.scale)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.9"
                />
              ))}
            </g>
          )}

          {/* Traffic & Hazard Markers on 3D Navigation Map */}
          {navActors.map((na) => (
            <circle
              key={'nav-' + na.id}
              cx={na.proj.sx}
              cy={na.proj.sy}
              r={Math.max(3, 6.5 * na.proj.scale)}
              fill={na.isHazard ? '#ef4444' : '#e2e8f0'}
              stroke="#0f172a"
              strokeWidth="1.2"
              opacity="0.92"
            />
          ))}

          {/* Horizon Fog Fade */}
          <rect x="0" y="0" width={RW} height={R_HORIZON + 36} fill="url(#navHorizonMist)" pointerEvents="none" />

          {/* Destination Badge */}
          <g transform={`translate(${RW * 0.5}, ${R_HORIZON + 16})`}>
            <rect x="-20" y="-11" width="40" height="22" rx="11" fill="#15803d" stroke="#ffffff" strokeWidth="2" />
            <text x="0" y="3.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff">
              {remainingM}m
            </text>
          </g>

          {/* Red Navigation Arrow Puck */}
          <g transform={`translate(${RW * 0.5}, ${R_GROUND - 16})`}>
            <ellipse cx="0" cy="6" rx="17" ry="6" fill="rgba(0,0,0,0.45)" />
            <path d="M 0 -17 L 14 10 L 0 4 L -14 10 Z" fill="#ef4444" stroke="#ffffff" strokeWidth="2.2" strokeLinejoin="round" />
          </g>
        </svg>

        {/* Floating Top-Left Turn-by-Turn Card */}
        <div className="absolute left-3.5 top-3.5 w-60 rounded-xl bg-white/95 p-3 text-slate-900 shadow-lg backdrop-blur">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-800">
              <Navigation className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-xl font-bold leading-none text-slate-900">{remainingM} m</div>
              <div className="mt-1 truncate text-xs font-semibold text-slate-700">{meta.roadName}</div>
              <div className="truncate text-[10px] text-slate-500">{meta.nextTurn}</div>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-center gap-3 border-t border-slate-200 pt-2 text-xs font-bold">
            {meta.lanes.map((ln, idx) => (
              <span key={idx} className={ln === 'straight' ? 'text-blue-600' : 'text-slate-400'}>
                {ln === 'left' ? '↰' : ln === 'right' ? '↱' : '↑'}
              </span>
            ))}
          </div>
        </div>

        {/* Interactive 3D/2D & Compass Pill */}
        <div className="absolute right-3.5 top-3.5 flex flex-col items-center gap-1.5 rounded-xl bg-white/90 p-1.5 text-[10px] font-bold text-slate-700 shadow-md backdrop-blur">
          <button
            onClick={() => setNavTilt((t) => (t === '3d' ? '2d' : '3d'))}
            className="rounded-md bg-blue-600 px-2 py-0.5 text-white transition hover:bg-blue-700"
            title="Toggle 3D / 2D navigation perspective"
          >
            {navTilt.toUpperCase()}
          </button>
          <Compass className="h-4 w-4 text-slate-600" />
        </div>

        {/* Speed Callout Badge */}
        <div className="absolute right-5 top-1/2 -translate-y-1/2 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-xs font-bold text-white shadow-lg">
          <span className="mr-1 text-red-400">↑</span>
          <span className="font-mono">{speedKph} km/h</span>
        </div>

        {/* Floating Bottom-Left ETA & Trip Progress Card */}
        <div className="absolute bottom-3.5 left-3.5 w-56 rounded-xl bg-white/95 p-3 text-slate-900 shadow-lg backdrop-blur">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-base font-bold text-slate-900">{etaMins} min</span>
            <span className="text-xs font-medium text-slate-500">{remainingKm} km</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">AstraPath Navigation · {completion}%</div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-blue-600 transition-all duration-150" style={{ width: `${completion}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Heading-aware 3D actor silhouettes with dashed detection bounding boxes. */
function FsdActor3D({
  type,
  sx,
  sy,
  scale,
  relAngle,
  distM,
  isHazard,
}: {
  type: string;
  sx: number;
  sy: number;
  scale: number;
  relAngle: number;
  distM?: number;
  isHazard: boolean;
}) {
  const s = Math.max(0.28, scale * 1.18);
  const strokeCol = isHazard ? '#ef4444' : '#475569';
  const boxCol = isHazard ? '#ef4444' : type === 'pedestrian' ? '#dc2626' : type === 'pushcart' ? '#7c3aed' : '#38bdf8';
  const isOncoming = Math.abs(relAngle) > 125;
  const isCrossing = Math.abs(relAngle) >= 45 && Math.abs(relAngle) <= 125;
  const distBadge =
    distM !== undefined ? (
      <g transform="translate(0, -44)">
        <rect x="-15" y="-9" width="30" height="14" rx="4" fill={isHazard ? '#ef4444' : 'rgba(15,23,42,0.8)'} />
        <text x="0" y="1" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#ffffff">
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
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <rect x="-10" y="-30" width="20" height="36" rx="3" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.7" />
        <ellipse cx="0" cy="5" rx="8" ry="2.8" fill="rgba(15,23,42,0.18)" />
        <path d="M -3 -5 L -4 5 M 3 -5 L 4 5" stroke={isHazard ? '#dc2626' : '#475569'} strokeWidth="2.6" strokeLinecap="round" />
        <rect x="-5" y="-18" width="10" height="14" rx="4" fill={isHazard ? '#ef4444' : '#64748b'} />
        <circle cx="0" cy="-23" r="4.2" fill={isHazard ? '#fca5a5' : '#94a3b8'} />
        {distBadge}
      </g>
    );
  }

  if (type === 'motorcycle' || type === 'bicycle' || type === 'bike') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <rect x="-12" y="-28" width="24" height="36" rx="3" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.65" />
        <ellipse cx="0" cy="7" rx="9" ry="3.2" fill="rgba(15,23,42,0.2)" />
        {isCrossing ? (
          <>
            <circle cx="-8" cy="2" r="5" fill="none" stroke="#0f172a" strokeWidth="2.2" />
            <circle cx="8" cy="2" r="5" fill="none" stroke="#0f172a" strokeWidth="2.2" />
            <path d="M -8 2 L 0 -10 L 8 2" fill="none" stroke={isHazard ? '#ef4444' : '#334155'} strokeWidth="2.2" />
            <circle cx="-1" cy="-16" r="4" fill={isHazard ? '#fca5a5' : '#64748b'} />
          </>
        ) : (
          <>
            <rect x="-2.5" y="-4" width="5" height="11" rx="2" fill="#0f172a" />
            <path d="M -5 -16 L 5 -16 L 6 -3 L -6 -3 Z" fill={isHazard ? '#ef4444' : '#334155'} />
            <circle cx="0" cy="-21" r="4.2" fill={isHazard ? '#fca5a5' : '#64748b'} />
            {isOncoming && <circle cx="0" cy="-7" r="2.5" fill="#fef08a" />}
          </>
        )}
      </g>
    );
  }

  if (type === 'cattle' || type === 'animal') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <rect x="-18" y="-20" width="38" height="29" rx="3" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.7" />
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
        <rect x="-18" y="-23" width="36" height="32" rx="3" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.7" />
        <ellipse cx="0" cy="7" rx="16" ry="4" fill="rgba(15,23,42,0.2)" />
        <rect x="-14" y="-15" width="28" height="13" rx="2.5" fill={isHazard ? '#ef4444' : '#7c3aed'} stroke="#4c1d95" strokeWidth="1" />
        <rect x="-12" y="-20" width="24" height="5" rx="1.5" fill="#a78bfa" />
        <circle cx="-9" cy="3" r="4" fill="#1e293b" />
        <circle cx="9" cy="3" r="4" fill="#1e293b" />
      </g>
    );
  }

  if (type === 'auto_rickshaw' || type === 'auto') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <rect x="-17" y="-26" width="34" height="36" rx="4" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.65" />
        <ellipse cx="0" cy="9" rx="18" ry="5" fill="rgba(15,23,42,0.22)" />
        <rect x="-13" y="-22" width="26" height="28" rx="6" fill={isHazard ? '#ef4444' : '#16a34a'} stroke="#14532d" strokeWidth="1.1" />
        <path d="M -11 -22 L 11 -22 L 12 -10 L -12 -10 Z" fill="#facc15" />
        <rect x="-9" y="-8" width="18" height="8" rx="1.5" fill="#0f172a" />
        <circle cx="-9" cy="3" r="2.2" fill={isOncoming ? '#fef08a' : '#ef4444'} />
        <circle cx="9" cy="3" r="2.2" fill={isOncoming ? '#fef08a' : '#ef4444'} />
      </g>
    );
  }

  if (type === 'truck' || type === 'bus') {
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
        <rect x="-29" y="-40" width="58" height="53" rx="4" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.65" />
        <ellipse cx="0" cy="11" rx="30" ry="7" fill="rgba(15,23,42,0.24)" />
        <rect x="-24" y="2" width="8" height="9" rx="2" fill="#0f172a" />
        <rect x="16" y="2" width="8" height="9" rx="2" fill="#0f172a" />
        <rect x="-25" y="-36" width="50" height="42" rx="4" fill="#cbd5e1" stroke={strokeCol} strokeWidth="1.4" />
        <rect x="-22" y="-33" width="44" height="10" rx="2" fill="#e2e8f0" />
        <rect x="-20" y="-20" width="40" height="16" rx="2" fill="#334155" />
        <rect x="-22" y="1" width="9" height="3" fill={isOncoming ? '#fef08a' : '#ef4444'} />
        <rect x="13" y="1" width="9" height="3" fill={isOncoming ? '#fef08a' : '#ef4444'} />
      </g>
    );
  }

  // Heading-aware sedan (side profile when crossing, headlights when oncoming, taillights when ahead)
  if (isCrossing) {
    const flip = relAngle > 0 ? 1 : -1;
    return (
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${(s * flip).toFixed(2)}, ${s.toFixed(2)})`}>
        <rect x="-28" y="-20" width="56" height="31" rx="4" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.65" />
        <ellipse cx="0" cy="9" rx="26" ry="5" fill="rgba(15,23,42,0.22)" />
        <path d="M -25 4 L -23 -6 L -12 -15 L 10 -15 L 22 -5 L 25 4 Z" fill={isHazard ? '#fca5a5' : '#cbd5e1'} stroke={strokeCol} strokeWidth="1.2" />
        <path d="M -10 -13 L 8 -13 L 16 -5 L -15 -5 Z" fill="#1e293b" />
        <circle cx="-14" cy="5" r="4.5" fill="#0f172a" />
        <circle cx="14" cy="5" r="4.5" fill="#0f172a" />
      </g>
    );
  }

  return (
    <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)}) scale(${s.toFixed(2)})`}>
      <rect x="-25" y="-26" width="50" height="38" rx="4" fill="none" stroke={boxCol} strokeWidth="1.1" strokeDasharray="3 2" opacity="0.65" />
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
      <rect x="-18" y="1" width="7" height="3" rx="1" fill={isOncoming ? '#fef08a' : '#ef4444'} />
      <rect x="11" y="1" width="7" height="3" rx="1" fill={isOncoming ? '#fef08a' : '#ef4444'} />
      {distBadge}
    </g>
  );
}
