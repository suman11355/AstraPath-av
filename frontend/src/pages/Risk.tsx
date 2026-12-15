import { useSim } from '../store/SimContext';
import { Card, Badge, StatPill } from '../components/ui';
import { Gauge, EmptyChart, LineChart, BarChart } from '../components/charts';
import { RoadSim } from '../components/RoadSim';
import { CLASS_COLORS, CLASS_LABELS, SAFETY_COLORS, formatTtc, fmt } from '../lib/ui';

export function RiskPage() {
  const { frame, metrics } = useSim();
  const risks = [...(frame?.risks ?? [])].sort((a, b) => a.ttc - b.ttc);
  const active = risks.filter((r) => r.level !== 'SAFE');
  const worst = risks[0];
  const critical = risks.filter((r) => r.level === 'CRITICAL').length;
  const warning = risks.filter((r) => r.level === 'WARNING').length;

  const riskSeries = metrics?.series?.risk;
  const clearanceSeries = metrics?.series?.clearance;

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-txt-main">Risk Assessment</h1>
        <p className="text-sm text-muted">Continuous TTC / collision-probability evaluation across all fused tracks inside the risk envelope</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatPill label="Overall safety" value={frame?.safetyState ?? 'SAFE'} color={SAFETY_COLORS[frame?.safetyState ?? 'SAFE']} pulse={frame?.safetyState === 'CRITICAL'} />
        <StatPill label="Critical threats" value={critical} color="#ef4444" />
        <StatPill label="Warning threats" value={warning} color="#d97706" />
        <StatPill label="Min TTC" value={worst ? formatTtc(worst.ttc) : '∞'} color="#d97706" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-4">
          <Card title="Threat matrix — emergency assessment table" bodyPad={false}>
            <table className="tbl w-full">
              <thead>
                <tr className="border-b border-stroke">
                  <th className="p-2">Track</th>
                  <th className="p-2">Class</th>
                  <th className="p-2">TTC</th>
                  <th className="p-2">Distance</th>
                  <th className="p-2">Rel. speed</th>
                  <th className="p-2">Collision prob.</th>
                  <th className="p-2">Zone</th>
                  <th className="p-2">Level</th>
                </tr>
              </thead>
              <tbody>
                {risks.slice(0, 16).map((r) => (
                  <tr key={r.trackId} className="border-b border-stroke/40 last:border-0" style={{ background: r.level === 'CRITICAL' ? 'rgba(239,68,68,0.06)' : undefined }}>
                    <td className="p-2 font-mono text-blue-600 font-semibold">#{r.trackId}</td>
                    <td className="p-2">
                      <span className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: CLASS_COLORS[r.classification] }} />
                        {CLASS_LABELS[r.classification]}
                      </span>
                    </td>
                    <td className="p-2 font-mono font-semibold" style={{ color: SAFETY_COLORS[r.level] }}>{formatTtc(r.ttc)}</td>
                    <td className="p-2 font-mono">{fmt(r.distance, 1)}m</td>
                    <td className="p-2 font-mono" style={{ color: r.relativeSpeed > 0.5 ? '#ef4444' : '#10b981' }}>{fmt(r.relativeSpeed, 1)} m/s</td>
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                          <div className="h-full rounded-full" style={{ width: `${r.collisionProbability * 100}%`, background: SAFETY_COLORS[r.level] }} />
                        </div>
                        <span className="font-mono text-[11px]">{fmt(r.collisionProbability * 100, 0)}%</span>
                      </div>
                    </td>
                    <td className="p-2"><Badge color={r.dangerZone === 'critical' ? '#ff4d6d' : r.dangerZone === 'warning' ? '#ffb020' : '#00ffa3'}>{r.dangerZone}</Badge></td>
                    <td className="p-2"><Badge color={SAFETY_COLORS[r.level]}>{r.level}</Badge></td>
                  </tr>
                ))}
                {risks.length === 0 && <tr><td colSpan={8} className="p-4 text-sm text-muted">No risks assessed.</td></tr>}
              </tbody>
            </table>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Risk envelope trend">
              {riskSeries && riskSeries.length > 1 ? (
                <LineChart
                  series={riskSeries.map((p) => ({ ...p, v: p.v * 100 }))}
                  color="#f59e0b"
                  height={190}
                  label="Collision probability"
                  valueFormatter={(v) => `${v.toFixed(0)}%`}
                  yMin={0}
                  yMax={100}
                  threshold={{ value: 60, label: 'CRITICAL 60%', color: '#ef4444' }}
                />
              ) : (
                <EmptyChart label="risk index" height={190} />
              )}
            </Card>
            <Card title="Minimum clearance envelope">
              {clearanceSeries && clearanceSeries.length > 1 ? (
                <LineChart
                  series={clearanceSeries}
                  color="#0ea5e9"
                  height={190}
                  label="Min clearance"
                  valueFormatter={(v) => `${v.toFixed(1)} m`}
                  yMin={0}
                  threshold={{ value: 5, label: '5m BUFFER', color: '#f59e0b' }}
                />
              ) : (
                <EmptyChart label="clearance" height={190} />
              )}
            </Card>
          </div>
        </div>

        <div className="space-y-4">
          <Card title="Risk gauges" bodyPad={false}>
            <div className="grid grid-cols-3 gap-1 p-3">
              <Gauge label="Collision prob." value={(worst?.collisionProbability ?? 0) * 100} max={100} color={SAFETY_COLORS[worst?.level ?? 'SAFE']} suffix="%" />
              <Gauge label="Nearest obj" value={worst ? Math.round(Math.min(worst.distance, 20)) : 20} max={20} color="#10b981" suffix="m" />
              <Gauge label="Active threats" value={active.length} max={6} color="#f59e0b" suffix="obj" />
            </div>
          </Card>

          <Card title="Track risk distribution">
            <BarChart
              height={130}
              data={[
                { label: 'Safe', value: risks.filter((r) => r.level === 'SAFE').length, color: '#10b981' },
                { label: 'Caution', value: risks.filter((r) => r.level === 'CAUTION').length, color: '#0284c7' },
                { label: 'Warning', value: risks.filter((r) => r.level === 'WARNING').length, color: '#f59e0b' },
                { label: 'Critical', value: risks.filter((r) => r.level === 'CRITICAL').length, color: '#ef4444' },
              ]}
            />
          </Card>

          <Card title="Highest-risk reason trace" bodyPad={false}>
            <div className="p-4">
              {worst ? (
                <ol className="list-inside list-decimal space-y-1.5 text-sm text-txt-dim">
                  {worst.reason.slice(0, 6).map((reason, i) => <li key={i}>{reason}</li>)}
                </ol>
              ) : (
                <div className="text-sm text-muted">No threats — reasons empty.</div>
              )}
            </div>
          </Card>

          <Card title="Safety zones overlay" bodyPad={false}>
            {frame ? (
              <RoadSim frame={frame} height={260} showCandidates={false} showPredictions={false} />
            ) : (
              <div className="flex h-[260px] items-center justify-center text-sm text-muted">No frame.</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}