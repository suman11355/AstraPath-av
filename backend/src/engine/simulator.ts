import type {
  ActiveHazard,
  ActorState,
  CandidateTrajectory,
  DecisionPriorityState,
  EgoState,
  EventKind,
  MetricsBundle,
  ModuleName,
  ModuleHealth,
  ObjectClass,
  PlannedTrajectory,
  PlannerMode,
  Prediction,
  ReplanEvent,
  RiskAssessment,
  SensorId,
  SensorStatus,
  ShutdownEvent,
  SimulationControlCommand,
  SimulationFrame,
  SimRunSummary,
  TrackedObject,
  Vec2,
  Zone,
} from '@adaptive-av/shared';
import { ActorEngine } from './actors';
import { buildWorld, World } from './world';
import { sensing } from './sensing';
import { fuseSensors } from './sensorFusion';
import { trackObjects, predictTrack, classifyIntent } from './tracking';
import { assessRisks, overallSafety } from './risk';
import { planAdaptive, PlanOptions } from './planner';
import { vehicleControl, runFastAEB } from './controller';
import { SCENARIOS, getScenario } from './scenarios';
import { buildMetrics, createMetricCtx, recordTick, type MetricCtx } from './metrics';
import { clamp, dist, random, setSeed } from '../utils/math';

const MODULES: ModuleName[] = ['perception', 'sensor_fusion', 'tracking', 'prediction', 'risk_assessment', 'decision', 'path_planning', 'vehicle_control'];

export class Simulator {
  running = false;
  paused = false;
  status: 'idle' | 'running' | 'paused' | 'stopped' | 'completed' = 'idle';
  simClock = 0;
  private lastReal = 0;
  private tickAccumulator = 0;
  private tickInterval = 50; // ms
  private logicDt = 0.05;
  private epoch = 0;
  private runId = '';
  private startedAt = 0;
  private completedAt = 0;
  private completedRun: 'completed' | 'collided' | 'aborted' | null = null;
  private collidedWith?: ObjectClass;
  private seed = 42;
  private plannerMode: PlannerMode = 'adaptive';
  private scenarioId = 'dense_market';
  private params = { ...getScenario(this.scenarioId)!.defaultParams };
  private world: World = buildWorld('dense_market', this.params);
  private actors = new ActorEngine();
  private ego!: EgoState;
  private sensors: Record<SensorId, SensorStatus> = {} as Record<SensorId, SensorStatus>;
  private fused: TrackedObject[] = [];
  private tracks: TrackedObject[] = [];
  private predictions: Prediction[] = [];
  private pendingPreds: Array<{ targetTime: number; pts: Vec2[] }> = [];
  private risks: RiskAssessment[] = [];
  private safetyState: import('@adaptive-av/shared').SafetyState = 'SAFE';
  private drivingState: string = 'IDLE';
  private decisionPriority: DecisionPriorityState = 'Cruise';
  private emergencyBrakeActive = false;
  private activeHazard: ActiveHazard | null = null;
  private lastReplanLatencyMs = 0;
  private trajectory: PlannedTrajectory = { points: [], type: 'idle', cost: 0, generatedAt: 0, planningLatencyMs: 0, fromReplan: false };
  private candidates: CandidateTrajectory[] = [];
  private selectedId = '';
  private replanQueue: ReplanEvent[] = [];
  private events: ShutdownEvent[] = [];
  private metricCtx: MetricCtx = createMetricCtx();
  private lastReplanTime = 0;
  private lastSafetyLogTime = -1;
  private latencyHistory: number[] = [];
  private modLatency: Record<ModuleName, number> = {
    perception: 0,
    sensor_fusion: 0,
    tracking: 0,
    prediction: 0,
    risk_assessment: 0,
    decision: 0,
    path_planning: 0,
    vehicle_control: 0,
  };
  private onFrame?: (frame: SimulationFrame) => void;
  private onMetrics?: (m: MetricsBundle, runId: string) => void;
  private onRunStatus?: (s: SimRunSummary) => void;
  private countdown = 0;

