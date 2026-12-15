import { useEffect, useState } from 'react';
import type { BenchmarkReport } from '@adaptive-av/shared';
import { api } from '../api';
import { Card, StatPill, Badge } from '../components/ui';
import { BarChart } from '../components/charts';

const SEED_PRESETS: Record<string, number[]> = {
  '5 seeds': [101, 202, 303, 404, 505],
  '10 seeds': [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010],
};

const SCENARIO_ORDER = [
  'village_road',
  'unsignalized_intersection',
  'highway_merging',
  'dense_market',
  'cattle_crossing',
];

const SHORT_SCENARIO: Record<string, string> = {
  village_road: 'Village',
  unsignalized_intersection: 'Unsignalized',
  highway_merging: 'Highway',
  dense_market: 'Market',
  cattle_crossing: 'Cattle',
};

export function BenchmarkPage() {
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<'5 seeds' | '10 seeds'>('5 seeds');

  useEffect(() => {
    void api.getBenchmark().then((res) => {
      if (res.report) setReport(res.report);
    }).catch(() => undefined);
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    const seeds = SEED_PRESETS[preset];
    const trialsPerScenario = seeds.length * 2;
    const totalTrials = SCENARIO_ORDER.length * trialsPerScenario;
    setProgress({ done: 0, total: totalTrials, label: SHORT_SCENARIO[SCENARIO_ORDER[0]] });

    try {
      const allResults: BenchmarkReport['results'] = [];
      const allAggregates: BenchmarkReport['aggregates'] = [];
      let totalWallMs = 0;

      for (let i = 0; i < SCENARIO_ORDER.length; i++) {
        const scenarioId = SCENARIO_ORDER[i];
        setProgress({
          done: i * trialsPerScenario,
          total: totalTrials,
          label: SHORT_SCENARIO[scenarioId] ?? scenarioId,
        });
        const res = await api.runBenchmark({
          seeds,
          scenarioIds: [scenarioId],
          maxSimSeconds: 45,
        });
        allResults.push(...res.report.results);
        allAggregates.push(...res.report.aggregates);
        totalWallMs += res.report.wallTimeMs;

        const partial: BenchmarkReport = {
          generatedAt: Date.now(),
          seeds,
          maxSimSeconds: 45,
          wallTimeMs: totalWallMs,
          results: [...allResults],
          aggregates: [...allAggregates],
        };
        setReport(partial);
        setProgress({
          done: (i + 1) * trialsPerScenario,
          total: totalTrials,
          label: SHORT_SCENARIO[scenarioId] ?? scenarioId,
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const exportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `astrapath-benchmark-${report.generatedAt}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const adaptiveRows = report?.aggregates.filter((a) => a.mode === 'adaptive') ?? [];
  const baselineRows = report?.aggregates.filter((a) => a.mode === 'baseline') ?? [];

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const adComp = avg(adaptiveRows.map((r) => r.completionRate)) * 100;
  const blComp = avg(baselineRows.map((r) => r.completionRate)) * 100;
  const adColl = avg(adaptiveRows.map((r) => r.collisionRate)) * 100;
  const blColl = avg(baselineRows.map((r) => r.collisionRate)) * 100;
  const adScore = avg(adaptiveRows.map((r) => r.meanSafetyScore));
  const blScore = avg(baselineRows.map((r) => r.meanSafetyScore));
  const adPlanMs = avg(adaptiveRows.map((r) => r.meanPlanningMs));

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-txt-main">Headless Benchmark</h1>
          <p className="text-sm text-muted">
            Deterministic seeded comparison: Adaptive candidate-manifold planner vs. Lane-keeping baseline across all 5 scenarios
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-stroke bg-panel p-0.5 text-xs font-semibold">
            {(['5 seeds', '10 seeds'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPreset(p)}
                className={`rounded-md px-2.5 py-1 transition ${
                  preset === p ? 'bg-blue-600 text-white' : 'text-muted hover:text-txt-main'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <button
            onClick={() => void handleRun()}
            disabled={running}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
          >
            {running && progress
              ? `Running trial ${progress.done} / ${progress.total} (${progress.label})…`
              : running
                ? 'Running trials…'
                : 'Run Benchmark'}
          </button>

          {report && (
            <button
              onClick={exportJson}
              className="rounded-lg border border-stroke bg-panel px-3 py-1.5 text-xs font-semibold text-txt-dim hover:border-neon/50 hover:text-neon"
            >
              Export JSON
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-400/50 bg-red-500/10 px-4 py-2 text-xs font-medium text-red-500">
          Benchmark failed: {error}
        </div>
      )}

      {!report ? (
        <Card title="No benchmark run yet">
          <p className="text-sm text-muted">
            Click <strong>Run Benchmark</strong> to execute headless seeded runs comparing the <strong>adaptive</strong> planner
            against the <strong>baseline</strong> (lane-keep + braking only) planner across all 5 scenarios.
          </p>
        </Card>
      ) : (
        <>
          {/* Summary KPI strip */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatPill label="Adaptive completion" value={adComp.toFixed(0)} unit="%" color="#10b981" />
            <StatPill label="Baseline completion" value={blComp.toFixed(0)} unit="%" color="#64748b" />
            <StatPill label="Adaptive collisions" value={adColl.toFixed(0)} unit="%" color={adColl > 0 ? '#ef4444' : '#10b981'} />
            <StatPill label="Baseline collisions" value={blColl.toFixed(0)} unit="%" color={blColl > 0 ? '#ef4444' : '#64748b'} />
            <StatPill label="Safety score (A / B)" value={`${adScore.toFixed(0)} / ${blScore.toFixed(0)}`} color="#2563eb" />
            <StatPill label="Mean plan time" value={adPlanMs.toFixed(2)} unit="ms" sub={`${report.results.length} runs in ${report.wallTimeMs} ms`} color="#7c3aed" />
          </div>

          {/* Per-scenario comparison table */}
          <Card title={`Per-scenario results (${report.seeds.length} seeds × 2 modes · max ${report.maxSimSeconds}s)`} bodyPad={false}>
            <div className="overflow-x-auto">
              <table className="tbl w-full">
                <thead>
                  <tr className="border-b border-stroke">
                    <th className="p-2.5">Scenario</th>
                    <th className="p-2.5">Mode</th>
                    <th className="p-2.5">Completion</th>
                    <th className="p-2.5">Collision</th>
                    <th className="p-2.5">Mean Min TTC</th>
                    <th className="p-2.5">Mean Clearance</th>
                    <th className="p-2.5">Replans</th>
                    <th className="p-2.5">Plan ms</th>
                    <th className="p-2.5">Safety Score</th>
                  </tr>
                </thead>
                <tbody>
                  {report.aggregates.map((row) => (
                    <tr key={`${row.scenarioId}-${row.mode}`} className="border-b border-stroke/40 last:border-0">
                      <td className="p-2.5 text-xs font-medium text-txt-main">{row.scenarioName}</td>
                      <td className="p-2.5">
                        <Badge color={row.mode === 'adaptive' ? '#2563eb' : '#64748b'}>{row.mode}</Badge>
                      </td>
                      <td className="p-2.5 font-mono text-xs">{Math.round(row.completionRate * 100)}%</td>
                      <td className="p-2.5 font-mono text-xs" style={{ color: row.collisionRate > 0 ? '#ef4444' : '#10b981' }}>
                        {Math.round(row.collisionRate * 100)}%
                      </td>
                      <td className="p-2.5 font-mono text-xs">{row.meanMinTTC !== null ? `${row.meanMinTTC.toFixed(2)}s` : '—'}</td>
                      <td className="p-2.5 font-mono text-xs">{row.meanMinClearance !== null ? `${row.meanMinClearance.toFixed(1)} m` : '—'}</td>
                      <td className="p-2.5 font-mono text-xs">{row.meanReplans.toFixed(1)}</td>
                      <td className="p-2.5 font-mono text-xs">{row.meanPlanningMs.toFixed(3)}</td>
                      <td className="p-2.5 font-mono text-xs font-bold">{row.meanSafetyScore.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Safety score bar comparison */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Adaptive safety score by scenario">
              <BarChart
                height={150}
                data={adaptiveRows.map((r) => ({
                  label: SHORT_SCENARIO[r.scenarioId] ?? r.scenarioName,
                  value: Math.round(r.meanSafetyScore),
                  color: '#2563eb',
                }))}
              />
            </Card>
            <Card title="Baseline safety score by scenario">
              <BarChart
                height={150}
                data={baselineRows.map((r) => ({
                  label: SHORT_SCENARIO[r.scenarioId] ?? r.scenarioName,
                  value: Math.round(r.meanSafetyScore),
                  color: '#64748b',
                }))}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
