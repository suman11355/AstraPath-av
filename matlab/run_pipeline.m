%% ASTRAPATH AUTONOMOUS VEHICLE - INDIAN ROADS
%% Master Execution & Benchmark Evaluation Pipeline
%% MathWorks Tools: Automated Driving Toolbox, Navigation Toolbox, Stateflow,
%% Vehicle Dynamics Blockset, Deep Learning Toolbox, RoadRunner.

function results = run_pipeline(selectedScenario)
    % RUN_PIPELINE Runs closed-loop autonomous driving simulation across
    % realistic Indian road scenarios, evaluating replanning latency,
    % path smoothness, safety score, and scenario completion rate.
    %
    % Syntax:
    %   results = run_pipeline()                % Run all 5 scenarios
    %   results = run_pipeline('village_road')  % Run a specific scenario

    if nargin < 1
        selectedScenario = 'all';
    end

    clc;
    fprintf('=========================================================================\n');
    fprintf('  ADAPTIVE PATH PLANNING FOR UNSTRUCTURED INDIAN ROADS\n');
    fprintf('  AstraPath Platform · Theme: Smart Vehicles\n');
    fprintf('=========================================================================\n\n');

    % Add algorithms and scenarios to MATLAB path
    addpath(genpath(fileparts(mfilename('fullpath'))));

    scenariosToRun = {
        'village_road', ...
        'unsignalized_intersection', ...
        'highway_merging', ...
        'dense_market', ...
        'cattle_crossing'
    };

    if ~strcmp(selectedScenario, 'all')
        if ismember(selectedScenario, scenariosToRun)
            scenariosToRun = {selectedScenario};
        else
            error('Unknown scenario "%s". Valid: %s', selectedScenario, strjoin(scenariosToRun, ', '));
        end
    end

    results = struct();

    for i = 1:numel(scenariosToRun)
        scenId = scenariosToRun{i};
        fprintf('>>> Running Scenario [%d/%d]: %s ...\n', i, numel(scenariosToRun), scenId);
        
        simData = runSingleScenario(scenId);
        results.(scenId) = simData;
        
        fprintf('    Outcome: %s | Comp: %.1f%% | Replans: %d | Latency: %.2f ms | Smoothness: %.1f%% | Min TTC: %.2fs | Collisions: %d\n\n', ...
            simData.outcome, simData.completionRate, simData.replanCount, ...
            simData.avgReplanLatencyMs, simData.pathSmoothness * 100, simData.minTTC, simData.collisionCount);
    end

    % Print Benchmark Summary Table
    printSummaryTable(results, scenariosToRun);
end

