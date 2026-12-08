import React, { useState, useEffect } from 'react';
import { AlertTriangle, ShieldAlert, GitFork, ArrowRightCircle, X } from 'lucide-react';
import { useSim } from '../store/SimContext';

export function PotholeAlertModal() {
  const { frame } = useSim();
  const [dismissedForId, setDismissedForId] = useState<string | null>(null);

  // Auto-reset dismissal if we reset the simulation (must run unconditionally before early returns)
  useEffect(() => {
    if (!frame || frame.status === 'idle' || frame.clock < 1) {
      setDismissedForId(null);
    }
  }, [frame?.status, frame?.clock]);

  if (!frame || frame.scenarioId !== 'village_road') {
    return null;
  }

  // Find active pothole risk or actor in range
  const potholeActor = frame.actors?.find((a) => a.class === 'pothole');
  const potholeRisk = frame.risks?.find((r) => r.classification === 'pothole');
  const recentPotholeEvent = frame.events?.slice(-10).reverse().find(
    (e) => e.kind === 'pothole_detected' || e.message.includes('POTHOLE')
  );

  const ego = frame.ego;
  const distToPothole = potholeActor && ego
    ? Math.hypot(potholeActor.position.x - ego.position.x, potholeActor.position.y - ego.position.y)
    : potholeRisk?.distance ?? Infinity;

  // Active condition: pothole is ahead within 24m and ego hasn't passed it yet
  const isApproaching = potholeActor && ego
    ? potholeActor.position.y - ego.position.y > -2 && distToPothole < 24
    : (potholeRisk?.distance ?? Infinity) < 24;

  const isActive = isApproaching && (potholeRisk || recentPotholeEvent || distToPothole < 22);

  if (!isActive) {
    return null;
  }

  const potholeId = potholeActor?.id ?? 'pothole_hazard';
  if (dismissedForId === potholeId) {
    return null;
  }

  const selectedTraj = frame.candidates?.find((c) => c.id === frame.selectedTrajectoryId);
  const isEmergencyBrake = frame.drivingState === 'EMERGENCY_BRAKE' || (ego?.brake ?? 0) > 0.6;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-6 pt-16">
      <div className="pointer-events-auto relative w-full max-w-xl animate-bounce-short rounded-2xl border-2 border-red-500 bg-slate-900/95 p-5 text-white shadow-2xl backdrop-blur-md ring-4 ring-red-500/30">
        {/* Glow backdrop accent */}
        <div className="absolute -inset-1 -z-10 rounded-2xl bg-gradient-to-r from-red-600 to-amber-600 opacity-30 blur-lg animate-pulse" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-600 shadow-lg shadow-red-600/50 animate-pulse">
              <AlertTriangle className="h-7 w-7 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-red-950 px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-red-400 border border-red-800">
                  CRITICAL ROAD HAZARD
                </span>
                <span className="font-mono text-xs text-slate-400">
                  Unmarked Village Road
                </span>
              </div>
              <h2 className="mt-0.5 text-lg sm:text-xl font-black tracking-wide text-red-100">
                POTHOLE DETECTED , SLOW YOUR VEHICLE
              </h2>
            </div>
          </div>

          <button
            onClick={() => setDismissedForId(potholeId)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            title="Acknowledge alert"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action badges banner */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Action 1: Emergency Brake */}
          <div className="flex items-center gap-2.5 rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 shadow-inner">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/20 text-red-400">
              <ShieldAlert className="h-5 w-5 animate-pulse" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-red-300">
                Vehicle Action
              </div>
              <div className="font-mono text-sm font-extrabold text-red-200">
                EMERGENCY BRAKE APPLIED
              </div>
            </div>
          </div>

          {/* Action 2: Alternative Path Chosen */}
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3.5 py-2.5 shadow-inner">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <GitFork className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                Trajectory Decision
              </div>
              <div className="font-mono text-sm font-extrabold text-emerald-200">
                ALTERNATIVE PATH CHOSEN
              </div>
            </div>
          </div>
        </div>

        {/* Live telemetry row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-950/60 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Hazard Distance:</span>
            <span className="font-mono font-bold text-amber-400">
              {Number.isFinite(distToPothole) ? `${distToPothole.toFixed(1)} m` : 'Ahead'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">Brake Pressure:</span>
            <span className="font-mono font-bold text-red-400">
              {isEmergencyBrake ? '100% (FULL)' : `${Math.round((ego?.brake ?? 0) * 100)}%`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">Detour Route:</span>
            <span className="font-mono font-bold text-cyan-400">
              {selectedTraj ? selectedTraj.label : 'Shift Left Detour'}
            </span>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
            <span>Real-time autonomous collision avoidance engaged</span>
          </span>
          <button
            onClick={() => setDismissedForId(potholeId)}
            className="flex items-center gap-1 font-semibold text-slate-300 hover:text-white transition"
          >
            <span>Acknowledge</span>
            <ArrowRightCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default PotholeAlertModal;