  constructor(
    onFrame?: (frame: SimulationFrame) => void,
    onMetrics?: (m: MetricsBundle, runId: string) => void,
    onRunStatus?: (s: SimRunSummary) => void,
  ) {
    this.onFrame = onFrame;
    this.onMetrics = onMetrics;
    this.onRunStatus = onRunStatus;
    setSeed(this.seed);
    this.ego = this.makeEgo();
    this.sensors = buildFallbackSensors() as unknown as Record<SensorId, SensorStatus>;
    this.actors.populate(this.world, this.params, this.scenarioId);
    this.tickInterval = parseInt(process.env.SIM_TICK_MS ?? '50', 10);
  }

  private makeEgo(): EgoState {
    return {
      id: 'ego',
      class: 'car',
      position: { x: 0, y: -8 },
      heading: Math.PI / 2,
      velocityVec: { x: 0, y: 0 },
      velocity: 0,
      acceleration: 0,
      dimensions: { length: 4.5, width: 1.9, height: 1.5 },
      isEgo: true,
      isDynamic: true,
      steering: 0,
      speedMs: 0,
      speedKmh: 0,
      throttle: 0,
      brake: 0,
      gear: 'D',
      distanceCovered: 0,
      odometer: 0,
    };
  }

  getFrame(): SimulationFrame | null {
    if (!this.ego) return null;
    return this.buildFrame();
  }

  command(cmd: SimulationControlCommand) {
    switch (cmd.action) {
      case 'start': {
        if (cmd.scenarioId && getScenario(cmd.scenarioId)) {
          this.scenarioId = cmd.scenarioId;
          this.params = { ...(getScenario(this.scenarioId)?.defaultParams ?? this.params) };
        }
        if (typeof cmd.seed === 'number' && Number.isFinite(cmd.seed)) {
          this.seed = Math.floor(cmd.seed);
        }
        if (cmd.plannerMode === 'adaptive' || cmd.plannerMode === 'baseline') {
          this.plannerMode = cmd.plannerMode;
        }
        this.reset();
        this.running = true;
        this.paused = false;
        this.status = 'running';
        this.startedAt = Date.now();
        this.runId = `run_${Date.now()}_${Math.floor(random() * 1e4)}`;
        this.emitLog('system', 'info', 'Simulation started', `Run ${this.runId} · seed ${this.seed} · ${this.plannerMode}`);
        this.emitFrame();
        break;
      }
      case 'pause':
        if (this.running && !this.paused) {
          this.paused = true;
          this.status = 'paused';
          this.emitLog('system', 'info', 'Simulation paused', 'Ego vehicle holding position');
        }
        break;
      case 'resume':
        if (this.running && this.paused) {
          this.paused = false;
          this.status = 'running';
          this.lastReal = performance.now();
          this.emitLog('system', 'info', 'Simulation resumed', 'Continuing from paused state');
        }
        break;
      case 'reset':
        if (typeof cmd.seed === 'number' && Number.isFinite(cmd.seed)) {
          this.seed = Math.floor(cmd.seed);
        }
        if (cmd.plannerMode === 'adaptive' || cmd.plannerMode === 'baseline') {
          this.plannerMode = cmd.plannerMode;
        }
        this.reset();
        this.emitLog('system', 'info', 'Simulation reset', `Seed ${this.seed} · ${this.plannerMode}`);
        this.emitFrame();
        break;
      case 'stop':
        this.stopRun('aborted');
        this.emitFrame();
        break;
      case 'set_speed': {
        this.params.simSpeed = clamp(cmd.simSpeed ?? 1, 0.2, 4);
        break;
      }
      case 'set_scenario': {
        if (cmd.scenarioId && getScenario(cmd.scenarioId)) {
          this.scenarioId = cmd.scenarioId;
          this.params = { ...(getScenario(this.scenarioId)?.defaultParams ?? this.params) };
          if (typeof cmd.seed === 'number' && Number.isFinite(cmd.seed)) {
            this.seed = Math.floor(cmd.seed);
          }
          if (cmd.plannerMode === 'adaptive' || cmd.plannerMode === 'baseline') {
            this.plannerMode = cmd.plannerMode;
          }
          this.reset(false);
          this.emitLog('system', 'info', 'Scenario loaded', `${getScenario(this.scenarioId)!.name}`);
          this.emitFrame();
        }
        break;
      }
      case 'set_params': {
        if (cmd.params) {
          this.params = { ...this.params, ...cmd.params };
        }
        if (typeof cmd.seed === 'number' && Number.isFinite(cmd.seed)) {
          this.seed = Math.floor(cmd.seed);
        }
        if (cmd.plannerMode === 'adaptive' || cmd.plannerMode === 'baseline') {
          this.plannerMode = cmd.plannerMode;
        }
        this.emitFrame();
        break;
      }
      case 'step':
        if (!this.running) {
          this.running = true;
          this.startedAt = Date.now();
          this.runId = `run_${Date.now()}_${Math.floor(random() * 1e4)}`;
        }
        this.step(0.05);
        break;
    }
  }

