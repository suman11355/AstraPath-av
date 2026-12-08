import type {
  ObjectClass,
  SafetyState,
  DrivingState,
  ModuleStatus,
  ModuleName,
  ActorState,
} from '@adaptive-av/shared';

export const CLASS_COLORS: Record<ObjectClass, string> = {
  car: '#2563eb', // blue
  bus: '#d97706', // amber
  truck: '#ea580c', // orange
  auto_rickshaw: '#059669', // emerald
  motorcycle: '#7c3aed', // purple
  bicycle: '#0284c7', // light blue
  pedestrian: '#e11d48', // rose
  cattle: '#15803d', // green
  pushcart: '#9333ea', // violet
  pothole: '#dc2626', // dark red hazard
  unknown: '#64748b', // slate
};

export const CLASS_LABELS: Record<ObjectClass, string> = {
  car: 'Car',
  bus: 'Bus',
  truck: 'Truck',
  auto_rickshaw: 'Auto-rickshaw',
  motorcycle: 'Motorcycle',
  bicycle: 'Bicycle',
  pedestrian: 'Pedestrian',
  cattle: 'Cattle',
  pushcart: 'Pushcart',
  pothole: 'Pothole Hazard',
  unknown: 'Unknown',
};

export const SAFETY_COLORS: Record<SafetyState, string> = {
  SAFE: '#10b981',
  CAUTION: '#0284c7',
  WARNING: '#d97706',
  CRITICAL: '#ef4444',
};

export const SAFETY_LEVELS: Record<SafetyState, string> = {
  SAFE: 'Safe',
  CAUTION: 'Caution',
  WARNING: 'Warning',
  CRITICAL: 'Critical',
};

export const MODULE_COLORS: Record<ModuleName, string> = {
  perception: '#0284c7',
  sensor_fusion: '#2563eb',
  tracking: '#059669',
  prediction: '#7c3aed',
  risk_assessment: '#d97706',
  decision: '#ea580c',
  path_planning: '#e11d48',
  vehicle_control: '#10b981',
};

export const MODULE_LABELS: Record<ModuleName, string> = {
  perception: 'Perception',
  sensor_fusion: 'Sensor Fusion',
  tracking: 'Object Tracking',
  prediction: 'Motion Prediction',
  risk_assessment: 'Risk Assessment',
  decision: 'Decision Making',
  path_planning: 'Path Planning',
  vehicle_control: 'Vehicle Control',
};

export function moduleStatusColor(s: ModuleStatus): string {
  switch (s) {
    case 'healthy':
      return '#10b981';
    case 'degraded':
      return '#0284c7';
    case 'warning':
      return '#d97706';
    case 'fault':
      return '#ef4444';
  }
}

export function formatKmh(v: number): string {
  return `${(v ?? 0).toFixed(1)} km/h`;
}

export function formatMs(v: number | undefined | null): string {
  if (v == null || Number.isNaN(v)) return '—';
  return `${v.toFixed(1)} ms`;
}

export function formatSec(v: number): string {
  if (v === Infinity || v == null || Number.isNaN(v) || v <= 0) return '∞';
  return `${v.toFixed(2)} s`;
}

export function formatTtc(ttc: number): string {
  if (!isFinite(ttc) || ttc <= 0 || ttc > 60) return '∞';
  return `${ttc.toFixed(2)}s`;
}

export function fmtPct(v: number): string {
  return `${(v * 100).toFixed(0)}%`;
}

export function fmt(n: number, digits = 2): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toFixed(digits);
}

/** Confidence-weighted contraction for a detection list. */
export function avgConfidence(items: { confidence: number }[]): number {
  if (items.length === 0) return 0;
  return items.reduce((a, b) => a + b.confidence, 0) / items.length;
}

/** Convert world (x lateral, y longitudinal) to a screen-friendly unit. */
export function worldToScreen(scale: number) {
  return (v: number) => v * scale;
}

export function actorBearing(actor: ActorState, ego: ActorState): number {
  const dx = actor.position.x - ego.position.x;
  const dy = actor.position.y - ego.position.y;
  return (Math.atan2(dx, dy) * 180) / Math.PI; // -180..180, 0 = ahead
}

export function clipText(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}