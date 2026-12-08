import type { ActorState, SensorDetection, SensorId, SensorStatus, Vec2, ScenarioParams } from '@adaptive-av/shared';
import { gaussian, clamp, rotate, random } from '../utils/math';

interface SensorModel {
  range: number;
  fovDeg: number;
  noiseStd: number; // meters
  confBase: number;
  detectProb: number;
  latencyMs: number;
  missingProb: number; // probability of a missed detection this frame
}

const SENSOR_MODELS: Record<SensorId, SensorModel> = {
  camera: {
    range: 80,
    fovDeg: 70,
    noiseStd: 0.4,
    confBase: 0.82,
    detectProb: 0.9,
    latencyMs: 45,
    missingProb: 0.04,
  },
  lidar: {
    range: 100,
    fovDeg: 120,
    noiseStd: 0.12,
    confBase: 0.97,
    detectProb: 0.97,
    latencyMs: 25,
    missingProb: 0.01,
  },
  radar: {
    range: 150,
    fovDeg: 100,
    noiseStd: 0.6,
    confBase: 0.75,
    detectProb: 0.82,
    latencyMs: 55,
    missingProb: 0.08,
  },
};

export function sensing(
  ego: ActorState,
  actors: ActorState[],
  params: ScenarioParams,
  time: number,
): Record<SensorId, SensorStatus> {
  const weather = params.weather ?? 'clear';
  const weatherNoiseBoost = weather === 'rain' ? 0.15 : weather === 'fog' ? 0.22 : weather === 'night' ? 0.12 : 0;
  const noiseBase = clamp(params.sensorNoise + weatherNoiseBoost, 0, 1); // 0..1
  const models = SENSOR_MODELS;

  const faults = new Set<SensorId>(params.sensorFaults ?? []);
  const statuses = {} as Record<SensorId, SensorStatus>;
  (Object.keys(models) as SensorId[]).forEach((sid) => {
    const baseModel = models[sid];
    if (faults.has(sid)) {
      statuses[sid] = {
        id: sid,
        online: false,
        healthy: false,
        fps: 0,
        range: 0,
        latencyMs: 0,
        noiseLevel: 1,
        detections: [],
        message: 'Fault injected (offline)',
      };
      return;
    }
    const rangeFactor =
      weather === 'fog' ? (sid === 'radar' ? 0.95 : 0.65) :
      weather === 'rain' ? (sid === 'camera' ? 0.85 : 0.92) :
      weather === 'night' ? (sid === 'camera' ? 0.75 : 1.0) : 1.0;
    const model: SensorModel = {
      ...baseModel,
      range: Math.round(baseModel.range * rangeFactor),
      confBase: weather === 'night' && sid === 'camera' ? baseModel.confBase * 0.8 : baseModel.confBase,
    };
    const detections = rawDetections(sid, model, ego, actors, noiseBase, time);
    statuses[sid] = {
      id: sid,
      online: true,
      healthy: weather !== 'fog' || sid === 'radar' || noiseBase < 0.85,
      fps: sid === 'camera' ? 30 : 20,
      range: model.range,
      latencyMs: model.latencyMs + gaussian(0, 5),
      noiseLevel: noiseBase,
      detections,
      points: sid === 'lidar' ? lidarPointCloud(ego, actors, model.range, noiseBase) : undefined,
      message: weather !== 'clear' ? `Weather: ${weather}` : undefined,
    };
  });
  return statuses;
}

