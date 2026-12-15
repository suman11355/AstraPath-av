/**
 * Shared type definitions for the Adaptive Autonomous Vehicle platform.
 * These types form the contract between the frontend, backend simulation
 * engine and the Python algorithm layer.
 */

/* ------------------------------------------------------------------ */
/* Enums & literals                                                    */
/* ------------------------------------------------------------------ */

export type ObjectClass =
  | 'car'
  | 'bus'
  | 'truck'
  | 'auto_rickshaw'
  | 'motorcycle'
  | 'bicycle'
  | 'pedestrian'
  | 'cattle'
  | 'pushcart'
  | 'pothole'
  | 'unknown';

export type SensorId = 'camera' | 'lidar' | 'radar';

export type SafetyState = 'SAFE' | 'CAUTION' | 'WARNING' | 'CRITICAL';

export type DrivingState =
  | 'BOOT'
  | 'IDLE'
  | 'ACCELERATING'
  | 'CRUISING'
  | 'BRAKING'
  | 'STOPPED'
  | 'STOP_AND_GO'
  | 'YIELDING'
  | 'EMERGENCY_BRAKE'
  | 'RESUMING'
  | 'COMPLETE';

export type DecisionPriorityState =
  | 'EmergencyBrake'
  | 'PotholeStop'
  | 'PotholeBypass'
  | 'Stop'
  | 'Yield'
  | 'Creep'
  | 'Overtake'
  | 'Cruise';

export interface ActiveHazard {
  trackId: string;
  classification: ObjectClass;
  distance: number;
  action: 'emergency_brake' | 'pothole_stop' | 'pothole_bypass' | 'yield';
  trajectoryLabel: string;
  vehicleAction: string;
}

export type ModuleName =
  | 'perception'
  | 'sensor_fusion'
  | 'tracking'
  | 'prediction'
  | 'risk_assessment'
  | 'decision'
  | 'path_planning'
  | 'vehicle_control';

export type ModuleStatus = 'healthy' | 'degraded' | 'warning' | 'fault';

export type ScenarioKind =
  | 'village_road'
  | 'unsignalized_intersection'
  | 'highway_merging'
  | 'dense_market'
  | 'cattle_crossing';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/* ------------------------------------------------------------------ */
/* Vehicles / actors                                                   */
/* ------------------------------------------------------------------ */

export interface ActorState {
  id: string;
  class: ObjectClass;
  position: Vec2;
  heading: number; // radians
  velocity: number; // m/s
  velocityVec: Vec2;
  acceleration: number; // m/s^2
  dimensions: { length: number; width: number; height: number };
  isEgo: boolean;
  isDynamic: boolean;
}

export interface EgoState extends ActorState {
  steering: number; // radians
  speedMs: number; // m/s
  speedKmh: number; // derived km/h
  throttle: number;
  brake: number;
  gear: string;
  distanceCovered: number;
  odometer: number;
}

/* ------------------------------------------------------------------ */
/* Sensor data                                                         */
/* ------------------------------------------------------------------ */

export interface SensorDetection {
  id: string; // sensor_id + index
  sensor: SensorId;
  class: ObjectClass;
  position: Vec2; // in ego frame (meters ahead, lateral)
  globalPosition: Vec2;
  distance: number; // meters
  relativeSpeed: number; // m/s
  relativeVelocity: Vec2;
  confidence: number; // 0..1
  latencyMs: number;
  range: number;
  azimuth: number; // radians
}

export interface SensorStatus {
  id: SensorId;
  online: boolean;
  healthy: boolean;
  fps: number;
  range: number;
  latencyMs: number;
  noiseLevel: number;
  detections: SensorDetection[];
  points?: { x: number; y: number }[]; // for lidar visualization
  message?: string;
}

/* ------------------------------------------------------------------ */
/* Fusion / tracks                                                     */
/* ------------------------------------------------------------------ */

