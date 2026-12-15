import { useState } from 'react';
import { useSim } from '../store/SimContext';
import { Card, Badge, StatPill } from '../components/ui';
import { RoadSim } from '../components/RoadSim';
import { BarChart, EmptyChart, LineChart } from '../components/charts';
import { SAFETY_COLORS, formatMs, fmt, formatEnumLabel } from '../lib/ui';

const TYPE_COLOR: Record<string, string> = {
  keep_lane: '#10b981',
  left_lane_change: '#0284c7',
  right_lane_change: '#0284c7',
  slow_stop: '#d97706',
  emergency: '#ef4444',
  overtake: '#7c3aed',
  merge: '#ea580c',
};

export function PlanningPage() {
  const { frame, metrics } = useSim();
  const [hoveredCandId, setHoveredCandId] = useState<string | null>(null);
  const [pinnedCandId, setPinnedCandId] = useState<string | null>(null);
  const [showInfeasible, setShowInfeasible] = useState(true);
  const [showLabels, setShowLabels] = useState(true);

  const ego = frame?.ego;
  const cands = [...(frame?.candidates ?? [])].sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return a.cost - b.cost;
  });
  const selectedId = frame?.selectedTrajectoryId;
  const activeInspectId = hoveredCandId ?? pinnedCandId ?? selectedId;
  const inspectedCand = frame?.candidates.find((c) => c.id === activeInspectId);
  const costs = metrics?.series?.trajectoryCost;
  const latency = metrics?.series?.planningLatency;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-txt-main">Adaptive Path Planning</h1>
        <p className="text-sm text-muted">
          Multi-candidate trajectory manifold with safety-weighted cost evaluation &amp; interactive candidate inspection
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatPill label="Candidates/tick" value={cands.length} color="#2563eb" />
        <StatPill label="Replans" value={frame?.replans.length ?? 0} color="#7c3aed" />
        <StatPill label="Planning latency" value={frame?.currentTrajectory ? formatMs(frame.currentTrajectory.planningLatencyMs) : '—'} color="#d97706" />
        <StatPill label="Mean steer rate" value={metrics ? fmt(metrics.meanSteerRate, 1) : '—'} unit="°/s" color="#10b981" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-4">
          <Card
            title="Candidate manifold & selected trajectory"
            right={
              <div className="flex items-center gap-3 text-xs text-txt-dim">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={showInfeasible} onChange={(e) => setShowInfeasible(e.target.checked)} className="accent-blue-600" />
                  <span>Infeasible</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} className="accent-blue-600" />
                  <span>Actor labels</span>
                </label>
              </div>
            }
            bodyPad={false}
          >
            {frame ? (
              <RoadSim
                frame={frame}
                height={460}
                showCandidates
                showInfeasible={showInfeasible}
                highlightedCandidateId={hoveredCandId ?? pinnedCandId}
                showPredictions={false}
                showLabels={showLabels}
              />
            ) : (
              <div className="flex h-[460px] items-center justify-center text-sm text-muted">No frame.</div>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Cost trend (selected candidate)">
              {costs && costs.length > 1 ? (
                <LineChart series={costs} color="#0ea5e9" height={175} label="Trajectory cost" yMin={0} valueFormatter={(v) => v.toFixed(2)} />
              ) : (
                <EmptyChart label="cost" height={175} />
              )}
            </Card>
            <Card title="Planning latency">
              {latency && latency.length > 1 ? (
                <LineChart series={latency} color="#f59e0b" height={175} label="Latency" valueFormatter={(v) => `${v.toFixed(2)} ms`} yMin={0} />
              ) : (
                <EmptyChart label="latency (ms)" height={175} />
              )}
            </Card>
          </div>
        </div>

        <div className="space-y-4">
          <Card
            title="Candidate evaluation (hover/click to inspect)"
            right={
              pinnedCandId && (
                <button
                  onClick={() => setPinnedCandId(null)}
                  className="text-[10px] font-semibold text-neon hover:underline"
                >
                  Clear pin
                </button>
              )
            }
            bodyPad={false}
          >
            <table className="tbl w-full">
              <thead>
                <tr className="border-b border-stroke">
                  <th className="p-2">Strategy</th>
                  <th className="p-2">Cost</th>
                  <th className="p-2">Clear</th>
                  <th className="p-2">Risk</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {cands.slice(0, 9).map((c) => {
                  const isSel = c.id === selectedId;
                  const isPinned = c.id === pinnedCandId;
                  return (
                    <tr
                      key={c.id}
                      onMouseEnter={() => setHoveredCandId(c.id)}
                      onMouseLeave={() => setHoveredCandId(null)}
                      onClick={() => setPinnedCandId((p) => (p === c.id ? null : c.id))}
                      className={`cursor-pointer border-b border-stroke/40 transition-colors last:border-0 ${
                        isPinned
                          ? 'bg-amber-500/15'
                          : isSel
                          ? 'bg-neon/10'
                          : 'hover:bg-panel-2/70'
                      }`}
                    >
                      <td className="p-2">
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block h-2 w-2 rounded-full" style={{ background: TYPE_COLOR[c.type] ?? '#64748b' }} />
                          <span className="text-xs font-medium">{c.label}</span>
                        </span>
                      </td>
                      <td className="p-2 font-mono font-semibold text-neon">
                        {c.feasible ? fmt(c.cost, 2) : <span className="text-danger">INFEASIBLE</span>}
                      </td>
                      <td className="p-2 font-mono text-xs">{Number.isFinite(c.minClearance) ? `${fmt(c.minClearance, 1)}m` : '∞'}</td>
                      <td className="p-2"><Badge color={SAFETY_COLORS[c.riskLevel]} className="!text-[8px]">{c.riskLevel}</Badge></td>
                      <td className="p-2">
                        {isSel ? <Badge color="#10b981" dot>selected</Badge> : !c.feasible ? <Badge color="#ef4444">INFEASIBLE</Badge> : null}
                      </td>
                    </tr>
                  );
                })}
                {cands.length === 0 && <tr><td colSpan={5} className="p-4 text-sm text-muted">Start a simulation to view candidate trajectories.</td></tr>}
              </tbody>
            </table>
          </Card>

          <Card title={`Cost breakdown — ${inspectedCand?.label ?? 'selected'}`} bodyPad={false}>
            <div className="p-4">
              {inspectedCand ? (
                <BarChart
                  height={155}
                  decimals={2}
                  data={[
                    { label: 'safety', value: inspectedCand.safetyCost, color: '#ef4444' },
                    { label: 'clearance', value: inspectedCand.clearanceCost, color: '#10b981' },
                    { label: 'smooth', value: inspectedCand.smoothnessCost, color: '#0284c7' },
                    { label: 'deviation', value: inspectedCand.deviationCost, color: '#d97706' },
                    { label: 'efficiency', value: inspectedCand.efficiencyCost, color: '#7c3aed' },
                  ]}
                />
              ) : (
                <EmptyChart label="cost breakdown" height={155} />
              )}
            </div>
          </Card>

          <Card title="Command output" bodyPad={false}>
            <div className="p-4 font-mono text-sm">
              <div className="flex justify-between py-1"><span className="text-muted">steering</span><span className="font-semibold text-txt-main">{ego ? `${fmt((ego.steering * 180) / Math.PI, 2)}°` : '—'}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">throttle</span><span className="font-semibold text-emerald-600">{ego ? fmt(ego.throttle * 100, 0) + '%' : '—'}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">brake</span><span className="font-semibold text-red-600">{ego ? fmt(ego.brake * 100, 0) + '%' : '—'}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">plan type</span><span className="text-txt-main">{formatEnumLabel(frame?.currentTrajectory?.type)}</span></div>
              <div className="flex justify-between py-1"><span className="text-muted">replanned</span><span className="font-semibold text-amber-600">{frame?.currentTrajectory?.fromReplan ? 'yes' : 'no'}</span></div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
