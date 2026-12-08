import { Link } from 'react-router-dom';
import { useSim } from '../store/SimContext';
import { RoadSim } from '../components/RoadSim';
import { Card, StatPill, Badge } from '../components/ui';
import { EventLog } from '../components/EventLog';
import { Gauge, LineChart, EmptyChart } from '../components/charts';
import {
  SAFETY_COLORS,
  SAFETY_LEVELS,
  CLASS_LABELS,
  CLASS_COLORS,
  formatTtc,
  formatKmh,
  fmt,
} from '../lib/ui';

export function DashboardPage() {
  const { frame, metrics } = useSim();
  const ego = frame?.ego;

  const topRisks = [...(frame?.risks ?? [])].sort((a, b) => a.ttc - b.ttc).slice(0, 5);
  const speeds = metrics?.series?.speed;
  const minTtcSeries = metrics?.series?.ttc;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-txt-main">Mission Overview</h1>
          <p className="text-sm text-muted">
            Adaptive path planning &amp; collision avoidance · unstructured Indian roads
          </p>
        </div>
        <Link to="/simulation" className="rounded-lg border border-blue-600 bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700">
          Open Simulation Console →
        </Link>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <StatPill label="Ego speed" value={ego ? fmt(ego.speedKmh, 1) : '—'} unit="km/h" color="#2563eb" pulse={!!ego} />
        <StatPill label="Sim time" value={frame ? fmt(frame.clock / 1000, 1) : '—'} unit="s" color="#0284c7" />
        <StatPill label="Safety state" value={frame ? SAFETY_LEVELS[frame.safetyState] : '—'} color={SAFETY_COLORS[frame?.safetyState ?? 'SAFE']} />
        <StatPill label="Min TTC" value={metrics ? formatTtc(metrics.minTTC ?? Infinity) : '∞'} color="#d97706" />
        <StatPill label="Replans" value={metrics ? metrics.replanCount : frame?.replans.length ?? 0} color="#7c3aed" />
        <StatPill label="Collisions" value={metrics ? metrics.collisions : '—'} color="#ef4444" />
      </div>

      {/* Core Problem vs. Adaptive Solution Blueprint */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stroke pb-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-blue-600">Architecture Comparison</span>
            <h2 className="text-base font-bold text-txt-main">
              Baseline Lane-Following vs. Adaptive Drivable-Space Planning
            </h2>
          </div>
          <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            Closed-Loop Indian Road Autonomy
          </div>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-red-600">Traditional AV Approach (Fails in India)</span>
            <p className="mt-1 text-xs text-muted leading-relaxed">
              Assumes clear lane markings, proper traffic lights, strict lane discipline, and predictable motion. When facing unmarked village roads, cattle, weaving auto-rickshaws, and jaywalkers, traditional lane-following breaks down.
            </p>
            <div className="mt-2 font-mono text-[10px] text-txt-dim">
              Lane Detection ➔ Lane Following ➔ Fixed Rigid Path ➔ <span className="text-red-600 font-bold">Failure</span>
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Our Adaptive Approach (The Brain)</span>
            <p className="mt-1 text-xs text-txt-dim leading-relaxed">
              Never asks <span className="text-txt-main font-semibold">"Which lane should I follow?"</span> Instead asks: <span className="text-blue-700 font-semibold">"Which part of the road is currently safe to drive through right now?"</span> Dynamically perceives, predicts 2–3s motion, plans safe paths, and replans in real time.
            </p>
            <div className="mt-2 font-mono text-[10px] text-blue-700 font-medium">
              Sense ➔ Fuse &amp; Track ➔ Predict ➔ Risk (TTC) ➔ 9-Candidate Planner ➔ Control
            </div>
          </div>
        </div>

        {/* 7-Step Pipeline Strip */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7 text-center">
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 1 · Sense</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">Camera·LiDAR·Radar</div>
            <div className="text-[9px] text-muted">10 actor classes</div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 2 · Predict</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">2–3s Forecast</div>
            <div className="text-[9px] text-muted">Erratic swerves</div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 3 · Space</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">Drivable Area</div>
            <div className="text-[9px] text-muted">Dynamic safe zone</div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 4 · Plan</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">Candidate Paths</div>
            <div className="text-[9px] text-muted">9 lateral-offset curves</div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 5 · Decide</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">Risk State Machine</div>
            <div className="text-[9px] text-muted">Cruise / Yield / Brake</div>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/80 p-2">
            <div className="text-[9px] font-bold uppercase text-blue-600">Step 6 · Control</div>
            <div className="text-[11px] font-semibold text-txt-main mt-0.5">Pure-Pursuit + P</div>
            <div className="text-[9px] text-muted">Steering &amp; speed cap</div>
          </div>
          <div className="rounded border border-emerald-300 bg-emerald-50 p-2">
            <div className="text-[9px] font-bold uppercase text-emerald-700">Step 7 · Replan</div>
            <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">TTC Trigger</div>
            <div className="text-[9px] text-muted">20 Hz closed-loop</div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Center: road view */}
        <div className="lg:col-span-2">
          <Card title="Live topological view — ego frame" right={<Badge dot color="#00ffa3">live</Badge>} bodyPad={false}>
            {frame ? (
              <RoadSim frame={frame} height={430} />
            ) : (
              <div className="flex h-[430px] items-center justify-center text-sm text-muted">
                Awaiting telemetry — start the simulation from the Simulation console.
              </div>
            )}
          </Card>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Card title="Speed profile">
              {speeds && speeds.length > 1 ? (
                <LineChart series={speeds} color="#00e5ff" label="Speed" valueFormatter={(v) => `${v.toFixed(1)} m/s`} yMin={0} />
              ) : (
                <EmptyChart label="speed" />
              )}
            </Card>
            <Card title="Time-to-collision envelope">
              {minTtcSeries && minTtcSeries.length > 1 ? (
                <LineChart series={minTtcSeries} color="#ffb020" label="Min TTC" valueFormatter={(v) => `${v.toFixed(2)}s`} />
              ) : (
                <EmptyChart label="min ttc" />
              )}
            </Card>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          <Card title="Immediate threats" bodyPad={false}>
            {topRisks.length === 0 ? (
              <div className="p-4 text-sm text-muted">No active threats. All clear.</div>
            ) : (
              <table className="tbl w-full">
                <thead>
                  <tr className="border-b border-stroke px-0 py-2">
                    <th className="p-2">Object</th>
                    <th className="p-2">Dist</th>
                    <th className="p-2">TTC</th>
                    <th className="p-2">Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {topRisks.map((r) => {
                    const col = CLASS_COLORS[r.classification] ?? '#8b95a7';
                    return (
                      <tr key={r.trackId} className="border-b border-stroke/40 last:border-0">
                        <td className="p-2">
                          <span className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ background: col }} />
                            {CLASS_LABELS[r.classification] ?? r.classification}
                          </span>
                        </td>
                        <td className="p-2 font-mono">{fmt(r.distance, 1)}m</td>
                        <td className="p-2 font-mono" style={{ color: SAFETY_COLORS[r.level] }}>{formatTtc(r.ttc)}</td>
                        <td className="p-2">
                          <Badge color={SAFETY_COLORS[r.level]}>{r.level}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Risk profile">
            <div className="flex items-center justify-around">
              <Gauge label="Collision prob." value={(frame?.risks ?? []).reduce((a, b) => Math.max(a, b.collisionProbability), 0)} max={1} color={SAFETY_COLORS[frame?.safetyState ?? 'SAFE']} suffix="" />
              <Gauge
                label="Corridor progress"
                value={
                  frame?.ego
                    ? Math.max(
                        0,
                        Math.min(
                          100,
                          Math.round(((frame.ego.position.y - (frame.startY ?? -8)) / Math.max(1, (frame.goalY ?? 96) - (frame.startY ?? -8))) * 100),
                        ),
                      )
                    : 0
                }
                max={100}
                color="#0284c7"
                suffix="%"
              />
            </div>
          </Card>

          <Card title="Event stream" bodyPad={false}>
            <div className="px-4 pb-4">
              <EventLog limit={12} height={250} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}