export interface TrackedObject {
  id: string;
  classification: ObjectClass;
  confidence: number;
  position: Vec2;
  velocity: Vec2;
  speed: number;
  heading: number;
  acceleration: Vec2;
  age: number; // frames alive
  sources: SensorId[]; // which sensors contributed
  lastSeen: number;
  history: Vec2[]; // recent positions (track history)
}

export interface Prediction {
  trackId: string;
  horizonSec: number;
  waypoints: Vec2[];
  confidence: number;
  intent: 'straight' | 'turn_left' | 'turn_right' | 'stop' | 'crossing' | 'erratic' | 'unknown';
}

/* ------------------------------------------------------------------ */
/* Risk assessment                                                     */
/* ------------------------------------------------------------------ */

export interface RiskAssessment {
  trackId: string;
  classification: ObjectClass;
  ttc: number; // time to collision, seconds (Infinity = no collision)
  distance: number; // meters
  relativeSpeed: number; // m/s
  collisionProbability: number; // 0..1
  levelIndex: number; // 0..3
  level: SafetyState;
  reason: string[];
  dangerZone: 'safe' | 'warning' | 'critical';
}

/* ------------------------------------------------------------------ */
/* Planning                                                            */
/* ------------------------------------------------------------------ */

export interface TrajectoryPoint extends Vec2 {
  t: number; // seconds from now
  speed: number; // desired speed at point
  curvature: number;
}

export interface CandidateTrajectory {
  id: string;
  label: string;
  type: 'keep_lane' | 'left_lane_change' | 'right_lane_change' | 'slow_stop' | 'emergency' | 'overtake' | 'merge';
  points: TrajectoryPoint[];
  cost: number;
  safetyCost: number;
  clearanceCost: number;
  smoothnessCost: number;
  deviationCost: number;
  efficiencyCost: number;
  minClearance: number;
  smoothness: number;
  feasible: boolean;
  riskLevel: SafetyState;
  selected?: boolean;
  color?: string;
  reason?: string;
}

export interface PlannedTrajectory {
  points: TrajectoryPoint[];
  type: string;
  cost: number;
  generatedAt: number;
  planningLatencyMs: number;
  fromReplan: boolean;
}

export interface ReplanEvent {
  id: string;
  time: number;
  reason: string;
  triggerTrackId?: string;
  latencyMs: number;
  before: TrajectoryPoint[];
  after: TrajectoryPoint[];
}

/* ------------------------------------------------------------------ */
/* Geometry for visualization                                          */
/* ------------------------------------------------------------------ */

export interface RoadLane {
  id: string;
  name: string;
  centerline: Vec2[];
  edges: Vec2[][];
  kind: 'road' | 'intersection' | 'merge' | 'market' | 'village' | 'crossing';
}

export interface Zone {
  id: string;
  kind: 'safe' | 'warning' | 'critical';
  center: Vec2;
  radius: number;
  label?: string;
}

/* ------------------------------------------------------------------ */
/* Simulation frame (full snapshot pushed over WebSocket)              */
/* ------------------------------------------------------------------ */

export interface SimulationFrame {
  clock: number; // sim clock ms
  realTime: number;
  epoch: number;
  dt: number;
  running: boolean;
  simSpeed: number;
  step: number;
  scenarioId: string;
  scenarioName: string;
  status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed';
  seed: number;
  plannerMode: PlannerMode;
  weather: WeatherCondition;
  sensorFaults: SensorId[];
  /** Corridor end (world y, metres) used for progress. */
  goalY: number;
  startY: number;
  ego: EgoState;
  actors: ActorState[];
  sensors: Record<SensorId, SensorStatus>;
  fused: TrackedObject[];
  tracks?: TrackedObject[];
  predictions: Prediction[];
  risks: RiskAssessment[];
  safetyState: SafetyState;
  drivingState: DrivingState;
  decisionPriority: DecisionPriorityState;
  emergencyBrakeActive: boolean;
  activeHazard: ActiveHazard | null;
  replanningLatencyMs: number;
  currentTrajectory: PlannedTrajectory;
  candidates: CandidateTrajectory[];
  selectedTrajectoryId: string;
  replans: ReplanEvent[];
  zones: Zone[];
  lanes: RoadLane[];
  moduleStates: Record<ModuleName, ModuleHealth>;
  events: ShutdownEvent[];
}

