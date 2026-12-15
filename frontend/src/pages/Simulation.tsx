import { useEffect, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import type { PlannerMode, SensorId, WeatherCondition } from '@adaptive-av/shared';
import { useSim } from '../store/SimContext';
import { RoadSim } from '../components/RoadSim';
import { AstraSplitView } from '../components/AstraSplitView';
import { MargSim } from '../components/MargSim';
import { Card, Badge, StatPill } from '../components/ui';
import { EventLog } from '../components/EventLog';
import { formatKmh, formatTtc, fmt, formatEnumLabel, SAFETY_COLORS, SAFETY_LEVELS } from '../lib/ui';

type SimStatus = 'idle' | 'running' | 'paused' | 'stopped' | 'completed';

const DIFF_COLOR: Record<string, string> = { easy: '#10b981', medium: '#0284c7', hard: '#d97706', extreme: '#ef4444' };
const SENSORS: SensorId[] = ['camera', 'lidar', 'radar'];

export function SimulationPage() {
  const { frame, recordedFrames, replayIndex, setReplayIndex, scenarios, command, liveUiSpeedKmh } = useSim();
  const [viewMode, setViewMode] = useState<'marg' | 'split' | 'classic'>('marg');
  const [showCand, setShowCand] = useState(true);
  const [showPred, setShowPred] = useState(true);
  const [showFov, setShowFov] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [seedInput, setSeedInput] = useState<number>(42);
  const [replayPlaying, setReplayPlaying] = useState(false);

  const status: SimStatus = frame?.status ?? 'idle';
  const running = status === 'running';
  const ego = frame?.ego;
  const plannerMode: PlannerMode = frame?.plannerMode ?? 'adaptive';
  const weather: WeatherCondition = frame?.weather ?? 'clear';
  const sensorFaults: SensorId[] = frame?.sensorFaults ?? [];
  const isReplaying = replayIndex !== null;

  useEffect(() => {
    if (!replayPlaying || recordedFrames.length < 2) return;
    const id = setInterval(() => {
      setReplayIndex((prev) => {
        const cur = prev ?? 0;
        if (cur >= recordedFrames.length - 1) {
          setReplayPlaying(false);
          return recordedFrames.length - 1;
        }
        return cur + 1;
      });
    }, 50);
    return () => clearInterval(id);
  }, [replayPlaying, recordedFrames.length, setReplayIndex]);

  const pickScenario = (scenarioId: string) => {
    void command('set_scenario', { scenarioId, seed: seedInput, plannerMode });
  };
  const setSimSpeed = (v: number) => {
    setSpeed(v);
    void command('set_speed', { simSpeed: v });
  };
  const setWeatherCondition = (w: WeatherCondition) => {
    void command('set_params', { params: { weather: w } });
  };
  const togglePlannerMode = (mode: PlannerMode) => {
    void command('set_params', { plannerMode: mode });
  };
  const toggleSensorFault = (sid: SensorId) => {
    const next = sensorFaults.includes(sid)
      ? sensorFaults.filter((s) => s !== sid)
      : [...sensorFaults, sid];
    void command('set_params', { params: { sensorFaults: next } });
  };

  const minTtc = frame
    ? Math.min(...(frame.risks ?? []).map((r) => r.ttc).filter((v) => Number.isFinite(v) && v < 1e6).concat([Infinity]))
    : Infinity;

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-txt-main">Simulation Console</h1>
          <p className="text-sm text-muted">
            Single closed-loop 20 Hz backend engine · deterministic seeds · adaptive vs. baseline comparison
          </p>
        </div>

        {/* View Mode Switcher */}
        <div className="flex items-center gap-1 rounded-xl border border-stroke bg-panel p-1 shadow-sm">
          <button
            onClick={() => setViewMode('marg')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'marg' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
            }`}
          >
            MARG Road Simulator
          </button>
          <button
            onClick={() => setViewMode('split')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'split' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
            }`}
          >
            Backend 3D &amp; Replay
          </button>
          <button
            onClick={() => setViewMode('classic')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'classic' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
            }`}
          >
            Autonomy Pipeline &amp; FOV
          </button>
        </div>
      </div>

      {/* Command Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stroke bg-panel/80 p-3">
        <CmdButton
          onClick={() => {
            setReplayIndex(null);
            if (frame?.status === 'paused') {
              void command('resume');
            } else {
              void command('start', { seed: seedInput, plannerMode });
            }
          }}
          tone="green"
          active={running && !isReplaying}
        >
          Start
        </CmdButton>

        <CmdButton onClick={() => void command('pause')} tone="warn" active={status === 'paused'}>
          Pause
        </CmdButton>

        <CmdButton onClick={() => void command('stop')} tone="red" active={status === 'stopped'}>
          Stop
        </CmdButton>

        <CmdButton
          onClick={() => {
            setReplayIndex(null);
            void command('reset', { seed: seedInput, plannerMode });
          }}
          tone="default"
        >
          Reset
        </CmdButton>

        <CmdButton
          onClick={() => {
            setReplayIndex(null);
            void command('step');
          }}
          tone="default"
        >
          Step +50ms
        </CmdButton>

        {/* Planner mode: Adaptive vs Baseline */}
        <div className="flex items-center gap-1 rounded-lg border border-stroke bg-panel-2 p-0.5">
          {(['adaptive', 'baseline'] as const).map((m) => (
            <button
              key={m}
              onClick={() => togglePlannerMode(m)}
              className={`rounded px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
                plannerMode === m ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
              }`}
              title={m === 'adaptive' ? '9-candidate lateral + longitudinal planner' : 'Lane-keeping + braking baseline (no lateral evasion)'}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Deterministic Seed */}
        <label className="flex items-center gap-1.5 rounded-lg border border-stroke bg-panel-2 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
          <span>Seed</span>
          <input
            type="number"
            value={seedInput}
            onChange={(e) => setSeedInput(Math.max(1, Number(e.target.value) || 1))}
            className="w-14 rounded bg-panel px-1.5 py-0.5 font-mono text-xs text-txt-main outline-none"
          />
        </label>

        {/* Weather */}
        <div className="flex items-center gap-1 rounded-lg border border-stroke bg-panel-2 p-0.5">
          {(['clear', 'rain', 'fog', 'night'] as const).map((w) => (
            <button
              key={w}
              onClick={() => setWeatherCondition(w)}
              className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
                weather === w ? 'bg-neon text-white shadow-sm' : 'text-muted hover:text-txt-main'
              }`}
            >
              {w}
            </button>
          ))}
        </div>

        {/* Sensor Fault Injection */}
        <div className="flex items-center gap-1 rounded-lg border border-stroke bg-panel-2 px-2 py-1">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Sensors</span>
          {SENSORS.map((sid) => {
            const faulted = sensorFaults.includes(sid);
            return (
              <button
                key={sid}
                onClick={() => toggleSensorFault(sid)}
                title={faulted ? `Restore ${sid}` : `Inject ${sid} fault`}
                className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase transition ${
                  faulted
                    ? 'bg-red-500/20 text-red-500 line-through'
                    : 'bg-emerald-500/15 text-emerald-600'
                }`}
              >
                {sid}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-3">
          <label className="text-[11px] uppercase tracking-wider text-muted">Speed</label>
          <span className="font-mono text-sm font-bold text-neon">{speed}x</span>
          <input
            type="range"
            min={0.25}
            max={4}
            step={0.25}
            value={speed}
            onChange={(e) => setSimSpeed(Number(e.target.value))}
            className="w-24"
          />
        </div>
      </div>

      {/* Replay Timeline Scrubber (shown when frames have been recorded) */}
      {recordedFrames.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stroke bg-panel px-4 py-2.5">
          <button
            type="button"
            onClick={() => {
              if (!replayPlaying) {
                if (replayIndex === null || replayIndex >= recordedFrames.length - 1) {
                  setReplayIndex(0);
                }
                setReplayPlaying(true);
              } else {
                setReplayPlaying(false);
              }
            }}
            className="flex items-center gap-1.5 rounded-md border border-stroke bg-panel-2 px-2.5 py-1 text-[11px] font-semibold text-txt-main transition hover:border-neon/50 hover:text-neon"
          >
            {replayPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{replayPlaying ? 'Pause' : 'Play Replay'}</span>
          </button>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {isReplaying ? 'Replay' : 'Recorded'}
          </span>
          <span className="font-mono text-xs text-txt-main">
            {((frame?.clock ?? 0)).toFixed(2)} s / {(recordedFrames[recordedFrames.length - 1]?.clock ?? 0).toFixed(2)} s
          </span>
          <input
            type="range"
            min={0}
            max={recordedFrames.length - 1}
            value={replayIndex ?? recordedFrames.length - 1}
            onChange={(e) => {
              setReplayPlaying(false);
              setReplayIndex(Number(e.target.value));
            }}
            className="min-w-[180px] flex-1"
          />
          <span className="font-mono text-[11px] text-muted">
            Frame {(replayIndex ?? recordedFrames.length - 1) + 1} / {recordedFrames.length}
          </span>
          {isReplaying && (
            <button
              onClick={() => {
                setReplayPlaying(false);
                setReplayIndex(null);
              }}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            >
              Back to live
            </button>
          )}
        </div>
      )}

      {/* Scenario Picker */}
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {scenarios.map((s) => {
          const active = frame?.scenarioId === s.id;
          return (
            <button
              key={s.id}
              onClick={() => pickScenario(s.id)}
              className={`rounded-xl border p-3 text-left transition ${
                active ? 'border-neon/60 bg-neon/10 shadow-glow-md' : 'border-stroke bg-panel hover:border-neon/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-txt-main">{s.name}</span>
                <Badge color={DIFF_COLOR[s.difficulty]}>{s.difficulty}</Badge>
              </div>
              <p className="mt-1.5 text-[11px] leading-4 text-muted">{s.description}</p>
            </button>
          );
        })}
      </div>

      {/* Quick Status Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatPill
          label="Status"
          value={isReplaying ? 'REPLAY' : status.toUpperCase()}
          color={isReplaying ? '#7c3aed' : running ? '#10b981' : status === 'paused' ? '#d97706' : '#0284c7'}
          pulse={running && !isReplaying}
        />
        <StatPill label="Ego speed" value={liveUiSpeedKmh !== null ? formatKmh(liveUiSpeedKmh) : ego ? formatKmh(ego.speedKmh) : '—'} color="#2563eb" />
        <StatPill label="Min TTC" value={formatTtc(minTtc)} color="#d97706" />
        <StatPill label="Distance covered" value={ego ? fmt(ego.distanceCovered, 0) : '—'} unit="m" color="#7c3aed" />
      </div>

      {/* Main Canvas + Side Telemetry */}
      {viewMode === 'marg' ? (
        <div className="space-y-4">
          <MargSim embedded />
        </div>
      ) : viewMode === 'split' ? (
        <div className="space-y-4">
          {frame ? (
            <AstraSplitView frame={frame} showCandidates={showCand} showSensorRing={showFov} isReplaying={isReplaying} />
          ) : (
            <div className="flex h-[420px] items-center justify-center rounded-xl border border-stroke bg-panel text-sm text-muted">
              No frame yet — press Start.
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-3">
            {/* Candidate Cost Breakdown */}
            <div className="xl:col-span-2">
              <Card
                title={`Candidate trajectory costs (${plannerMode} mode)`}
                right={
                  <span className="font-mono text-[11px] text-muted">
                    Selected: {frame?.candidates.find((c) => c.id === frame.selectedTrajectoryId)?.label ?? '—'}
                  </span>
                }
                bodyPad={false}
              >
                <div className="overflow-x-auto">
                  <table className="tbl w-full">
                    <thead>
                      <tr className="border-b border-stroke">
                        <th className="p-2">Candidate</th>
                        <th className="p-2">Safety</th>
                        <th className="p-2">Clearance</th>
                        <th className="p-2">Smooth</th>
                        <th className="p-2">Deviation</th>
                        <th className="p-2">Total cost</th>
                        <th className="p-2">Min clr</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(frame?.candidates ?? []).map((c) => {
                        const sel = c.id === frame?.selectedTrajectoryId;
                        return (
                          <tr
                            key={c.id}
                            className={`border-b border-stroke/40 last:border-0 ${sel ? 'bg-neon/10 font-semibold' : ''} ${!c.feasible ? 'opacity-45' : ''}`}
                          >
                            <td className="p-2 text-xs">
                              {c.label} {sel && <Badge color="#10b981" className="ml-1">chosen</Badge>}
                              {!c.feasible && <Badge color="#ef4444" className="ml-1">INFEASIBLE</Badge>}
                            </td>
                            <td className="p-2 font-mono text-xs">{c.feasible ? fmt(c.safetyCost, 1) : '—'}</td>
                            <td className="p-2 font-mono text-xs">{c.feasible ? fmt(c.clearanceCost, 1) : '—'}</td>
                            <td className="p-2 font-mono text-xs">{fmt(c.smoothnessCost, 2)}</td>
                            <td className="p-2 font-mono text-xs">{fmt(c.deviationCost, 1)}</td>
                            <td className="p-2 font-mono text-xs">{c.feasible ? fmt(c.cost, 2) : 'INFEASIBLE'}</td>
                            <td className="p-2 font-mono text-xs">
                              {Number.isFinite(c.minClearance) ? `${c.minClearance.toFixed(1)} m` : '∞'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>

            <Card title="Live event log" bodyPad={false}>
              <div className="px-4 pb-4">
                <EventLog limit={18} height={260} />
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <Card
              title="Overhead world view (camera + LiDAR + radar)"
              right={
                <div className="flex items-center gap-3">
                  <Toggle label="Candidates" on={showCand} onChange={setShowCand} />
                  <Toggle label="Predictions" on={showPred} onChange={setShowPred} />
                  <Toggle label="Sensor FOV" on={showFov} onChange={setShowFov} />
                </div>
              }
              bodyPad={false}
            >
              {frame ? (
                <RoadSim frame={frame} height={520} showCandidates={showCand} showPredictions={showPred} showSensorFov={showFov} />
              ) : (
                <div className="flex h-[520px] items-center justify-center text-sm text-muted">No frame yet — press Start.</div>
              )}
            </Card>
          </div>

          <div className="space-y-4">
            <Card title="Ego telemetry" bodyPad={false}>
              <div className="divide-y divide-stroke/50 text-sm">
                <Row k="Speed" v={ego ? formatKmh(ego.speedKmh) : '—'} />
                <Row k="Heading" v={ego ? `${fmt((ego.heading * 180) / Math.PI, 1)}°` : '—'} />
                <Row k="Steering" v={ego ? `${fmt((ego.steering * 180) / Math.PI, 1)}°` : '—'} />
                <Row k="Throttle / Brake" v={ego ? `${fmt(ego.throttle * 100, 0)}% / ${fmt(ego.brake * 100, 0)}%` : '—'} />
                <Row k="Driving state" v={ego ? formatEnumLabel(frame?.drivingState) : '—'} strong />
                <Row
                  k="Safety state"
                  v={<span style={{ color: SAFETY_COLORS[frame?.safetyState ?? 'SAFE'] }}>{frame ? SAFETY_LEVELS[frame.safetyState] : '—'}</span>}
                  strong
                />
                <Row k="Planner mode" v={plannerMode} />
                <Row k="Seed" v={`#${frame?.seed ?? seedInput}`} />
                <Row k="Tracked objects" v={frame ? (frame.tracks ?? frame.fused).length : '—'} />
                <Row k="Replans" v={frame ? frame.replans.length : '—'} />
              </div>
            </Card>

            <Card title="Live event log" bodyPad={false}>
              <div className="px-4 pb-4">
                <EventLog limit={22} height={260} />
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function CmdButton({
  children,
  onClick,
  active = false,
  tone = 'default',
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  tone?: 'green' | 'warn' | 'red' | 'default';
}) {
  const styles: Record<string, string> = {
    green: active
      ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20',
    warn: active
      ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
      : 'border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20',
    red: active
      ? 'border-red-600 bg-red-600 text-white shadow-sm'
      : 'border-red-500/40 bg-red-500/10 text-red-600 hover:bg-red-500/20',
    default: 'border-stroke bg-panel text-txt-dim hover:border-neon/50 hover:text-neon',
  };
  return (
    <button
      onClick={onClick}
      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${styles[tone]}`}
    >
      {children}
    </button>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-txt-dim">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="accent-blue-600" />
      <span>{label}</span>
    </label>
  );
}

function Row({ k, v, strong = false }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between px-4 py-2">
      <span className="text-xs text-muted">{k}</span>
      <span className={`font-mono text-xs ${strong ? 'font-bold text-txt-main' : 'text-txt-dim'}`}>{v}</span>
    </div>
  );
}
