import type { ActorState, Vec2, ObjectClass, ScenarioParams } from '@adaptive-av/shared';
import { clamp, deg2rad, random } from '../utils/math';
import type { World } from './world';

export interface ActorDef {
  id: string;
  cls: ObjectClass;
  start: Vec2;
  headingDeg: number;
  speed: number; // m/s base
  maxSpeed: number;
  behavior: ActorBehavior;
  dims: { length: number; width: number; height: number };
  aggression: number;
  predictability: number; // 0..1 -> lower = more erratic
}

export type ActorBehavior =
  | 'follow_road'
  | 'oncoming'
  | 'crossing'
  | 'cut_in'
  | 'merging'
  | 'static'
  | 'idle'
  | 'weave'
  | 'stop_go'
  | 'sudden_stop';

interface ActorRuntime extends ActorDef {
  position: Vec2;
  heading: number;
  velocity: number; // scalar speed m/s (signed forward)
  velocityVec: Vec2;
  acceleration: number;
  behaviorTimer: number;
  phase: number; // for sinusoidal sway
  baseX: number; // lateral anchor
  prevV: number;
}

const DIMS: Record<ObjectClass, { length: number; width: number; height: number }> = {
  car: { length: 4.4, width: 1.8, height: 1.5 },
  bus: { length: 11.5, width: 2.5, height: 3.3 },
  truck: { length: 9.0, width: 2.3, height: 3.0 },
  auto_rickshaw: { length: 2.8, width: 1.4, height: 1.7 },
  motorcycle: { length: 2.0, width: 0.8, height: 1.1 },
  bicycle: { length: 1.7, width: 0.6, height: 1.0 },
  pedestrian: { length: 0.5, width: 0.5, height: 1.7 },
  cattle: { length: 2.4, width: 1.1, height: 1.5 },
  pushcart: { length: 1.6, width: 1.0, height: 1.4 },
  pothole: { length: 2.2, width: 2.2, height: 0.2 },
  unknown: { length: 1.0, width: 1.0, height: 1.0 },
};

const CLASS_SPEEDS: Record<ObjectClass, { cruise: number; max: number }> = {
  car: { cruise: 16, max: 26 },
  bus: { cruise: 13, max: 20 },
  truck: { cruise: 12, max: 18 },
  auto_rickshaw: { cruise: 10, max: 15 },
  motorcycle: { cruise: 12, max: 22 },
  bicycle: { cruise: 5, max: 8 },
  pedestrian: { cruise: 1.4, max: 2.2 },
  cattle: { cruise: 1.2, max: 3.0 },
  pushcart: { cruise: 0.6, max: 1.0 },
  pothole: { cruise: 0, max: 0 },
  unknown: { cruise: 2, max: 4 },
};

export function actorDims(cls: ObjectClass) {
  return DIMS[cls];
}

function randBetween(min: number, max: number): number {
  return min + random() * (max - min);
}

/** Ego travels along +y. startY anchors the ego; traffic relative coordinates. */
const EGO_START_Y = -8;

export class ActorEngine {
  private actors: ActorRuntime[] = [];

  clear() {
    this.actors = [];
  }

  getActors(): ActorState[] {
    return this.actors.map((a) => ({
      id: a.id,
      class: a.cls,
      position: { ...a.position },
      heading: a.heading,
      velocity: a.velocity,
      velocityVec: { ...a.velocityVec },
      acceleration: a.acceleration,
      dimensions: { ...a.dims },
      isEgo: false,
      isDynamic: a.behavior !== 'static',
    }));
  }

