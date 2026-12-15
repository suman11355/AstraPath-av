import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { MetricsBundle, Scenario, SimRunSummary, SimulationFrame } from '@adaptive-av/shared';
import { api } from '../api';
import { connectWs } from '../lib/ws';

const MAX_RECORDED_FRAMES = 1200; // ~60 s at 20 Hz

export interface SimContextValue {
  /** Active frame (either live or the currently scrubbed replay frame). */
  frame: SimulationFrame | null;
  /** Latest live frame from backend. */
  liveFrame: SimulationFrame | null;
  /** Recorded frames for the current/last run (for timeline replay). */
  recordedFrames: SimulationFrame[];
  /** Null = live; number = index in recordedFrames. */
  replayIndex: number | null;
  setReplayIndex: React.Dispatch<React.SetStateAction<number | null>>;
  scenarios: Scenario[];
  metrics: MetricsBundle | null;
  lastRun: SimRunSummary | null;
  history: SimRunSummary[];
  wsConnected: boolean;
  liveUiSpeedKmh: number | null;
  setLiveUiSpeedKmh: (kmh: number | null) => void;
  command: (action: string, extra?: Record<string, unknown>) => Promise<void>;
  refreshHistory: () => Promise<void>;
}

const SimContext = createContext<SimContextValue | null>(null);

export function SimProvider({ children }: { children: React.ReactNode }) {
  const [liveFrame, setLiveFrame] = useState<SimulationFrame | null>(null);
  const [recordedFrames, setRecordedFrames] = useState<SimulationFrame[]>([]);
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [metrics, setMetrics] = useState<MetricsBundle | null>(null);
  const [lastRun, setLastRun] = useState<SimRunSummary | null>(null);
  const [history, setHistory] = useState<SimRunSummary[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveUiSpeedKmh, setLiveUiSpeedKmh] = useState<number | null>(null);
  const frameRef = useRef<SimulationFrame | null>(null);
  const lastClockRef = useRef<number>(-1);

  const refreshHistory = useCallback(async () => {
    try {
      const data = await api.getRuns();
      setHistory(data.runs ?? []);
    } catch {
      /* backend may be offline */
    }
  }, []);

  const ingestFrame = useCallback((f: SimulationFrame) => {
    frameRef.current = f;
    setLiveFrame(f);
    if (f.running) {
      if (f.clock < lastClockRef.current || f.epoch <= 1) {
        setRecordedFrames([f]);
        setReplayIndex(null);
      } else if (f.clock > lastClockRef.current) {
        setRecordedFrames((prev) => {
          const next = prev.length >= MAX_RECORDED_FRAMES ? prev.slice(prev.length - MAX_RECORDED_FRAMES + 1) : prev;
          return [...next, f];
        });
      }
      lastClockRef.current = f.clock;
    } else if (f.clock === 0) {
      lastClockRef.current = 0;
    } else if ((f.status === 'completed' || f.status === 'stopped') && f.clock > lastClockRef.current) {
      setRecordedFrames((prev) => {
        const next = prev.length >= MAX_RECORDED_FRAMES ? prev.slice(prev.length - MAX_RECORDED_FRAMES + 1) : prev;
        return [...next, f];
      });
      lastClockRef.current = f.clock;
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    const disconnected = connectWs({
      onFrame: (f) => {
        if (!disposed) {
          setWsConnected(true);
          ingestFrame(f);
        }
      },
      onMetrics: (m) => {
        if (!disposed) setMetrics(m);
      },
      onRunStatus: (r) => {
        if (!disposed) {
          setLastRun(r);
          void refreshHistory();
        }
      },
      onHistory: (runs) => {
        if (!disposed) setHistory(runs);
      },
      onConnected: () => {
        if (!disposed) setWsConnected(true);
      },
      onDisconnected: () => {
        if (!disposed) setWsConnected(false);
      },
    });
    void api.getScenarios().then((d) => {
      if (!disposed && d?.scenarios) setScenarios(d.scenarios);
    }).catch(() => undefined);
    void api.getState().then((res) => {
      if (!disposed && res?.frame && !frameRef.current) {
        ingestFrame(res.frame as SimulationFrame);
      }
    }).catch(() => undefined);
    void refreshHistory();
    return () => {
      disposed = true;
      disconnected();
    };
  }, [refreshHistory, ingestFrame]);

  const command = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    try {
      if (action === 'start' || action === 'reset' || action === 'set_scenario') {
        setReplayIndex(null);
        setRecordedFrames([]);
        lastClockRef.current = -1;
      }
      await api.command({ action: action as never, ...extra });
      const res = await api.getState().catch(() => null);
      if (res && res.frame) {
        ingestFrame(res.frame as SimulationFrame);
      }
    } catch (err) {
      console.warn('Simulation command error:', action, err);
    }
  }, [ingestFrame]);

  const activeFrame =
    replayIndex !== null && recordedFrames[replayIndex] ? recordedFrames[replayIndex] : liveFrame;

  const value: SimContextValue = {
    frame: activeFrame,
    liveFrame,
    recordedFrames,
    replayIndex,
    setReplayIndex,
    scenarios,
    metrics,
    lastRun,
    history,
    wsConnected,
    liveUiSpeedKmh,
    setLiveUiSpeedKmh,
    command,
    refreshHistory,
  };

  return <SimContext.Provider value={value}>{children}</SimContext.Provider>;
}

export function useSim(): SimContextValue {
  const ctx = useContext(SimContext);
  if (!ctx) throw new Error('useSim must be used within SimProvider');
  return ctx;
}

export function useFrame(): SimulationFrame | null {
  return useSim().frame;
}
