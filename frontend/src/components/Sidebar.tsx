import { Link, useLocation } from 'react-router-dom';
import { useSim } from '../store/SimContext';
import { LiveDot } from './ui';

const NAV = [
  { to: '/', label: 'Overview', icon: 'M4 5h16v2H4zM4 11h16v2H4zM4 17h10v2H4z', end: true },
  { to: '/simulation', label: 'Simulation', icon: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM4 5h7M4 19h7M19 4v7M5 4v7' },
  { to: '/sensors', label: 'Sensor Fusion', icon: 'M12 2a10 10 0 0110 10c0 5-3.6 9-8 9.9M12 2v10M22 12h-8M4 5h2M2 12h2M4 19h2M2 12a10 10 0 0110 10M12 22a10 10 0 01-10-10' },
  { to: '/dashcam', label: 'Dashcam CV', icon: 'M4 7a2 2 0 012-2h9a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7zm13 3l4-2v8l-4-2v-4z' },
  { to: '/tracking', label: 'Tracking & Prediction', icon: 'M12 12m-6 0a6 6 0 1012 0 6 6 0 10-12 0M12 12l4-4M7 2l5 4-5 4' },
  { to: '/risk', label: 'Risk Assessment', icon: 'M12 2l9 5-9 15L3 7zM12 8v4M12 16v.01' },
  { to: '/planning', label: 'Path Planning', icon: 'M4 20L20 4M14 5l5 5M5 14l5 5M4 10l3-3M14 4l3 3M10 20l3-3' },
  { to: '/architecture', label: 'System', icon: 'M9 3h6v6H9zM9 15h6v6H9zM3 9h6v6H3zM15 9h6v6h-6zM12 9v6M9 12h6' },
  { to: '/analytics', label: 'Results & Analytics', icon: 'M4 20V4M4 20h16M8 16v-3M12 16V8M16 16v-5' },
  { to: '/benchmark', label: 'Benchmark', icon: 'M3 3v18h18M7 15l4-4 3 3 5-6' },
];

export function Sidebar() {
  const { pathname } = useLocation();
  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-stroke bg-panel transition-colors duration-200">
      <div className="flex items-center gap-2.5 border-b border-stroke px-4 py-4">
        <div className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-neon/30 bg-neon/10">
          <svg viewBox="0 0 32 32" className="h-5 w-5">
            <path d="M8 25 L16 6 L24 25" stroke="currentColor" className="text-neon" strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M11 19 Q16 14 21 19" stroke="#10b981" strokeWidth="2" fill="none" strokeLinecap="round" />
            <circle cx="16" cy="6" r="2" fill="#22d3ee" />
          </svg>
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse-slow" />
        </div>
        <div>
          <div className="text-sm font-bold leading-tight tracking-tight text-txt-main">AstraPath</div>
          <div className="text-[9px] uppercase tracking-[0.18em] text-muted">Autonomous Navigation</div>
        </div>
      </div>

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
              <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 ${active ? 'stroke-neon' : 'stroke-muted group-hover:stroke-txt-main'}`} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={item.icon} />
              </svg>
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