  private add(def: ActorDef) {
    // Enforce strict initial spawn clearance around ego start (0, EGO_START_Y)
    const start = { ...def.start };
    const halfW = def.dims.width / 2 + 2.6;
    if (Math.abs(start.x) < halfW && start.y > EGO_START_Y - 8 && start.y < EGO_START_Y + 20) {
      start.y = EGO_START_Y + 20 + random() * 14;
    }
    this.actors.push({
      ...def,
      start,
      position: { ...start },
      heading: deg2rad(def.headingDeg),
      velocity: def.speed,
      velocityVec: { x: Math.cos(deg2rad(def.headingDeg)) * def.speed, y: Math.sin(deg2rad(def.headingDeg)) * def.speed },
      acceleration: 0,
      behaviorTimer: randBetween(1.5, 4),
      phase: random() * Math.PI * 2,
      baseX: start.x,
      prevV: def.speed,
    });
  }

  populate(world: World, params: ScenarioParams, scenarioId: string) {
    this.clear();
    let id = 0;
    const nextId = () => `a${++id}`;
    const m = params.vehicleSpeed;
    const density = params.trafficDensity;
    const ped = params.pedestrianDensity;
    const agg = params.obstacleAggression;
    const corridorHalf = world.corridorHalfWidth;
    const roadStart = world.waypoints[0].y;
    const roadEnd = world.waypoints[world.waypoints.length - 1].y;

    const spawnVehicle = (
      cls: ObjectClass,
      headingDeg: number,
      startX: number,
      startY: number,
      behavior: ActorBehavior,
      extra: Partial<ActorDef> = {},
    ) => {
      this.add({
        id: nextId(),
        cls,
        start: { x: startX, y: startY },
        headingDeg,
        speed: CLASS_SPEEDS[cls].cruise * m * randBetween(0.75, 1.25),
        maxSpeed: CLASS_SPEEDS[cls].max * m,
        behavior,
        dims: DIMS[cls],
        aggression: agg,
        predictability: extra.predictability ?? randBetween(0.35, 0.85),
        ...extra,
      });
    };

    // --- Static vendor boxes / pushcarts on the roadside ---
    for (let i = 0; i < Math.round(3 + density * 4); i++) {
      const side = random() > 0.5 ? 1 : -1;
      const lat = side * randBetween(corridorHalf + 1, corridorHalf + 6);
      const lon = randBetween(roadStart, roadEnd);
      this.add({
        id: nextId(),
        cls: 'pushcart',
        start: { x: lat, y: lon },
        headingDeg: 0,
        speed: 0,
        maxSpeed: 0.4,
        behavior: 'static',
        dims: DIMS.pushcart,
        aggression: agg,
        predictability: 0.95,
      });
    }

    // --- Vehicles ahead in ego's direction (slower traffic) ---
    const aheadTypes: ObjectClass[] = ['car', 'auto_rickshaw', 'motorcycle', 'truck', 'car', 'bus'];
    const aheadCount = Math.max(1, Math.round(density * 4));
    for (let i = 0; i < aheadCount; i++) {
      const cls = aheadTypes[Math.floor(random() * aheadTypes.length)];
      const lat = randBetween(-2.5, 2.5);
      let lon = scenarioId === 'village_road'
        ? randBetween(EGO_START_Y + 38, EGO_START_Y + 65)
        : randBetween(EGO_START_Y + 16, EGO_START_Y + 55);
      const behavior: ActorBehavior = random() < 0.75 ? 'follow_road' : 'stop_go';
      spawnVehicle(cls, 90, lat, lon, behavior, { predictability: randBetween(0.4, 0.9) });
    }

    // --- Oncoming vehicles (head-on traffic, no lane discipline) ---
    const oncomingBudget: Record<string, { count: number; from: number; to: number; speedMul: number }> = {
      highway_merging: { count: 2, from: 55, to: 95, speedMul: 1 }, // fast highway opposition at distance
      unsignalized_intersection: { count: 2, from: 40, to: 75, speedMul: 0.8 },
      village_road: { count: 1, from: 45, to: 80, speedMul: 0.6 },
      dense_market: { count: 0, from: 0, to: 0, speedMul: 0 },
      cattle_crossing: { count: 1, from: 50, to: 85, speedMul: 0.5 },
    };
    const occ = oncomingBudget[scenarioId] ?? { count: 1, from: 45, to: 80, speedMul: 0.6 };
    let oncomingN = occ.count;
    if (occ.count === 0 && scenarioId === 'dense_market' && random() < 0.5) {
      // A single slow oncoming auto-rickshaw far ahead is realistic
      spawnVehicle('auto_rickshaw', 270, randBetween(-2, 2), EGO_START_Y + 70, 'oncoming', { predictability: 0.5 });
    }
    const oncomingTypes: ObjectClass[] = ['car', 'auto_rickshaw', 'motorcycle', 'bus'];
    for (let i = 0; i < oncomingN; i++) {
      const cls = oncomingTypes[Math.floor(random() * oncomingTypes.length)];
      const lat = randBetween(-3, 3);
      const lon = randBetween(EGO_START_Y + occ.from, EGO_START_Y + occ.to);
      const speedAdj = cls === 'motorcycle' ? 1.25 : occ.speedMul;
      this.add({
        id: nextId(),
        cls,
        start: { x: lat, y: lon },
        headingDeg: 270,
        speed: CLASS_SPEEDS[cls].cruise * m * speedAdj * randBetween(0.8, 1.1),
        maxSpeed: CLASS_SPEEDS[cls].max * m * speedAdj,
        behavior: 'oncoming',
        dims: DIMS[cls],
        aggression: agg,
        predictability: randBetween(0.35, 0.8),
      });
    }

    // --- Random crossing pedestrians along the corridor ---
    const pedCount = Math.max(1, Math.round(ped * 5));
    for (let i = 0; i < pedCount; i++) {
      this.add({
        id: nextId(),
        cls: 'pedestrian',
        start: { x: randBetween(-corridorHalf, corridorHalf), y: randBetween(EGO_START_Y + 20, EGO_START_Y + 58) },
        headingDeg: random() > 0.5 ? 90 : 270,
        speed: CLASS_SPEEDS.pedestrian.cruise * randBetween(0.7, 1.4),
        maxSpeed: CLASS_SPEEDS.pedestrian.max,
        behavior: 'crossing',
        dims: DIMS.pedestrian,
        aggression: agg,
        predictability: randBetween(0.4, 0.9),
      });
    }

    // --- Auto-rickshaws weaving through traffic ---
    const rickshawCount = Math.max(1, Math.round(density));
    for (let i = 0; i < rickshawCount; i++) {
      const rickshawY = scenarioId === 'village_road'
        ? randBetween(EGO_START_Y + 40, EGO_START_Y + 58)
        : randBetween(EGO_START_Y + 22, EGO_START_Y + 52);
      spawnVehicle('auto_rickshaw', 90, randBetween(-3, 3), rickshawY, 'weave', { predictability: 0.3 });
    }

    // --- Scenario-specific modifiers ---
    if (scenarioId === 'highway_merging') {
      this.add({
        id: nextId(),
        cls: 'truck',
        start: { x: -14, y: EGO_START_Y - 4 },
        headingDeg: 80,
        speed: 13 * m,
        maxSpeed: CLASS_SPEEDS.truck.max * m,
        behavior: 'merging',
        dims: DIMS.truck,
        aggression: agg,
        predictability: 0.55,
      });
      // A car that aggressively cuts in and brakes
      this.add({
        id: nextId(),
        cls: 'car',
        start: { x: 3, y: EGO_START_Y + 34 },
        headingDeg: 90,
        speed: 15 * m,
        maxSpeed: CLASS_SPEEDS.car.max * m,
        behavior: 'cut_in',
        dims: DIMS.car,
        aggression: 0.9,
        predictability: 0.3,
      });
    }

    if (scenarioId === 'unsignalized_intersection') {
      const corners = [
        { x: -18, y: EGO_START_Y + 14, hdg: 270, cls: 'auto_rickshaw' as ObjectClass, sp: 9 },
        { x: 18, y: EGO_START_Y + 14, hdg: 90, cls: 'motorcycle' as ObjectClass, sp: 9 },
        { x: 12, y: EGO_START_Y - 6, hdg: 0, cls: 'car' as ObjectClass, sp: 8 },
        { x: -12, y: EGO_START_Y - 8, hdg: 0, cls: 'pushcart' as ObjectClass, sp: 1.5 },
      ];
      for (const c of corners) {
        this.add({
          id: nextId(),
          cls: c.cls,
          start: { x: c.x, y: c.y },
          headingDeg: c.hdg,
          speed: c.sp * m,
          maxSpeed: c.sp * 1.6,
          behavior: 'crossing',
          dims: DIMS[c.cls],
          aggression: agg,
          predictability: 0.5,
        });
      }
    }

    if (scenarioId === 'cattle_crossing') {
      const herdX = randBetween(-2, 4);
      const herdY = randBetween(EGO_START_Y + 34, EGO_START_Y + 50);
      for (let i = 0; i < 3; i++) {
        this.add({
          id: nextId(),
          cls: 'cattle',
          start: { x: herdX + i * 2.5, y: herdY + i * 1.8 },
          headingDeg: random() > 0.5 ? 180 : 0,
          speed: CLASS_SPEEDS.cattle.cruise * randBetween(0.9, 1.6) * Math.min(1.5, agg + 0.7),
          maxSpeed: CLASS_SPEEDS.cattle.max,
          behavior: i === 1 ? 'sudden_stop' : 'crossing',
          dims: DIMS.cattle,
          aggression: agg,
          predictability: 0.3,
        });
      }
    }

    if (scenarioId === 'dense_market') {
      for (let i = 0; i < Math.round(ped * 7); i++) {
        const side = random() > 0.5 ? 1 : -1;
        this.add({
          id: nextId(),
          cls: 'pedestrian',
          // enter from road edges so they cross INTO the corridor
          start: { x: side * randBetween(6.5, 12), y: randBetween(EGO_START_Y + 20, EGO_START_Y + 55) },
          headingDeg: side > 0 ? 270 : 90,
          speed: CLASS_SPEEDS.pedestrian.cruise * randBetween(0.6, 1.5),
          maxSpeed: CLASS_SPEEDS.pedestrian.max,
          behavior: 'crossing',
          dims: DIMS.pedestrian,
          aggression: agg,
          predictability: 0.25,
        });
      }
      // A rickshaw that abruptly stops mid-lane, forcing replanning
      const cartLon = randBetween(EGO_START_Y + 30, EGO_START_Y + 46);
      this.add({
        id: nextId(),
        cls: 'auto_rickshaw',
        start: { x: randBetween(-2.5, 2.5), y: cartLon },
        headingDeg: 90,
        speed: 0.3,
        maxSpeed: 1,
        behavior: 'sudden_stop',
        dims: DIMS.auto_rickshaw,
        aggression: 0.9,
        predictability: 0.2,
      });
    }

    if (scenarioId === 'village_road') {
      // Potholes on the unmarked village road
      this.add({
        id: nextId(),
        cls: 'pothole',
        start: { x: 0.2, y: EGO_START_Y + 28 },
        headingDeg: 90,
        speed: 0,
        maxSpeed: 0,
        behavior: 'static',
        dims: DIMS.pothole,
        aggression: 0,
        predictability: 1.0,
      });
      this.add({
        id: nextId(),
        cls: 'pothole',
        start: { x: -1.3, y: EGO_START_Y + 52 },
        headingDeg: 90,
        speed: 0,
        maxSpeed: 0,
        behavior: 'static',
        dims: DIMS.pothole,
        aggression: 0,
        predictability: 1.0,
      });
    }
  }