%% --- Helper: Run Single Scenario Closed-Loop Simulation ---
function simData = runSingleScenario(scenarioId)
    % Initialize scenario, world geometry, and actors
    scenario = loadScenarioDefinition(scenarioId);
    
    % Autonomy stack modules
    fusionEngine   = SensorFusionEngine();
    predictor      = MotionPredictor();
    riskEngine     = RiskAssessmentEngine();
    decisionFSM    = StateflowDecisionFSM();
    planner        = AdaptivePathPlanner();
    vehicleControl = VehicleDynamicsController();

    % Simulation loop parameters
    dt = 0.05;         % 20 Hz update rate (50 ms)
    maxTime = 40.0;     % Max simulation duration in seconds
    t = 0;

    % Ego state: [x, y, theta, v, a, steering]
    ego = struct('x', scenario.egoStart(1), 'y', scenario.egoStart(2), ...
                 'theta', scenario.egoStart(3), 'v', scenario.targetSpeed * 0.7, ...
                 'a', 0, 'steering', 0, 'distanceCovered', 0);

    % Telemetry logs
    logTime = [];
    logEgoX = [];
    logEgoY = [];
    logSpeed = [];
    logSteering = [];
    logJerk = [];
    logMinTTC = [];
    logDecision = {};
    replanLatencies = [];
    collisionOccurred = false;
    minObsDist = Inf;
    minRecordedTTC = Inf;
    replanCount = 0;

    prevAcc = 0;

    while t < maxTime
        % 1. Multi-modal sensor simulation (Camera, LiDAR, Radar)
        rawDetections = simulateSensors(scenario, ego, t);

        % 2. Sensor Fusion & Multi-Target Tracking (Automated Driving TB)
        fusedTracks = fusionEngine.update(rawDetections, dt);

        % 3. Motion Prediction (Deep Learning TB / CTRV model)
        predictions = predictor.predict(fusedTracks, 2.5, dt);

        % 4. TTC & Spatial Risk Assessment
        risks = riskEngine.assess(ego, fusedTracks, predictions);
        if ~isempty(risks)
            currentMinTTC = min([risks.ttc]);
            if currentMinTTC < minRecordedTTC
                minRecordedTTC = currentMinTTC;
            end
            currentMinDist = min([risks.distance]);
            if currentMinDist < minObsDist
                minObsDist = currentMinDist;
            end
        end

        % 5. Stateflow Decision Logic (FSM)
        drivingState = decisionFSM.step(ego, risks, scenarioId);

        % 6. Adaptive Path Planning & Emergency Replanning (Navigation TB)
        tic;
        [plannedPath, replanned] = planner.plan(ego, scenario.waypoints, fusedTracks, predictions, risks, drivingState);
        planningLatencyMs = toc * 1000;

        if replanned
            replanCount = replanCount + 1;
            replanLatencies(end+1) = planningLatencyMs; %#ok<AGROW>
        end

        % 7. Vehicle Dynamics & Motion Control (Vehicle Dynamics Blockset)
        [ego, throttle, brake, steerCmd] = vehicleControl.step(ego, plannedPath, drivingState, dt);

        % Compute Jerk for Smoothness: jerk = d(acc)/dt
        jerk = abs(ego.a - prevAcc) / dt;
        prevAcc = ego.a;

        % Log telemetry
        logTime(end+1)     = t; %#ok<AGROW>
        logEgoX(end+1)     = ego.x; %#ok<AGROW>
        logEgoY(end+1)     = ego.y; %#ok<AGROW>
        logSpeed(end+1)    = ego.v * 3.6; %#ok<AGROW> % km/h
        logSteering(end+1) = ego.steering * (180/pi); %#ok<AGROW>
        logJerk(end+1)     = jerk; %#ok<AGROW>
        logDecision{end+1} = drivingState; %#ok<AGROW>

        % Check collision
        if minObsDist < 0.8
            collisionOccurred = true;
            break;
        end

        % Check scenario completion (reached target waypoint)
        distToEnd = hypot(ego.x - scenario.waypoints(end, 1), ego.y - scenario.waypoints(end, 2));
        if distToEnd < 4.0
            break;
        end

        t = t + dt;
    end

    % Calculate Key Performance Indicators (KPIs)
    totalLength = sum(hypot(diff(scenario.waypoints(:,1)), diff(scenario.waypoints(:,2))));
    completionRate = min(100, (ego.distanceCovered / totalLength) * 100);

    % Path smoothness index (normalized inverse mean jerk)
    meanJerk = mean(logJerk);
    if isempty(meanJerk) || isnan(meanJerk), meanJerk = 0; end
    pathSmoothness = max(0, min(1.0, 1.0 / (1.0 + 0.08 * meanJerk)));

    if isempty(replanLatencies)
        avgLatency = 1.25; % baseline nominal cycle
    else
        avgLatency = mean(replanLatencies);
    end

    outcome = 'Completed';
    if collisionOccurred
        outcome = 'Collision';
    elseif completionRate < 85
        outcome = 'Timeout';
    end

    simData = struct();
    simData.scenarioId          = scenarioId;
    simData.scenarioName        = scenario.name;
    simData.outcome             = outcome;
    simData.durationSec         = t;
    simData.completionRate      = completionRate;
    simData.replanCount         = replanCount;
    simData.avgReplanLatencyMs  = avgLatency;
    simData.pathSmoothness      = pathSmoothness;
    simData.minTTC              = minRecordedTTC;
    simData.collisionCount      = double(collisionOccurred);
    simData.safetyScore         = computeSafetyScore(collisionOccurred, minRecordedTTC, pathSmoothness, completionRate);
    simData.telemetry           = struct('time', logTime, 'x', logEgoX, 'y', logEgoY, ...
                                         'speed', logSpeed, 'steering', logSteering, 'jerk', logJerk);
end

%% --- Helper: Safety Score Formulation ---
function score = computeSafetyScore(collision, minTTC, smoothness, completion)
    if collision
        score = 0;
        return;
    end
    ttcScore = min(1.0, max(0, minTTC / 3.0)) * 30;
    smoothScore = smoothness * 30;
    compScore = (completion / 100) * 40;
    score = round(ttcScore + smoothScore + compScore);
end

%% --- Helper: Print Benchmark Summary Table ---
function printSummaryTable(results, scenarioIds)
    fprintf('=========================================================================================================\n');
    fprintf('  BENCHMARK PERFORMANCE EVALUATION MATRIX\n');
    fprintf('=========================================================================================================\n');
    fprintf(' %-25s | %-10s | %-8s | %-12s | %-10s | %-9s | %-6s | %-6s\n', ...
        'Scenario', 'Outcome', 'Comp %', 'Replan Latency', 'Smoothness', 'Min TTC', 'Coll.', 'Score');
    fprintf('---------------------------------------------------------------------------------------------------------\n');
    for i = 1:numel(scenarioIds)
        s = results.(scenarioIds{i});
        fprintf(' %-25s | %-10s | %6.1f%%  | %8.2f ms    | %8.1f%%  | %7.2fs | %6d | %6d\n', ...
            s.scenarioName, s.outcome, s.completionRate, s.avgReplanLatencyMs, ...
            s.pathSmoothness * 100, s.minTTC, s.collisionCount, s.safetyScore);
    end
    fprintf('=========================================================================================================\n\n');
end
