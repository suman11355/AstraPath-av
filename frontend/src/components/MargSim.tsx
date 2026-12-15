import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Car,
  Truck,
  Bus,
  Bike,
  User,
  PawPrint,
  ShoppingCart,
  AlertTriangle,
  Wifi,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useSim } from '../store/SimContext';
import { TeslaCarSvg } from './TeslaCarSvg';
import { TeslaSplitNav } from './TeslaSplitNav';

/* ---------- traffic signal types ---------- */

export type TrafficLightColor = 'RED' | 'YELLOW' | 'GREEN';
export type SignalMode = 'auto' | 'force_west' | 'force_north' | 'force_east' | 'force_south' | 'all_red';

/* ---------- geometry helpers ---------- */

interface Point {
  x: number;
  y: number;
}

interface PointWithAngle extends Point {
  angle: number;
}

interface ActorDef {
  id: string;
  type: 'car' | 'auto' | 'truck' | 'bus' | 'bike' | 'pedestrian' | 'animal' | 'pushcart' | 'pothole';
  period?: number;
  activeWindow?: [number, number];
  waypoints: Point[];
  pos?: PointWithAngle;
}

interface VisibleActor extends ActorDef {
  pos: PointWithAngle;
}

interface ScenarioDef {
  id: string;
  backendId: string;
  name: string;
  roadType: 'village' | 'intersection' | 'highway' | 'market' | 'cattle';
  description: string;
  waypoints: Point[];
  actors: ActorDef[];
}

function getPositionAtT(waypoints: Point[], t: number): PointWithAngle {
  t = Math.max(0, Math.min(1, t));
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const dx = waypoints[i + 1].x - waypoints[i].x;
    const dy = waypoints[i + 1].y - waypoints[i].y;
    const len = Math.sqrt(dx * dx + dy * dy);
    segLens.push(len);
    total += len;
  }
  const target = t * total;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= acc + segLens[i] || i === segLens.length - 1) {
      const segT = segLens[i] === 0 ? 0 : (target - acc) / segLens[i];
      const p0 = waypoints[i];
      const p1 = waypoints[i + 1];
      return {
        x: p0.x + (p1.x - p0.x) * segT,
        y: p0.y + (p1.y - p0.y) * segT,
        angle: (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI,
      };
    }
    acc += segLens[i];
  }
  const last = waypoints[waypoints.length - 1];
  return { x: last.x, y: last.y, angle: 0 };
}

/* ---------- intersection vehicle kinematics & state ---------- */

export interface IntersectionVehicleState {
  id: string;
  type: ActorDef['type'];
  approach: 'north' | 'south' | 'east' | 'west' | 'ped_n' | 'ped_s';
  x: number;
  y: number;
  angle: number;
  speed: number;
}

export function createInitialIntersectionVehicles(): IntersectionVehicleState[] {
  return [
    // North approach (heading South along x = 422, angle = 90)
    { id: 'in_auto', type: 'auto', approach: 'north', x: 422, y: 168, angle: 90, speed: 4.5 },
    { id: 'in_bus', type: 'bus', approach: 'north', x: 422, y: 115, angle: 90, speed: 3.8 },
    { id: 'in_bike', type: 'bike', approach: 'north', x: 422, y: 65, angle: 90, speed: 5.0 },

    // South approach (heading North along x = 378, angle = 270)
    { id: 'is_truck', type: 'truck', approach: 'south', x: 378, y: 332, angle: 270, speed: 3.8 },
    { id: 'is_auto', type: 'auto', approach: 'south', x: 378, y: 385, angle: 270, speed: 4.5 },
    { id: 'is_bike', type: 'bike', approach: 'south', x: 378, y: 435, angle: 270, speed: 5.0 },

    // East approach (heading West along y = 232, angle = 180)
    { id: 'ie_car', type: 'car', approach: 'east', x: 482, y: 232, angle: 180, speed: 4.8 },
    { id: 'ie_bus', type: 'bus', approach: 'east', x: 535, y: 232, angle: 180, speed: 3.8 },
    { id: 'ie_auto', type: 'auto', approach: 'east', x: 585, y: 232, angle: 180, speed: 4.4 },

    // West approach (heading East alongside Ego, angle = 0)
    { id: 'iw_bike', type: 'bike', approach: 'west', x: 315, y: 285, angle: 0, speed: 5.0 },
    { id: 'iw_auto', type: 'auto', approach: 'west', x: 235, y: 265, angle: 0, speed: 4.2 },

    // Pedestrians on crosswalks
    { id: 'ped_north', type: 'pedestrian', approach: 'ped_n', x: 356, y: 176, angle: 0, speed: 1.8 },
    { id: 'ped_south', type: 'pedestrian', approach: 'ped_s', x: 444, y: 324, angle: 180, speed: 1.8 },
  ];
}

export function stepIntersectionVehicles(
  vehicles: IntersectionVehicleState[],
  lights: { west: TrafficLightColor; north: TrafficLightColor; east: TrafficLightColor; south: TrafficLightColor },
): IntersectionVehicleState[] {
  const updated = vehicles.map((v) => ({ ...v }));
  const map: Record<string, IntersectionVehicleState> = {};
  for (const v of updated) map[v.id] = v;

  // 1. NORTH APPROACH (heading South, y increases from -40 to 540, stop line at y = 168)
  const isNorthOpen = lights.north === 'GREEN';
  const inAuto = map['in_auto'];
  const inBus = map['in_bus'];
  const inBike = map['in_bike'];

  if (inAuto) {
    if (isNorthOpen || inAuto.y > 175) {
      inAuto.y += inAuto.speed;
      if (inAuto.y > 540) inAuto.y = -40;
    } else if (inAuto.y < 168) {
      inAuto.y = Math.min(168, inAuto.y + inAuto.speed);
    }
  }

  if (inBus) {
    const autoAhead = inAuto && inAuto.y < 500 && inAuto.y > inBus.y ? inAuto.y - 48 : 168;
    if (isNorthOpen || inBus.y > 175) {
      inBus.y += inBus.speed;
      if (inBus.y > 540) inBus.y = -40;
    } else if (inBus.y < autoAhead) {
      inBus.y = Math.min(autoAhead, inBus.y + inBus.speed);
    }
  }

  if (inBike) {
    const busAhead = inBus && inBus.y < 500 && inBus.y > inBike.y ? inBus.y - 38 : 168;
    if (isNorthOpen || inBike.y > 175) {
      inBike.y += inBike.speed;
      if (inBike.y > 540) inBike.y = -40;
    } else if (inBike.y < busAhead) {
      inBike.y = Math.min(busAhead, inBike.y + inBike.speed);
    }
  }

  // 2. SOUTH APPROACH (heading North, y decreases from 540 to -40, stop line at y = 332)
  const isSouthOpen = lights.south === 'GREEN';
  const isTruck = map['is_truck'];
  const isAuto = map['is_auto'];
  const isBike = map['is_bike'];

  if (isTruck) {
    if (isSouthOpen || isTruck.y < 325) {
      isTruck.y -= isTruck.speed;
      if (isTruck.y < -40) isTruck.y = 540;
    } else if (isTruck.y > 332) {
      isTruck.y = Math.max(332, isTruck.y - isTruck.speed);
    }
  }

  if (isAuto) {
    const truckAhead = isTruck && isTruck.y > 0 && isTruck.y < isAuto.y ? isTruck.y + 48 : 332;
    if (isSouthOpen || isAuto.y < 325) {
      isAuto.y -= isAuto.speed;
      if (isAuto.y < -40) isAuto.y = 540;
    } else if (isAuto.y > truckAhead) {
      isAuto.y = Math.max(truckAhead, isAuto.y - isAuto.speed);
    }
  }

  if (isBike) {
    const autoAhead = isAuto && isAuto.y > 0 && isAuto.y < isBike.y ? isAuto.y + 38 : 332;
    if (isSouthOpen || isBike.y < 325) {
      isBike.y -= isBike.speed;
      if (isBike.y < -40) isBike.y = 540;
    } else if (isBike.y > autoAhead) {
      isBike.y = Math.max(autoAhead, isBike.y - isBike.speed);
    }
  }

  // 3. EAST APPROACH (heading West, x decreases from 840 to -40, stop line at x = 482)
  const isEastOpen = lights.east === 'GREEN';
  const ieCar = map['ie_car'];
  const ieBus = map['ie_bus'];
  const ieAuto = map['ie_auto'];

  if (ieCar) {
    if (isEastOpen || ieCar.x < 475) {
      ieCar.x -= ieCar.speed;
      if (ieCar.x < -40) ieCar.x = 840;
    } else if (ieCar.x > 482) {
      ieCar.x = Math.max(482, ieCar.x - ieCar.speed);
    }
  }

  if (ieBus) {
    const carAhead = ieCar && ieCar.x > 0 && ieCar.x < ieBus.x ? ieCar.x + 50 : 482;
    if (isEastOpen || ieBus.x < 475) {
      ieBus.x -= ieBus.speed;
      if (ieBus.x < -40) ieBus.x = 840;
    } else if (ieBus.x > carAhead) {
      ieBus.x = Math.max(carAhead, ieBus.x - ieBus.speed);
    }
  }

  if (ieAuto) {
    const busAhead = ieBus && ieBus.x > 0 && ieBus.x < ieAuto.x ? ieBus.x + 42 : 482;
    if (isEastOpen || ieAuto.x < 475) {
      ieAuto.x -= ieAuto.speed;
      if (ieAuto.x < -40) ieAuto.x = 840;
    } else if (ieAuto.x > busAhead) {
      ieAuto.x = Math.max(busAhead, ieAuto.x - ieAuto.speed);
    }
  }

  // 4. WEST APPROACH (heading East alongside Ego, x increases from -40 to 840, stop line at x = 318)
  const isWestOpen = lights.west === 'GREEN';
  const iwBike = map['iw_bike'];
  const iwAuto = map['iw_auto'];

  if (iwBike) {
    if (isWestOpen || iwBike.x > 325) {
      iwBike.x += iwBike.speed;
      if (iwBike.x > 840) iwBike.x = -40;
    } else if (iwBike.x < 315) {
      iwBike.x = Math.min(315, iwBike.x + iwBike.speed);
    }
  }

  if (iwAuto) {
    if (isWestOpen || iwAuto.x > 325) {
      iwAuto.x += iwAuto.speed;
      if (iwAuto.x > 840) iwAuto.x = -40;
    } else if (iwAuto.x < 235) {
      iwAuto.x = Math.min(235, iwAuto.x + iwAuto.speed);
    }
  }

  // 5. PEDESTRIANS ON CROSSWALKS
  const pedN = map['ped_north'];
  const pedS = map['ped_south'];

  if (pedN) {
    if (!isNorthOpen) {
      pedN.x += pedN.speed;
      if (pedN.x > 444) pedN.x = 356;
    }
  }

  if (pedS) {
    if (!isSouthOpen) {
      pedS.x -= pedS.speed;
      if (pedS.x < 356) pedS.x = 444;
    }
  }

  return updated;
}

function getActorPos(
  actor: ActorDef,
  tick: number,
  egoT: number,
  triggeredMap?: Record<string, number>,
  customPosMap?: Record<string, PointWithAngle>,
): PointWithAngle | null {
  if (customPosMap && customPosMap[actor.id]) {
    return customPosMap[actor.id];
  }

  if (actor.activeWindow) {
    const [t0, t1] = actor.activeWindow;
    if (egoT < t0 && (!triggeredMap || triggeredMap[actor.id] === undefined)) {
      return null;
    }
    if (triggeredMap && triggeredMap[actor.id] === undefined) {
      triggeredMap[actor.id] = tick;
    }
    const start = triggeredMap && triggeredMap[actor.id] !== undefined ? triggeredMap[actor.id] : tick;
    // Actor crosses road across 30 ticks (~4.5s), continuing smoothly even when ego car stops
    const duration = 30;
    const elapsed = Math.max(0, tick - start);
    const progress = Math.min(1.0, elapsed / duration);
    if (progress >= 1.0 && egoT > t1) return null;
    return getPositionAtT(actor.waypoints, progress);
  }
  const period = actor.period || 80;
  const raw = (tick % period) / period;
  const pp = raw < 0.5 ? raw * 2 : 2 - raw * 2;
  return getPositionAtT(actor.waypoints, pp);
}