  private reset(soft = true) {
    setSeed(this.seed);
    this.running = false;
    this.paused = false;
    this.status = 'idle';
    this.simClock = 0;
    this.epoch = 0;
    this.lastReal = 0;
    this.tickAccumulator = 0;
    this.completedRun = null;
    this.collidedWith = undefined;
    this.lastReplanTime = 0;
    this.lastSafetyLogTime = -1;
    this.ego = this.makeEgo();
    this.sensors = buildFallbackSensors() as unknown as Record<SensorId, SensorStatus>;
    this.tracks = [];
    this.fused = [];
    this.predictions = [];
    this.pendingPreds = [];
    this.risks = [];
    this.trajectory = { points: [], type: 'idle', cost: 0, generatedAt: 0, planningLatencyMs: 0, fromReplan: false };
    this.candidates = [];
    this.selectedId = '';
    this.replanQueue = [];
    this.events = [];
    this.metricCtx = createMetricCtx();
    this.latencyHistory = [];
    this.safetyState = 'SAFE';
    this.drivingState = 'IDLE';
    this.decisionPriority = 'Cruise';
    this.emergencyBrakeActive = false;
    this.activeHazard = null;
    this.lastReplanLatencyMs = 0;
    this.world = buildWorld(getScenario(this.scenarioId)!.kind, this.params);
    this.actors.populate(this.world, this.params, this.scenarioId);
    // Populate initial sensor/fusion/track/risk snapshot at t=0 so all tabs stay in sync when IDLE
    const gtActors = this.actors.getActors();
    this.sensors = sensing(this.ego, gtActors, this.params, 0) as unknown as Record<SensorId, SensorStatus>;
    this.fused = fuseSensors(this.sensors, this.params);
    this.tracks = trackObjects([], this.fused, this.params);
    this.predictions = this.tracks.map((tr) => {
      const intent = classifyIntent(tr);
      return {
        trackId: tr.id,
        horizonSec: 3.5,
        waypoints: predictTrack(tr, 3.5, 9),
        confidence: Math.min(0.98, tr.confidence * (intent === 'straight' ? 1 : 0.9)),
        intent,
      };
    });
    this.risks = assessRisks(this.ego, this.tracks);
    this.safetyState = overallSafety(this.risks).state;
    if (!soft) this.emitLog('system', 'success', 'World initialized', 'Road network + road users spawned');
  }

  /** Advance one deterministic simulation step (used by headless benchmark). */
  stepOnce(dt = 0.05) {
    if (!this.running) return;
    this.step(dt);
    this.epoch++;
  }

  getMetrics(): MetricsBundle {
    const progress = Math.max(0, this.ego.position.y - -8);
    return buildMetrics(
      this.metricCtx,
      this.simClock,
      progress,
      this.completedRun === 'completed',
      this.seed,
      this.plannerMode,
    );
  }

  getOutcome(): { outcome: 'completed' | 'collided' | 'aborted' | null; collidedWith?: ObjectClass } {
    return { outcome: this.completedRun, collidedWith: this.collidedWith };
  }