  /** Advance all dynamic actors by dt seconds. */
  step(
    dt: number,
    params: ScenarioParams,
    world: World,
    ego: { position: Vec2; velocity: number; dimensions: { length: number; width: number } },
  ) {
    const m = params.vehicleSpeed;
    const roadStart = world.waypoints[0].y;
    const roadEnd = world.waypoints[world.waypoints.length - 1].y;
    for (const a of this.actors) {
      if (a.behavior === 'static') {
        a.velocity = 0;
        a.velocityVec = { x: 0, y: 0 };
        a.acceleration = 0;
        continue;
      }
      a.behaviorTimer -= dt;
      const prevPos = { x: a.position.x, y: a.position.y };
      const speedCap = this.computeYieldSpeedCap(a, ego, dt, world);
      this.stepActor(a, dt, m, world, speedCap);
      this.preventOverlapWithEgo(a, prevPos, ego);
      this.mutualAvoid(a, ego.position);
    }
    this.wrapActors(world, roadStart, roadEnd, ego.position);
  }

  /**
   * Reactive yielding & braking: every moving NPC checks for the ego vehicle
   * (and other static/slow obstacles) ahead in its corridor and decelerates,
   * stops, or steers slightly around a slowed/stopped ego instead of crashing into it.
   */
  private computeYieldSpeedCap(
    a: ActorRuntime,
    ego: { position: Vec2; velocity: number; dimensions: { length: number; width: number } },
    dt: number,
    world: World,
  ): number {
    const dirX = Math.cos(a.heading);
    const dirY = Math.sin(a.heading);
    const relX = ego.position.x - a.position.x;
    const relY = ego.position.y - a.position.y;
    const aheadDist = relX * dirX + relY * dirY;
    const latDist = Math.abs(-relX * dirY + relY * dirX);

    const corridorHalfW = (a.dims.width + ego.dimensions.width) * 0.5 + 0.85;
    const minStopDist = (a.dims.length + ego.dimensions.length) * 0.5 + 2.0;
    const safeHeadway = minStopDist + Math.max(4.0, Math.abs(a.velocity) * 1.15);

    let speedCap = Infinity;

    if (aheadDist > 0 && aheadDist < safeHeadway && latDist < corridorHalfW) {
      const bumperDist = aheadDist - (a.dims.length + ego.dimensions.length) * 0.5;
      const egoStoppedOrSlow = ego.velocity <= 0.5 || a.velocity > ego.velocity + 0.3 || bumperDist < 4.0;
      if (egoStoppedOrSlow) {
        if (aheadDist <= minStopDist) {
          speedCap = 0;
          a.velocity = Math.max(0, a.velocity - 14 * dt);
          if (aheadDist <= minStopDist - 0.3) a.velocity = 0;
        } else {
          const headwayRatio = (aheadDist - minStopDist) / (safeHeadway - minStopDist);
          speedCap = Math.max(0, Math.min(Math.max(0.5, ego.velocity + 0.2), a.maxSpeed * headwayRatio));
        }

        // Nudge toward own road edge to maintain lateral separation
        if (a.cls !== 'pedestrian' && a.cls !== 'cattle' && a.behavior !== 'crossing') {
          const steerSide = a.position.x >= ego.position.x ? 1 : -1;
          const maxShift = Math.max(1.5, world.corridorHalfWidth - a.dims.width * 0.5 - 0.3);
          const targetX = clamp(ego.position.x + steerSide * (corridorHalfW + 0.8), -maxShift, maxShift);
          if (Math.abs(targetX - ego.position.x) >= corridorHalfW) {
            a.baseX += (targetX - a.baseX) * Math.min(1, dt * 3.0);
          }
        }
      }
    }

    // Also check leading NPC actors in the same direction (avoid head-on oncoming deadlocks)
    for (const other of this.actors) {
      if (other === a || other.cls === 'pothole') continue;
      const sameDir = dirX * Math.cos(other.heading) + dirY * Math.sin(other.heading);
      if (sameDir < 0.2 && other.behavior !== 'static') continue;
      const ox = other.position.x - a.position.x;
      const oy = other.position.y - a.position.y;
      const oAhead = ox * dirX + oy * dirY;
      const oLat = Math.abs(-ox * dirY + oy * dirX);
      const oCorridor = (a.dims.width + other.dims.width) * 0.5 + 0.4;
      const oMinStop = (a.dims.length + other.dims.length) * 0.5 + 1.4;
      if (oAhead > 0 && oAhead < oMinStop + 4.0 && oLat < oCorridor) {
        const cap = oAhead <= oMinStop ? 0 : Math.max(0, (oAhead - oMinStop) * 0.9 + Math.max(0, other.velocity));
        if (cap < speedCap) speedCap = cap;
      }
    }

    return speedCap;
  }

