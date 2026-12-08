import { useSim } from '../store/SimContext';
import { Card, Badge, ModuleMeter } from '../components/ui';
import { MODULE_COLORS, MODULE_LABELS, moduleStatusColor, formatMs } from '../lib/ui';
import type { ModuleHealth, ModuleName } from '@adaptive-av/shared';

const PIPELINE: ModuleName[] = [
  'perception',
  'sensor_fusion',
  'tracking',
  'prediction',
  'risk_assessment',
  'decision',
  'path_planning',
  'vehicle_control',
];

const STAGES: { label: string; desc: string; modules: ModuleName[] }[] = [
  { label: 'Sense', desc: 'Camera · LiDAR · Radar', modules: ['perception'] },
  { label: 'Fuse', desc: 'Ego-space alignment + association', modules: ['sensor_fusion'] },
  { label: 'Track / Predict', desc: 'Filtering + intent forecasting', modules: ['tracking', 'prediction'] },
  { label: 'Assess', desc: 'TTC & collision probability', modules: ['risk_assessment'] },
  { label: 'Decide / Plan', desc: 'Cost-weighted candidate selection', modules: ['decision', 'path_planning'] },
  { label: 'Steer', desc: 'Longitudinal + lateral control', modules: ['vehicle_control'] },
];

export function ArchitecturePage() {
  const { frame } = useSim();
  const states = frame?.moduleStates;

  const worst = PIPELINE.map((m) => states?.[m]?.latencyMs ?? 0).reduce((a, b) => Math.max(a, b), 0);

  return (
    <div className="animate-fade-in space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-txt-main">System Architecture &amp; Monitoring</h1>
        <p className="text-sm text-muted">Sense → Fuse → Track → Predict → Assess → Decide → Plan → Steer — closed-loop autonomy pipeline</p>
      </div>

      {/* Pipeline with live status */}
      <Card title="Real-time autonomy pipeline" bodyPad={false}>
        <div className="overflow-x-auto p-4">
          <div className="flex min-w-max items-stretch gap-2">
            {STAGES.map((stage, i) => {
              const latency = stage.modules.reduce((a, m) => a + (states?.[m]?.latencyMs ?? 0), 0);
              return (
                <div key={stage.label} className="flex items-center gap-2">
                  <div className="panel flex w-40 flex-col px-3 py-2.5 text-center">
                    <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-neon">{stage.label}</span>
                    <span className="mt-1 text-[10px] leading-3 text-muted">{stage.desc}</span>
                    <span className="mt-1.5 flex items-center justify-center gap-1 font-mono text-[9px] text-txt-dim">
                      {stage.modules.map((m) => (
                        <span key={m} className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: MODULE_COLORS[m] }} />
                      ))}
                      {formatMs(latency)}
                    </span>
                  </div>
                  {i < STAGES.length - 1 && <div className="text-neon/60">▸</div>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="border-t border-stroke px-4 py-2 text-[10px] text-muted">
          E2E pipeline latency: <span className="font-mono text-neon">{states ? formatMs(PIPELINE.reduce((a, m) => a + (states[m]?.latencyMs ?? 0), 0)) : '—'}</span> (target &lt; 200 ms at 20 Hz)
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Module health */}
        <div className="lg:col-span-2">
          <Card title="Module health & latency" bodyPad={false}>
            <div className="grid gap-2 p-4 sm:grid-cols-2">
              {PIPELINE.map((m) => {
                const st: ModuleHealth | undefined = states?.[m];
                const color = MODULE_COLORS[m];
                const w = st ? Math.max(4, (st.latencyMs / Math.max(worst, 1)) * 100) : 0;
                return (
                  <div key={m} className="rounded-lg border border-stroke bg-panel-2 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex items-center gap-2 text-xs font-semibold text-txt-main">
                        <span className="inline-block h-2 w-2 rounded-sm" style={{ background: color, boxShadow: `0 0 8px ${color}80` }} />
                        {MODULE_LABELS[m]}
                      </span>
                      <ModuleMeter name="" status={st?.status ?? 'warning'} />
                    </div>
                    <div className="h-1.5 mb-1.5 overflow-hidden rounded-full bg-stroke">
                      <div className="h-full rounded-full transition-all" style={{ width: `${w}%`, background: moduleStatusColor(st?.status ?? 'warning') }} />
                    </div>
                    <div className="flex justify-between font-mono text-[10px] text-txt-dim">
                      <span>{st ? formatMs(st.latencyMs) : '—'}</span>
                      <span>@{st?.lastTick.toFixed(1) ?? '—'}s</span>
                    </div>
                    {st?.message && <div className="mt-1 text-[10px] text-warn">{st.message}</div>}
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Card title="Pipeline status summary">
              <div className="space-y-3">
                {(PIPELINE as ModuleName[]).map((m) => <ModuleMeter key={m} name={MODULE_LABELS[m]} status={states?.[m]?.status ?? 'warning'} />)}
              </div>
            </Card>
            <Card title="Runtime">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted">Sim clock</span><span className="font-mono">{frame ? (frame.clock / 1000).toFixed(1) + ' s' : '—'}</span></div>
                <div className="flex justify-between"><span className="text-muted">Sim speed</span><span className="font-mono">{frame?.simSpeed ?? '—'}x</span></div>
                <div className="flex justify-between"><span className="text-muted">Base dt</span><span className="font-mono">{frame ? (frame.dt / 1000).toFixed(3) + ' s' : '—'}</span></div>
                <div className="flex justify-between"><span className="text-muted">Status</span><Badge color={frame?.status === 'running' ? '#00ffa3' : '#38e1ff'} dot>{frame?.status ?? 'idle'}</Badge></div>
                <div className="flex justify-between"><span className="text-muted">Scenario</span><span className="font-mono">{frame?.scenarioName ?? '—'}</span></div>
              </div>
            </Card>
          </div>
        </div>

        {/* System requirement mapping */}
        <div className="space-y-4">
          <Card title="Requirement mapping">
            <ul className="space-y-3 text-sm text-txt-dim">
              <li className="flex gap-2"><span className="text-neon">01</span><span><b className="text-txt-main">Unstructured roads</b> — village, market, unsignalized intersection, highway merge &amp; cattle-crossing scenarios encoded with mixed-traffic actors and no lane discipline.</span></li>
              <li className="flex gap-2"><span className="text-neon">02</span><span><b className="text-txt-main">Adaptive path planning</b> — cost-weighted multi-candidate generation (safety, clearance, smoothness, deviation, efficiency) with real-time replanning.</span></li>
              <li className="flex gap-2"><span className="text-neon">03</span><span><b className="text-txt-main">Collision avoidance</b> — TTC + collision-probability risk engine driving emergency manoeuvres and braking.</span></li>
              <li className="flex gap-2"><span className="text-neon">04</span><span><b className="text-txt-main">Multi-modal sensing</b> — camera, LiDAR point cloud &amp; radar fused into one ego-space grid.</span></li>
              <li className="flex gap-2"><span className="text-neon">05</span><span><b className="text-txt-main">End-to-end autonomy</b> — sense → fuse → track → predict → assess → decide → plan → steer, visualized live.</span></li>
            </ul>
          </Card>
          <Card title="MathWorks Toolchain Mapping">
            <ul className="space-y-2 text-sm text-txt-dim">
              <li className="flex items-center gap-2"><Badge color="#d97706">RoadRunner</Badge><span>3D scene design (Village road &amp; urban junction)</span></li>
              <li className="flex items-center gap-2"><Badge color="#2563eb">Automated Driving</Badge><span>Camera/LiDAR/Radar modeling &amp; EKF fusion</span></li>
              <li className="flex items-center gap-2"><Badge color="#0284c7">Deep Learning</Badge><span>Erratic non-lane-based trajectory prediction</span></li>
              <li className="flex items-center gap-2"><Badge color="#7c3aed">Stateflow</Badge><span>Hierarchical decision logic FSM (6 modes)</span></li>
              <li className="flex items-center gap-2"><Badge color="#10b981">Navigation TB</Badge><span>Cost-weighted quintic polynomial replanner</span></li>
              <li className="flex items-center gap-2"><Badge color="#ef4444">Vehicle Dynamics</Badge><span>Bicycle model &amp; Stanley path tracker</span></li>
            </ul>
          </Card>

          <Card title="Core Deliverables">
            <div className="space-y-2 text-xs text-muted">
              <div className="rounded border border-stroke bg-panel-2 p-2 font-mono text-txt-main">
                <span className="text-neon">matlab/run_pipeline.m</span>
                <p className="text-[11px] text-muted">Closed-loop evaluation across all 5 scenarios</p>
              </div>
              <div className="rounded border border-stroke bg-panel-2 p-2 font-mono text-txt-main">
                <span className="text-neon">matlab/roadrunner/</span>
                <p className="text-[11px] text-muted">Village road &amp; urban crossing 3D scene models</p>
              </div>
              <div className="rounded border border-stroke bg-panel-2 p-2 font-mono text-txt-main">
                <span className="text-neon">docs/TECHNICAL_REPORT.md</span>
                <p className="text-[11px] text-muted">Full technical report &amp; benchmark metrics matrix</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}