  /** Advance a clock tick. Called by external loop. */
  tick(realDtMs: number) {
    if (!this.running || this.paused) return;
    this.tickAccumulator += realDtMs;
    while (this.tickAccumulator >= this.tickInterval) {
      this.tickAccumulator -= this.tickInterval;
      const simStep = this.tickInterval / 1000 * this.params.simSpeed;
      this.step(simStep);
      this.epoch++;
    }
  }

  private step(dt: number) {
    const t = this.simClock;
    this.simClock += dt;

    // 1. Observe
    const tSense = performance.now();
    const gtActors = this.actors.getActors();
    this.sensors = sensing(this.ego, gtActors, this.params, t) as unknown as Record<SensorId, SensorStatus>;
    this.modLatency.perception = performance.now() - tSense;

    // 2. Fuse
    const tFuse = performance.now();
    this.fused = fuseSensors(this.sensors, this.params);
    this.modLatency.sensor_fusion = performance.now() - tFuse;

    // 3. Track
    const tTrack = performance.now();
    this.tracks = trackObjects(this.tracks, this.fused, this.params);
    this.modLatency.tracking = performance.now() - tTrack;

    // 4. Predict
    const tPred = performance.now();
    this.predictions = this.tracks.map((tr) => {
      const intent = classifyIntent(tr);
      const pts = predictTrack(tr, 3.5, 9);
      return {
        trackId: tr.id,
        horizonSec: 3.5,
        waypoints: pts,
        confidence: Math.min(0.98, tr.confidence * (intent === 'straight' ? 1 : 0.9)),
        intent,
      };
    });
    this.modLatency.prediction = performance.now() - tPred;

    // Evaluate ~1.2s-ahead prediction error against current ground truth
    if (this.predictions.length > 0 && this.epoch % 4 === 0) {
      // index 2 of 9 steps over 3.5 s ≈ 1.17 s ahead
      const pts = this.predictions.map((p) => p.waypoints[2]).filter(Boolean);
      if (pts.length > 0) this.pendingPreds.push({ targetTime: t + 1.17, pts });
    }
    while (this.pendingPreds.length > 0 && this.pendingPreds[0].targetTime <= t) {
      const batch = this.pendingPreds.shift()!;
      for (const p of batch.pts) {
        let best = Infinity;
        for (const a of gtActors) {
          if (a.isEgo) continue;
          const d = dist(p, a.position);
          if (d < best) best = d;
        }
        if (best < 12) {
          this.metricCtx.predErrSum += best;
          this.metricCtx.predErrN++;
        }
      }
    }

    // 5. Assess risk
    const tRisk = performance.now();
    this.risks = assessRisks(this.ego, this.tracks);
    const prevSafety = this.safetyState;
    const risk = overallSafety(this.risks);
    this.safetyState = risk.state;
    this.modLatency.risk_assessment = performance.now() - tRisk;
    if (risk.state !== prevSafety && (this.lastSafetyLogTime < 0 || t - this.lastSafetyLogTime >= 0.5)) {
      this.lastSafetyLogTime = t;
      this.emitLog('safety_state', severityFrom(stateToLevel(risk.state)), `Safety state ${risk.state}`, `Max collision prob ${(risk.maxProb * 100).toFixed(0)}%`);
    }

    // 6. Decide + Plan + Replan
    const planOptions: PlanOptions = {
      horizon: 7,
      step: 0.5,
      dt,
      laneCenter: 0,
      scenarioKind: getScenario(this.scenarioId)!.kind,
      time: t,
    };
    const planStart = performance.now();
    let plan;
    try {
      plan = planAdaptive(this.ego, this.tracks, this.world, this.risks, this.params, planOptions, t, this.plannerMode);
    } catch (err) {
      this.emitLog('error', 'error', 'Planner failed', (err as Error).message);
      plan = planAdaptive(this.ego, [], this.world, [], this.params, planOptions, t, this.plannerMode);
    }
    const planLatency = performance.now() - planStart;
    this.lastReplanLatencyMs = Math.round(planLatency * 100) / 100;
    this.modLatency.path_planning = planLatency;
    this.modLatency.decision = planLatency * 0.2;
    this.latencyHistory.push(planLatency);
    this.drivingState = plan.decision.drivingState;
    this.trajectory = plan.current;
    this.candidates = plan.candidates;
    this.selectedId = plan.decision.selectedId;
    const chosen = this.candidates.find((c) => c.id === this.selectedId);

    // Fast-loop synchronous AEB & TTC check against the active swept trajectory
    const fastAeb = runFastAEB(this.ego, this.risks, this.tracks, this.trajectory.points);

    // Detect pothole hazard ahead
    const potholeHazard = this.risks.find((r) => {
      if (r.classification !== 'pothole') return false;
      const track = this.tracks.find((tr) => tr.id === r.trackId);
      const isAhead = track ? track.position.y > this.ego.position.y - 1.5 : r.relativeSpeed > 0;
      return isAhead && r.distance < 24 && r.distance > 0.5;
    });

    // 7. Control (dt is already scaled by simSpeed in tick())
    const tCtrl = performance.now();
    const { ego: newEgo, control } = vehicleControl(
      this.ego,
      this.trajectory.points,
      this.risks,
      dt,
      this.params,
      1,
      getScenario(this.scenarioId)!.kind,
      this.tracks,
      fastAeb,
    );
    this.modLatency.vehicle_control = performance.now() - tCtrl;
    if (control.state === 'EMERGENCY_BRAKE' || control.state === 'STOP_AND_GO') {
      this.drivingState = control.state;
    }
    this.ego = newEgo;

    // Consolidate authoritative state with strict decision priority:
    // Emergency Brake > Pothole Stop / Bypass > Stop / Yield > Creep > Overtake > Cruise
    this.emergencyBrakeActive = control.aebActive || control.state === 'EMERGENCY_BRAKE';
    const isPotholeStop =
      !!potholeHazard &&
      (chosen?.type === 'slow_stop' || chosen?.type === 'emergency' || this.emergencyBrakeActive || control.brake > 0.4);
    const isPotholeBypass = !!potholeHazard && !isPotholeStop;

    if (this.emergencyBrakeActive) {
      this.decisionPriority = 'EmergencyBrake';
    } else if (isPotholeStop) {
      this.decisionPriority = 'PotholeStop';
    } else if (isPotholeBypass) {
      this.decisionPriority = 'PotholeBypass';
    } else if (control.state === 'STOP_AND_GO' || chosen?.type === 'slow_stop' || this.drivingState === 'STOPPED') {
      this.decisionPriority = this.ego.speedMs < 0.25 || control.speedDesired < 0.3 ? 'Stop' : 'Yield';
    } else if (this.drivingState === 'YIELDING') {
      this.decisionPriority = 'Yield';
    } else if (this.scenarioId === 'dense_market' && this.ego.speedKmh < 12 && this.ego.speedMs > 0.2) {
      this.decisionPriority = 'Creep';
    } else if (chosen?.type === 'overtake' || chosen?.type === 'left_lane_change' || chosen?.type === 'right_lane_change' || chosen?.type === 'merge') {
      this.decisionPriority = 'Overtake';
    } else {
      this.decisionPriority = 'Cruise';
    }

    if (potholeHazard) {
      const action = this.emergencyBrakeActive
        ? 'emergency_brake'
        : isPotholeStop
          ? 'pothole_stop'
          : 'pothole_bypass';
      const vehicleAction = this.emergencyBrakeActive
        ? 'Emergency Brake Applied'
        : isPotholeStop
          ? 'Stopping Before Pothole'
          : 'Bypassing Hazard';
      this.activeHazard = {
        trackId: potholeHazard.trackId,
        classification: 'pothole',
        distance: potholeHazard.distance,
        action,
        trajectoryLabel: chosen?.label ?? 'Slow & stop',
        vehicleAction,
      };
    } else {
      this.activeHazard = null;
    }

    // Detect replan triggers - prioritize pothole hazard first
    const triggeredBy = potholeHazard ?? this.risks.find(
      (r) =>
        (r.level === 'CRITICAL' && r.ttc < 2.5 && r.ttc > 0 && r.ttc < 1000) ||
        ((r.classification === 'pedestrian' || r.classification === 'cattle') && r.distance < 12 && r.ttc < 3.0 && r.ttc > 0 && r.ttc < 1000),
    );
    if (triggeredBy && (t - this.lastReplanTime > 2.5 || this.lastReplanTime === 0)) {
      this.lastReplanTime = t;
      const before = this.trajectory.points;
      const after = chosen?.points ?? [];
      const altLabel = chosen?.label ?? 'Shift left';
      const potholeStatus = this.emergencyBrakeActive
        ? 'Emergency brake applied'
        : isPotholeStop
          ? 'Stopping before hazard'
          : `Bypassing via ${altLabel}`;
      this.replanQueue.push({
        id: `rp_${this.epoch}_${Math.floor(random() * 1e4)}`,
        time: t,
        reason: triggeredBy.classification === 'pothole'
          ? `POTHOLE DETECTED — ${potholeStatus}`
          : `Obstacle ${triggeredBy.trackId} (${triggeredBy.classification}) TTC ${triggeredBy.ttc.toFixed(2)}s`,
        triggerTrackId: triggeredBy.trackId,
        latencyMs: planLatency,
        before,
        after,
      });
      this.metricCtx.replanCount++;
      this.metricCtx.replanLatencies.push(planLatency);
      if (triggeredBy.classification === 'pothole') {
        this.emitLog(
          'pothole_detected',
          this.emergencyBrakeActive ? 'critical' : 'warning',
          'POTHOLE DETECTED , SLOW YOUR VEHICLE',
          `${potholeStatus} · Dist ${triggeredBy.distance.toFixed(1)}m`,
        );
      } else {
        this.emitLog('replanning', 'warning', 'Replanning initiated', `${triggeredBy.classification} at TTC ${triggeredBy.ttc.toFixed(2)}s`);
      }
      const safeMsg = triggeredBy.classification === 'pothole'
        ? `Alternative path chosen (${altLabel})`
        : `Safe trajectory selected`;
      this.emitLog('safe_trajectory_selected', 'success', safeMsg, `${altLabel} cost ${chosen?.cost.toFixed(2) ?? '-'}`);
    }

    // 8. Advance actors (dt is already scaled by simSpeed)
    this.actors.step(dt, this.params, this.world, this.ego);

    // Collision detection (axis-aligned box overlap, world frame)
    const nearEgo = this.actors.getActors().find((a) => {
      if (a.isEgo) return false;
      const dx = Math.abs(a.position.x - this.ego.position.x);
      const dy = Math.abs(a.position.y - this.ego.position.y);
      const overlapX = (a.dimensions.width / 2 + this.ego.dimensions.width / 2) * 0.78;
      const overlapY = (a.dimensions.length / 2 + this.ego.dimensions.length / 2) * 0.78;
      if (!(dx < overlapX && dy < overlapY)) return false;
      // Prevent invalid zero-speed collisions when ego is stationary and a dynamic NPC brushes past
      if (a.class !== 'pothole' && this.ego.speedMs <= 0.15) return false;
      return true;
    });
    if (nearEgo) {
      this.metricCtx.collisions++;
      this.collidedWith = nearEgo.class;
      const collMsg = nearEgo.class === 'pothole'
        ? `Ego struck road pothole ${nearEgo.id} at ${this.ego.speedKmh.toFixed(1)} km/h`
        : `Ego collided with ${nearEgo.class} ${nearEgo.id} at ${this.ego.speedKmh.toFixed(1)} km/h`;
      this.emitLog('emergency', 'critical', 'Collision detected', collMsg);
      this.stopRun('collided');
      return;
    }

    // Completion: reached end of corridor
    if (this.ego.position.y > this.world.bounds.y - 4) {
      this.emitLog('system', 'success', 'Run completed', `Reached destination in ${this.simClock.toFixed(1)}s`);
      this.stopRun('completed');
      return;
    }

    this.recordMetrics(dt);
    if (this.onMetrics && this.epoch % 10 === 0) {
      this.onMetrics(this.getMetrics(), this.runId);
    }
    this.emitFrame();
  }