  /** Clamp NPC movement if it would step into ego's collision envelope. */
  private preventOverlapWithEgo(
    a: ActorRuntime,
    prevPos: Vec2,
    ego: { position: Vec2; velocity: number; dimensions: { length: number; width: number } },
  ) {
    const dx = Math.abs(a.position.x - ego.position.x);
    const dy = Math.abs(a.position.y - ego.position.y);
    const minX = (a.dims.width + ego.dimensions.width) * 0.5 * 0.85;
    const minY = (a.dims.length + ego.dimensions.length) * 0.5 * 0.85;
    if (dx < minX && dy < minY) {
      // Revert longitudinal step and stop if ego is stationary/slow
      if (ego.velocity <= 0.5) {
        a.position.x = prevPos.x;
        a.position.y = prevPos.y;
        a.velocity = 0;
        a.velocityVec = { x: 0, y: 0 };
      }
    }
  }

  /** Side-step if an aggressive/lateral-moving vehicle sits atop the ego (never teleport cattle/pedestrians). */
  private mutualAvoid(a: ActorRuntime, egoPos: Vec2) {
    if (a.cls === 'cattle' || a.cls === 'pedestrian') return;
    if (a.behavior === 'crossing' || a.behavior === 'weave' || a.behavior === 'oncoming' || a.behavior === 'cut_in') {
      const dy = a.position.y - egoPos.y;
      const dx = a.position.x - egoPos.x;
      if (Math.abs(dy) < 6 && Math.abs(dx) < 2.2) {
        // divert laterally away from ego lane
        a.position.x = egoPos.x + (dx >= 0 ? 3.8 : -3.8);
        a.baseX = a.position.x;
        if (a.behavior === 'crossing') {
          a.heading = deg2rad(a.position.x > egoPos.x ? 90 : 270);
        }
      }
    }
  }