/** Convert world actors to ego-frame detections with per-sensor noise. */
function rawDetections(
  sid: SensorId,
  model: SensorModel,
  ego: ActorState,
  actors: ActorState[],
  noiseBase: number,
  time: number,
): SensorDetection[] {
  const out: SensorDetection[] = [];
  const noise = model.noiseStd * (0.5 + noiseBase);
  const fovHalf = (model.fovDeg * Math.PI) / 360;
  const egoPos = ego.position;
  const egoHdg = ego.heading;

  actors.forEach((a, i) => {
    if (a.isEgo) return;
    // distance / range check
    const dx = a.position.x - egoPos.x;
    const dy = a.position.y - egoPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > model.range) return;

    // heading in world
    const relAngle = Math.atan2(dy, dx);
    let angleDiff = relAngle - egoHdg;
    while (angleDiff > Math.PI) angleDiff -= 2 * Math.PI;
    while (angleDiff < -Math.PI) angleDiff += 2 * Math.PI;
    if (Math.abs(angleDiff) > fovHalf) return; // outside FOV

    // probabilistic detection + time-varying glitch
    const dtGlitch = Math.sin(time * 3 + i) * 0.3;
    const detectP = Math.max(0.1, model.detectProb - noiseBase * 0.25 + dtGlitch * 0.02);
    if (random() > detectP) return;

    // measured position in ego frame
    const measured = {
      x: dx * Math.cos(-egoHdg) - dy * Math.sin(-egoHdg) + gaussian(0, noise),
      y: dx * Math.sin(-egoHdg) + dy * Math.cos(-egoHdg) + gaussian(0, noise),
    };
    const measuredDist = Math.sqrt(measured.x * measured.x + measured.y * measured.y) + 0.001;
    const relV = a.velocity;
    const speedNoise = gaussian(0, sid === 'radar' ? 0.15 : 0.5);

    // confidence decays with distance + noise
    const confBase = model.confBase * (1 - clamp(dist / model.range, 0, 1) * 0.5) * (1 - noiseBase * 0.25);
    const confidence = clamp(confBase + gaussian(0, 0.05), 0.2, 0.99);

    out.push({
      id: `${sid}-${i}`,
      sensor: sid,
      class: a.class,
      position: { x: measured.x, y: measured.y },
      globalPosition: {
        x: egoPos.x + measured.x * Math.cos(egoHdg) - measured.y * Math.sin(egoHdg),
        y: egoPos.y + measured.x * Math.sin(egoHdg) + measured.y * Math.cos(egoHdg),
      },
      distance: measuredDist,
      relativeSpeed: relV + speedNoise,
      relativeVelocity: rotate({ x: relV, y: 0 }, a.heading),
      confidence,
      latencyMs: model.latencyMs + gaussian(0, 4),
      range: measuredDist,
      azimuth: Math.atan2(measured.y, measured.x),
    });
  });
  return out;
}

/** Generate a pseudo-LiDAR point cloud around the ego (for camera/lidar viz). */
function lidarPointCloud(ego: ActorState, actors: ActorState[], range: number, noiseBase: number): Vec2[] {
  const pts: Vec2[] = [];
  const rings = 24;
  const perRing = 48;
  for (let r = 0; r < rings; r++) {
    const radius = (r / rings) * range;
    for (let i = 0; i < perRing; i++) {
      const ang = (i / perRing) * Math.PI * 2;
      // mark intensity if within an obstacle box
      let hit = 0;
      const wx = ego.position.x + radius * Math.cos(ang);
      const wy = ego.position.y + radius * Math.sin(ang);
      for (const a of actors) {
        if (a.isEgo) continue;
        const hw = a.dimensions.width / 2;
        const hl = a.dimensions.length / 2;
        const dx = wx - a.position.x;
        const dy = wy - a.position.y;
        const cos = Math.cos(-a.heading);
        const sin = Math.sin(-a.heading);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (Math.abs(lx) < hl && Math.abs(ly) < hw) {
          hit = 1;
          break;
        }
      }
      // add noise (small positional jitter)
      const jx = gaussian(0, 0.05 + noiseBase * 0.1);
      const jy = gaussian(0, 0.05 + noiseBase * 0.1);
      const intensity = hit ? 1 : 0.15;
      if (random() < intensity + 0.02) {
        pts.push({ x: radius * Math.cos(ang) + jx, y: radius * Math.sin(ang) + jy });
      }
    }
  }
  return pts;
}