  private recordMetrics(dt: number) {
    const finiteTtcs = this.risks.map((r) => r.ttc).filter((v) => Number.isFinite(v) && v < 1e6);
    const ttc = finiteTtcs.length > 0 ? Math.min(...finiteTtcs) : Infinity;
    const risk = this.risks.length > 0 ? Math.max(...this.risks.map((r) => r.collisionProbability)) : 0;
    const minClearance = this.risks.length > 0 ? Math.min(...this.risks.map((r) => r.distance)) : Infinity;
    const cost = this.trajectory.cost;

    // Measured tracking error: mean distance from each track to its nearest ground-truth actor
    const gtActors = this.actors.getActors();
    for (const tr of this.tracks) {
      let best = Infinity;
      for (const a of gtActors) {
        if (a.isEgo) continue;
        const d = dist(tr.position, a.position);
        if (d < best) best = d;
      }
      if (best < 10) {
        this.metricCtx.trackErrSum += best;
        this.metricCtx.trackErrN++;
      }
    }

    recordTick(this.metricCtx, this.simClock, dt, {
      safety: this.safetyState,
      ttc,
      risk,
      planningLatency: this.latencyHistory[this.latencyHistory.length - 1] ?? 0,
      minClearance,
      cost,
      speed: this.ego.speedMs,
      steering: this.ego.steering,
      lateralDeviation: this.ego.position.x,
    });
  }