export interface ModuleHealth {
  status: ModuleStatus;
  latencyMs: number;
  load: number;
  message?: string;
  lastTick: number;
}

/* ------------------------------------------------------------------ */
/* Events (event log)                                                  */
/* ------------------------------------------------------------------ */

export type EventKind =
  | 'system'
  | 'pedestrian_detected'
  | 'object_detected'
  | 'pothole_detected'
  | 'high_risk'
  | 'trajectory_invalidated'
  | 'replanning'
  | 'trajectory_generated'
  | 'safe_trajectory_selected'
  | 'control_updated'
  | 'safety_state'
  | 'emergency'
  | 'info'
  | 'warning'
  | 'error';

export interface ShutdownEvent {
  id: string;
  time: number;
  kind: EventKind;
  level: 'info' | 'warning' | 'critical' | 'success' | 'error';
  source: string;
  message: string;
  data?: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Scenarios & configuration                                           */
/* ------------------------------------------------------------------ */

export type WeatherCondition = 'clear' | 'rain' | 'fog' | 'night';

/** adaptive = full candidate manifold; baseline = lane-keeping + braking only (no lateral replanning). */
export type PlannerMode = 'adaptive' | 'baseline';

export interface ScenarioParams {
  trafficDensity: number; // 0..1
  pedestrianDensity: number; // 0..1
  vehicleSpeed: number; // multiplier
  sensorNoise: number; // 0..1
  obstacleAggression: number; // 0..1
  simSpeed: number; // multiplier
  timeScale: number;
  weather?: WeatherCondition;
  /** Sensors forced offline (fault injection). */
  sensorFaults?: SensorId[];
}

export interface Scenario {
  id: string;
  name: string;
  kind: ScenarioKind;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'extreme';
  defaultParams: ScenarioParams;
  tags: string[];
}

/* ------------------------------------------------------------------ */
/* Metrics / results                                                   */
/* ------------------------------------------------------------------ */

export interface MetricSeries {
  t: number;
  v: number;
}

export interface RunMetric {
  key: string;
  label: string;
  unit: string;
  value: number;
  series: MetricSeries[];
  description: string;
  higherIsBetter: boolean;
}

export interface SimRunSummary {
  id: string;
  scenarioId: string;
  scenarioName: string;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  outcome: 'completed' | 'collided' | 'aborted' | 'in_progress';
  collisionCount: number;
  minTTC: number | null;
  safetyScore: number;
  completed: boolean;
  seed?: number;
  plannerMode?: PlannerMode;
  simSeconds?: number;
}

export interface MetricsBundle {
  collisions: number;
  /** Smallest finite TTC seen during the run (s); null when nothing was ever on a closing course. */
  minTTC: number | null;
  /** Mean |lateral offset| of ego from the road centreline (m). */
  pathDeviation: number;
  /** Mean measured planner wall-clock time per cycle (ms). */
  planningTime: number;
  replanCount: number;
  /** Mean distance between each confirmed track and its ground-truth actor (m). */
  trackingError: number;
  /** Simulated seconds until the run ended. */
  completionTime: number;
  /** 100 − 30·collisions − 10·max(0, 3 − minTTC) − 15·(fraction of time in WARNING/CRITICAL). */
  safetyScore: number;
  collisionRate: number;
  scenarioCompletionRate: number;
  /** Mean planner time on cycles that triggered a replan (ms). */
  replanningLatency: number;
  /** Closest distance to any tracked object (m); null if nothing was tracked. */
  minClearance: number | null;
  /** Mean |steering rate| (deg/s) — lower is smoother. */
  meanSteerRate: number;
  /** Mean displacement error of 1.2 s-ahead predictions vs ground truth (m). */
  predictionError: number;
  /** Distance travelled along the corridor (m). */
  progress: number;
  meanSpeed: number;
  seed: number;
  plannerMode: PlannerMode;
  series: Record<string, MetricSeries[]> & {
    speed: MetricSeries[];
    ttc: MetricSeries[];
    risk: MetricSeries[];
    steering: MetricSeries[];
    planningLatency: MetricSeries[];
    clearance: MetricSeries[];
    trajectoryCost: MetricSeries[];
  };
}

/* ------------------------------------------------------------------ */
/* System architecture / module info (for monitoring page)             */
/* ------------------------------------------------------------------ */

export interface ArchModModule {
  module: ModuleName;
  label: string;
  description: string;
  inputs: string[];
  outputs: string[];
  chart: string;
}

export interface ArchStage {
  id: string;
  label: string;
  description: string;
  modules: ModuleName[];
  x: number; // 0..100 horizontal position for layout
}

/* ------------------------------------------------------------------ */
/* API payloads / WebSocket messages                                   */
/* ------------------------------------------------------------------ */

export interface SimulationControlCommand {
  action: 'start' | 'pause' | 'resume' | 'reset' | 'stop' | 'set_speed' | 'set_scenario' | 'set_params' | 'step';
  scenarioId?: string;
  params?: Partial<ScenarioParams>;
  simSpeed?: number;
  seed?: number;
  plannerMode?: PlannerMode;
}

/* ------------------------------------------------------------------ */
/* Benchmark (headless, seeded, adaptive vs baseline)                  */
/* ------------------------------------------------------------------ */

export interface BenchmarkRunResult {
  scenarioId: string;
  seed: number;
  mode: PlannerMode;
  outcome: 'completed' | 'collided' | 'timeout';
  collidedWith?: ObjectClass;
  simSeconds: number;
  minTTC: number | null;
  minClearance: number | null;
  replans: number;
  meanSpeed: number;
  progress: number;
  pathDeviation: number;
  meanSteerRate: number;
  trackingError: number;
  predictionError: number;
  planningMs: number;
  safetyScore: number;
}

export interface BenchmarkAggregate {
  scenarioId: string;
  scenarioName: string;
  mode: PlannerMode;
  runs: number;
  completionRate: number;
  collisionRate: number;
  timeoutRate: number;
  meanMinTTC: number | null;
  meanMinClearance: number | null;
  meanSimSeconds: number;
  meanProgress: number;
  meanReplans: number;
  meanPlanningMs: number;
  meanSafetyScore: number;
}

export interface BenchmarkReport {
  generatedAt: number;
  seeds: number[];
  maxSimSeconds: number;
  wallTimeMs: number;
  results: BenchmarkRunResult[];
  aggregates: BenchmarkAggregate[];
}

// Server -> Client WebSocket message envelopes
export type WSMessage =
  | { type: 'frame'; data: SimulationFrame }
  | { type: 'metrics'; data: MetricsBundle; runId: string }
  | { type: 'run_status'; data: SimRunSummary }
  | { type: 'history'; data: SimRunSummary[] }
  | { type: 'scenarios'; data: Scenario[] }
  | { type: 'log'; data: ShutdownEvent }
  | { type: 'error'; data: { message: string } }
  | { type: 'connected'; data: { serverTime: number; version: string } };

export type WSClientMessage =
  | { type: 'subscribe'; channels: string[] }
  | { type: 'command'; command: SimulationControlCommand };

export interface HealthSummary {
  status: 'ok' | 'degraded';
  memUsageMb: number;
  uptimeMs: number;
  tickRate: number;
  wsClients: number;
  activeRun: boolean;
}