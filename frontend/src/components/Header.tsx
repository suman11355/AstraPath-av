import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { useSim } from '../store/SimContext';
import { SAFETY_LEVELS, SAFETY_COLORS, formatKmh } from '../lib/ui';
import { LiveDot } from './ui';

export function Header() {
  const { frame, wsConnected, scenario = undefined, liveUiSpeedKmh } = useSimFrame();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('astrapath_theme') : null;
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('astrapath_theme', theme);
  }, [theme]);

  const safety = frame?.safetyState ?? 'SAFE';
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-stroke bg-panel px-5 shadow-sm transition-colors duration-200">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <LiveDot on={wsConnected} />
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted">
            {wsConnected ? 'AstraPath Live' : 'Reconnecting…'}
          </span>
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <span className="inline-block h-3 w-px bg-stroke" />
          <span className="text-[11px] text-txt-dim">Scenario</span>
          <span className="rounded bg-panel-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-neon">
            {scenario ?? '—'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <button
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          title={`Switch to ${theme === 'dark' ? 'Daylight' : 'AstraPath Night'} theme`}
          className="flex items-center gap-1.5 rounded-lg border border-stroke bg-panel-2 px-2.5 py-1.5 text-xs font-medium text-txt-dim transition hover:border-neon/50 hover:text-neon"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{theme === 'dark' ? 'Night' : 'Day'}</span>
        </button>
        <div className="text-right">
          <div className="font-mono text-lg font-bold leading-none text-txt-main">
            {liveUiSpeedKmh !== null ? formatKmh(liveUiSpeedKmh) : frame?.ego ? formatKmh(frame.ego.speedKmh) : '—'}
          </div>
          <div className="text-[9px] uppercase tracking-wider text-muted">Ego speed</div>
        </div>
        <div className="hidden text-right sm:block">
          <div className="font-mono text-lg font-bold leading-none text-neon">{frame ? frame.clock.toFixed(1) + ' s' : '—'}</div>
          <div className="text-[9px] uppercase tracking-wider text-muted">Sim time</div>
        </div>
        <div
          className="flex items-center gap-2 rounded-md border px-2.5 py-1"
          style={{ color: SAFETY_COLORS[safety], borderColor: `${SAFETY_COLORS[safety]}40`, background: `${SAFETY_COLORS[safety]}12` }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: SAFETY_COLORS[safety] }} />
          <span className="text-[11px] font-semibold uppercase tracking-widest">{SAFETY_LEVELS[safety]}</span>
        </div>
      </div>
    </header>
  );
}

function useSimFrame() {
  const sim = useSim();
  const name = sim.scenarios.find((s) => s.id === (sim.frame?.scenarioId ?? sim.lastRun?.scenarioId))?.name;
  return { frame: sim.frame, wsConnected: sim.wsConnected, scenario: name, liveUiSpeedKmh: sim.liveUiSpeedKmh };
}