import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw, Check } from 'lucide-react';
import { useSim } from '../store/SimContext';

export function PotholeAlertModal() {
  const { frame, command } = useSim();
  const [dismissedForId, setDismissedForId] = useState<string | null>(null);
  const [latchedActive, setLatchedActive] = useState(false);

  const isVillage = frame?.scenarioId === 'village_road';
  const potholeActor = isVillage ? frame?.actors?.find((a) => a.class === 'pothole') : undefined;
  const potholeRisk = isVillage ? frame?.risks?.find((r) => r.classification === 'pothole') : undefined;
  const ego = frame?.ego;

  const dy = potholeActor && ego ? potholeActor.position.y - ego.position.y : null;
  const distToPothole =
    potholeActor && ego
      ? Math.hypot(potholeActor.position.x - ego.position.x, potholeActor.position.y - ego.position.y)
      : potholeRisk?.distance ?? Infinity;

  // Hysteresis prevents flicker near entry/exit thresholds
  useEffect(() => {
    if (!frame || frame.status === 'idle' || frame.clock < 1 || !isVillage) {
      setDismissedForId(null);
      setLatchedActive(false);
      return;
    }

    const shouldEnter =
      dy !== null ? dy > 0 && distToPothole < 22 : (potholeRisk?.distance ?? Infinity) < 22;
    const shouldExit =
      dy !== null ? dy < -3 || distToPothole > 28 : (potholeRisk?.distance ?? Infinity) > 28;

    setLatchedActive((prev) => {
      if (!prev && shouldEnter) return true;
      if (prev && shouldExit) return false;
      return prev;
    });
  }, [frame?.status, frame?.clock, isVillage, dy, distToPothole, potholeRisk?.distance]);

  if (!frame || !isVillage || !latchedActive) {
    return null;
  }

  const potholeId = potholeActor?.id ?? 'pothole_hazard';
  if (dismissedForId === potholeId) {
    return null;
  }

  const selectedTraj = frame.candidates?.find((c) => c.id === frame.selectedTrajectoryId);
  const isEmergencyBrake = frame.emergencyBrakeActive || frame.drivingState === 'EMERGENCY_BRAKE';
  const isStopping =
    frame.decisionPriority === 'PotholeStop' ||
    selectedTraj?.type === 'slow_stop' ||
    selectedTraj?.type === 'emergency';
  const trajectoryLabel = frame.activeHazard?.trajectoryLabel ?? selectedTraj?.label ?? 'Shift Left Detour';
  const vehicleAction = isEmergencyBrake
    ? 'Emergency Brake Applied'
    : frame.activeHazard?.vehicleAction ?? (isStopping ? 'Stopping Before Pothole' : 'Bypassing Hazard');
  const displayDist = frame.activeHazard?.distance ?? distToPothole;

  const handlePotholeTrigger = () => {
    setDismissedForId(null);
    setLatchedActive(true);
    void command('reset', {
      scenarioId: 'village_road',
      seed: frame.seed ?? 42,
      plannerMode: frame.plannerMode ?? 'adaptive',
    }).then(() =>
      command('start', {
        seed: frame.seed ?? 42,
        plannerMode: frame.plannerMode ?? 'adaptive',
      }),
    );
  };

  return (
    <div className="pointer-events-none fixed right-5 top-16 z-40 w-[332px]">
      <div className="pointer-events-auto w-[332px] rounded-lg border border-stroke border-l-4 border-l-danger bg-panel/95 p-3.5 shadow-lg backdrop-blur-sm">
        <div className="flex h-6 items-center gap-2 border-b border-stroke pb-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-danger" />
          <span className="truncate text-xs font-semibold uppercase tracking-wider text-txt-main">
            Pothole Warning
          </span>
        </div>

        <div className="mt-2.5 space-y-1.5 text-xs">
          <div className="flex h-5 items-center justify-between gap-3">
            <span className="shrink-0 text-muted">Hazard Distance</span>
            <span className="truncate text-right font-mono font-semibold tabular-nums text-warn">
              {Number.isFinite(displayDist) ? `${displayDist.toFixed(1)} m` : 'Ahead'}
            </span>
          </div>
          <div className="flex h-5 items-center justify-between gap-3">
            <span className="shrink-0 text-muted">Trajectory Decision</span>
            <span className="truncate text-right font-mono font-semibold text-neon">
              {trajectoryLabel}
            </span>
          </div>
          <div className="flex h-5 items-center justify-between gap-3">
            <span className="shrink-0 text-muted">Vehicle Action</span>
            <span className={`truncate text-right font-mono font-semibold ${isEmergencyBrake ? 'text-danger' : 'text-txt-main'}`}>
              {vehicleAction}
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-stroke pt-2.5">
          <button
            type="button"
            onClick={handlePotholeTrigger}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-danger/40 bg-danger/10 px-2.5 text-[11px] font-semibold text-danger transition hover:bg-danger/20"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>Pothole Trigger</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissedForId(potholeId)}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md border border-stroke bg-panel-2 px-2.5 text-[11px] font-semibold text-txt-main transition hover:bg-stroke/40"
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>Acknowledge</span>
          </button>
        </div>
      </div>
    </div>
  );
}
