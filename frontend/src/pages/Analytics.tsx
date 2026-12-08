import { useSim } from '../store/SimContext';
import { Card, StatPill, Badge } from '../components/ui';
import { LineChart, EmptyChart, BarChart } from '../components/charts';
import { formatKmh, formatTtc, fmt } from '../lib/ui';
import type { SimRunSummary } from '@adaptive-av/shared';

const OUTCOME_COLOR: Record<string, string> = {
  completed: '#10b981',
  collided: '#ef4444',
  aborted: '#d97706',
  in_progress: '#2563eb',
};

export function AnalyticsPage() {
  const { history, metrics, lastRun, refreshHistory } = useSim();
  const s = metrics?.series;

  const latest = lastRun ?? history[0];

  const kpi = [
    { label: 'Safety score', value: metrics ? fmt(metrics.safetyScore, 1) : '—', unit: '/100', color: '#10b981' },
    { label: 'Replans', value: metrics?.replanCount ?? '—', color: '#7c3aed' },
    { label: 'Collisions', value: metrics?.collisions ?? '—', color: '#ef4444' },
    { label: 'Min TTC', value: metrics ? formatTtc(metrics.minTTC ?? Infinity) : '—', color: '#d97706' },
    { label: 'Completion time', value: metrics ? fmt(metrics.completionTime, 1) : '—', unit: 's', color: '#2563eb' },
    { label: 'Path deviation', value: metrics ? fmt(metrics.pathDeviation, 2) : '—', unit: 'm', color: '#0284c7' },
  ];

  const exportTelemetry = () => {
    const payload = { exportedAt: new Date().toISOString(), project: 'AstraPath', lastRun, metrics, history };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `astrapath-telemetry-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const metricCards: (keyof NonNullable<typeof s>)[] = ['speed', 'steering', 'ttc', 'clearance', 'planningLatency', 'trajectoryCost'];

  const planTypeDist = latest?.outcome;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-txt-main">Results &amp; Analytics</h1>
          <p className="text-sm text-muted">Comparative run history, KPI ledger and post-trial metrics for the autonomy stack</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={exportTelemetry}
            className="rounded-lg border border-stroke bg-panel px-3 py-1.5 text-xs text-txt-dim shadow-sm transition hover:border-neon/50 hover:text-neon"
          >
            ↓ Export JSON
          </button>
          <button
            onClick={() => void refreshHistory()}
            className="rounded-lg border border-stroke bg-panel px-3 py-1.5 text-xs text-txt-dim shadow-sm transition hover:border-neon/50 hover:text-neon"
          >
            ↺ Refresh runs
          </button>
        </div>
      </div>

      {/* Run history */}
      <Card title="Run history" bodyPad={false}>
        <table className="tbl w-full">
          <thead>
            <tr className="border-b border-stroke">
              <th className="p-2">Run</th>
              <th className="p-2">Scenario</th>
              <th className="p-2">Duration</th>
              <th className="p-2">Collisions</th>
              <th className="p-2">Min TTC</th>
              <th className="p-2">Safety score</th>
              <th className="p-2">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {history.slice(0, 15).map((r) => (
              <tr key={r.id} className="border-b border-stroke/40 last:border-0">
                <td className="p-2 font-mono text-blue-600 font-semibold">{r.id.slice(0, 8)}</td>
                <td className="p-2 text-txt-main">{r.scenarioName}</td>
                <td className="p-2 font-mono">{(r.durationMs / 1000).toFixed(1)}s</td>
                <td className="p-2 font-mono" style={{ color: r.collisionCount ? '#ef4444' : '#64748b' }}>{r.collisionCount}</td>
                <td className="p-2 font-mono">{formatTtc(r.minTTC ?? Infinity)}</td>
                <td className="p-2 font-mono text-emerald-600 font-semibold">{fmt(r.safetyScore, 1)}</td>
                <td className="p-2"><Badge color={OUTCOME_COLOR[r.outcome]} dot>{r.outcome.replace('_', ' ')}</Badge></td>
              </tr>
            ))}
            {history.length === 0 && <tr><td colSpan={7} className="p-4 text-sm text-muted">No recorded runs yet — complete a simulation to populate analytics.</td></tr>}
          </tbody>
        </table>
      </Card>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpi.map((k) => <StatPill key={k.label} label={k.label} value={k.value} unit={k.unit} color={k.color} />)}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {metricCards.map((key) => {
          const series = s?.[key] ?? [];
          const cfg: Record<
            string,
            {
              label: string;
              color: string;
              fmt: (v: number) => string;
              min?: number;
              threshold?: { value: number; label: string; color: string };
            }
          > = {
            speed: { label: 'Longitudinal speed', color: '#2563eb', fmt: (v) => `${v.toFixed(1)} m/s`, min: 0 },
            steering: { label: 'Steering angle', color: '#7c3aed', fmt: (v) => `${(v * 180 / Math.PI).toFixed(1)}°` },
            ttc: {
              label: 'Minimum TTC',
              color: '#d97706',
              fmt: (v) => `${v.toFixed(2)}s`,
              min: 0,
              threshold: { value: 3, label: '3.0s WARN', color: '#ef4444' },
            },
            clearance: {
              label: 'Min clearance to obstacles',
              color: '#10b981',
              fmt: (v) => `${v.toFixed(2)} m`,
              min: 0,
              threshold: { value: 5, label: '5m BUFFER', color: '#f59e0b' },
            },
            planningLatency: { label: 'Planning latency', color: '#ef4444', fmt: (v) => `${v.toFixed(2)} ms`, min: 0 },
            trajectoryCost: { label: 'Selected trajectory cost', color: '#0284c7', fmt: (v) => v.toFixed(2), min: 0 },
          };
          const c = cfg[key];
          return (
            <Card key={key} title={c.label}>
              {series && series.length > 1 ? (
                <LineChart
                  series={series}
                  color={c.color}
                  height={185}
                  label={c.label}
                  valueFormatter={c.fmt}
                  yMin={c.min}
                  threshold={c.threshold}
                />
              ) : (
                <EmptyChart label={c.label} height={185} />
              )}
            </Card>
          );
        })}
      </div>

      {/* Comparative bar & safety score */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Run outcomes">
          {history.length ? (
            <BarChart
              height={165}
              data={['completed', 'collided', 'aborted', 'in_progress'].map((o) => ({
                label: o.replace('_', ' '),
                value: history.filter((r) => r.outcome === o).length,
                color: OUTCOME_COLOR[o],
              }))}
            />
          ) : (
            <EmptyChart label="outcomes" height={165} />
          )}
        </Card>
        <Card title="Mean safety score by scenario">
          {history.length ? (
            <BarChart
              height={165}
              max={100}
              data={Array.from(new Set(history.map((r) => r.scenarioId))).map((sid) => {
                const group = history.filter((r) => r.scenarioId === sid);
                const meanScore = group.reduce((a, r) => a + r.safetyScore, 0) / group.length;
                return {
                  label: sid.replace(/_/g, ' ').slice(0, 12),
                  value: Math.round(meanScore),
                  color: meanScore >= 80 ? '#10b981' : meanScore >= 60 ? '#f59e0b' : '#ef4444',
                };
              })}
            />
          ) : (
            <EmptyChart label="safety score" height={165} />
          )}
        </Card>
        <Card title="Latest run snapshot">
          <LegacyRun summary={latest} />
        </Card>
      </div>
    </div>
  );
}

function LegacyRun({ summary }: { summary?: SimRunSummary }) {
  if (!summary) return <div className="text-sm text-muted">Awaiting a run.</div>;
  return (
    <div className="grid grid-cols-2 gap-3 text-sm">
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted">Min TTC</div>
        <div className="font-mono text-txt-main">{formatTtc(summary.minTTC ?? Infinity)}</div>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted">Safety score</div>
        <div className="font-mono text-neon-3">{fmt(summary.safetyScore, 1)} / 100</div>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted">Total time</div>
        <div className="font-mono text-txt-main">{(summary.durationMs / 1000).toFixed(1)} s</div>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wider text-muted">Collisions</div>
        <div className="font-mono" style={{ color: summary.collisionCount ? '#ff4d6d' : '#00ffa3' }}>{summary.collisionCount}</div>
      </div>
    </div>
  );
}