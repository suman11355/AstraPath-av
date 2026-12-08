import type { Scenario, ScenarioParams, ScenarioKind } from '@adaptive-av/shared';

const baseParams: ScenarioParams = {
  trafficDensity: 0.5,
  pedestrianDensity: 0.5,
  vehicleSpeed: 1.0,
  sensorNoise: 0.3,
  obstacleAggression: 0.5,
  simSpeed: 1.0,
  timeScale: 1.0,
};

export function makeScenario(
  id: string,
  name: string,
  kind: ScenarioKind,
  description: string,
  difficulty: Scenario['difficulty'],
  defaultParams: Partial<ScenarioParams>,
  tags: string[],
): Scenario {
  return {
    id,
    name,
    kind,
    description,
    difficulty,
    defaultParams: { ...baseParams, ...defaultParams },
    tags,
  };
}

export const SCENARIOS: Scenario[] = [
  makeScenario(
    'village_road',
    'Unmarked Village Road',
    'village_road',
    'A narrow, lane-less village road with encroaching vendors, stray dogs, pedestrians walking on the carriageway and oncoming motorcycles. The ego vehicle must improvise a drivable path without any painted lane markings.',
    'medium',
    { trafficDensity: 0.4, pedestrianDensity: 0.5, vehicleSpeed: 0.5, sensorNoise: 0.3, obstacleAggression: 0.4 },
    ['village', 'no-lane-marking', 'narrow', 'mixed-traffic'],
  ),
  makeScenario(
    'unsignalized_intersection',
    'Unsignalized Intersection',
    'unsignalized_intersection',
    'A chaotic four-way junction with no traffic signals or rules. Auto-rickshaws, motorcycles and pedestrians cross from all directions. The vehicle must predict intent, yield appropriately and negotiate the junction safely.',
    'hard',
    { trafficDensity: 0.7, pedestrianDensity: 0.6, vehicleSpeed: 0.55, sensorNoise: 0.35, obstacleAggression: 0.6 },
    ['intersection', 'no-signal', 'yield', 'cross-traffic'],
  ),
  makeScenario(
    'highway_merging',
    'Highway Merging & Cut-ins',
    'highway_merging',
    'High-speed highway merging with trucks and buses cutting in aggressively from the acceleration lane. Sudden lane changes and braking from heavy vehicles demand rapid replanning and TTC-based responses.',
    'hard',
    { trafficDensity: 0.6, pedestrianDensity: 0.05, sensorNoise: 0.25, obstacleAggression: 0.8 },
    ['highway', 'merging', 'high-speed', 'cut-in'],
  ),
  makeScenario(
    'dense_market',
    'Dense Market Street',
    'dense_market',
    'A congested market street packed with pedestrians, pushcarts, two-wheelers weaving through crowds and a stray cow. Extremely low speed with dense dynamic obstacles requires cautious, stop-and-go adaptive planning.',
    'extreme',
    { trafficDensity: 0.55, pedestrianDensity: 0.7, vehicleSpeed: 0.35, sensorNoise: 0.4, obstacleAggression: 0.5 },
    ['market', 'dense', 'slow', 'pedestrians', 'pushcart', 'cattle'],
  ),
  makeScenario(
    'cattle_crossing',
    'Sudden Cattle Crossing',
    'cattle_crossing',
    'Cattle and their herders suddenly crossing from an unexpected direction with no warning. Tests the vehicle\'s emergency avoidance, TTC estimation and hard-replanning under time pressure.',
    'medium',
    { trafficDensity: 0.3, pedestrianDensity: 0.3, vehicleSpeed: 0.8, sensorNoise: 0.4, obstacleAggression: 0.9 },
    ['cattle', 'sudden-crossing', 'emergency'],
  ),
];

export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export const DEFAULT_SCENARIO_ID = 'dense_market';