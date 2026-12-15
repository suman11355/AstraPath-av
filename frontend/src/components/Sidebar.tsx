import { Link, useLocation } from 'react-router-dom';
import { useSim } from '../store/SimContext';
import { LiveDot } from './ui';

const NAV: Array<{ to: string; label: string; icon?: string; img?: string; end?: boolean }> = [
  { to: '/', label: 'Overview', icon: 'M4 5h16v2H4zM4 11h16v2H4zM4 17h10v2H4z', end: true },
  { to: '/simulation', label: 'Simulation', img: '/icons/simulation.png' },
  { to: '/sensors', label: 'Sensor Fusion', img: '/icons/sensors.png' },
  { to: '/dashcam', label: 'Dashcam CV', img: '/icons/dashcam.png' },
  { to: '/tracking', label: 'Tracking & Prediction', img: '/icons/tracking.png' },
  { to: '/risk', label: 'Risk Assessment', img: '/icons/risk.png' },
  { to: '/planning', label: 'Path Planning', img: '/icons/planning.png' },
  { to: '/architecture', label: 'System', img: '/icons/system.png' },
  { to: '/analytics', label: 'Results & Analytics', img: '/icons/analytics.png' },
  { to: '/benchmark', label: 'Benchmark', img: '/icons/benchmark.png' },
];

export function Sidebar() {
  const { pathname } = useLocation();
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-stroke bg-panel transition-colors duration-200">
      <Link to="/" className="block border-b border-stroke px-3 py-3 transition-opacity hover:opacity-95">
        <div className="overflow-hidden rounded-lg border border-stroke/80 bg-black px-2.5 py-2">
          <img
            src="/astrapath-logo.png"
            alt="AstraPath — Adaptive LiDAR Mapping"
            className="h-11 w-full object-contain"
          />
        </div>
      </Link>

      <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
        {NAV.map((item) => {
          const active = item.end ? pathname === item.to : pathname.startsWith(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-all ${
                active ? 'bg-neon/10 text-neon font-semibold' : 'text-txt-dim hover:bg-panel-2 hover:text-txt-main'
              }`}
            >
              {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-neon" />}
              {item.img ? (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-stroke/60 bg-white/95 p-0.5">
                  <img src={item.img} alt="" className="h-full w-full object-contain" />
                </span>
              ) : (
                <svg viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 ${active ? 'stroke-neon' : 'stroke-muted group-hover:stroke-txt-main'}`} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={item.icon} />
                </svg>
              )}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-stroke bg-panel-2/50 px-4 py-3 text-[10px] text-muted">
        <div className="flex items-center gap-2">
          <LiveDot on />
          <span className="uppercase tracking-wider font-semibold">Pipeline active</span>
        </div>
        <div className="mt-1.5 leading-4">AstraPath Autonomy Engine</div>
      </div>
    </aside>
  );
}