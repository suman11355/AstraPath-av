import { useMemo } from 'react';
import type { SimulationFrame, Vec2, CandidateTrajectory, TrajectoryPoint } from '@adaptive-av/shared';
import { CLASS_COLORS, CLASS_LABELS } from '../lib/ui';
import { TeslaCarSvg } from './TeslaCarSvg';

interface Props {
  frame: SimulationFrame;
  height?: number;
  showCandidates?: boolean;
  showInfeasible?: boolean;
  highlightedCandidateId?: string | null;
  showPredictions?: boolean;
  showSensorFov?: boolean;
  showLabels?: boolean;
}

const PX_PER_M = 6;
const LOOKAHEAD = 66;
const LOOKBACK = 24;
const HALF_WIDTH = 26;

interface Pt {
  x: number;
  y: number;
}

function toSvg(p: Pt, origin: Pt, W: number, H: number): Pt {
  const sx = ((p.x + HALF_WIDTH) / (HALF_WIDTH * 2)) * W;
  const sy = ((origin.y + LOOKAHEAD - p.y) / (LOOKAHEAD + LOOKBACK)) * H;
  return { x: sx, y: sy };
}

function polyPoints(pts: Array<{ x: number; y: number }>, origin: Pt, W: number, H: number): string {
  if (pts.length === 0) return '';
  return (
    pts
      .map((p, i) => {
        const q = toSvg(p, origin, W, H);
        return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

function drawDims(cls: string): { w: number; h: number } {
  switch (cls) {
    case 'bus':
      return { w: 2.6, h: 11 };
    case 'truck':
      return { w: 2.4, h: 8.5 };
    case 'auto_rickshaw':
      return { w: 1.6, h: 2.9 };
    case 'motorcycle':
      return { w: 0.9, h: 2 };
    case 'bicycle':
      return { w: 0.7, h: 1.7 };
    case 'pedestrian':
      return { w: 0.6, h: 0.6 };
    case 'cattle':
      return { w: 1.3, h: 2.4 };
    case 'pushcart':
      return { w: 1.2, h: 1.6 };
    case 'pothole':
      return { w: 2.2, h: 2.2 };
    default:
      return { w: 2, h: 4.5 };
  }
}

export function RoadSim({
  frame,
  height = 560,
  showCandidates = true,
  showInfeasible = true,
  highlightedCandidateId = null,
  showPredictions = true,
  showSensorFov = true,
  showLabels = false,
}: Props) {
  const W = 560;
  const H = height;

  const origin = useMemo<Pt>(() => ({ x: 0, y: frame.ego?.position.y ?? 0 }), [frame.ego?.position.y]);
  const ego = frame.ego;

  const scaleVecs = (pts: Vec2[]): Pt[] => pts as Pt[];
  const wp = (p: { x: number; y: number }) => toSvg(p, origin, W, H);

  // Curved road polygon from lane edges
  const roadPolys = (frame.lanes ?? []).map((lane) => {
    const left = [...(lane.edges?.[0] ?? [])];
    const right = [...(lane.edges?.[1] ?? [])].reverse();
    const pts = [...left, ...right];
    const d = pts.length >= 4 ? polyPoints(pts as Vec2[], origin, W, H) : '';
    return { lane, d };
  });

  // candidate trajectories
  const candidates = (frame.candidates ?? []).filter(
    (c) => c.points.length > 1 && c.id !== frame.selectedTrajectoryId && (showInfeasible || c.feasible !== false),
  );
  const selected = frame.candidates?.find((c) => c.id === frame.selectedTrajectoryId);

  const fovColor = '#2563eb';

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800/80 bg-[#0b1120]" style={{ height: H }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="roadfill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#151f32" />
          </linearGradient>
          <linearGradient id="teslaPath" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#2563eb" />
            <stop offset="60%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#22d3ee" />
          </linearGradient>
          <radialGradient id="safeZone" cx="50%" cy="50%" r="50%">
            <stop offset="60%" stopColor="rgba(16,185,129,0.18)" />
            <stop offset="100%" stopColor="rgba(16,185,129,0)" />
          </radialGradient>
          <radialGradient id="warnZone" cx="50%" cy="50%" r="50%">
            <stop offset="60%" stopColor="rgba(217,119,6,0.22)" />
            <stop offset="100%" stopColor="rgba(217,119,6,0)" />
          </radialGradient>
          <radialGradient id="critZone" cx="50%" cy="50%" r="50%">
            <stop offset="55%" stopColor="rgba(239,68,68,0.30)" />
            <stop offset="100%" stopColor="rgba(239,68,68,0)" />
          </radialGradient>
          <radialGradient id="potholeGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#090d16" />
            <stop offset="70%" stopColor="#1e293b" />
            <stop offset="90%" stopColor="#334155" />
            <stop offset="100%" stopColor="#ef4444" />
          </radialGradient>
          <filter id="glow"><feGaussianBlur stdDeviation="2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>

        {frame.zones?.map((z) => (
          <circle
            key={z.id}
            cx={wp({ x: z.center.x, y: z.center.y }).x}
            cy={wp({ x: z.center.x, y: z.center.y }).y}
            r={z.radius * PX_PER_M}
            fill={z.kind === 'critical' ? 'url(#critZone)' : z.kind === 'warning' ? 'url(#warnZone)' : 'url(#safeZone)'}
          />
        ))}

        {roadPolys.map(({ lane, d }) =>
          d ? (
            <path key={lane.id} d={d} fill="url(#roadfill)" stroke="#334155" strokeWidth="1.5" />
          ) : null,
        )}

        {/* Tesla FSD subtle distance arcs around ego */}
        {ego && (() => {
          const ep = wp({ x: ego.position.x, y: ego.position.y });
          return (
            <g opacity={0.22} pointerEvents="none">
              <circle cx={ep.x} cy={ep.y} r={14 * PX_PER_M} fill="none" stroke="#38bdf8" strokeWidth="0.9" strokeDasharray="4 6" />
              <circle cx={ep.x} cy={ep.y} r={28 * PX_PER_M} fill="none" stroke="#38bdf8" strokeWidth="0.8" strokeDasharray="3 8" />
            </g>
          );
        })()}

        {/* sensor FOV wedge */}
        {showSensorFov && ego && (
          <g opacity={0.85}>
            {([
              { deg: 25, range: 65, color: fovColor, spread: 3 },
              { deg: 0, range: 40, color: '#10b981', spread: 2 },
              { deg: -20, range: 80, color: '#7c3aed', spread: 3 },
            ] as const).map((f, i) => {
              const cp = wp({ x: ego.position.x, y: ego.position.y });
              const horizontalHalf = Math.tan((i === 0 ? 35 : i === 1 ? 45 : 60) * (Math.PI / 180)) * f.range;
              const base = [
                { x: ego.position.x, y: ego.position.y },
                { x: ego.position.x - horizontalHalf, y: ego.position.y + f.range },
                { x: ego.position.x + horizontalHalf, y: ego.position.y + f.range },
              ].map((p) => wp(p as Vec2));
              return (
                <polygon
                  key={i}
                  points={base.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                  fill={f.color}
                  opacity={0.05 + i * 0.03}
                />
              );
            })}
          </g>
        )}

        {/* predictions */}
        {showPredictions &&
          (frame.predictions ?? []).map((p) => {
            const pts = p.waypoints.map((w) => wp(w));
            const err = Math.max(0.1, 1 - p.confidence);
            const d = pts.map((q, i) => `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');
            return <path key={`pred-${p.trackId}`} d={d} fill="none" stroke="#7c5cff" strokeWidth="1.2" strokeDasharray="2 3" opacity={0.55} />;
          })}

        {/* candidate trajectories (color-coded by risk/feasibility + highlight support) */}
        {showCandidates &&
          candidates.map((c) => {
            const d = trajPath(c, origin, W, H);
            const isHighlighted = highlightedCandidateId === c.id;
            const col = !c.feasible
              ? '#ef4444'
              : c.riskLevel === 'CRITICAL'
              ? '#ef4444'
              : c.riskLevel === 'WARNING'
              ? '#f59e0b'
              : c.riskLevel === 'CAUTION'
              ? '#a78bfa'
              : '#38bdf8';
            const endPt = wp(c.points[c.points.length - 1]);
            return (
              <g key={c.id} opacity={isHighlighted ? 1 : highlightedCandidateId ? 0.25 : c.feasible ? 0.58 : 0.32}>
                <path
                  d={d}
                  fill="none"
                  stroke={isHighlighted ? '#facc15' : col}
                  strokeWidth={isHighlighted ? 3 : 1.7}
                  strokeDasharray={!c.feasible ? '3 4' : isHighlighted ? undefined : '5 4'}
                  strokeLinecap="round"
                  filter={isHighlighted ? 'url(#glow)' : undefined}
                />
                <circle
                  cx={endPt.x}
                  cy={endPt.y}
                  r={isHighlighted ? 4 : 2.3}
                  fill={isHighlighted ? '#facc15' : col}
                />
                {isHighlighted && (
                  <g transform={`translate(${endPt.x.toFixed(1)}, ${(endPt.y - 12).toFixed(1)})`}>
                    <rect x="-42" y="-11" width="84" height="16" rx="4" fill="rgba(15,23,42,0.92)" stroke="#facc15" strokeWidth="1" />
                    <text x="0" y="0" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#fef08a">
                      {c.label} · {c.cost.toFixed(1)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

        {/* replan before/after traces */}
        {(frame.replans ?? []).slice(-2).map((r, idx) => {
          if (!r.before || r.before.length < 2) return null;
          const dBefore = tracePath(r.before, origin, W, H);
          const dAfter = r.after?.length > 1 ? tracePath(r.after, origin, W, H) : '';
          return (
            <g key={r.id}>
              <path d={dBefore} fill="none" stroke="#ff4d6d" strokeWidth="1.4" strokeDasharray="6 3" opacity={0.8} />
              {dAfter && <path d={dAfter} fill="none" stroke="#00ffa3" strokeWidth="1.4" opacity={0.8} />}
            </g>
          );
        })}

        {/* selected trajectory — glowing drive corridor + waypoint nodes */}
        {selected && selected.points.length > 1 && (
          <g>
            <path d={tracePathPts(selected.points, origin, W, H)} fill="none" stroke="#2563eb" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" opacity={0.22} />
            <path d={tracePathPts(selected.points, origin, W, H)} fill="none" stroke="url(#teslaPath)" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" filter="url(#glow)" opacity={0.98} />
            {selected.points.slice(1).map((pt, idx) => {
              const spt = wp(pt);
              const isTip = idx === selected.points.length - 2;
              return (
                <circle
                  key={`sel-pt-${idx}`}
                  cx={spt.x}
                  cy={spt.y}
                  r={isTip ? 4.2 : 2.1}
                  fill={isTip ? '#22d3ee' : '#e0f2fe'}
                  stroke="#0f172a"
                  strokeWidth="0.9"
                />
              );
            })}
          </g>
        )}

        {/* actors */}
        {(frame.actors ?? []).map((a) => {
          const c = wp({ x: a.position.x, y: a.position.y });
          const dims = drawDims(a.class);
          const wpx = dims.w * PX_PER_M;
          const hpx = dims.h * PX_PER_M;
          const col = CLASS_COLORS[a.class] ?? '#8b95a7';
          const heading = a.isEgo ? a.heading : a.heading;
          const deg = (heading * 180) / Math.PI - 90;

          if (a.class === 'pothole') {
            return (
              <g key={a.id} transform={`translate(${c.x.toFixed(1)},${c.y.toFixed(1)})`}>
                {/* Danger pulse perimeter ring */}
                <ellipse rx={wpx * 0.85} ry={hpx * 0.75} fill="rgba(239,68,68,0.18)" stroke="#ef4444" strokeWidth="1.6" strokeDasharray="4 3" />
                {/* Inner asphalt crater */}
                <ellipse rx={wpx * 0.55} ry={hpx * 0.48} fill="url(#potholeGrad)" stroke="#b91c1c" strokeWidth="2" filter="url(#glow)" />
                {/* Depth fissure / crater lines */}
                <path d={`M ${-wpx * 0.3} ${-hpx * 0.1} L 0 ${hpx * 0.15} L ${wpx * 0.28} ${-hpx * 0.05}`} stroke="#94a3b8" strokeWidth="1.4" fill="none" />
                <path d={`M ${-wpx * 0.15} ${hpx * 0.1} L ${wpx * 0.1} ${-hpx * 0.2}`} stroke="#64748b" strokeWidth="1.2" fill="none" />
                {/* Warning label */}
                <text x={0} y={-hpx * 0.85} textAnchor="middle" fontSize="9" fontWeight="800" fill="#ef4444" className="select-none tracking-wider">
                  POTHOLE
                </text>
              </g>
            );
          }

          if (a.isEgo) {
            const egoDeg = 90 - (heading * 180) / Math.PI;
            const isBraking = frame.drivingState === 'EMERGENCY_BRAKE' || frame.ego.brake > 0.25;
            return (
              <g key={a.id} transform={`translate(${c.x.toFixed(1)},${c.y.toFixed(1)}) rotate(${egoDeg.toFixed(1)})`}>
                <TeslaCarSvg width={24} height={46} braking={isBraking} autopilot={frame.running} showBeams />
              </g>
            );
          }

          return (
            <g key={a.id} transform={`translate(${c.x.toFixed(1)},${c.y.toFixed(1)}) rotate(${deg.toFixed(1)})`}>
              <rect
                x={-wpx / 2}
                y={-hpx / 2}
                width={wpx}
                height={hpx}
                rx={a.class === 'pedestrian' ? 4 : 3.5}
                fill={col}
                opacity={a.class === 'pedestrian' || a.class === 'cattle' ? 0.9 : 0.96}
                stroke="#0f172a"
                strokeWidth={1.1}
              />
              {showLabels && (
                <text x={0} y={-hpx / 2 - 3} textAnchor="middle" fontSize="8" fill="#cbd5e1">
                  {CLASS_LABELS[a.class]}
                </text>
              )}
            </g>
          );
        })}

        {/* fused detection markers */}
        {(frame.fused ?? []).map((t) => {
          const c = wp({ x: t.position.x, y: t.position.y });
          return (
            <g key={`fus-${t.id}`}>
              <circle cx={c.x} cy={c.y} r="3" fill="none" stroke="#00ffa3" strokeWidth="1.2" opacity={0.9} />
              <text x={c.x + 5} y={c.y - 4} fontSize="7.5" fill="#00ffa3" opacity={0.8}>
                {t.id}
              </text>
            </g>
          );
        })}

        {/* Speed HUD */}
        {ego && (
          <g>
            <rect x={10} y={10} width={156} height={28} rx={8} fill="rgba(15,23,42,0.85)" stroke="rgba(56,189,248,0.35)" strokeWidth="1" />
            <text x={20} y={28} fontSize="11" fill="#38bdf8" fontWeight={700} className="select-none">
              ASTRAPATH · {ego.speedKmh.toFixed(1)} km/h
            </text>
          </g>
        )}
      </svg>

      {/* Legend overlay */}
      <div className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap gap-2.5 rounded-lg bg-slate-950/70 px-2.5 py-1 text-[9px] uppercase tracking-wider text-slate-300 backdrop-blur">
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#22d3ee]" />selected</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />safe cand</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" />caution/warn</span>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#ef4444]" />infeasible/risk</span>
      </div>
    </div>
  );
}

function trajPath(c: CandidateTrajectory, origin: Pt, W: number, H: number): string {
  return c.points.map((p, i) => {
    const q = toSvg(p, origin, W, H);
    return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  }).join(' ');
}

function tracePath(pts: TrajectoryPoint[] | Vec2[], origin: Pt, W: number, H: number): string {
  return pts.map((p, i) => {
    const q = toSvg({ x: p.x, y: p.y }, origin, W, H);
    return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  }).join(' ');
}

function tracePathPts(pts: TrajectoryPoint[], origin: Pt, W: number, H: number): string {
  return tracePath(pts, origin, W, H);
}