import React from 'react';

export function Card({ children, className = '', title, right, bodyPad = true }: { children: React.ReactNode; className?: string; title?: React.ReactNode; right?: React.ReactNode; bodyPad?: boolean }) {
  return (
    <div className={`panel ${className}`}>
      {(title || right) && (
        <div className="flex items-center justify-between border-b border-stroke bg-panel-2/40 px-4 py-2.5 rounded-t-lg">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-txt-dim">{title}</h3>
          {right}
        </div>
      )}
      <div className={bodyPad ? 'p-4' : ''}>{children}</div>
    </div>
  );
}

export function StatPill({ label, value, unit, color = '#2563eb', sub }: { label: string; value: React.ReactNode; unit?: string; color?: string; sub?: string; pulse?: boolean }) {
  return (
    <div className="panel relative overflow-hidden px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.11em] text-muted">{label}</span>
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      </div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className="font-mono text-2xl font-semibold tracking-tight text-txt-main">
          {value}
        </span>
        {unit && <span className="font-mono text-[11px] text-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-txt-dim">{sub}</div>}
    </div>
  );
}

export function Badge({ children, color = '#2563eb', dot, className = '' }: { children: React.ReactNode; color?: string; dot?: boolean; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${className}`}
      style={{ color, borderColor: `${color}44`, background: `${color}14` }}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
      {children}
    </span>
  );
}

export function ModuleMeter({ name, status }: { name: string; status: 'healthy' | 'degraded' | 'warning' | 'fault' }) {
  const col = { healthy: '#10b981', degraded: '#0284c7', warning: '#d97706', fault: '#ef4444' }[status];
  return (
    <div className="flex items-center justify-between rounded-lg border border-stroke bg-panel-2/60 px-3 py-2">
      <span className="text-xs font-medium text-txt-main">{name}</span>
      <Badge color={col} dot>
        {status}
      </Badge>
    </div>
  );
}

export function SectionTitle({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <h2 className={`mb-3 text-sm font-semibold uppercase tracking-[0.16em] text-txt-dim ${className}`}>{children}</h2>;
}

export function LiveDot({ on }: { on: boolean }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${on ? 'bg-emerald-500' : 'bg-red-500'}`} />;
}