function smoothPathD(points: Point[]): string {
  if (points.length < 2) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} `;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += `Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)} `;
  }
  const last = points[points.length - 1];
  d += `L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function formatClock(tick: number): string {
  const sec = Math.floor(tick * 0.15);
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/* ---------- scenario data ---------- */

const SCENARIOS: ScenarioDef[] = [
  {
    id: 'village',
    backendId: 'village_road',
    name: 'Unmarked Village Road',
    roadType: 'village',
    description:
      'Unmarked dirt road — a cow, a pedestrian, a cyclist, a pushcart vendor and an auto-rickshaw all share one undivided lane.',
    waypoints: [
      { x: 60, y: 440 },
      { x: 220, y: 360 },
      { x: 380, y: 280 },
      { x: 520, y: 190 },
      { x: 680, y: 90 },
    ],
    actors: [
      { id: 'v1', type: 'animal', period: 90, waypoints: [{ x: 250, y: 210 }, { x: 300, y: 340 }] },
      { id: 'v2', type: 'pedestrian', period: 70, waypoints: [{ x: 130, y: 400 }, { x: 210, y: 330 }] },
      { id: 'v3', type: 'bike', period: 60, waypoints: [{ x: 500, y: 260 }, { x: 570, y: 140 }] },
      { id: 'v4', type: 'pushcart', period: 100, waypoints: [{ x: 410, y: 300 }, { x: 340, y: 250 }] },
      { id: 'v5', type: 'auto', period: 80, waypoints: [{ x: 650, y: 130 }, { x: 590, y: 200 }] },
      { id: 'v_pothole1', type: 'pothole', waypoints: [{ x: 292, y: 322 }, { x: 292, y: 322 }] },
      { id: 'v_pothole2', type: 'pothole', waypoints: [{ x: 540, y: 176 }, { x: 540, y: 176 }] },
    ],
  },
  {
    id: 'intersection',
    backendId: 'unsignalized_intersection',
    name: 'Unsignalized Intersection',
    roadType: 'intersection',
    description:
      '4-way city crossing with active multi-phase traffic signals — only ONE signal arm opens at a time while all other 3 arms halt on RED.',
    waypoints: [
      { x: 40, y: 250 },
      { x: 250, y: 250 },
      { x: 400, y: 250 },
      { x: 550, y: 250 },
      { x: 760, y: 250 },
    ],
    actors: [
      // North approach vehicles (heading South along x=422)
      { id: 'in_auto', type: 'auto', waypoints: [{ x: 422, y: -40 }, { x: 422, y: 540 }] },
      { id: 'in_bus', type: 'bus', waypoints: [{ x: 422, y: -40 }, { x: 422, y: 540 }] },
      { id: 'in_bike', type: 'bike', waypoints: [{ x: 422, y: -40 }, { x: 422, y: 540 }] },

      // South approach vehicles (heading North along x=378)
      { id: 'is_truck', type: 'truck', waypoints: [{ x: 378, y: 540 }, { x: 378, y: -40 }] },
      { id: 'is_auto', type: 'auto', waypoints: [{ x: 378, y: 540 }, { x: 378, y: -40 }] },
      { id: 'is_bike', type: 'bike', waypoints: [{ x: 378, y: 540 }, { x: 378, y: -40 }] },

      // East approach vehicles (heading West along y=232)
      { id: 'ie_car', type: 'car', waypoints: [{ x: 840, y: 232 }, { x: -40, y: 232 }] },
      { id: 'ie_bus', type: 'bus', waypoints: [{ x: 840, y: 232 }, { x: -40, y: 232 }] },
      { id: 'ie_auto', type: 'auto', waypoints: [{ x: 840, y: 232 }, { x: -40, y: 232 }] },

      // West approach vehicles (heading East alongside Ego)
      { id: 'iw_bike', type: 'bike', waypoints: [{ x: -40, y: 285 }, { x: 840, y: 285 }] },
      { id: 'iw_auto', type: 'auto', waypoints: [{ x: -40, y: 265 }, { x: 840, y: 265 }] },

      // Crosswalk pedestrians
      { id: 'ped_north', type: 'pedestrian', waypoints: [{ x: 356, y: 176 }, { x: 444, y: 176 }] },
      { id: 'ped_south', type: 'pedestrian', waypoints: [{ x: 444, y: 324 }, { x: 356, y: 324 }] },
    ],
  },
  {
    id: 'highway',
    backendId: 'highway_merging',
    name: 'Highway Merging & Cut-ins',
    roadType: 'highway',
    description:
      'Highway on-ramp — a slow-moving truck eases in from the service lane, then an auto-rickshaw cuts across suddenly.',
    waypoints: [
      { x: 40, y: 300 },
      { x: 250, y: 300 },
      { x: 400, y: 288 },
      { x: 500, y: 268 },
      { x: 650, y: 258 },
      { x: 760, y: 258 },
    ],
    actors: [
      { id: 'h1', type: 'truck', period: 100, waypoints: [{ x: 600, y: 430 }, { x: 640, y: 270 }] },
      { id: 'h2', type: 'car', period: 60, waypoints: [{ x: 300, y: 292 }, { x: 500, y: 268 }] },
      { id: 'h3', type: 'auto', activeWindow: [0.32, 0.55], waypoints: [{ x: 560, y: 400 }, { x: 560, y: 268 }] },
      { id: 'h4', type: 'bike', period: 45, waypoints: [{ x: 100, y: 312 }, { x: 250, y: 296 }] },
    ],
  },
  {
    id: 'market',
    backendId: 'dense_market',
    name: 'Dense Market Street',
    roadType: 'market',
    description:
      'Dense market stretch — pushcarts, shoppers and a cyclist fill the roadway; there is no single clear lane to follow.',
    waypoints: [
      { x: 50, y: 420 },
      { x: 180, y: 380 },
      { x: 320, y: 400 },
      { x: 460, y: 360 },
      { x: 600, y: 390 },
      { x: 740, y: 350 },
    ],
    actors: [
      { id: 'm1', type: 'pushcart', period: 60, waypoints: [{ x: 200, y: 350 }, { x: 240, y: 400 }] },
      { id: 'm2', type: 'pushcart', period: 75, waypoints: [{ x: 480, y: 330 }, { x: 440, y: 380 }] },
      { id: 'm3', type: 'pedestrian', period: 40, waypoints: [{ x: 300, y: 360 }, { x: 340, y: 420 }] },
      { id: 'm4', type: 'pedestrian', period: 50, waypoints: [{ x: 560, y: 400 }, { x: 610, y: 350 }] },
      { id: 'm5', type: 'pedestrian', period: 65, waypoints: [{ x: 650, y: 330 }, { x: 690, y: 380 }] },
      { id: 'm6', type: 'bike', period: 55, waypoints: [{ x: 120, y: 400 }, { x: 380, y: 350 }] },
    ],
  },
  {
    id: 'cattle',
    backendId: 'cattle_crossing',
    name: 'Sudden Cattle Crossing',
    roadType: 'cattle',
    description:
      'Quiet rural road — normally clear, until a small group of cattle steps out into the road mid-block.',
    waypoints: [
      { x: 40, y: 250 },
      { x: 250, y: 248 },
      { x: 400, y: 250 },
      { x: 550, y: 248 },
      { x: 760, y: 250 },
    ],
    actors: [
      { id: 'c1', type: 'animal', activeWindow: [0.34, 0.72], waypoints: [{ x: 386, y: 65 }, { x: 386, y: 440 }] },
      { id: 'c2', type: 'animal', activeWindow: [0.34, 0.72], waypoints: [{ x: 408, y: 40 }, { x: 408, y: 440 }] },
      { id: 'c3', type: 'animal', activeWindow: [0.34, 0.72], waypoints: [{ x: 397, y: 15 }, { x: 397, y: 440 }] },
      { id: 'c4', type: 'car', period: 260, waypoints: [{ x: 640, y: 224 }, { x: 420, y: 226 }] },
    ],
  },
];

const BACKEND_TO_MARG: Record<string, string> = {
  village_road: 'village',
  unsignalized_intersection: 'intersection',
  highway_merging: 'highway',
  dense_market: 'market',
  cattle_crossing: 'cattle',
};

const ICONS: Record<string, LucideIcon> = {
  car: Car,
  auto: Car,
  truck: Truck,
  bus: Bus,
  bike: Bike,
  pedestrian: User,
  animal: PawPrint,
  pushcart: ShoppingCart,
  pothole: AlertTriangle,
};

const COLORS: Record<string, string> = {
  car: '#2563eb', // blue
  auto: '#d97706', // amber
  truck: '#475569', // slate
  bus: '#475569', // slate
  bike: '#0284c7', // sky
  pedestrian: '#e11d48', // rose
  animal: '#15803d', // green
  pushcart: '#7c3aed', // purple
  pothole: '#ef4444', // red hazard
};

const LEGEND = [
  { type: 'car', label: 'Car' },
  { type: 'auto', label: 'Auto-rickshaw' },
  { type: 'truck', label: 'Truck / bus' },
  { type: 'bike', label: 'Two-wheeler' },
  { type: 'pedestrian', label: 'Pedestrian' },
  { type: 'animal', label: 'Animal' },
  { type: 'pushcart', label: 'Pushcart' },
  { type: 'pothole', label: 'Pothole' },
];

const STATES = ['Cruise', 'Yield', 'Stop', 'Overtake', 'Creep', 'EmergencyBrake'] as const;
type MargState = (typeof STATES)[number];

const STATE_LABEL: Record<MargState, string> = {
  Cruise: 'Cruise',
  Yield: 'Yield',
  Stop: 'Stop',
  Overtake: 'Overtake',
  Creep: 'Creep',
  EmergencyBrake: 'Emergency brake',
};

const STATE_COLORS: Record<MargState, string> = {
  Cruise: '#10b981', // green
  Yield: '#d97706', // amber
  Stop: '#ea580c', // orange
  Overtake: '#2563eb', // blue
  Creep: '#7c3aed', // purple
  EmergencyBrake: '#ef4444', // red
};

const EGO_PERIOD = 140;

interface DecisionResult {
  state: MargState;
  minDist: number;
  nearest: VisibleActor | null;
  passingActors: VisibleActor[];
  isBusy: boolean;
  reason: string;
}

function computeDecision(
  scenarioId: string,
  egoPos: PointWithAngle,
  visibleActors: VisibleActor[],
  westLight?: TrafficLightColor,
  countdownSec?: number,
  activeOpenArm?: string,
): DecisionResult {
  let nearest: VisibleActor | null = null;
  let minDist = Infinity;
  const passingActors: VisibleActor[] = [];

  // Red Traffic Signal Enforcement for Ego Vehicle in Urban Intersection
  if (scenarioId === 'intersection' && (westLight === 'RED' || westLight === 'YELLOW')) {
    // If ego is approaching or stopped at the west stop line (x ≈ 318)
    if (egoPos.x >= 240 && egoPos.x <= 330) {
      return {
        state: 'Stop',
        minDist: 0,
        nearest: null,
        passingActors: [],
        isBusy: false,
        reason: `red traffic signal (West RED: ${countdownSec ?? 0}s) — stopped at stop line, ${activeOpenArm ?? 'cross'} arm flowing`,
      };
    }
  }

  // Ego vehicle heading unit vectors
  const rad = (egoPos.angle * Math.PI) / 180;
  const fx = Math.cos(rad);
  const fy = Math.sin(rad);
  const lx = -Math.sin(rad);
  const ly = Math.cos(rad);

  for (const a of visibleActors) {
    const d = dist(egoPos, a.pos);
    if (d < minDist) {
      minDist = d;
      nearest = a;
    }

    // Relative vector from ego to actor
    const dx = a.pos.x - egoPos.x;
    const dy = a.pos.y - egoPos.y;

    // Longitudinal distance along vehicle heading (+ ahead, - behind)
    const longDist = dx * fx + dy * fy;
    // Lateral distance perpendicular to vehicle heading (distance across road)
    const latDist = Math.abs(dx * lx + dy * ly);

    if (a.type === 'pothole') continue;
    // Object is directly passing in the forward path:
    // 1) Ahead of front bumper (4px to 48px ahead, not behind!)
    // 2) Within the road lane/corridor (latDist <= 22px)
    const isInPathCorridor = longDist >= 4 && longDist <= 48 && latDist <= 22;
    // Immediate direct contact danger
    const isProximityHazard = d <= 36 && longDist >= -2;

    if (isInPathCorridor || isProximityHazard) {
      passingActors.push(a);
    }
  }

  // Detect if the road is busy: 2 or more obstacles directly blocking the forward lane ahead
  const forwardBlocking = visibleActors.filter((a) => {
    const fdx = a.pos.x - egoPos.x;
    const fdy = a.pos.y - egoPos.y;
    const flong = fdx * fx + fdy * fy;
    const flat = Math.abs(fdx * lx + fdy * ly);
    return flong >= 5 && flong <= 65 && flat <= 26;
  });
  const isBusy = forwardBlocking.length >= 2;

  let state: MargState = 'Cruise';
  let reason = '';

  // Requirement: When road is busy or any object is passing, Emergency Brake is ENABLED
  // When they have passed, Emergency Brake is DISABLED
  if (passingActors.length > 0 || isBusy) {
    state = 'EmergencyBrake';
    if (passingActors.length > 0) {
      const primary = passingActors[0];
      const pDist = (dist(egoPos, primary.pos) / 13).toFixed(1);
      reason = `${primary.type} passing across path (${pDist}m)`;
    } else {
      reason = `busy road traffic ahead (${forwardBlocking.length} obstacles)`;
    }
  } else if (
    visibleActors.some((a) => {
      if (a.type !== 'pothole') return false;
      const fdx = a.pos.x - egoPos.x;
      const fdy = a.pos.y - egoPos.y;
      const flong = fdx * fx + fdy * fy;
      const flat = Math.abs(fdx * lx + fdy * ly);
      return flong >= 4 && flong <= 95 && flat <= 28;
    })
  ) {
    state = 'Overtake';
    reason = 'pothole ahead — swerving around crater';
  } else if (
    scenarioId === 'highway' &&
    nearest &&
    (nearest.type === 'truck' || nearest.type === 'bus') &&
    minDist < 200
  ) {
    state = 'Overtake';
    reason = `overtaking slower ${nearest.type}`;
  } else if (minDist < 110) {
    state = 'Yield';
    reason = `yielding to ${nearest ? nearest.type : 'traffic'}`;
  } else {
    state = 'Cruise';
    reason = 'road clear';
  }

  return { state, minDist, nearest, passingActors, isBusy, reason };
}

/* ---------- road backgrounds ---------- */

function RoadBackground({ roadType }: { roadType: ScenarioDef['roadType'] }) {
  switch (roadType) {
    case 'village': {
      const roadPath = 'M -20 480 L 220 360 L 380 280 L 520 190 L 790 22';
      return (
        <g>
          {/* Rural pasture ground */}
          <rect x="0" y="0" width="800" height="500" fill="#ebf0e6" />

          {/* Branching dirt footpaths */}
          <path d="M 85 65 Q 145 140 175 265 Q 190 325 140 398" fill="none" stroke="#dcc6a8" strokeWidth="26" strokeLinecap="round" />
          <path d="M 45 215 Q 130 245 200 355" fill="none" stroke="#dcc6a8" strokeWidth="20" strokeLinecap="round" />
          <path d="M 505 210 Q 595 270 670 305 Q 740 335 795 390" fill="none" stroke="#dcc6a8" strokeWidth="24" strokeLinecap="round" />
          <path d="M 675 305 Q 690 245 735 205" fill="none" stroke="#dcc6a8" strokeWidth="18" strokeLinecap="round" />

          {/* Grass tufts */}
          {[
            [295, 55], [375, 110], [45, 315], [460, 320], [565, 455], [755, 445], [270, 465],
          ].map(([gx, gy], i) => (
            <path
              key={'gr-' + i}
              d={`M ${gx - 5} ${gy} L ${gx - 3} ${gy - 6} M ${gx} ${gy} L ${gx} ${gy - 7} M ${gx + 5} ${gy} L ${gx + 3} ${gy - 5}`}
              stroke="#94a88a"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          ))}

          {/* Top-left cottage + wooden barn + haystack */}
          <g transform="translate(82, 58)">
            <rect x="-32" y="-10" width="52" height="36" rx="2" fill="#f3d5b5" stroke="#5c4033" strokeWidth="1.4" />
            <polygon points="-36,-10 -6,-30 24,-10" fill="#d97757" stroke="#5c4033" strokeWidth="1.4" />
            <rect x="-12" y="6" width="12" height="20" fill="#7c4a2d" />
            <rect x="6" y="4" width="9" height="9" fill="#bae6fd" stroke="#5c4033" strokeWidth="1" />
          </g>
          <g transform="translate(152, 42)">
            <rect x="-20" y="-6" width="38" height="28" fill="#a47551" stroke="#5c4033" strokeWidth="1.3" />
            <polygon points="-24,-6 -1,-22 22,-6" fill="#8b5e3c" stroke="#5c4033" strokeWidth="1.3" />
            <ellipse cx="26" cy="20" rx="14" ry="11" fill="#eab308" stroke="#854d0e" strokeWidth="1.2" />
          </g>

          {/* Bottom-left shed + haystack */}
          <g transform="translate(86, 178)">
            <rect x="-22" y="-6" width="42" height="28" fill="#b08968" stroke="#5c4033" strokeWidth="1.3" />
            <polygon points="-26,-6 -1,-20 24,-6" fill="#d4a373" stroke="#5c4033" strokeWidth="1.3" />
            <ellipse cx="-32" cy="18" rx="13" ry="10" fill="#eab308" stroke="#854d0e" strokeWidth="1.2" />
          </g>

          {/* Top-center stone well & fenced garden */}
          <g transform="translate(330, 82)">
            <ellipse cx="0" cy="12" rx="14" ry="8" fill="#94a3b8" stroke="#475569" strokeWidth="1.3" />
            <ellipse cx="0" cy="9" rx="10" ry="5" fill="#38bdf8" stroke="#475569" strokeWidth="1" />
            <path d="M -11 10 L -11 -8 L 11 -8 L 11 10" fill="none" stroke="#78350f" strokeWidth="2" />
            <polygon points="-14,-8 0,-18 14,-8" fill="#a16207" stroke="#5c4033" strokeWidth="1.1" />
          </g>
          <g transform="translate(445, 28)">
            <rect x="-42" y="-12" width="84" height="44" rx="4" fill="#8c6d53" stroke="#5c4033" strokeWidth="1.2" />
            {[-28, -10, 8, 26].map((cx) => (
              <g key={'tc-' + cx}>
                <circle cx={cx} cy="2" r="5" fill="#4ade80" stroke="#15803d" strokeWidth="0.9" />
                <circle cx={cx} cy="16" r="5" fill="#4ade80" stroke="#15803d" strokeWidth="0.9" />
              </g>
            ))}
          </g>

          {/* Right thatched hut + fenced crop field */}
          <g transform="translate(738, 160)">
            <rect x="-26" y="-4" width="50" height="32" fill="#f5ebe0" stroke="#5c4033" strokeWidth="1.3" />
            <polygon points="-32,-4 0,-26 30,-4" fill="#eab308" stroke="#854d0e" strokeWidth="1.3" />
            <rect x="-8" y="10" width="12" height="18" fill="#7c4a2d" />
          </g>
          <g transform="translate(745, 280)">
            <rect x="-36" y="-20" width="72" height="52" rx="4" fill="#7f5539" stroke="#5c4033" strokeWidth="1.2" />
            {[-22, -6, 10, 24].map((cx) => (
              <g key={'rc-' + cx}>
                <circle cx={cx} cy="-6" r="4.5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
                <circle cx={cx} cy="8" r="4.5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
                <circle cx={cx} cy="22" r="4.5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
              </g>
            ))}
          </g>

          {/* Bottom-center cottage + shed + crop patch */}
          <g transform="translate(555, 315)">
            <rect x="-26" y="-6" width="48" height="32" fill="#f5ebe0" stroke="#5c4033" strokeWidth="1.3" />
            <polygon points="-30,-6 -2,-24 26,-6" fill="#d97757" stroke="#5c4033" strokeWidth="1.3" />
            <rect x="-8" y="8" width="11" height="18" fill="#7c4a2d" />
          </g>
          <g transform="translate(465, 445)">
            <rect x="-46" y="-18" width="92" height="48" rx="4" fill="#7f5539" stroke="#5c4033" strokeWidth="1.2" />
            {[-32, -16, 0, 16, 32].map((cx) => (
              <g key={'bc-' + cx}>
                <circle cx={cx} cy="-4" r="5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
                <circle cx={cx} cy="12" r="5" fill="#4ade80" stroke="#15803d" strokeWidth="0.8" />
              </g>
            ))}
          </g>

          {/* Trees & bushes */}
          {[
            [28, 72, 16], [510, 295, 15], [768, 92, 17], [248, 480, 18], [678, 355, 11],
          ].map(([tx, ty, tr], i) => (
            <g key={'vt-' + i} transform={`translate(${tx}, ${ty})`}>
              <rect x="-2.5" y="4" width="5" height="14" fill="#78350f" />
              <circle cx="0" cy="0" r={tr} fill="#65a30d" stroke="#365314" strokeWidth="1.2" />
              <circle cx={-tr * 0.3} cy={-tr * 0.25} r={tr * 0.45} fill="#84cc16" opacity="0.65" />
            </g>
          ))}

          {/* Diagonal Village Road: gravel shoulders + asphalt + faint center dashes */}
          <path d={roadPath} fill="none" stroke="#d4c3a3" strokeWidth="104" strokeLinecap="round" strokeLinejoin="round" />
          <path d={roadPath} fill="none" stroke="#64748b" strokeWidth="90" strokeLinecap="round" strokeLinejoin="round" />
          <path d={roadPath} fill="none" stroke="#334155" strokeWidth="84" strokeLinecap="round" strokeLinejoin="round" />
          <path d={roadPath} fill="none" stroke="#1e293b" strokeWidth="74" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
          <path d={roadPath} fill="none" stroke="#94a3b8" strokeWidth="1.8" strokeDasharray="14 14" opacity="0.65" />

          {/* Triangular 30 km/h village sign */}
          <g transform="translate(632, 178)">
            <line x1="0" y1="6" x2="0" y2="26" stroke="#475569" strokeWidth="2" />
            <polygon points="0,-12 12,8 -12,8" fill="#ffffff" stroke="#dc2626" strokeWidth="2.4" strokeLinejoin="round" />
            <text x="0" y="5" textAnchor="middle" fontSize="8" fontWeight="800" fill="#0f172a">30</text>
          </g>
        </g>
      );
    }
    case 'intersection':
      return (
        <g>
          {/* Ground */}
          <rect x="0" y="0" width="800" height="500" fill="#e2e8f0" />

          {/* Road Asphalt */}
          <rect x="0" y="200" width="800" height="100" fill="#334155" />
          <rect x="350" y="0" width="100" height="500" fill="#334155" />

          {/* Sidewalk Curbs / Borders */}
          <line x1="0" y1="200" x2="350" y2="200" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="450" y1="200" x2="800" y2="200" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="0" y1="300" x2="350" y2="300" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="450" y1="300" x2="800" y2="300" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="350" y1="0" x2="350" y2="200" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="350" y1="300" x2="350" y2="500" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="450" y1="0" x2="450" y2="200" stroke="#94a3b8" strokeWidth="2.5" />
          <line x1="450" y1="300" x2="450" y2="500" stroke="#94a3b8" strokeWidth="2.5" />

          {/* Dashed Centerlines */}
          <line x1="0" y1="250" x2="310" y2="250" stroke="#fbbf24" strokeWidth="2.5" strokeDasharray="12 8" />
          <line x1="490" y1="250" x2="800" y2="250" stroke="#fbbf24" strokeWidth="2.5" strokeDasharray="12 8" />
          <line x1="400" y1="0" x2="400" y2="160" stroke="#fbbf24" strokeWidth="2.5" strokeDasharray="12 8" />
          <line x1="400" y1="340" x2="400" y2="500" stroke="#fbbf24" strokeWidth="2.5" strokeDasharray="12 8" />

          {/* Solid White Stop Lines */}
          <line x1="320" y1="202" x2="320" y2="298" stroke="#ffffff" strokeWidth="5" />
          <line x1="480" y1="202" x2="480" y2="298" stroke="#ffffff" strokeWidth="5" />
          <line x1="352" y1="170" x2="448" y2="170" stroke="#ffffff" strokeWidth="5" />
          <line x1="352" y1="330" x2="448" y2="330" stroke="#ffffff" strokeWidth="5" />

          {/* Zebra Pedestrian Crossings */}
          {/* West Crosswalk */}
          {[206, 218, 230, 242, 254, 266, 278, 290].map((y) => (
            <rect key={'zw-' + y} x="326" y={y} width="18" height="6" fill="#ffffff" opacity="0.9" rx="1" />
          ))}
          {/* East Crosswalk */}
          {[206, 218, 230, 242, 254, 266, 278, 290].map((y) => (
            <rect key={'ze-' + y} x="456" y={y} width="18" height="6" fill="#ffffff" opacity="0.9" rx="1" />
          ))}
          {/* North Crosswalk */}
          {[356, 368, 380, 392, 404, 416, 428, 440].map((x) => (
            <rect key={'zn-' + x} x={x} y="176" width="6" height="18" fill="#ffffff" opacity="0.9" rx="1" />
          ))}
          {/* South Crosswalk */}
          {[356, 368, 380, 392, 404, 416, 428, 440].map((x) => (
            <rect key={'zs-' + x} x={x} y="306" width="6" height="18" fill="#ffffff" opacity="0.9" rx="1" />
          ))}

          {/* Intersection Box Perimeter */}
          <rect x="350" y="200" width="100" height="100" fill="none" stroke="#64748b" strokeWidth="1" strokeDasharray="6 6" opacity="0.4" />
        </g>
      );
    case 'highway':
      return (
        <g>
          <defs>
            <pattern id="goreHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
              <line x1="0" y1="0" x2="0" y2="10" stroke="#94a3b8" strokeWidth="2.2" opacity="0.55" />
            </pattern>
            <linearGradient id="hwAsphalt" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#162032" />
              <stop offset="50%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#162032" />
            </linearGradient>
          </defs>

          {/* Deep midnight background */}
          <rect x="0" y="0" width="800" height="500" fill="#0b1120" />

          {/* Main 3-lane highway asphalt */}
          <rect x="0" y="180" width="800" height="160" fill="url(#hwAsphalt)" />

          {/* Curved merging on-ramp asphalt from bottom-right */}
          <path
            d="M 420 340 L 660 340 C 690 385, 725 435, 765 500 L 645 500 C 600 420, 540 365, 420 340 Z"
            fill="#1b263b"
          />

          {/* Top & bottom solid white highway shoulder lines */}
          <line x1="0" y1="180" x2="800" y2="180" stroke="#94a3b8" strokeWidth="2.2" opacity="0.8" />
          <line x1="0" y1="340" x2="425" y2="340" stroke="#94a3b8" strokeWidth="2.2" opacity="0.8" />
          <line x1="655" y1="340" x2="800" y2="340" stroke="#94a3b8" strokeWidth="2.2" opacity="0.8" />

          {/* Curved on-ramp outer curbs */}
          <path
            d="M 420 340 C 540 365, 600 420, 645 500"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2.2"
            opacity="0.8"
          />
          <path
            d="M 655 340 C 690 385, 725 435, 765 500"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2.2"
            opacity="0.8"
          />

          {/* Hatched gore chevron zone at merge */}
          <polygon
            points="430,340 605,340 645,425"
            fill="url(#goreHatch)"
            stroke="#94a3b8"
            strokeWidth="1.8"
            opacity="0.9"
          />

          {/* Dashed highway lane dividers */}
          {[220, 260, 300].map((y) => (
            <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="#64748b" strokeWidth="2" strokeDasharray="16 14" opacity="0.85" />
          ))}

          {/* Directional lane arrows on highway */}
          {[200, 240, 320].map((y) => (
            <g key={y} transform={`translate(140, ${y})`} opacity="0.55">
              <line x1="-14" y1="0" x2="12" y2="0" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M 6 -5 L 14 0 L 6 5" fill="none" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ))}

          {/* Directional merge arrow on on-ramp */}
          <g transform="translate(650, 445) rotate(-128)" opacity="0.6">
            <line x1="-14" y1="0" x2="12" y2="0" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M 6 -5 L 14 0 L 6 5" fill="none" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      );
    case 'market': {
      const roadCurve =
        'M -20 422 C 95 420, 130 374, 210 380 C 280 385, 315 408, 395 384 C 465 362, 515 352, 585 382 C 650 408, 710 356, 820 344';
      const stalls = [
        { x: 68, y: 175, c1: '#dc2626', c2: '#fef2f2' },
        { x: 172, y: 162, c1: '#7c3aed', c2: '#f5f3ff' },
        { x: 276, y: 168, c1: '#ea580c', c2: '#fff7ed' },
        { x: 382, y: 158, c1: '#2563eb', c2: '#eff6ff' },
        { x: 486, y: 164, c1: '#0284c7', c2: '#f0f9ff' },
        { x: 590, y: 156, c1: '#16a34a', c2: '#f0fdf4' },
        { x: 694, y: 148, c1: '#1d4ed8', c2: '#eff6ff' },
      ];
      return (
        <g>
          {/* Light promenade / sidewalk plaza */}
          <rect x="0" y="0" width="800" height="500" fill="#eef2f6" />
          <rect x="0" y="0" width="800" height="145" fill="#e2e8f0" opacity="0.55" />

          {/* Subtle sidewalk paver lines */}
          {Array.from({ length: 16 }).map((_, i) => (
            <line key={'pv-' + i} x1={i * 52} y1="220" x2={i * 52} y2="500" stroke="#cbd5e1" strokeWidth="0.8" opacity="0.5" />
          ))}

          {/* Left park tree */}
          <g transform="translate(28, 195)">
            <ellipse cx="0" cy="42" rx="16" ry="5" fill="#94a3b8" opacity="0.45" />
            <rect x="-3" y="18" width="6" height="24" rx="2" fill="#78350f" />
            <circle cx="0" cy="8" r="18" fill="#4ade80" stroke="#15803d" strokeWidth="1.5" />
            <circle cx="-6" cy="4" r="9" fill="#86efac" opacity="0.6" />
          </g>

          {/* Colorful market stalls along top sidewalk */}
          {stalls.map((st, idx) => (
            <g key={'stall-' + idx} transform={`translate(${st.x}, ${st.y})`}>
              {/* Shadow */}
              <rect x="-32" y="64" width="64" height="8" rx="3" fill="#94a3b8" opacity="0.35" />
              {/* Stall back & counter */}
              <rect x="-30" y="18" width="60" height="46" rx="2" fill="#fef3c7" stroke="#92400e" strokeWidth="1.2" />
              <rect x="-30" y="46" width="60" height="18" fill="#b45309" stroke="#78350f" strokeWidth="1" />
              {/* Produce crates */}
              <rect x="-24" y="50" width="14" height="10" rx="1.5" fill="#f59e0b" />
              <rect x="-6" y="50" width="14" height="10" rx="1.5" fill="#22c55e" />
              <rect x="12" y="50" width="12" height="10" rx="1.5" fill="#ef4444" />
              {/* Striped awning */}
              <path d="M -34 18 L -28 0 L 28 0 L 34 18 Z" fill={st.c1} stroke="#334155" strokeWidth="1.1" />
              {[-20, -4, 12].map((sx) => (
                <rect key={sx} x={sx} y="1" width="8" height="17" fill={st.c2} opacity="0.92" />
              ))}
              {/* Scalloped awning edge */}
              <line x1="-34" y1="19" x2="34" y2="19" stroke="#1e293b" strokeWidth="1.2" />
            </g>
          ))}

          {/* Street lamps & SPEED 15 sign */}
          {[126, 438].map((lx) => (
            <g key={'lamp-' + lx} transform={`translate(${lx}, 205)`}>
              <line x1="0" y1="0" x2="0" y2="48" stroke="#334155" strokeWidth="2.5" />
              <circle cx="0" cy="-2" r="5" fill="#fde68a" stroke="#475569" strokeWidth="1.2" />
            </g>
          ))}
          <g transform="translate(540, 212)">
            <line x1="0" y1="16" x2="0" y2="38" stroke="#475569" strokeWidth="2" />
            <rect x="-11" y="-4" width="22" height="22" rx="3" fill="#ffffff" stroke="#334155" strokeWidth="1.4" />
            <text x="0" y="4" textAnchor="middle" fontSize="5.5" fontWeight="700" fill="#475569">SPEED</text>
            <text x="0" y="13" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0f172a">15</text>
          </g>

          {/* Winding Market Road: outer curb + dark asphalt + dashed centerline */}
          <path d={roadCurve} fill="none" stroke="#cbd5e1" strokeWidth="136" strokeLinecap="round" />
          <path d={roadCurve} fill="none" stroke="#94a3b8" strokeWidth="124" strokeLinecap="round" />
          <path d={roadCurve} fill="none" stroke="#1e293b" strokeWidth="116" strokeLinecap="round" />
          <path d={roadCurve} fill="none" stroke="#0f172a" strokeWidth="104" strokeLinecap="round" opacity="0.65" />
          <path d={roadCurve} fill="none" stroke="#94a3b8" strokeWidth="2.2" strokeDasharray="16 14" opacity="0.85" />

          {/* Zebra Pedestrian Crosswalk 1 (left-center) */}
          <g transform="translate(335, 392) rotate(4)">
            <rect x="-20" y="-64" width="40" height="10" rx="2" fill="#facc15" opacity="0.9" />
            <rect x="-20" y="54" width="40" height="10" rx="2" fill="#facc15" opacity="0.9" />
            {[-46, -34, -22, -10, 2, 14, 26, 38].map((cy) => (
              <rect key={'cw1-' + cy} x="-18" y={cy} width="36" height="7" rx="1" fill="#f8fafc" opacity="0.92" />
            ))}
          </g>

          {/* Zebra Pedestrian Crosswalk 2 (right-center) */}
          <g transform="translate(555, 376) rotate(12)">
            <rect x="-20" y="-64" width="40" height="10" rx="2" fill="#facc15" opacity="0.9" />
            <rect x="-20" y="54" width="40" height="10" rx="2" fill="#facc15" opacity="0.9" />
            {[-46, -34, -22, -10, 2, 14, 26, 38].map((cy) => (
              <rect key={'cw2-' + cy} x="-18" y={cy} width="36" height="7" rx="1" fill="#f8fafc" opacity="0.92" />
            ))}
          </g>

          {/* Road surface "15" marking */}
          <text x="275" y="426" fontSize="13" fontWeight="800" fill="#cbd5e1" opacity="0.55" transform="rotate(-8 275 426)">
            15
          </text>

          {/* Pedestrian crossing diamond signs */}
          {[305, 520].map((sx, i) => (
            <g key={'psign-' + i} transform={`translate(${sx}, ${i === 0 ? 468 : 454})`}>
              <polygon points="0,-10 10,0 0,10 -10,0" fill="#facc15" stroke="#1e293b" strokeWidth="1.2" />
              <circle cx="0" cy="-3" r="1.8" fill="#1e293b" />
              <line x1="0" y1="-1" x2="0" y2="5" stroke="#1e293b" strokeWidth="1.5" />
            </g>
          ))}
        </g>
      );
    }
    case 'cattle':
      return (
        <g>
          {/* Rural pasture ground */}
          <rect x="0" y="0" width="800" height="500" fill="#ebf0e6" />

          {/* Pasture fields & farm fences */}
          <rect x="0" y="0" width="800" height="175" fill="#e1ead8" />
          <rect x="0" y="325" width="800" height="175" fill="#e1ead8" />
          <line x1="0" y1="168" x2="800" y2="168" stroke="#8b5e3c" strokeWidth="3" strokeDasharray="24 6" />
          <line x1="0" y1="332" x2="800" y2="332" stroke="#8b5e3c" strokeWidth="3" strokeDasharray="24 6" />

          {/* Farm shed & hay bales */}
          <g transform="translate(120, 78)">
            <rect x="-28" y="-12" width="54" height="34" fill="#a47551" stroke="#5c4033" strokeWidth="1.4" />
            <polygon points="-32,-12 -1,-30 30,-12" fill="#d97757" stroke="#5c4033" strokeWidth="1.4" />
            <ellipse cx="48" cy="14" rx="15" ry="11" fill="#eab308" stroke="#854d0e" strokeWidth="1.2" />
            <ellipse cx="76" cy="18" rx="13" ry="10" fill="#eab308" stroke="#854d0e" strokeWidth="1.2" />
          </g>

          {/* Trees */}
          {[
            [310, 84, 18], [560, 72, 20], [720, 108, 16], [190, 420, 19], [460, 435, 17], [680, 410, 20],
          ].map(([tx, ty, tr], i) => (
            <g key={'ct-' + i} transform={`translate(${tx}, ${ty})`}>
              <rect x="-3" y="4" width="6" height="15" fill="#78350f" />
              <circle cx="0" cy="0" r={tr} fill="#65a30d" stroke="#365314" strokeWidth="1.2" />
              <circle cx={-tr * 0.3} cy={-tr * 0.25} r={tr * 0.45} fill="#84cc16" opacity="0.6" />
            </g>
          ))}

          {/* Dirt cattle crossing trail across the road */}
          <path d="M 380 140 Q 410 250 385 365" fill="none" stroke="#dcc6a8" strokeWidth="56" strokeLinecap="round" opacity="0.7" />

          {/* Rural Highway: gravel shoulders + dark asphalt + dashed centerline */}
          <rect x="0" y="186" width="800" height="128" fill="#d4c3a3" />
          <rect x="0" y="196" width="800" height="108" fill="#1e293b" stroke="#64748b" strokeWidth="2" />
          <line x1="0" y1="250" x2="800" y2="250" stroke="#f8fafc" strokeWidth="2" strokeDasharray="16 14" opacity="0.75" />

          {/* Cattle crossing diamond warning sign */}
          <g transform="translate(310, 342)">
            <polygon points="0,-13 13,0 0,13 -13,0" fill="#facc15" stroke="#1e293b" strokeWidth="1.4" />
            <rect x="-5" y="-3" width="10" height="5" rx="1.5" fill="#1e293b" />
            <circle cx="5" cy="-3" r="2" fill="#1e293b" />
          </g>
        </g>
      );
    default:
      return null;
  }
}

/* ---------- traffic signal pole SVG component ---------- */

function TrafficSignalPost({
  x,
  y,
  label,
  activeColor,
}: {
  x: number;
  y: number;
  label: string;
  activeColor: TrafficLightColor;
}) {
  const isRed = activeColor === 'RED';
  const isYellow = activeColor === 'YELLOW';
  const isGreen = activeColor === 'GREEN';

  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Base & Post */}
      <circle cx="0" cy="0" r="3.5" fill="#334155" />
      <line x1="0" y1="0" x2="0" y2="-6" stroke="#1e293b" strokeWidth="2.5" />

      {/* Signal Housing */}
      <rect x="-8" y="-38" width="16" height="34" rx="3.5" fill="#0f172a" stroke="#334155" strokeWidth="1" />

      {/* RED Lens */}
      <circle
        cx="0"
        cy="-31"
        r="4"
        fill={isRed ? '#ef4444' : '#450a0a'}
        filter={isRed ? 'drop-shadow(0 0 5px #ef4444)' : undefined}
      />
      {isRed && <circle cx="0" cy="-31" r="5.5" fill="none" stroke="#ef4444" strokeWidth="1" opacity="0.6" />}

      {/* YELLOW Lens */}
      <circle
        cx="0"
        cy="-21"
        r="4"
        fill={isYellow ? '#eab308' : '#422006'}
        filter={isYellow ? 'drop-shadow(0 0 5px #eab308)' : undefined}
      />
      {isYellow && <circle cx="0" cy="-21" r="5.5" fill="none" stroke="#eab308" strokeWidth="1" opacity="0.6" />}

      {/* GREEN Lens */}
      <circle
        cx="0"
        cy="-11"
        r="4"
        fill={isGreen ? '#10b981' : '#064e3b'}
        filter={isGreen ? 'drop-shadow(0 0 5px #10b981)' : undefined}
      />
      {isGreen && <circle cx="0" cy="-11" r="5.5" fill="none" stroke="#10b981" strokeWidth="1" opacity="0.6" />}

      {/* Visors / Hoods */}
      <path d="M -5 -35 A 5 5 0 0 1 5 -35" fill="none" stroke="#0f172a" strokeWidth="1.5" />
      <path d="M -5 -25 A 5 5 0 0 1 5 -25" fill="none" stroke="#0f172a" strokeWidth="1.5" />
      <path d="M -5 -15 A 5 5 0 0 1 5 -15" fill="none" stroke="#0f172a" strokeWidth="1.5" />

      {/* Label Badge */}
      <rect x="-14" y="2" width="28" height="10" rx="2" fill="#0f172a" opacity="0.9" />
      <text x="0" y="9.5" fill="#f8fafc" fontSize="6.5" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
        {label}
      </text>
    </g>
  );
}

/* ---------- main MARG component connected to backend ---------- */

export function MargSim({ embedded = false }: { embedded?: boolean }) {
  const { frame, history, command, wsConnected, setLiveUiSpeedKmh } = useSim();

  const [scenarioId, setScenarioId] = useState<string>('village');
  const [signalMode, setSignalMode] = useState<SignalMode>('auto');
  const [localRunning, setLocalRunning] = useState(true);
  const [tick, setTick] = useState(0);
  const [completedRuns, setCompletedRuns] = useState(0);
  const [lastReplanTick, setLastReplanTick] = useState(-1000);
  const [latency, setLatency] = useState<number | null>(null);
  const [eventLog, setEventLog] = useState<string[]>(['00:00 — Cruise (clear)']);
  const [showLidar, setShowLidar] = useState(true);
  const [showPredicted, setShowPredicted] = useState(true);
  const [showPlanned, setShowPlanned] = useState(true);
  const [showDrivable, setShowDrivable] = useState(true);
  const [canvasView, setCanvasView] = useState<'tesla' | 'overhead'>('overhead');

  const prevStateRef = useRef<MargState>('Cruise');
  const prevEgoTRef = useRef(0);
  const prevEwLightRef = useRef<TrafficLightColor>('GREEN');
  const lastBackendReplanCount = useRef(0);
  const triggeredActorsRef = useRef<Record<string, number>>({});
  const brakeTicksRef = useRef(0);

  // Intersection vehicles state ref for smooth continuous kinematics
  const intersectionVehiclesRef = useRef<IntersectionVehicleState[]>(createInitialIntersectionVehicles());

  // 4-Phase Traffic Signal Engine: EXACTLY ONE SIGNAL OPEN AT A TIME
  // Cycle = 160 ticks (~24s) -> 40 ticks (~6s) per arm (32 ticks Green + 8 ticks Yellow)
  const cycleTick = Math.floor(tick) % 160;
  let westLight: TrafficLightColor = 'RED';
  let northLight: TrafficLightColor = 'RED';
  let eastLight: TrafficLightColor = 'RED';
  let southLight: TrafficLightColor = 'RED';
  let activeOpenArm: 'WEST' | 'NORTH' | 'EAST' | 'SOUTH' | 'NONE' = 'WEST';
  let countdownSec = 6;

  if (signalMode === 'force_west') {
    westLight = 'GREEN';
    activeOpenArm = 'WEST';
    countdownSec = 99;
  } else if (signalMode === 'force_north') {
    northLight = 'GREEN';
    activeOpenArm = 'NORTH';
    countdownSec = 99;
  } else if (signalMode === 'force_east') {
    eastLight = 'GREEN';
    activeOpenArm = 'EAST';
    countdownSec = 99;
  } else if (signalMode === 'force_south') {
    southLight = 'GREEN';
    activeOpenArm = 'SOUTH';
    countdownSec = 99;
  } else if (signalMode === 'all_red') {
    activeOpenArm = 'NONE';
    countdownSec = 99;
  } else {
    // Phase 0 (0..39): WEST OPEN (Ego arm)
    if (cycleTick < 32) {
      westLight = 'GREEN';
      activeOpenArm = 'WEST';
      countdownSec = Math.max(1, Math.round((32 - cycleTick) * 0.15));
    } else if (cycleTick < 40) {
      westLight = 'YELLOW';
      activeOpenArm = 'WEST';
      countdownSec = Math.max(1, Math.round((40 - cycleTick) * 0.15));
    }
    // Phase 1 (40..79): NORTH OPEN (North cross traffic)
    else if (cycleTick < 72) {
      northLight = 'GREEN';
      activeOpenArm = 'NORTH';
      countdownSec = Math.max(1, Math.round((72 - cycleTick) * 0.15));
    } else if (cycleTick < 80) {
      northLight = 'YELLOW';
      activeOpenArm = 'NORTH';
      countdownSec = Math.max(1, Math.round((80 - cycleTick) * 0.15));
    }
    // Phase 2 (80..119): EAST OPEN (East oncoming traffic)
    else if (cycleTick < 112) {
      eastLight = 'GREEN';
      activeOpenArm = 'EAST';
      countdownSec = Math.max(1, Math.round((112 - cycleTick) * 0.15));
    } else if (cycleTick < 120) {
      eastLight = 'YELLOW';
      activeOpenArm = 'EAST';
      countdownSec = Math.max(1, Math.round((120 - cycleTick) * 0.15));
    }
    // Phase 3 (120..159): SOUTH OPEN (South cross traffic)
    else if (cycleTick < 152) {
      southLight = 'GREEN';
      activeOpenArm = 'SOUTH';
      countdownSec = Math.max(1, Math.round((152 - cycleTick) * 0.15));
    } else {
      southLight = 'YELLOW';
      activeOpenArm = 'SOUTH';
      countdownSec = Math.max(1, Math.round((160 - cycleTick) * 0.15));
    }
  }

  const activeWestLightRef = useRef<TrafficLightColor>(westLight);
  activeWestLightRef.current = westLight;
  const activeLightsRef = useRef({ west: westLight, north: northLight, east: eastLight, south: southLight });
  activeLightsRef.current = { west: westLight, north: northLight, east: eastLight, south: southLight };
  const activeScenarioIdRef = useRef<string>(scenarioId);
  activeScenarioIdRef.current = scenarioId;

  // Determine active running state
  const isRunning = wsConnected && frame ? frame.status === 'running' : localRunning;
  const isPaused = frame?.status === 'paused';
  const isStopped = frame?.status === 'stopped' || frame?.status === 'idle';

  // Sync active scenario from backend frame only when backend scenarioId actually changes
  const prevBackendScenarioRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!frame?.scenarioId || frame.scenarioId === prevBackendScenarioRef.current) return;
    prevBackendScenarioRef.current = frame.scenarioId;
    if (BACKEND_TO_MARG[frame.scenarioId]) {
      setScenarioId(BACKEND_TO_MARG[frame.scenarioId]);
    }
  }, [frame?.scenarioId]);

  // Handle animation tick: advances time for actors; advances ego only if safe
  const [egoProgress, setEgoProgress] = useState(0);

  // Compute current decision state for speed regulation
  const activeDecisionStateRef = useRef<MargState>('Cruise');
  const smoothStepRateRef = useRef<number>(1.0);

  const lastIntTickRef = useRef(-1);
  useEffect(() => {
    if (!isRunning) return;
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dtMs = Math.min(80, Math.max(4, now - lastTime));
      lastTime = now;
      const dtFactor = dtMs / 150;

      setTick((prevTick) => {
        const nextTick = prevTick + dtFactor;
        const intTick = Math.floor(nextTick);
        if (intTick > lastIntTickRef.current) {
          lastIntTickRef.current = intTick;
          const st = activeDecisionStateRef.current;
          if (st === 'EmergencyBrake') {
            brakeTicksRef.current += 1;
          } else {
            brakeTicksRef.current = 0;
          }
          if (activeScenarioIdRef.current === 'intersection') {
            intersectionVehiclesRef.current = stepIntersectionVehicles(
              intersectionVehiclesRef.current,
              activeLightsRef.current,
            );
          }
        }
        return nextTick;
      });

      const st = activeDecisionStateRef.current;
      const isIntersectionRed =
        activeScenarioIdRef.current === 'intersection' &&
        (activeWestLightRef.current === 'RED' || activeWestLightRef.current === 'YELLOW');

      if (activeScenarioIdRef.current === 'village') {
        let targetRate = 1.0;
        if (st === 'EmergencyBrake') {
          targetRate = brakeTicksRef.current > 14 ? 0.18 : 0.0;
        } else if (st === 'Stop') {
          targetRate = 0.04;
        } else if (st === 'Yield') {
          targetRate = 0.45;
        } else if (st === 'Creep') {
          targetRate = 0.32;
        } else if (st === 'Overtake') {
          targetRate = 1.1;
        }
        const slew = targetRate < smoothStepRateRef.current ? 0.18 : 0.08;
        smoothStepRateRef.current += (targetRate - smoothStepRateRef.current) * Math.min(1, dtFactor * slew * 2.5);
        setEgoProgress((p) => (p + smoothStepRateRef.current * dtFactor) % EGO_PERIOD);
      } else if (st !== 'EmergencyBrake') {
        if (isIntersectionRed) {
          setEgoProgress((p) => {
            if (p >= 52.0 && p <= 55.5) return 54.0;
            return (p + 1.0 * dtFactor) % EGO_PERIOD;
          });
        } else {
          const stepRate = st === 'Stop' ? 0.05 : st === 'Yield' ? 0.4 : st === 'Creep' ? 0.3 : 1.0;
          setEgoProgress((p) => (p + stepRate * dtFactor) % EGO_PERIOD);
        }
      } else if (brakeTicksRef.current > 14 && activeScenarioIdRef.current !== 'cattle') {
        setEgoProgress((p) => (p + 0.18 * dtFactor) % EGO_PERIOD);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning]);

  const scenario = useMemo(() => SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0], [scenarioId]);
  const egoT = (egoProgress % EGO_PERIOD) / EGO_PERIOD;
  const egoPos = useMemo(() => getPositionAtT(scenario.waypoints, egoT), [scenario, egoT]);

  const visibleActors: VisibleActor[] = useMemo(() => {
    const list: VisibleActor[] = [];
    const customMap: Record<string, PointWithAngle> = {};
    if (scenario.id === 'intersection') {
      for (const v of intersectionVehiclesRef.current) {
        customMap[v.id] = { x: v.x, y: v.y, angle: v.angle };
      }
    }
    for (const a of scenario.actors) {
      const pos = getActorPos(a, tick, egoT, triggeredActorsRef.current, customMap);
      if (pos) {
        list.push({ ...a, pos });
      }
    }
    return list;
  }, [scenario, tick, egoT]);

  // Compute local decision fallback
  const localDecision = useMemo(
    () => computeDecision(scenario.id, egoPos, visibleActors, westLight, countdownSec, activeOpenArm),
    [scenario, egoPos, visibleActors, westLight, countdownSec, activeOpenArm],
  );

  // Map authoritative backend decisionPriority / safetyState to MARG state machine
  const backendDecisionState: MargState | null = useMemo(() => {
    if (!frame) return null;
    if (frame.decisionPriority) {
      switch (frame.decisionPriority) {
        case 'EmergencyBrake':
          return 'EmergencyBrake';
        case 'PotholeStop':
        case 'Stop':
          return 'Stop';
        case 'PotholeBypass':
        case 'Yield':
          return 'Yield';
        case 'Creep':
          return 'Creep';
        case 'Overtake':
          return 'Overtake';
        case 'Cruise':
        default:
          return 'Cruise';
      }
    }
    if (frame.emergencyBrakeActive || frame.safetyState === 'CRITICAL' || frame.drivingState === 'EMERGENCY_BRAKE') {
      return 'EmergencyBrake';
    }
    if (frame.drivingState === 'STOPPED' || frame.drivingState === 'BRAKING') {
      return 'Stop';
    }
    if (frame.drivingState === 'YIELDING' || frame.drivingState === 'STOP_AND_GO') {
      return 'Yield';
    }
    if (scenario.id === 'market' && (frame.ego?.speedKmh ?? 0) < 12) {
      return 'Creep';
    }
    if (frame.selectedTrajectoryId?.includes('overtake') || frame.selectedTrajectoryId?.includes('shift')) {
      return 'Overtake';
    }
    return 'Cruise';
  }, [frame, scenario.id]);

  // Use authoritative backend state whenever connected; fallback to local only when offline
  const isBackendAuthoritative = wsConnected && !!frame;
  const activeDecisionState: MargState = useMemo(() => {
    if (isBackendAuthoritative && backendDecisionState) {
      return backendDecisionState;
    }
    return localDecision.state;
  }, [isBackendAuthoritative, backendDecisionState, localDecision.state]);
  activeDecisionStateRef.current = activeDecisionState;

  const isEmergencyBrakeActive = isBackendAuthoritative
    ? Boolean(frame?.emergencyBrakeActive || activeDecisionState === 'EmergencyBrake')
    : activeDecisionState === 'EmergencyBrake';

  // Sync backend replan latency directly (no synthetic jitter)
  useEffect(() => {
    if (isBackendAuthoritative && frame) {
      const measured = frame.replanningLatencyMs ?? frame.currentTrajectory?.planningLatencyMs;
      if (typeof measured === 'number' && Number.isFinite(measured)) {
        setLatency(Math.max(1, Math.round(measured)));
      }
      if (frame.replans && frame.replans.length > lastBackendReplanCount.current) {
        lastBackendReplanCount.current = frame.replans.length;
        setLastReplanTick(tick);
      }
    }
  }, [isBackendAuthoritative, frame, tick]);

  // Sync backend event stream into event log (single authoritative timestamp source)
  useEffect(() => {
    if (frame?.events && frame.events.length > 0) {
      const recent = frame.events.slice(-8).reverse();
      const formatted = recent.map((e) => {
        const tSec = Math.max(0, e.time ?? 0);
        const mm = String(Math.floor(tSec / 60)).padStart(2, '0');
        const ss = String(Math.floor(tSec % 60)).padStart(2, '0');
        const detail = (e.data?.detail as string) || '';
        return `${mm}:${ss} — ${e.message}${detail ? ` (${detail})` : ''}`;
      });
      setEventLog(formatted);
    }
  }, [frame?.events]);

  // Log traffic signal transitions in Urban Intersection
  const prevOpenArmRef = useRef<string>('WEST');
  useEffect(() => {
    if (scenario.id === 'intersection') {
      if (activeOpenArm !== prevOpenArmRef.current) {
        prevOpenArmRef.current = activeOpenArm;
        const msg =
          activeOpenArm === 'WEST'
            ? '🚦 SIGNAL: WEST OPEN (Ego proceeding, North/East/South stopped on RED)'
            : activeOpenArm === 'NORTH'
            ? '🚦 SIGNAL: NORTH OPEN (North vehicles flowing, West/East/South stopped on RED)'
            : activeOpenArm === 'EAST'
            ? '🚦 SIGNAL: EAST OPEN (East vehicles flowing, West/North/South stopped on RED)'
            : activeOpenArm === 'SOUTH'
            ? '🚦 SIGNAL: SOUTH OPEN (South vehicles flowing, West/North/East stopped on RED)'
            : '🚦 SIGNAL: ALL RED (All approaches stopped on RED)';
        setEventLog((log) => [`${formatClock(tick)} — ${msg}`, ...log].slice(0, 8));
      }
    }
  }, [activeOpenArm, scenario.id, tick]);

  // Monitor state transitions (only log locally when backend is offline)
  useEffect(() => {
    if (prevEgoTRef.current > 0.85 && egoT < 0.15) {
      triggeredActorsRef.current = {};
      brakeTicksRef.current = 0;
      setCompletedRuns((c) => c + 1);
      if (!isBackendAuthoritative) {
        setEventLog((log) => [`${formatClock(tick)} — Run complete, restarting scenario`, ...log].slice(0, 8));
      }
    }
    prevEgoTRef.current = egoT;

    if (activeDecisionState !== prevStateRef.current) {
      const wasBraking = prevStateRef.current === 'EmergencyBrake';
      const isBraking = activeDecisionState === 'EmergencyBrake';
      prevStateRef.current = activeDecisionState;
      setLastReplanTick(tick);
      if (!isBackendAuthoritative) {
        if (!latency) {
          setLatency(Math.round(12 + Math.abs(Math.sin(tick * 12.9898)) * 18));
        }
        const label = localDecision.nearest
          ? `${localDecision.nearest.type} @ ${(localDecision.minDist / 13).toFixed(1)}m`
          : 'clear';

        let eventMsg: string;
        if (isBraking) {
          eventMsg = `🚨 EMERGENCY BRAKE ENABLED — ${localDecision.reason || label}`;
        } else if (wasBraking) {
          eventMsg = `✅ EMERGENCY BRAKE DISABLED — Objects passed, resuming cruise`;
        } else {
          eventMsg = `${STATE_LABEL[activeDecisionState]} (${label})`;
        }
        setEventLog((log) => [`${formatClock(tick)} — ${eventMsg}`, ...log].slice(0, 8));
      }
    }
  }, [tick, activeDecisionState, egoT, latency, localDecision, isBackendAuthoritative]);

  // Select Scenario: update MARG state and backend simulation simultaneously
  function selectScenario(id: string) {
    triggeredActorsRef.current = {};
    brakeTicksRef.current = 0;
    intersectionVehiclesRef.current = createInitialIntersectionVehicles();
    setScenarioId(id);
    setSignalMode('auto');
    prevOpenArmRef.current = 'WEST';
    setTick(0);
    lastIntTickRef.current = -1;
    setEgoProgress(0);
    setCompletedRuns(0);
    setLastReplanTick(-1000);
    setLatency(null);
    setEventLog(['00:00 — Cruise (clear)']);
    prevStateRef.current = 'Cruise';
    prevEgoTRef.current = 0;

    const targetScenario = SCENARIOS.find((s) => s.id === id);
    if (targetScenario) {
      void command('set_scenario', { scenarioId: targetScenario.backendId });
    }
  }

  // Explicit button handlers:
  function handleStart() {
    setLocalRunning(true);
    if (frame?.status === 'paused') {
      void command('resume');
    } else {
      void command('start');
    }
  }

  function handlePause() {
    setLocalRunning(false);
    void command('pause');
  }

  function handleStop() {
    setLocalRunning(false);
    void command('stop');
  }

  function handleReset() {
    triggeredActorsRef.current = {};
    brakeTicksRef.current = 0;
    intersectionVehiclesRef.current = createInitialIntersectionVehicles();
    setTick(0);
    lastIntTickRef.current = -1;
    setEgoProgress(0);
    setLastReplanTick(-1000);
    setLatency(null);
    prevStateRef.current = 'Cruise';
    prevEgoTRef.current = 0;
    void command('reset');
  }

  const replanning = (lastReplanTick >= 0 && tick - lastReplanTick < 14) || frame?.drivingState === 'EMERGENCY_BRAKE';
  const smoothness =
    lastReplanTick < 0 ? 0.95 : Math.max(0.55, 0.95 - 0.32 * Math.exp(-(tick - lastReplanTick) / 6));

  // Minimum obstacle distance in meters (authoritative from backend frame when connected)
  const minDistM = useMemo(() => {
    if (isBackendAuthoritative && frame) {
      if (frame.activeHazard) return frame.activeHazard.distance.toFixed(1);
      if (frame.risks && frame.risks.length > 0) {
        const minD = Math.min(...frame.risks.map((r) => r.distance));
        if (Number.isFinite(minD)) return minD.toFixed(1);
      }
      return null;
    }
    return localDecision.minDist === Infinity ? null : (localDecision.minDist / 13).toFixed(1);
  }, [isBackendAuthoritative, frame, localDecision.minDist]);

  const completion = Math.round(egoT * 100);

  // Speed synced with live car motion on Village Road, and backend ego speed on other scenarios
  const villageLiveSpeedKmh = useMemo(() => {
    if (!isRunning) return 0;
    const rate = smoothStepRateRef.current;
    if (rate < 0.03) return 0;
    const raw = rate * 32 + Math.sin(tick * 0.45) * 0.7;
    return Math.max(0, Math.round(raw * 10) / 10);
  }, [isRunning, tick]);

  useEffect(() => {
    if (scenario.id === 'village') {
      setLiveUiSpeedKmh(villageLiveSpeedKmh);
    } else {
      setLiveUiSpeedKmh(null);
    }
    return () => setLiveUiSpeedKmh(null);
  }, [scenario.id, villageLiveSpeedKmh, setLiveUiSpeedKmh]);

  const speedKph = useMemo(() => {
    if (!isRunning) return 0;
    if (scenario.id === 'village') {
      return Math.round(villageLiveSpeedKmh);
    }
    if (isBackendAuthoritative && frame?.ego) {
      return Math.max(0, Math.round(frame.ego.speedKmh));
    }
    const cruiseByScenario: Record<string, number> = {
      market: 20,
      intersection: 25,
      village: 32,
      cattle: 43,
      highway: 58,
    };
    const baseCruise = cruiseByScenario[scenario.id] ?? 32;
    const targetSpeed =
      activeDecisionState === 'EmergencyBrake' || activeDecisionState === 'Stop'
        ? 0
        : activeDecisionState === 'Yield'
        ? Math.max(8, Math.round(baseCruise * 0.4))
        : activeDecisionState === 'Creep'
        ? Math.max(6, Math.round(baseCruise * 0.3))
        : activeDecisionState === 'Overtake'
        ? baseCruise + 8
        : baseCruise;
    return targetSpeed === 0 ? 0 : Math.max(0, Math.round(targetSpeed + Math.sin(tick / 3) * 1.2));
  }, [isRunning, isBackendAuthoritative, frame?.ego, activeDecisionState, scenario.id, tick]);

  const headingDeg = useMemo(() => {
    if (frame?.ego) {
      const deg = (frame.ego.heading * 180) / Math.PI;
      return Math.round(((deg % 360) + 360) % 360);
    }
    return Math.round(((egoPos.angle % 360) + 360) % 360);
  }, [frame?.ego, egoPos.angle]);

  const nominalSamples = useMemo(() => {
    const pts: PointWithAngle[] = [];
    for (let i = 0; i <= 48; i++) pts.push(getPositionAtT(scenario.waypoints, i / 48));
    return pts;
  }, [scenario]);

  const plannedSamples = useMemo(() => {
    // Other scenarios keep their original nominal/replan path behavior
    if (scenario.id !== 'village') {
      const bumpActive = replanning && localDecision.minDist !== Infinity && localDecision.nearest;
      return nominalSamples.map((p, i) => {
        const sampleT = i / 48;
        if (!bumpActive || !localDecision.nearest) return p;
        const dtT = Math.abs(sampleT - egoT);
        if (dtT > 0.09) return p;
        const falloff = 1 - dtT / 0.09;
        const decay = Math.max(0, 1 - (tick - lastReplanTick) / 14);
        const amplitude = 26 * falloff * decay;
        const rad = (p.angle * Math.PI) / 180;
        const toActor = { x: localDecision.nearest.pos.x - p.x, y: localDecision.nearest.pos.y - p.y };
        const cross = Math.cos(rad) * toActor.y - Math.sin(rad) * toActor.x;
        const side = cross > 0 ? -1 : 1;
        const perp = { x: -Math.sin(rad), y: Math.cos(rad) };
        return { x: p.x + perp.x * amplitude * side, y: p.y + perp.y * amplitude * side, angle: p.angle };
      });
    }

    const potholes = visibleActors.filter((a) => a.type === 'pothole');
    const roadVehicles = visibleActors.filter((a) => a.type !== 'pothole');

    return nominalSamples.map((p, i) => {
      const sampleT = i / 48;
      let offsetX = 0;
      let offsetY = 0;
      const rad = (p.angle * Math.PI) / 180;
      const perp = { x: -Math.sin(rad), y: Math.cos(rad) };

      // 1. Smooth lateral bypass around every pothole near the nominal path
      for (const ph of potholes) {
        const dPh = Math.hypot(ph.pos.x - p.x, ph.pos.y - p.y);
        if (dPh < 72) {
          const w = 0.5 * (1 + Math.cos((Math.PI * dPh) / 72));
          const toPh = { x: ph.pos.x - p.x, y: ph.pos.y - p.y };
          const cross = Math.cos(rad) * toPh.y - Math.sin(rad) * toPh.x;
          const side = cross >= 0 ? -1 : 1;
          const amp = 36 * w;
          offsetX += perp.x * amp * side;
          offsetY += perp.y * amp * side;
        }
      }

      // 2. Smooth lateral pass around nearby/approaching vehicles & obstacles along the lookahead window
      const dtFromEgo = sampleT - egoT;
      if (dtFromEgo >= -0.05 && dtFromEgo <= 0.22) {
        let bestActor: VisibleActor | null = null;
        let bestDist = Infinity;
        for (const a of roadVehicles) {
          const d = Math.hypot(a.pos.x - p.x, a.pos.y - p.y);
          if (d < 52 && d < bestDist) {
            bestDist = d;
            bestActor = a;
          }
        }
        if (bestActor) {
          const w = 0.5 * (1 + Math.cos((Math.PI * bestDist) / 52));
          const toActor = { x: bestActor.pos.x - p.x, y: bestActor.pos.y - p.y };
          const cross = Math.cos(rad) * toActor.y - Math.sin(rad) * toActor.x;
          const side = cross >= 0 ? -1 : 1;
          const amp = 28 * w;
          offsetX += perp.x * amp * side;
          offsetY += perp.y * amp * side;
        }
      }

      // Clamp total lateral shift so the car stays smoothly within the drivable road
      const totalMag = Math.hypot(offsetX, offsetY);
      if (totalMag > 38) {
        const scale = 38 / totalMag;
        offsetX *= scale;
        offsetY *= scale;
      }

      return { x: p.x + offsetX, y: p.y + offsetY, angle: p.angle };
    });
  }, [scenario.id, nominalSamples, visibleActors, replanning, localDecision, tick, lastReplanTick, egoT]);

  // On Village Road, ego follows the active planned path; other roads keep original nominal path
  const egoRenderPos = useMemo(
    () => (scenario.id === 'village' ? getPositionAtT(plannedSamples, egoT) : egoPos),
    [scenario.id, plannedSamples, egoT, egoPos],
  );

  const nominalD = useMemo(() => smoothPathD(nominalSamples), [nominalSamples]);
  const plannedD = useMemo(() => smoothPathD(plannedSamples), [plannedSamples]);
  const futureEgoT = ((tick + 8) % EGO_PERIOD) / EGO_PERIOD;

  return (
    <div className="marg-app">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        .marg-app {
          --bg:rgb(var(--c-void)); --panel:rgb(var(--c-panel)); --panel-alt:rgb(var(--c-panel-2)); --border:rgb(var(--c-stroke));
          --text:rgb(var(--c-txt-main)); --muted:rgb(var(--c-muted)); --yellow:rgb(var(--c-warn)); --teal:rgb(var(--c-neon));
          font-family:'IBM Plex Sans',sans-serif; background:var(--bg); color:var(--text);
          padding:20px; border-radius:14px; box-sizing:border-box; border:1px solid var(--border);
          box-shadow:0 1px 3px rgba(0,0,0,0.08);
        }
        .marg-app *{box-sizing:border-box;}
        .mono{font-family:'IBM Plex Mono',monospace;}
        .topbar{display:flex; align-items:center; gap:16px; flex-wrap:wrap; margin-bottom:12px;}
        .brand{display:flex; flex-direction:column; margin-right:8px;}
        .brand-mark{font-weight:700; font-size:20px; letter-spacing:1px; color:#2563eb;}
        .brand-sub{font-size:11.5px; color:var(--muted); margin-top:1px;}
        .scenario-tabs{display:flex; gap:6px; flex-wrap:wrap; flex:1;}
        .tab{background:var(--panel); border:1px solid var(--border); color:var(--muted);
          padding:7px 12px; border-radius:7px; font-size:12.5px; cursor:pointer; font-family:inherit; transition:all .15s ease;}
        .tab:hover{border-color:var(--teal); color:var(--text);}
        .tab.active{color:#ffffff; background:var(--teal); border-color:var(--teal); font-weight:600;}
        .btn-group{display:flex; align-items:center; gap:6px; flex-wrap:wrap;}
        .ctrl-btn{display:flex; align-items:center; gap:5px; padding:7px 12px; border-radius:7px; font-weight:600; cursor:pointer; font-size:12px; font-family:inherit; border:1px solid transparent; transition:all .15s ease;}
        .ctrl-btn:hover{filter:brightness(0.95); transform:translateY(-1px);}
        .ctrl-btn:active{transform:translateY(0);}
        .ctrl-btn.start{background:#10b981; color:#ffffff; border-color:#10b981;}
        .ctrl-btn.start.active{box-shadow:0 2px 8px rgba(16,185,129,0.35);}
        .ctrl-btn.pause{background:#f59e0b; color:#ffffff; border-color:#f59e0b;}
        .ctrl-btn.pause.active{box-shadow:0 2px 8px rgba(245,158,11,0.35);}
        .ctrl-btn.stop{background:#fee2e2; color:#ef4444; border-color:#fca5a5;}
        .ctrl-btn.stop:hover{background:#ef4444; color:#ffffff;}
        .ctrl-btn.reset{background:var(--panel); border-color:var(--border); color:var(--text);}
        .ctrl-btn.reset:hover{background:var(--panel-alt); border-color:var(--teal);}
        .aeb-badge{display:flex; align-items:center; gap:6px; font-size:11px; font-weight:600; padding:5px 10px; border-radius:6px; transition:all .2s ease;}
        .aeb-badge.standby{background:#ecfdf5; border:1px solid #a7f3d0; color:#059669;}
        .aeb-badge.standby .aeb-dot{width:7px; height:7px; border-radius:50%; background:#10b981;}
        .aeb-badge.engaged{background:#fef2f2; border:1px solid #f87171; color:#dc2626; box-shadow:0 0 10px rgba(239,68,68,0.25);}
        .aeb-badge.engaged .aeb-dot{width:7px; height:7px; border-radius:50%; background:#ef4444; animation:pulse-brake 0.6s infinite alternate;}
        .backend-badge{display:flex; align-items:center; gap:5px; font-size:11px; padding:5px 9px; border-radius:6px;
          background:#eff6ff; border:1px solid #bfdbfe; color:#2563eb;}
        .backend-badge.off{background:#fff7ed; border-color:#fed7aa; color:#ea580c;}
        .scenario-desc{font-size:12.5px; color:var(--muted); margin:2px 0 16px 0; max-width:950px; line-height:1.5;}
        .layout{display:grid; grid-template-columns:210px 1fr 250px; gap:14px;}
        @media (max-width:1024px){ .layout{grid-template-columns:1fr;} }
        .panel{background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:14px; box-shadow:0 1px 2px rgba(0,0,0,0.04);}
        .panel h3{font-size:11px; text-transform:uppercase; letter-spacing:0.6px; color:var(--muted);
          margin:0 0 10px 0; font-weight:600;}
        .panel h3:not(:first-child){margin-top:18px;}
        .stat-row{display:flex; justify-content:space-between; font-size:12.5px; padding:4px 0; color:var(--text);}
        .stat-row span:first-child{color:var(--muted);}
        .progress-bar{width:100%; height:5px; background:var(--panel-alt); border-radius:4px; margin-top:6px; overflow:hidden;}
        .progress-fill{height:100%; background:var(--teal); border-radius:4px; transition:width .15s linear;}
        .toggle{display:flex; align-items:center; gap:7px; font-size:12px; color:var(--text); padding:4px 0; cursor:pointer;}
        .legend{display:flex; flex-direction:column; gap:6px;}
        .legend-row{display:flex; align-items:center; gap:8px; font-size:12px; color:var(--muted);}
        .legend-dot{width:16px; height:16px; border-radius:50%; flex-shrink:0; display:flex; align-items:center; justify-content:center;}
        .center-col{display:flex; flex-direction:column;}
        .canvas-wrap{position:relative; width:100%; aspect-ratio:8/5; border-radius:12px; overflow:hidden;
          border:1px solid #1e293b; background:#0b1120; box-shadow:inset 0 0 30px rgba(2,6,23,0.7);}
        .canvas-svg{position:absolute; inset:0; width:100%; height:100%;}
        .actor-layer{position:absolute; inset:0; pointer-events:none;}
        .actor-marker{position:absolute; width:20px; height:20px; border-radius:6px; transform:translate(-50%,-50%);
          display:flex; align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(0,0,0,0.5), 0 0 0 1.5px rgba(255,255,255,0.85);}
        .actor-marker.hazard-active{box-shadow:0 0 0 2.5px #ef4444, 0 0 14px rgba(239,68,68,0.85); animation:pulse-brake 0.6s infinite alternate;}
        .hazard-pulse{position:absolute; inset:-7px; border-radius:50%; border:2px dashed #ef4444; animation:spin-pulse 3s linear infinite; pointer-events:none;}
        @keyframes spin-pulse{0%{transform:rotate(0deg);} 100%{transform:rotate(360deg);}}
        .ego-marker{position:absolute; width:34px; height:58px; display:flex; align-items:center; justify-content:center; z-index:2;}
        .ego-brake-glow{position:absolute; width:54px; height:54px; border-radius:50%; background:rgba(239,68,68,0.32); box-shadow:0 0 20px rgba(239,68,68,0.85); animation:pulse-brake 0.6s infinite alternate; pointer-events:none;}
        @keyframes pulse-brake{0%{transform:scale(0.85); opacity:0.6;} 100%{transform:scale(1.2); opacity:1;}}
        .lidar-ring{position:absolute; width:126px; height:126px; border-radius:50%; border:1px dashed rgba(56,189,248,0.55);
          background:radial-gradient(circle, rgba(56,189,248,0.08) 0%, rgba(56,189,248,0) 70%); transform:translate(-50%,-50%);}
        .state-chip{position:absolute; top:12px; right:12px; padding:6px 13px; border-radius:7px; font-weight:700;
          font-size:12.5px; z-index:2; color:#ffffff; box-shadow:0 2px 6px rgba(0,0,0,0.15);}
        .aeb-alert-banner{position:absolute; top:12px; left:12px; background:#ef4444; color:#ffffff; font-size:11.5px;
          font-weight:700; padding:6px 12px; border-radius:6px; z-index:3; letter-spacing:0.4px; box-shadow:0 2px 8px rgba(239,68,68,0.4);
          animation:pulse 1s ease-in-out infinite;}
        .replan-badge{position:absolute; top:12px; left:12px; background:#ef4444; color:#fff; font-size:11.5px;
          font-weight:600; padding:5px 10px; border-radius:6px; z-index:2; letter-spacing:0.3px; box-shadow:0 2px 6px rgba(239,68,68,0.3);}
        .metric-card{padding:8px 0; border-bottom:1px solid var(--border);}
        .metric-card:last-of-type{border-bottom:none;}
        .metric-label{font-size:11px; color:var(--muted); display:block; margin-bottom:2px;}
        .metric-value{font-size:16px; font-weight:600; color:var(--text);}
        .state-machine{display:flex; flex-wrap:wrap; gap:6px;}
        .state-node{font-size:10.5px; padding:4px 8px; border-radius:6px; background:var(--panel-alt);
          color:var(--muted); border:1px solid var(--border); transition:all .15s ease;}
        .state-node.active{color:#ffffff; font-weight:700; border-color:transparent;}
        .event-log{max-height:160px; overflow-y:auto; display:flex; flex-direction:column; gap:5px;}
        .event-row{font-size:10.8px; color:var(--muted); line-height:1.4;}
        .event-row:first-child{color:var(--text);}
        .traffic-control-bar{display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; background:#ffffff; border:1px solid #cbd5e1; border-left:4px solid #2563eb; padding:10px 14px; border-radius:8px; margin-bottom:14px; box-shadow:0 1px 3px rgba(0,0,0,0.05);}
        .traffic-phase-info{display:flex; align-items:center; gap:12px; flex-wrap:wrap;}
        .signal-pill{display:inline-flex; align-items:center; gap:6px; background:#f1f5f9; border:1px solid #e2e8f0; padding:4px 9px; border-radius:6px; font-size:12px; font-weight:600; color:#1e293b; transition:all 0.2s ease;}
        .signal-pill.active-open{background:#ecfdf5; border-color:#6ee7b7; color:#065f46; box-shadow:0 0 8px rgba(16,185,129,0.3);}
        .signal-bulb{width:10px; height:10px; border-radius:50%; display:inline-block;}
        .phase-desc{font-size:12px; color:#64748b; font-weight:500;}
        .signal-btn-group{display:flex; align-items:center; gap:6px; flex-wrap:wrap;}
        .ctrl-label{font-size:11px; font-weight:600; text-transform:uppercase; color:#64748b; letter-spacing:0.5px; margin-right:2px;}
        .mode-btn{background:#f8fafc; border:1px solid #cbd5e1; color:#334155; padding:5px 10px; border-radius:6px; font-size:11.5px; font-weight:600; cursor:pointer; transition:all 0.15s ease; font-family:inherit;}
        .mode-btn:hover{border-color:#2563eb; color:#2563eb;}
        .mode-btn.active{background:#2563eb; border-color:#2563eb; color:#ffffff;}
        .mode-btn.green.active{background:#10b981; border-color:#10b981; color:#ffffff;}
        .mode-btn.red.active{background:#ef4444; border-color:#ef4444; color:#ffffff;}
      `}</style>

      <div className="topbar">
        <div className="brand">
          <span className="brand-mark">MARG</span>
          <span className="brand-sub">Adaptive path planning · Indian Roads</span>
        </div>

        {!embedded && (
          <div className="scenario-tabs">
            {SCENARIOS.map((s) => (
              <button
                key={s.id}
                className={'tab' + (scenarioId === s.id ? ' active' : '')}
                onClick={() => selectScenario(s.id)}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}

        <div className="btn-group">
          <div
            className={`aeb-badge ${isEmergencyBrakeActive ? 'engaged' : 'standby'}`}
            title="Automatic Emergency Braking: Automatically enables when road is busy or objects are passing, and disables when clear"
          >
            <span className="aeb-dot" />
            <span>
              {isEmergencyBrakeActive
                ? 'Emergency Brake: ENABLED (ACTIVE)'
                : 'Emergency Brake: STANDBY (ROAD CLEAR)'}
            </span>
          </div>

          {wsConnected ? (
            <div className="backend-badge" title="Live WebSocket connected to Node backend (ws://localhost:4001)">
              <Wifi size={13} />
              <span>Backend 20Hz</span>
            </div>
          ) : (
            <div className="backend-badge off" title="Offline - Running client-side simulation">
              <WifiOff size={13} />
              <span>Offline</span>
            </div>
          )}

          {!embedded && (
            <>
              <button
                className={`ctrl-btn start ${isRunning ? 'active' : ''}`}
                onClick={handleStart}
                title="Start / Resume simulation"
              >
                <Play size={13} /> Start
              </button>

              <button
                className={`ctrl-btn pause ${isPaused ? 'active' : ''}`}
                onClick={handlePause}
                title="Pause simulation"
              >
                <Pause size={13} /> Pause
              </button>

              <button
                className={`ctrl-btn stop ${isStopped ? 'active' : ''}`}
                onClick={handleStop}
                title="Stop simulation"
              >
                <Square size={13} /> Stop
              </button>

              <button
                className="ctrl-btn reset"
                onClick={handleReset}
                title="Reset simulation to initial state"
              >
                <RotateCcw size={13} /> Reset
              </button>
            </>
          )}
        </div>
      </div>

      <p className="scenario-desc">{scenario.description}</p>

      {/* Interactive Traffic Signal Control Bar for Urban Intersection */}
      {scenario.id === 'intersection' && (
        <div className="traffic-control-bar">
          <div className="traffic-phase-info">
            <span className={`signal-pill ${westLight === 'GREEN' ? 'active-open' : ''}`}>
              <span
                className="signal-bulb"
                style={{
                  background: westLight === 'RED' ? '#ef4444' : westLight === 'YELLOW' ? '#eab308' : '#10b981',
                  boxShadow: `0 0 8px ${westLight === 'RED' ? '#ef4444' : westLight === 'YELLOW' ? '#eab308' : '#10b981'}`,
                }}
              />
              <strong>W (Ego): {westLight}</strong>
            </span>
            <span className={`signal-pill ${northLight === 'GREEN' ? 'active-open' : ''}`}>
              <span
                className="signal-bulb"
                style={{
                  background: northLight === 'RED' ? '#ef4444' : northLight === 'YELLOW' ? '#eab308' : '#10b981',
                  boxShadow: `0 0 8px ${northLight === 'RED' ? '#ef4444' : northLight === 'YELLOW' ? '#eab308' : '#10b981'}`,
                }}
              />
              <strong>N: {northLight}</strong>
            </span>
            <span className={`signal-pill ${eastLight === 'GREEN' ? 'active-open' : ''}`}>
              <span
                className="signal-bulb"
                style={{
                  background: eastLight === 'RED' ? '#ef4444' : eastLight === 'YELLOW' ? '#eab308' : '#10b981',
                  boxShadow: `0 0 8px ${eastLight === 'RED' ? '#ef4444' : eastLight === 'YELLOW' ? '#eab308' : '#10b981'}`,
                }}
              />
              <strong>E: {eastLight}</strong>
            </span>
            <span className={`signal-pill ${southLight === 'GREEN' ? 'active-open' : ''}`}>
              <span
                className="signal-bulb"
                style={{
                  background: southLight === 'RED' ? '#ef4444' : southLight === 'YELLOW' ? '#eab308' : '#10b981',
                  boxShadow: `0 0 8px ${southLight === 'RED' ? '#ef4444' : southLight === 'YELLOW' ? '#eab308' : '#10b981'}`,
                }}
              />
              <strong>S: {southLight}</strong>
            </span>
            <span className="phase-desc mono">
              🟢 ONLY 1 SIGNAL OPEN: <strong>{activeOpenArm} ARM</strong> ({countdownSec}s) · ALL OTHER 3 ARMS HALTED ON RED
            </span>
          </div>

          <div className="signal-btn-group">
            <span className="ctrl-label">Signal Override:</span>
            <button
              className={`mode-btn ${signalMode === 'auto' ? 'active' : ''}`}
              onClick={() => setSignalMode('auto')}
              title="Autonomous 4-phase traffic cycle (1 arm open at a time)"
            >
              Auto Cycle (1 at a Time)
            </button>
            <button
              className={`mode-btn green ${signalMode === 'force_west' ? 'active' : ''}`}
              onClick={() => setSignalMode('force_west')}
              title="Open West Arm (Ego & Westbound traffic proceed)"
            >
              Open West (Ego)
            </button>
            <button
              className={`mode-btn green ${signalMode === 'force_north' ? 'active' : ''}`}
              onClick={() => setSignalMode('force_north')}
              title="Open North Arm (Northbound traffic proceeds, West/East/South halted on RED)"
            >
              Open North
            </button>
            <button
              className={`mode-btn green ${signalMode === 'force_east' ? 'active' : ''}`}
              onClick={() => setSignalMode('force_east')}
              title="Open East Arm (Eastbound traffic proceeds, West/North/South halted on RED)"
            >
              Open East
            </button>
            <button
              className={`mode-btn green ${signalMode === 'force_south' ? 'active' : ''}`}
              onClick={() => setSignalMode('force_south')}
              title="Open South Arm (Southbound traffic proceeds, West/North/East halted on RED)"
            >
              Open South
            </button>
            <button
              className={`mode-btn red ${signalMode === 'all_red' ? 'active' : ''}`}
              onClick={() => setSignalMode('all_red')}
              title="Force All Red (All approaches halted behind stop lines)"
            >
              All Red (Stop All)
            </button>
          </div>
        </div>
      )}

      <div className="layout">
        {/* Left column: Ego vehicle & layers */}
        <aside className="panel">
          <h3>Ego vehicle</h3>
          <div className="stat-row">
            <span>Speed</span>
            <span className="mono">{speedKph} km/h</span>
          </div>
          <div className="stat-row">
            <span>Heading</span>
            <span className="mono">{headingDeg}°</span>
          </div>
          <div className="stat-row">
            <span>Run</span>
            <span className="mono">#{(history?.length || completedRuns) + 1}</span>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: completion + '%' }} />
          </div>

          <h3>Sensor layers</h3>
          <label className="toggle">
            <input type="checkbox" checked={showLidar} onChange={() => setShowLidar((v) => !v)} />
            LiDAR range
          </label>
          <label className="toggle">
            <input type="checkbox" checked={showPredicted} onChange={() => setShowPredicted((v) => !v)} />
            Predicted paths
          </label>
          <label className="toggle">
            <input type="checkbox" checked={showPlanned} onChange={() => setShowPlanned((v) => !v)} />
            Planned path
          </label>
          <label className="toggle">
            <input type="checkbox" checked={showDrivable} onChange={() => setShowDrivable((v) => !v)} />
            Drivable space (safe corridor)
          </label>

          <h3>Actor legend</h3>
          <div className="legend">
            {LEGEND.map((l) => {
              const Icon = ICONS[l.type] || Car;
              return (
                <div className="legend-row" key={l.type}>
                  <span className="legend-dot" style={{ background: COLORS[l.type] }}>
                    <Icon size={10} color="#14171A" />
                  </span>
                  <span>{l.label}</span>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center column: Tesla Split FSD + 3D Nav OR 2D Overhead */}
        <div className="center-col">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1 rounded-lg border border-stroke bg-panel p-0.5 text-[11px] font-semibold">
              <button
                onClick={() => setCanvasView('overhead')}
                className={`rounded-md px-2.5 py-1 transition ${
                  canvasView === 'overhead' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
                }`}
              >
                2D Overhead
              </button>
              <button
                onClick={() => setCanvasView('tesla')}
                className={`rounded-md px-2.5 py-1 transition ${
                  canvasView === 'tesla' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-txt-main'
                }`}
              >
                3D Chase + Nav
              </button>
            </div>
            <span className="text-[11px] font-medium text-muted">
              Scenario: <strong className="text-txt-main">{scenario.name}</strong>
            </span>
          </div>

          {canvasView === 'tesla' ? (
            <TeslaSplitNav
              scenarioId={scenario.id}
              scenarioName={scenario.name}
              roadType={scenario.roadType}
              egoPos={egoRenderPos}
              egoT={egoT}
              speedKph={speedKph}
              completion={completion}
              decisionState={activeDecisionState}
              decisionReason={localDecision.reason}
              isRunning={isRunning}
              nominalSamples={nominalSamples}
              plannedSamples={plannedSamples}
              visibleActors={visibleActors}
              passingActorIds={localDecision.passingActors.map((p) => p.id)}
              showLidar={showLidar}
              showPlanned={showPlanned}
              trafficLight={scenario.roadType === 'intersection' ? westLight : undefined}
              countdownSec={scenario.roadType === 'intersection' ? countdownSec : undefined}
              weather={frame?.weather ?? 'clear'}
              tick={tick}
            />
          ) : (
            <div className="canvas-wrap">
            {activeDecisionState === 'EmergencyBrake' ? (
              <div className="aeb-alert-banner">
                EMERGENCY BRAKE ENABLED · {localDecision.reason ? localDecision.reason.toUpperCase() : 'ROAD BUSY / OBJECT PASSING'} · 0 KM/H
              </div>
            ) : replanning ? (
              <div className="replan-badge">Replanning…</div>
            ) : null}
            <div className="state-chip" style={{ background: STATE_COLORS[activeDecisionState] }}>
              {STATE_LABEL[activeDecisionState]}
            </div>

            <svg className="canvas-svg" viewBox="0 0 800 500" preserveAspectRatio="none">
              <RoadBackground roadType={scenario.roadType} />
              {showDrivable && (
                <path d={plannedD} fill="none" stroke="#38bdf8" strokeWidth="30" opacity="0.16" strokeLinecap="round" />
              )}
              {/* Pothole craters in 2D Overhead */}
              {visibleActors
                .filter((a) => a.type === 'pothole')
                .map((a) => (
                  <g key={'ph-' + a.id} transform={`translate(${a.pos.x.toFixed(1)},${a.pos.y.toFixed(1)})`}>
                    <ellipse rx="14" ry="9" fill="rgba(239,68,68,0.20)" stroke="#ef4444" strokeWidth="1.5" strokeDasharray="3 2" />
                    <ellipse rx="9" ry="5.5" fill="#090d16" stroke="#b91c1c" strokeWidth="1.4" />
                    <path d="M -5 -1 L 0 2 L 5 -1 M -2 2 L 2 -2" stroke="#94a3b8" strokeWidth="1.1" fill="none" />
                  </g>
                ))}
              <path d={nominalD} fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="6 8" opacity="0.55" />
              {showPredicted &&
                visibleActors.map((a) => {
                  const future = getActorPos(a, tick + 8, futureEgoT);
                  if (!future) return null;
                  return (
                    <line
                      key={'pred-' + a.id}
                      x1={a.pos.x}
                      y1={a.pos.y}
                      x2={future.x}
                      y2={future.y}
                      stroke={COLORS[a.type]}
                      strokeWidth="2"
                      strokeDasharray="2 4"
                      opacity="0.8"
                    />
                  );
                })}
              {showPlanned && (
                <g>
                  <path d={plannedD} fill="none" stroke="#38bdf8" strokeWidth="9" opacity="0.22" strokeLinecap="round" />
                  <path
                    d={plannedD}
                    fill="none"
                    stroke={activeDecisionState === 'EmergencyBrake' ? '#ef4444' : '#38bdf8'}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    opacity="0.98"
                  />
                </g>
              )}

              {/* Traffic Signals for Urban Intersection */}
              {scenario.roadType === 'intersection' && (
                <g className="traffic-signals-layer">
                  {/* West Post: controls Ego and West approach */}
                  <TrafficSignalPost x={305} y={180} label="WEST" activeColor={westLight} />
                  {/* North Post: controls North approach */}
                  <TrafficSignalPost x={465} y={155} label="NORTH" activeColor={northLight} />
                  {/* East Post: controls East approach */}
                  <TrafficSignalPost x={495} y={320} label="EAST" activeColor={eastLight} />
                  {/* South Post: controls South approach */}
                  <TrafficSignalPost x={335} y={345} label="SOUTH" activeColor={southLight} />

                  {/* Overhead 4-Way Junction Signal HUD */}
                  <g transform="translate(400, 34)">
                    <rect
                      x="-175"
                      y="-18"
                      width="350"
                      height="36"
                      rx="18"
                      fill="#0f172a"
                      fillOpacity="0.92"
                      stroke="#334155"
                      strokeWidth="1.5"
                    />

                    {/* WEST */}
                    <circle
                      cx="-135"
                      cy="0"
                      r="6"
                      fill={westLight === 'RED' ? '#ef4444' : westLight === 'YELLOW' ? '#eab308' : '#10b981'}
                      filter={westLight === 'GREEN' ? 'drop-shadow(0 0 5px #10b981)' : undefined}
                    />
                    <text x="-123" y="3.8" fill="#f8fafc" fontSize="9.5" fontWeight="700" fontFamily="IBM Plex Sans, sans-serif">
                      W: {westLight}
                    </text>

                    {/* NORTH */}
                    <circle
                      cx="-60"
                      cy="0"
                      r="6"
                      fill={northLight === 'RED' ? '#ef4444' : northLight === 'YELLOW' ? '#eab308' : '#10b981'}
                      filter={northLight === 'GREEN' ? 'drop-shadow(0 0 5px #10b981)' : undefined}
                    />
                    <text x="-48" y="3.8" fill="#f8fafc" fontSize="9.5" fontWeight="700" fontFamily="IBM Plex Sans, sans-serif">
                      N: {northLight}
                    </text>

                    {/* Center Active Countdown */}
                    <rect x="-16" y="-12" width="32" height="24" rx="6" fill="#1e293b" stroke="#475569" strokeWidth="1" />
                    <text
                      x="0"
                      y="4.5"
                      fill="#38bdf8"
                      fontSize="13"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                      textAnchor="middle"
                    >
                      {countdownSec}s
                    </text>

                    {/* EAST */}
                    <circle
                      cx="35"
                      cy="0"
                      r="6"
                      fill={eastLight === 'RED' ? '#ef4444' : eastLight === 'YELLOW' ? '#eab308' : '#10b981'}
                      filter={eastLight === 'GREEN' ? 'drop-shadow(0 0 5px #10b981)' : undefined}
                    />
                    <text x="47" y="3.8" fill="#f8fafc" fontSize="9.5" fontWeight="700" fontFamily="IBM Plex Sans, sans-serif">
                      E: {eastLight}
                    </text>

                    {/* SOUTH */}
                    <circle
                      cx="110"
                      cy="0"
                      r="6"
                      fill={southLight === 'RED' ? '#ef4444' : southLight === 'YELLOW' ? '#eab308' : '#10b981'}
                      filter={southLight === 'GREEN' ? 'drop-shadow(0 0 5px #10b981)' : undefined}
                    />
                    <text x="122" y="3.8" fill="#f8fafc" fontSize="9.5" fontWeight="700" fontFamily="IBM Plex Sans, sans-serif">
                      S: {southLight}
                    </text>
                  </g>
                </g>
              )}
            </svg>

            <div className="actor-layer">
              {showLidar && (
                <div
                  className="lidar-ring"
                  style={{
                    left: (egoRenderPos.x / 800) * 100 + '%',
                    top: (egoRenderPos.y / 500) * 100 + '%',
                  }}
                />
              )}
              {visibleActors
                .filter((a) => a.type !== 'pothole')
                .map((a) => {
                const Icon = ICONS[a.type] || Car;
                const isPassingHazard =
                  activeDecisionState === 'EmergencyBrake' &&
                  localDecision.passingActors.some((p) => p.id === a.id);
                return (
                  <div
                    key={a.id}
                    className={`actor-marker ${isPassingHazard ? 'hazard-active' : ''}`}
                    style={{
                      left: (a.pos.x / 800) * 100 + '%',
                      top: (a.pos.y / 500) * 100 + '%',
                      background: isPassingHazard ? '#ef4444' : COLORS[a.type],
                    }}
                  >
                    {isPassingHazard && <div className="hazard-pulse" />}
                    <Icon size={11} color="#ffffff" strokeWidth={2.4} />
                  </div>
                );
              })}
              <div
                className="ego-marker"
                style={{
                  left: (egoRenderPos.x / 800) * 100 + '%',
                  top: (egoRenderPos.y / 500) * 100 + '%',
                  transform: `translate(-50%,-50%) rotate(${egoRenderPos.angle + 90}deg)`,
                }}
              >
                {(activeDecisionState === 'EmergencyBrake' || activeDecisionState === 'Yield' || activeDecisionState === 'Stop') && (
                  <div className="ego-brake-glow" />
                )}
                <TeslaCarSvg
                  width={26}
                  height={48}
                  braking={activeDecisionState === 'EmergencyBrake' || activeDecisionState === 'Stop'}
                  autopilot={isRunning}
                  showBeams
                />
              </div>
            </div>
          </div>
          )}
        </div>

        {/* Right column: Metrics & Event Log */}
        <aside className="panel">
          <h3>Metrics</h3>
          <div className="metric-card">
            <span className="metric-label">Replanning latency</span>
            <span className="metric-value mono">{latency === null ? '—' : `${latency} ms`}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Path smoothness</span>
            <span className="metric-value mono">{Math.round(smoothness * 100)}%</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Nearest obstacle</span>
            <span className="metric-value mono">{minDistM === null ? 'clear' : `${minDistM} m`}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">Scenario completion</span>
            <span className="metric-value mono">{completion}%</span>
          </div>

          <h3>Decision state</h3>
          <div className="state-machine">
            {STATES.map((st) => (
              <span
                key={st}
                className={'state-node' + (activeDecisionState === st ? ' active' : '')}
                style={activeDecisionState === st ? { background: STATE_COLORS[st] } : {}}
              >
                {STATE_LABEL[st]}
              </span>
            ))}
          </div>

          <h3>Event log</h3>
          <div className="event-log mono">
            {eventLog.map((e, i) => (
              <div className="event-row" key={i}>
                {e}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default MargSim;
