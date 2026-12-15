import { useSim } from '../store/SimContext';
import { Card, Badge, StatPill } from '../components/ui';
import { RoadSim } from '../components/RoadSim';
import { BarChart, EmptyChart, LineChart } from '../components/charts';
import { CLASS_COLORS, CLASS_LABELS, fmt } from '../lib/ui';
import type { ObjectClass } from '@adaptive-av/shared';

const INTENT_WEIGHTS: Record<string, string> = {
  straight: '#10b981',
  turn_left: '#0284c7',
  turn_right: '#7c3aed',
  stop: '#d97706',
  crossing: '#ef4444',
  erratic: '#ef4444',
  unknown: '#64748b',
};

export function TrackingPage() {
  const { frame } = useSim();
  const tracks = frame?.tracks ?? frame?.fused ?? [];
  const predictions = frame?.predictions ?? [];
  const predConf = predictions.length ? predictions.reduce((a, b) => a + b.confidence, 0) / predictions.length : 0;

  const classBreakdown: { label: string; value: number; color?: string }[] = [];
  for (const t of tracks) {
    const e = classBreakdown.find((c) => c.label === t.classification);
    if (e) e.value += 1;
    else classBreakdown.push({ label: t.classification, value: 1, color: CLASS_COLORS[t.classification as ObjectClass] });
  }
  classBreakdown.sort((a, b) => b.value - a.value);
  const maxClass = Math.max(1, ...classBreakdown.map((c) => c.value));

  const history = tracks.flatMap((t) => t.history ?? []);
  const egoPos = frame?.ego?.position ?? { x: 0, y: 0 };
  const predictedDensity = predictions.length
    ? Array.from({ length: 9 }, (_, stepIdx) => {
        const horizonT = (stepIdx / 8) * (predictions[0]?.horizonSec ?? 3.5);
        let inCorridor = 0;
        for (const p of predictions) {
          const wp = p.waypoints[stepIdx];
          if (wp && Math.abs(wp.x - egoPos.x) < 12 && wp.y >= egoPos.y - 5) {
            inCorridor++;
          }
        }
        return { t: Number(horizonT.toFixed(2)), v: inCorridor };
      })
    : history.map((p, i) => ({ t: i, v: p.y }));

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-txt-main">Object Tracking &amp; Motion Prediction</h1>
        <p className="text-sm text-muted">Multi-target tracking with CV filters, cross-sensor association &amp; intent-aware trajectory forecasting</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatPill label="Active tracks" value={tracks.length} color="#2563eb" />
        <StatPill label="Forecasts" value={predictions.length} color="#7c3aed" />
        <StatPill label="Prediction conf." value={fmt(predConf * 100, 0)} unit="%" color="#10b981" />
        <StatPill label="Sensor sources" value="3 (Cam/Lid/Rad)" color="#d97706" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card title="Track ledger" bodyPad={false}>
            <table className="tbl w-full">
              <thead>
                <tr className="border-b border-stroke">
                  <th className="p-2">ID</th>
                  <th className="p-2">Class</th>
                  <th className="p-2">Vel</th>
                  <th className="p-2">Heading</th>
                  <th className="p-2">Accel</th>
                  <th className="p-2">Sensors</th>
                  <th className="p-2">Age</th>
                  <th className="p-2">Intent</th>
                  <th className="p-2">Conf</th>
                </tr>
              </thead>
              <tbody>
                {tracks.slice(0, 18).map((t) => {
                  const pred = predictions.find((p) => p.trackId === t.id);
                  return (
                    <tr key={t.id} className="border-b border-stroke/40 last:border-0">
                      <td className="p-2 font-mono text-blue-600 font-semibold">#{t.id}</td>
                      <td className="p-2">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: CLASS_COLORS[t.classification] }} />
                          {CLASS_LABELS[t.classification]}
                        </span>
                      </td>
                      <td className="p-2 font-mono">{fmt(t.speed, 1)} m/s</td>
                      <td className="p-2 font-mono">{fmt((t.heading * 180) / Math.PI, 0)}°</td>
                      <td className="p-2 font-mono">{fmt(Math.hypot(t.acceleration.x, t.acceleration.y), 1)}</td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          {t.sources?.map((s) => <Badge key={s} color={s === 'camera' ? '#2563eb' : s === 'lidar' ? '#10b981' : '#7c3aed'} className="!text-[8px]">{s[0].toUpperCase()}</Badge>)}
                        </div>
                      </td>
                      <td className="p-2 font-mono">{t.age}</td>
                      <td className="p-2">
                        {pred?.intent ? (
                          <Badge color={INTENT_WEIGHTS[pred.intent]}>{pred.intent.replace('_', ' ')}</Badge>
                        ) : <span className="text-muted">—</span>}
                      </td>
                      <td className="p-2 font-mono">{fmt(t.confidence * 100, 0)}%</td>
                    </tr>
                  );
                })}
                {tracks.length === 0 && (
                  <tr><td colSpan={9} className="p-4 text-sm text-muted">No active tracks.</td></tr>
                )}
              </tbody>
            </table>
          </Card>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Intent distribution">
              {predictions.length ? (
                <BarChart
                  data={['straight', 'stop', 'turn_left', 'crossing', 'erratic', 'unknown'].map((intent) => ({
                    label: intent.replace('_', ' '),
                    value: predictions.filter((p) => p.intent === intent).length,
                    color: INTENT_WEIGHTS[intent],
                  }))}
                />
              ) : (
                <EmptyChart label="intents" height={150} />
              )}
            </Card>
            <Card title="Class composition">
              {classBreakdown.length ? (
                <div className="space-y-2">
                  {classBreakdown.slice(0, 6).map((c) => (
                    <div key={c.label} className="flex items-center gap-2">
                      <span className="w-28 text-[11px] uppercase tracking-wide text-txt-dim">{CLASS_LABELS[c.label as ObjectClass]}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stroke">
                        <div className="h-full rounded-full" style={{ width: `${(c.value / maxClass) * 100}%`, background: c.color }} />
                      </div>
                      <span className="w-6 text-right font-mono text-[11px] text-txt-main">{c.value}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyChart label="classes" height={150} />
              )}
            </Card>
          </div>
        </div>

        <div className="space-y-4">
          <Card title="Forecast overlay (top view)" bodyPad={false}>
            {frame ? (
              <RoadSim frame={frame} height={330} showCandidates={false} showPredictions showSensorFov={false} />
            ) : (
              <div className="flex h-[330px] items-center justify-center text-sm text-muted">No frame.</div>
            )}
          </Card>

          <Card title="Prediction confidence by track" bodyPad={false}>
            <div className="p-4">
              {frame?.fused.slice(0, 8).map((t) => {
                const pred = predictions.find((p) => p.trackId === t.id);
                const conf = pred?.confidence ?? 0;
                return (
                  <div key={t.id} className="mb-1 flex items-center gap-2">
                    <span className="w-20 font-mono text-[11px] text-txt-dim">#{t.id}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stroke">
                      <div className="h-full rounded-full" style={{ width: `${conf * 100}%`, background: pred ? CLASS_COLORS[t.classification] : '#334155' }} />
                    </div>
                    <span className="w-9 text-right font-mono text-[11px] text-txt-main">{fmt(conf * 100, 0)}%</span>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Predicted path density" bodyPad={false}>
            <div className="p-4">
              <LineChart
                series={predictedDensity}
                color="#7c5cff"
                label="forecast density"
                valueFormatter={(v) => `${v.toFixed(0)} tracks`}
                yMin={0}
                height={90}
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}