  private stopRun(outcome: 'completed' | 'collided' | 'aborted' = 'completed') {
    if (this.status === 'stopped' || this.status === 'completed') return;
    this.running = false;
    this.paused = false;
    this.status = outcome === 'completed' ? 'completed' : 'stopped';
    this.ego.speedMs = 0;
    this.ego.speedKmh = 0;
    this.ego.velocity = 0;
    this.ego.velocityVec = { x: 0, y: 0 };
    this.completedAt = Date.now();
    this.completedRun = outcome;
    const summary = this.getMetrics();
    if (this.onMetrics) this.onMetrics(summary, this.runId);
    const runSummary: SimRunSummary = {
      id: this.runId,
      scenarioId: this.scenarioId,
      scenarioName: getScenario(this.scenarioId)!.name,
      startedAt: this.startedAt,
      completedAt: this.completedAt,
      durationMs: this.completedAt - this.startedAt,
      outcome,
      collisionCount: this.metricCtx.collisions,
      minTTC: summary.minTTC,
      safetyScore: summary.safetyScore,
      completed: outcome === 'completed',
      seed: this.seed,
      plannerMode: this.plannerMode,
      simSeconds: Math.round(this.simClock * 10) / 10,
    };
    this.emitLog('system', outcome === 'completed' ? 'success' : 'critical', `Run ${outcome}`, runSummary.id);
    if (this.onRunStatus) this.onRunStatus(runSummary);
  }

