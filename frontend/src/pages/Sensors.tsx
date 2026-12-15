import { useSim } from '../store/SimContext';
import { Card, Badge, StatPill } from '../components/ui';
import { CLASS_COLORS, CLASS_LABELS, avgConfidence, formatMs, fmt } from '../lib/ui';
import type { SensorId, ObjectClass } from '@adaptive-av/shared';

const SENSOR_META: Record<SensorId, { label: string; desc: string; color: string }> = {
  camera: { label: 'Camera', desc: 'Monocular RGB · 30 fps', color: '#2563eb' },
  lidar: { label: 'LiDAR', desc: '128-beam · 250k pts/s', color: '#10b981' },
  radar: { label: 'Radar', desc: '77 GHz · doppler velocity', color: '#7c3aed' },
};

export function SensorsPage() {
  const { frame } = useSim();
  const sensors = frame?.sensors;

  const sensorIds: SensorId[] = ['camera', 'lidar', 'radar'];
  const fused = (frame?.fused?.length ? frame.fused : frame?.tracks) ?? [];
  const fusedConfidence = avgConfidence(fused);

  // quadrant summary for detections
  const quadrants = [0, 1, 2, 3].map((q) => ({
    label: ['Front-right', 'Front-left', 'Rear-left', 'Rear-right'][q],
    count: fused.filter((f) => {
      const inFront = f.position.y >= 0;
      const onRight = f.position.x >= 0;
      return (inFront && onRight && q === 0) || (inFront && !onRight && q === 1) || (!inFront && !onRight && q === 2) || (!inFront && onRight && q === 3);
    }).length,
  }));

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-txt-main">Sensor Fusion</h1>
        <p className="text-sm text-muted">Multi-modal early fusion — camera, LiDAR point cloud &amp; radar Doppler aligned into a unified ego-space grid</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatPill label="Detections" value={frame ? Object.values(frame.sensors).reduce((a, s) => a + s.detections.length, 0) : '—'} color="#2563eb" />
        <StatPill label="Fused objects" value={fused.length} color="#10b981" />
        <StatPill label="Fusion confidence" value={fmt(fusedConfidence * 100, 0)} unit="%" color="#7c3aed" />
        <StatPill label="Fusion latency" value={frame ? formatMs(nodeLatency(frame, 'sensor_fusion')) : '—'} color="#d97706" />
      </div>

      {/* Sensor cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {sensorIds.map((id) => {
          const meta = SENSOR_META[id];
          const st = sensors?.[id];
          const n = st?.detections.length ?? 0;
          const online = st?.online;
          const healthy = st?.healthy;
          return (
            <Card key={id} title={`${meta.label} · ${meta.desc}`} right={<Badge color={healthy === false ? '#ef4444' : online ? '#10b981' : '#d97706'} dot>{healthy === false ? 'fault' : online ? 'online' : 'offline'}</Badge>}>
              <div className="grid grid-cols-2 gap-2 text-sm text-txt-main">
                <div>
                  <div className="text-[10px] uppercase text-muted">Detections</div>
                  <div className="font-mono text-xl font-bold" style={{ color: meta.color }}>{n}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted">Current range</div>
                  <div className="font-mono text-xl font-bold text-txt-main">{st ? `${fmt(st.range, 0)} m` : '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted">Latency</div>
                  <div className="font-mono text-txt-main">{st ? formatMs(st.latencyMs) : '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted">Noise level</div>
                  <div className="font-mono text-txt-main">{st ? `${fmt(st.noiseLevel * 100, 0)}%` : '—'}</div>
                </div>
                <div className="col-span-2">
                  <div className="mb-1 text-[10px] uppercase text-muted">Azimuth coverage</div>
                  <div className="h-2 overflow-hidden rounded-full bg-stroke">
                    <div className="h-full rounded-full transition-all" style={{ width: `${st ? Math.max(8, (st.range / 140) * 100) : 0}%`, background: meta.color }} />
                  </div>
                </div>
              </div>
              {st?.message && <div className="mt-2 text-[11px] text-warn">{st.message}</div>}
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Object detections by class (raw)" bodyPad={false}>
          <table className="tbl w-full">
            <thead>
              <tr className="border-b border-stroke">
                <th className="p-2">Sensor</th>
                <th className="p-2">Class</th>
                <th className="p-2">Range</th>
                <th className="p-2">Rel. speed</th>
                <th className="p-2">Conf</th>
              </tr>
            </thead>
            <tbody>
              {sensorIds.flatMap((sid) => (sensors?.[sid]?.detections ?? []).slice(0, 6).map((d) => (
                <tr key={d.id} className="border-b border-stroke/40 last:border-0 text-txt-main">
                  <td className="p-2"><Badge color={SENSOR_META[sid].color} className="!text-[9px]">{sid}</Badge></td>
                  <td className="p-2 text-txt-main">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: CLASS_COLORS[d.class] }} />
                      {CLASS_LABELS[d.class as ObjectClass] ?? d.class}
                    </span>
                  </td>
                  <td className="p-2 font-mono text-txt-main">{fmt(d.distance, 1)}m</td>
                  <td className="p-2 font-mono font-semibold" style={{ color: d.relativeSpeed < 0 ? '#ef4444' : '#10b981' }}>{fmt(d.relativeSpeed, 1)} m/s</td>
                  <td className="p-2 font-mono text-txt-main">{fmt(d.confidence * 100, 0)}%</td>
                </tr>
              )))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-4">
          <Card title="Fused object canvas (world frame)">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="mb-2 text-[10px] uppercase text-muted">Scene quadrants</div>
                {quadrants.map((q) => (
                  <div key={q.label} className="mb-1.5 flex items-center gap-2">
                    <span className="w-20 text-[11px] text-txt-dim">{q.label}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stroke">
                      <div className="h-full rounded-full bg-neon" style={{ width: `${Math.min(100, q.count * 12)}%` }} />
                    </div>
                    <span className="w-5 text-right font-mono text-[11px] text-txt-main">{q.count}</span>
                  </div>
                ))}
              </div>
              <div>
                <div className="mb-2 text-[10px] uppercase text-muted">Fused objects</div>
                {fused.slice(0, 12).map((f) => (
                  <div key={f.id} className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 text-txt-main">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: CLASS_COLORS[f.classification] }} />
                      <span className="font-mono">#{f.id}</span> {CLASS_LABELS[f.classification]}
                    </span>
                    <span className="font-mono text-txt-dim">
                      {fmt(f.position.x, 1)}, {fmt(f.position.y, 1)} · {fmt(f.confidence * 100, 0)}%
                    </span>
                  </div>
                ))}
                {fused.length === 0 && <div className="text-xs text-muted">No fused objects yet.</div>}
              </div>
            </div>
          </Card>
          <Card title="Fusion integrity">
            <div className="space-y-2 text-sm text-txt-main">
              <Line label="Frame continuity" value={frame ? 100 : 0} color="#10b981" />
              <Line label="Track association rate" value={frame ? Math.min(100, fused.length * 18) : 0} color="#0284c7" />
              <Line label="Point cloud health" value={sensors?.lidar?.points?.length ? 100 : 25} color="#10b981" />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Line({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-40 text-[11px] uppercase tracking-wider text-muted">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stroke">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="font-mono text-xs text-txt-main">{value}%</span>
    </div>
  );
}

function nodeLatency(frame: NonNullable<ReturnType<typeof useSim>['frame']>, mod: keyof typeof frame.moduleStates): number {
  return frame.moduleStates[mod]?.latencyMs ?? 0;
}