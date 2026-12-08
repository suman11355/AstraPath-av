%% ADAPTIVE PATH PLANNER & EMERGENCY REPLANNING ENGINE
%% Navigation Toolbox Cost-Optimal Trajectory Manifold Generator

classdef AdaptivePathPlanner < handle
    properties
        weights = struct('safety', 3.0, 'clearance', 1.2, 'smoothness', 0.8, 'deviation', 0.6, 'efficiency', 1.5);
        previousSelectedId = 'keep_lane';
    end

    methods
        function obj = AdaptivePathPlanner()
        end

        function [plannedPath, replanned] = plan(obj, ego, roadWaypoints, tracks, predictions, risks, drivingState)
            % PLAN Generates and scores 9 candidate trajectory templates,
            % selecting the minimum cost collision-free trajectory.
            % Triggers emergency replanning when high-risk collision is detected.

            replanned = false;

            % 1. Emergency stop override
            if strcmp(drivingState, 'EmergencyBrake')
                plannedPath = [ego.x, ego.y; ego.x, ego.y + 0.1];
                obj.previousSelectedId = 'emergency_stop';
                replanned = true;
                return;
            end

            % 2. Generate 9 Candidate Trajectory Templates (Lookahead horizon: 25m)
            horizon = 25.0;
            numPts = 25;
            s = linspace(0, horizon, numPts)';

            % Lateral offsets for 9 templates
            templates = struct( ...
                'keep_lane',       0.0, ...
                'shift_left',     -1.2, ...
                'shift_right',     1.2, ...
                'overtake_left',  -2.4, ...
                'overtake_right',  2.4, ...
                'slow_stop',       0.0, ...
                'emergency_stop',  0.0, ...
                'merge_left',     -1.8, ...
                'merge_right',     1.8 ...
            );

            templateNames = fieldnames(templates);
            bestCost = Inf;
            bestPath = [];
            selectedId = 'keep_lane';

            % Find current road heading and local curvature
            dxRoad = roadWaypoints(2, 1) - roadWaypoints(1, 1);
            dyRoad = roadWaypoints(2, 2) - roadWaypoints(1, 2);
            roadAngle = atan2(dyRoad, dxRoad);

            for i = 1:numel(templateNames)
                name = templateNames{i};
                latOffset = templates.(name);

                % Quintic polynomial lateral transition: y_lat(s) = latOffset * (10*(s/L)^3 - 15*(s/L)^4 + 6*(s/L)^5)
                u = s / horizon;
                polyLat = latOffset * (10*u.^3 - 15*u.^4 + 6*u.^5);

                % Generate world coordinates [x, y]
                candX = ego.x + (s * cos(ego.theta) - polyLat * sin(ego.theta));
                candY = ego.y + (s * sin(ego.theta) + polyLat * cos(ego.theta));
                candPath = [candX, candY];

                % Score Candidate Trajectory
                cost = obj.scoreCandidate(candPath, tracks, latOffset, name, drivingState);

                if cost < bestCost
                    bestCost = cost;
                    bestPath = candPath;
                    selectedId = name;
                end
            end

            if ~strcmp(selectedId, obj.previousSelectedId)
                replanned = true;
                obj.previousSelectedId = selectedId;
            end

            plannedPath = bestPath;
        end

        function cost = scoreCandidate(obj, path, tracks, latOffset, name, drivingState)
            % Score = w_safe*J_safe + w_clear*J_clear + w_smooth*J_smooth + w_dev*J_dev + w_eff*J_eff

            % 1. Safety & Collision Cost (proximity to obstacle tracks)
            minDist = Inf;
            for tIdx = 1:numel(tracks)
                tr = tracks(tIdx);
                % Euclidean distance to all path points
                dists = hypot(path(:, 1) - (tr.x), path(:, 2) - (tr.y));
                minD = min(dists);
                if minD < minDist
                    minDist = minD;
                end
            end

            if minDist < 1.0
                jSafe = 100.0; % Infeasible / collision
            elseif minDist < 2.5
                jSafe = 25.0 * (2.5 - minDist)^2;
            else
                jSafe = 0;
            end

            % 2. Clearance Cost
            jClear = max(0, 3.5 - minDist);

            % 3. Smoothness Cost (lateral displacement)
            jSmooth = abs(latOffset) * 0.4;

            % 4. Deviation Cost (deviation from road center)
            jDev = abs(latOffset);

            % 5. Efficiency / Context Cost
            jEff = 0;
            if strcmp(drivingState, 'Overtake') && contains(name, 'overtake')
                jEff = -2.0; % Favor overtake when decision is Overtake
            elseif strcmp(drivingState, 'Creep') && strcmp(name, 'slow_stop')
                jEff = -1.5;
            end

            cost = obj.weights.safety * jSafe + ...
                   obj.weights.clearance * jClear + ...
                   obj.weights.smoothness * jSmooth + ...
                   obj.weights.deviation * jDev + ...
                   obj.weights.efficiency * jEff;
        end
    end
end