  private stepActor(a: ActorRuntime, dt: number, m: number, world: World, speedCap = Infinity) {
    const desired = Math.min(speedCap, a.maxSpeed * randBetween(0.85, 1.0) * m);
    const swayAmp = speedCap <= 0.2 ? 0 : a.behavior === 'weave' ? randBetween(1.2, 2.4) : 0.7;
    const swayFreq = a.behavior === 'weave' ? randBetween(0.8, 1.6) : 0.5;
    if (speedCap > 0.2) a.phase += dt * swayFreq;

    if (speedCap === 0) {
      a.velocity = Math.max(0, a.velocity - 14 * dt);
    }

    switch (a.behavior) {
      case 'follow_road':
      case 'stop_go': {
        if (a.behavior === 'stop_go' && a.behaviorTimer <= 0) {
          a.behaviorTimer = randBetween(1.5, 4);
          a.velocity = random() < 0.7 ? desired : 0;
        }
        this.longitudinal(a, dt, desired);
        a.position.x = a.baseX + Math.sin(a.phase) * swayAmp;
        a.heading = deg2rad(90 - 8 * Math.cos(a.phase));
        break;
      }
      case 'oncoming': {
        a.velocity = approach(a.velocity, desired, dt);
        a.position.y -= a.velocity * dt;
        a.position.x = a.baseX + Math.sin(a.phase + 1.3) * swayAmp;
        a.heading = deg2rad(-90 - 6 * Math.cos(a.phase));
        break;
      }
      case 'crossing': {
        const dir = { x: Math.cos(a.heading), y: Math.sin(a.heading) };
        a.velocity = approach(a.velocity, desired, dt);
        const move = a.velocity * dt;
        a.position.x += dir.x * move;
        a.position.y += dir.y * move;
        a.acceleration = a.velocity > 0.1 ? 0.4 : 0;
        break;
      }
      case 'cut_in': {
        // Bob rapidly between lanes while closing on ego speed
        a.velocity = approach(a.velocity, Math.min(speedCap, a.maxSpeed * 0.9 * m), dt * 1.5);
        a.position.y += a.velocity * dt;
        if (speedCap > 0.5) {
          a.position.x = 3.5 * Math.sin(a.phase * 1.2);
          a.heading = deg2rad(90 - 24 * Math.cos(a.phase * 1.2));
        }
        break;
      }
      case 'merging': {
        a.velocity = approach(a.velocity, Math.min(speedCap, a.maxSpeed * 0.9 * m), dt);
        a.position.y += a.velocity * dt;
        a.position.x = -14 + (a.position.y - world.waypoints[0].y) * 0.12;
        a.heading = deg2rad(90 - 15);
        break;
      }
      case 'weave': {
        a.velocity = approach(a.velocity, Math.min(speedCap, desired * 0.75), dt);
        a.position.y += a.velocity * dt;
        if (speedCap > 0.5) {
          a.position.x = Math.sin(a.phase) * swayAmp;
          a.heading = deg2rad(90 - 22 * Math.sin(a.phase));
        }
        break;
      }
      case 'sudden_stop': {
        a.velocity = Math.max(0, a.velocity - 9 * dt);
        a.position.y += a.velocity * dt;
        if (a.behaviorTimer <= 0 && a.velocity < 0.05) {
          a.behavior = 'follow_road';
          a.velocity = Math.min(speedCap, 1.5);
        }
        break;
      }
      case 'idle':
        break;
      case 'static':
        break;
    }

    a.velocityVec = { x: Math.cos(a.heading) * a.velocity, y: Math.sin(a.heading) * a.velocity };
    a.acceleration = (a.velocity - a.prevV) / Math.max(dt, 1e-6);
    a.prevV = a.velocity;
  }

