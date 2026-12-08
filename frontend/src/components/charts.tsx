import { useId, useState } from 'react';
import type { MetricSeries } from '@adaptive-av/shared';

interface ThresholdLine {
  value: number;
  label: string;
  color: string;
}

interface SeriesProps {
  series: MetricSeries[];
  color?: string;
  height?: number;
  yMax?: number;
  yMin?: number;
  fill?: boolean;
  label?: string;
  valueFormatter?: (v: number) => string;
  threshold?: ThresholdLine;
}

/** Accurate, interactive SVG line chart with Y/X axis ticks, threshold line, min/avg/max, and hover crosshair. */
export function LineChart({
  series,
  color = '#2563eb',
  height = 175,
  yMax,
  yMin,
  fill = true,
  label,
  valueFormatter,
  threshold,
}: SeriesProps) {
  const gridId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 420;
  const h = height;
  const padL = 40;
  const padR = 10;
  const padT = 10;
  const padB = 22;

  if (!series || series.length < 2) {
    return <EmptyChart label={label} height={h} />;
  }

  const data = series.slice(-240);
  const times = data.map((d) => d.t);
  const values = data.map((d) => d.v);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const avgVal = values.reduce((a, b) => a + b, 0) / values.length;

  const lo = yMin ?? Math.min(rawMin, threshold ? threshold.value : rawMin);
  const hiCandidate = yMax ?? Math.max(rawMax, threshold ? threshold.value : rawMax);
  const hi = hiCandidate <= lo ? lo + 1 : hiCandidate;
  const spanY = Math.max(1e-6, hi - lo);

  const t0 = times[0];
  const t1 = times[times.length - 1];
  const spanT = Math.max(1e-6, t1 - t0);

  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const px = (i: number) => padL + ((times[i] - t0) / spanT) * plotW;
  const py = (v: number) => padT + (1 - Math.max(0, Math.min(1, (v - lo) / spanY))) * plotH;

  const line = data.map((_, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(values[i]).toFixed(1)}`).join(' ');
  const area = `${line} L${px(data.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${px(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const fmt = valueFormatter ?? ((v: number) => v.toFixed(1));
  const activeIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < data.length ? hoverIdx : data.length - 1;
  const activeVal = values[activeIdx];
  const activeTime = times[activeIdx];

  const yTicks = [lo, lo + spanY * 0.5, hi];
  const xTicks = [
    { x: padL, label: `${t0.toFixed(1)}s` },
    { x: padL + plotW * 0.5, label: `${((t0 + t1) * 0.5).toFixed(1)}s` },
    { x: padL + plotW, label: `${t1.toFixed(1)}s` },
  ];

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
    const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, plotW)));
    const targetT = t0 + frac * spanT;
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < times.length; i++) {
      const diff = Math.abs(times[i] - targetT);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    setHoverIdx(best);
  };

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          {label && <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>}
          <span className="font-mono text-[10px] text-muted">
            min {fmt(rawMin)} · avg {fmt(avgVal)} · max {fmt(rawMax)}
          </span>
        </div>
        <span className="font-mono text-sm font-bold" style={{ color }}>
          {fmt(activeVal)} <span className="text-[10px] font-normal text-muted">@ {activeTime.toFixed(1)}s</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full cursor-crosshair select-none"
        style={{ height: 'auto' }}
        role="img"
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gridId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y-axis labels */}
        {yTicks.map((val, idx) => {
          const yy = py(val);
          return (
            <g key={idx}>
              <line x1={padL} x2={w - padR} y1={yy} y2={yy} stroke="currentColor" className="text-stroke" strokeWidth="1" strokeDasharray={idx === 1 ? '3 3' : undefined} />
              <text x={padL - 5} y={yy + 3} textAnchor="end" fontSize="9" className="fill-current text-muted font-mono">
                {val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* X-axis time labels */}
        {xTicks.map((xt, idx) => (
          <text
            key={idx}
            x={xt.x}
            y={h - 5}
            textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
            fontSize="9"
            className="fill-current text-muted font-mono"
          >
            {xt.label}
          </text>
        ))}

        {/* Optional threshold reference line */}
        {threshold && threshold.value >= lo && threshold.value <= hi && (
          <g>
            <line
              x1={padL}
              x2={w - padR}
              y1={py(threshold.value)}
              y2={py(threshold.value)}
              stroke={threshold.color}
              strokeWidth="1.2"
              strokeDasharray="5 4"
              opacity="0.85"
            />
            <text
              x={w - padR - 2}
              y={py(threshold.value) - 3}
              textAnchor="end"
              fontSize="8.5"
              fontWeight="700"
              fill={threshold.color}
            >
              {threshold.label}
            </text>
          </g>
        )}

        {fill && <path d={area} fill={`url(#${gridId})`} />}
        <path d={line} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />

        {/* Crosshair & active marker */}
        {hoverIdx !== null && (
          <line
            x1={px(activeIdx)}
            x2={px(activeIdx)}
            y1={padT}
            y2={padT + plotH}
            stroke={color}
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.6"
          />
        )}
        <circle cx={px(activeIdx)} cy={py(activeVal)} r="4" fill={color} stroke="#ffffff" strokeWidth="1.5" />
      </svg>
    </div>
  );
}

export function SparkLine({ series, color = '#2563eb', width = 88, height = 26 }: { series: MetricSeries[]; color?: string; width?: number; height?: number }) {
  if (!series || series.length < 2) {
    return <svg width={width} height={height} />;
  }
  const data = series.slice(-80);
  const vs = data.map((d) => d.v);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const span = Math.max(1e-6, hi - lo);
  const px = (i: number) => (i / (data.length - 1)) * width;
  const py = (v: number) => height - ((v - lo) / span) * height;
  const line = data.map((_, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)},${py(vs[i]).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} className="inline-block align-middle">
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyChart({ label, height = 160 }: { label?: string; height?: number; color?: string }) {
  return (
    <div style={{ height }} className="flex flex-col items-center justify-center rounded-lg border border-dashed border-stroke bg-panel-2/50 text-center">
      {label && <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>}
      <span className="mt-1 text-xs text-muted">Start a simulation to stream telemetry…</span>
    </div>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}

export function BarChart({
  data,
  height = 170,
  max,
  unit = '',
  decimals = 0,
}: {
  data: BarDatum[];
  height?: number;
  max?: number;
  unit?: string;
  decimals?: number;
}) {
  const m = max ?? Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="relative flex items-end gap-3 pt-4" style={{ height }}>
      {data.map((d) => {
        const barH = Math.max(6, (d.value / m) * (height - 42));
        return (
          <div key={d.label} className="flex flex-1 flex-col items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-txt-main">
              {d.value.toFixed(decimals)}
              {unit}
            </span>
            <div
              className="w-full max-w-[44px] rounded-t-md shadow-sm transition-all duration-200"
              style={{ height: barH, background: d.color ?? '#2563eb' }}
            />
            <span className="text-center text-[10px] font-semibold uppercase tracking-wide text-muted">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Gauge({
  value,
  max = 1,
  label,
  color = '#2563eb',
  suffix = '',
  decimals = 0,
}: {
  value: number;
  max?: number;
  label: string;
  color?: string;
  suffix?: string;
  decimals?: number;
}) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value / max));
  const dash = c * pct;
  return (
    <div className="flex flex-col items-center">
      <svg width="92" height="92" viewBox="0 0 90 90">
        <circle cx="45" cy="45" r={r} fill="none" stroke="currentColor" className="text-stroke" strokeWidth="7" />
        <circle
          cx="45"
          cy="45"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          transform="rotate(-90 45 45)"
        />
        <text x="45" y="43" textAnchor="middle" className="fill-current text-lg font-bold text-txt-main">
          {value.toFixed(decimals)}
        </text>
        <text x="45" y="58" textAnchor="middle" className="fill-current text-[9px] text-muted">
          {suffix}
        </text>
      </svg>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>
    </div>
  );
}
