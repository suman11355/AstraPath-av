import { useEffect, useRef, useState } from 'react';
import type { ShutdownEvent } from '@adaptive-av/shared';
import { useFrame } from '../store/SimContext';

const LEVEL_STYLE: Record<string, string> = {
  info: 'text-neon',
  success: 'text-neon-3',
  warning: 'text-warn',
  critical: 'text-danger',
  error: 'text-danger',
};

export function EventLog({ limit = 40, height = 260 }: { limit?: number; height?: number }) {
  const frame = useFrame();
  const [events, setEvents] = useState<ShutdownEvent[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!frame) return;
    if (frame.epoch === 0 && frame.clock === 0) {
      // Fresh reset/scenario load: replace with deduplicated initial events
      const seen = new Set<string>();
      const uniq = (frame.events ?? []).filter((e) => {
        const k = `${(e.time ?? 0).toFixed(1)}|${e.level}|${e.message}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      setEvents(uniq.slice(0, limit + 20));
      return;
    }
    if (frame.events?.length) {
      setEvents((prev) => {
        const merged = [...frame.events, ...prev];
        const seenIds = new Set<string>();
        const seenMsg = new Set<string>();
        const uniq = merged.filter((e) => {
          const idKey = `${e.id}`;
          const msgKey = `${(e.time ?? 0).toFixed(1)}|${e.level}|${e.message}`;
          if (seenIds.has(idKey) || seenMsg.has(msgKey)) return false;
          seenIds.add(idKey);
          seenMsg.add(msgKey);
          return true;
        });
        return uniq.slice(0, limit + 20);
      });
    }
  }, [frame, limit]);

  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = 0;
  }, [events]);

  const rows = events.slice(0, limit);

  return (
    <div ref={boxRef} className="overflow-y-auto pr-2 font-mono text-[11px] leading-5" style={{ height }}>
      {rows.length === 0 && <div className="text-muted">Awaiting event stream…</div>}
      {rows.map((e, i) => (
        <div key={`${e.id}-${i}`} className="flex gap-2 border-b border-stroke/40 py-0.5 last:border-0">
          <span className="shrink-0 text-muted">[{(e.time ?? 0).toFixed(1)}s]</span>
          <span className="shrink-0 uppercase" style={{ color: `${LEVEL_STYLE[e.level] ?? '#93a3c0'}` }}>
            {e.level}
          </span>
          <span className="text-txt-main">{e.message}</span>
        </div>
      ))}
    </div>
  );
}