  private longitudinal(a: ActorRuntime, dt: number, desired: number) {
    a.velocity = approach(a.velocity, desired, dt);
    a.position.y += a.velocity * dt;
  }

  private wrapActors(world: World, roadStart: number, roadEnd: number, egoPos: Vec2) {
    const maxY = roadEnd + 6;
    const minY = roadStart - 8;
    const halfX = world.corridorHalfWidth + 10;
    for (const a of this.actors) {
      if (a.behavior === 'static') continue;
      if (a.behavior === 'crossing') {
        if (a.position.x > halfX + 6 || a.position.x < -halfX - 6) {
          // re-enter from opposite side, ahead of ego with safe buffer
          const minAhead = Math.min(roadEnd - 4, egoPos.y + 20);
          const maxAhead = Math.min(roadEnd + 4, Math.max(minAhead + 10, egoPos.y + 45));
          a.position = { x: (a.position.x > 0 ? -1 : 1) * randBetween(3.5, 10), y: randBetween(minAhead, maxAhead) };
          a.heading = deg2rad(a.position.x > 0 ? 180 : 0);
        }
        continue;
      }
      const goingUp = a.velocity >= 0;
      if (goingUp && a.position.y > maxY) {
        a.position.y = minY;
        a.baseX = randBetween(-2.5, 2.5);
      } else if (!goingUp && a.position.y < minY) {
        a.position.y = maxY - randBetween(0, 8);
        a.baseX = randBetween(-3, 3);
      }
    }
  }
}

function approach(current: number, target: number, dt: number): number {
  const diff = target - current;
  const step = clamp(diff, -7 * dt, 4.5 * dt);
  return clamp(current + step, -0.5, Math.max(0.6, target * 1.4));
}