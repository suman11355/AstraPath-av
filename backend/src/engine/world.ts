import type { RoadLane, Vec2, Zone, ScenarioKind, ScenarioParams } from '@adaptive-av/shared';
import { deg2rad } from '../utils/math';

export interface World {
  lanes: RoadLane[];
  zones: Zone[];
  corridorHalfWidth: number;
  laneHalfWidth: number;
  bounds: { x: number; y: number };
  waypoints: Vec2[];
}

function ridge(from: Vec2, dx: number): Vec2[] {
  return [
    { x: from.x - dx, y: from.y - 60 },
    { x: from.x - dx * 0.5, y: from.y - 30 },
    { x: from.x, y: from.y },
    { x: from.x + dx * 0.5, y: from.y + 30 },
    { x: from.x + dx, y: from.y + 60 },
  ];
}

function edgesFor(center: Vec2[], halfW: number): Vec2[][] {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < center.length; i++) {
    const prev = center[Math.max(0, i - 1)];
    const next = center[Math.min(center.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    left.push({ x: center[i].x + nx * halfW, y: center[i].y + ny * halfW });
    right.push({ x: center[i].x - nx * halfW, y: center[i].y - ny * halfW });
  }
  return [left, right];
}

function verticalLine(x: number, fromY: number, toY: number, n = 40): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    pts.push({ x, y: fromY + ((toY - fromY) * i) / n });
  }
  return pts;
}

function angledLine(xFrom: number, xTo: number, y: number, n = 40): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    pts.push({ x: xFrom + ((xTo - xFrom) * i) / n, y });
  }
  return pts;
}

export function buildWorld(scenarioKind: ScenarioKind, params: ScenarioParams): World {
  const defaultLaneHalf = params.trafficDensity > 0.7 ? 5.5 : 4.5;

  switch (scenarioKind) {
    case 'village_road': {
      const laneHalf = Math.max(6, defaultLaneHalf + 1);
      const waypoints = ridge({ x: 0, y: 0 }, laneHalf * 0.9);
      const lanes: RoadLane[] = [
        { id: 'village-main', name: 'Village Road', kind: 'village', centerline: waypoints, edges: edgesFor(waypoints, laneHalf) },
      ];
      return { lanes, zones: [], corridorHalfWidth: laneHalf, laneHalfWidth: laneHalf, bounds: { x: 50, y: 100 }, waypoints };
    }
    case 'unsignalized_intersection': {
      const vertical = verticalLine(0, -35, 55, 50).map((p) => ({ x: p.x + Math.sin(p.y * 0.08) * 0.8, y: p.y }));
      const horizontal = angledLine(-35, 35, 6, 50).map((p) => ({ x: p.x, y: p.y + Math.sin(p.x * 0.08) * 0.8 }));
      const a = deg2rad(40);
      const branchBase = angledLine(-25, -2, -20, 25);
      const branched = branchBase.map((p) => ({ x: p.x * Math.cos(a) + 8, y: p.y * Math.cos(a) - 6 }));
      const lanes: RoadLane[] = [
        { id: 'int-vert', name: 'Vertical through', kind: 'intersection', centerline: vertical, edges: edgesFor(vertical, 4) },
        { id: 'int-horiz', name: 'Horizontal cross', kind: 'intersection', centerline: horizontal, edges: edgesFor(horizontal, 4) },
        { id: 'int-branch', name: 'Angled approach', kind: 'intersection', centerline: branched, edges: edgesFor(branched, 4) },
      ];
      const zones: Zone[] = [
        { id: 'z-int-warn', kind: 'warning', center: { x: 0, y: 6 }, radius: 9, label: 'Intersection conflict zone' },
      ];
      const waypoints = verticalLine(0, -35, 55, 60);
      return { lanes, zones, corridorHalfWidth: 9, laneHalfWidth: 4, bounds: { x: 55, y: 110 }, waypoints };
    }
    case 'highway_merging': {
      const laneHalf = 6;
      const main = ridge({ x: 0, y: -35 }, laneHalf * 0.7);
      const mergeApproach = ridge({ x: -16, y: -35 }, -6).map((p) => ({ x: p.x * 0.5, y: p.y }));
      const lanes: RoadLane[] = [
        { id: 'hw-main', name: 'Main carriageway', kind: 'merge', centerline: main, edges: edgesFor(main, laneHalf) },
        { id: 'hw-merge', name: 'On-ramp', kind: 'merge', centerline: mergeApproach, edges: edgesFor(mergeApproach, 4) },
      ];
      const zones: Zone[] = [{ id: 'z-merge-warn', kind: 'warning', center: { x: -2, y: 0 }, radius: 9, label: 'Merge zone' }];
      return { lanes, zones, corridorHalfWidth: laneHalf + 2, laneHalfWidth: laneHalf, bounds: { x: 55, y: 130 }, waypoints: main };
    }
    case 'dense_market': {
      const laneHalf = Math.max(8, defaultLaneHalf + 3);
      const waypoints = ridge({ x: 0, y: 0 }, -2);
      const lanes: RoadLane[] = [
        { id: 'mk-main', name: 'Market street', kind: 'market', centerline: waypoints, edges: edgesFor(waypoints, laneHalf) },
      ];
      return { lanes, zones: [], corridorHalfWidth: laneHalf, laneHalfWidth: laneHalf, bounds: { x: 35, y: 80 }, waypoints };
    }
    case 'cattle_crossing': {
      const laneHalf = Math.max(6, defaultLaneHalf + 1);
      const waypoints = ridge({ x: 0, y: -30 }, laneHalf * 0.8);
      const lanes: RoadLane[] = [
        { id: 'cc-main', name: 'Through road', kind: 'crossing', centerline: waypoints, edges: edgesFor(waypoints, laneHalf) },
      ];
      return { lanes, zones: [], corridorHalfWidth: laneHalf, laneHalfWidth: laneHalf, bounds: { x: 50, y: 110 }, waypoints };
    }
    default: {
      const laneHalf = 6;
      const waypoints = ridge({ x: 0, y: 0 }, laneHalf);
      const lanes: RoadLane[] = [
        { id: 'def-main', name: 'Road', kind: 'village', centerline: waypoints, edges: edgesFor(waypoints, laneHalf) },
      ];
      return { lanes, zones: [], corridorHalfWidth: laneHalf, laneHalfWidth: laneHalf, bounds: { x: 50, y: 100 }, waypoints };
    }
  }
}