  private buildFrame(): SimulationFrame {
    const actors = this.actors.getActors();
    return {
      clock: this.simClock,
      realTime: Date.now(),
      epoch: this.epoch,
      dt: this.logicDt,
      running: this.running,
      simSpeed: this.params.simSpeed,
      step: this.tickInterval,
      scenarioId: this.scenarioId,
      scenarioName: getScenario(this.scenarioId)!.name,
      status: this.status,
      seed: this.seed,
      plannerMode: this.plannerMode,
      weather: this.params.weather ?? 'clear',
      sensorFaults: this.params.sensorFaults ?? [],
      goalY: this.world.bounds.y - 4,
      startY: -8,
      ego: this.ego,
      actors,
      sensors: this.sensors as any,
      fused: this.fused,
      tracks: this.tracks,
      predictions: this.predictions,
      risks: this.risks,
      safetyState: this.safetyState,
      drivingState: this.drivingState as any,
      decisionPriority: this.decisionPriority,
      emergencyBrakeActive: this.emergencyBrakeActive,
      activeHazard: this.activeHazard,
      replanningLatencyMs: this.lastReplanLatencyMs,
      currentTrajectory: this.trajectory,
      candidates: this.candidates,
      selectedTrajectoryId: this.selectedId,
      replans: this.replanQueue.slice(-20),
      zones: this.world.zones,
      lanes: this.world.lanes,
      moduleStates: this.moduleHealth(),
      events: this.events.slice(-30),
    };
  }

  private moduleHealth(): Record<ModuleName, ModuleHealth> {
    const faults = this.params.sensorFaults ?? [];
    const base = { lastTick: Math.round(this.simClock * 10) / 10 };
    const r = (ms: number) => Math.round(ms * 1000) / 1000;
    const percStatus = faults.length >= 2 ? 'warning' : faults.length === 1 ? 'degraded' : 'healthy';
    return {
      perception: { ...base, status: percStatus, latencyMs: r(this.modLatency.perception), load: this.running ? Math.min(1, this.modLatency.perception / 10) : 0 },
      sensor_fusion: { ...base, status: percStatus, latencyMs: r(this.modLatency.sensor_fusion), load: this.running ? Math.min(1, this.modLatency.sensor_fusion / 5) : 0 },
      tracking: { ...base, status: 'healthy', latencyMs: r(this.modLatency.tracking), load: this.running ? Math.min(1, this.modLatency.tracking / 5) : 0 },
      prediction: { ...base, status: 'healthy', latencyMs: r(this.modLatency.prediction), load: this.running ? Math.min(1, this.modLatency.prediction / 5) : 0 },
      risk_assessment: { ...base, status: 'healthy', latencyMs: r(this.modLatency.risk_assessment), load: this.running ? Math.min(1, this.modLatency.risk_assessment / 5) : 0 },
      decision: { ...base, status: 'healthy', latencyMs: r(this.modLatency.decision), load: this.running ? Math.min(1, this.modLatency.decision / 5) : 0 },
      path_planning: { ...base, status: 'healthy', latencyMs: r(this.modLatency.path_planning), load: this.running ? Math.min(1, this.modLatency.path_planning / 10) : 0 },
      vehicle_control: { ...base, status: 'healthy', latencyMs: r(this.modLatency.vehicle_control), load: this.running ? Math.min(1, this.modLatency.vehicle_control / 5) : 0 },
    };
  }

  private emitLog(kind: EventKind, level: ShutdownEvent['level'], message: string, detail = '') {
    const ev: ShutdownEvent = {
      id: `ev_${this.epoch}_${Math.floor(random() * 1e5)}`,
      time: this.simClock,
      kind,
      level,
      source: kind,
      message,
      data: { detail },
    };
    this.events.push(ev);
  }

  private emitFrame() {
    if (this.onFrame) this.onFrame(this.buildFrame());
  }

  scenarioList() {
    return SCENARIOS;
  }

  paramsOf() {
    return { ...this.params };
  }
}

function buildFallbackSensors(): Record<SensorId, { online: boolean; healthy: boolean; fps: number; range: number; latencyMs: number; noiseLevel: number; detections: never[] }> {
  return {
    camera: { online: true, healthy: true, fps: 30, range: 80, latencyMs: 40, noiseLevel: 0.3, detections: [] },
    lidar: { online: true, healthy: true, fps: 20, range: 100, latencyMs: 25, noiseLevel: 0.3, detections: [] },
    radar: { online: true, healthy: true, fps: 20, range: 150, latencyMs: 55, noiseLevel: 0.3, detections: [] },
  } as any;
}

function severityFrom(level: number): ShutdownEvent['level'] {
  if (level >= 3) return 'critical';
  if (level >= 2) return 'warning';
  if (level >= 1) return 'info';
  return 'success';
}

function stateToLevel(s: string): number {
  switch (s) {
    case 'CRITICAL':
      return 3;
    case 'WARNING':
      return 2;
    case 'CAUTION':
      return 1;
    default:
      return 0;
  }
}