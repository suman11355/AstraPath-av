%% SENSOR FUSION & MULTI-TARGET TRACKER
%% Automated Driving Toolbox Multi-Sensor Extended Kalman Filter

classdef SensorFusionEngine < handle
    properties
        tracks = struct('id', {}, 'type', {}, 'x', {}, 'y', {}, 'vx', {}, 'vy', {}, ...
                        'P', {}, 'age', {}, 'missedCount', {}, 'confidence', {});
        nextTrackId = 1001;
        assocDistThreshold = 3.5; % meters
        maxMissedFrames = 4;
    end

    methods
        function obj = SensorFusionEngine()
            obj.tracks = struct('id', {}, 'type', {}, 'x', {}, 'y', {}, 'vx', {}, 'vy', {}, ...
                                'P', {}, 'age', {}, 'missedCount', {}, 'confidence', {});
        end

        function fusedTracks = update(obj, detections, dt)
            % 1. Prediction step for existing tracks using constant velocity model
            for i = 1:numel(obj.tracks)
                tr = obj.tracks(i);
                tr.x  = tr.x + tr.vx * dt;
                tr.y  = tr.y + tr.vy * dt;
                % Grow covariance
                Q = eye(4) * 0.15;
                tr.P = tr.P + Q;
                tr.age = tr.age + 1;
                obj.tracks(i) = tr;
            end

            % 2. Association (Greedy Nearest Neighbor / Hungarian)
            assignedDets = false(1, numel(detections));
            assignedTracks = false(1, numel(obj.tracks));

            for tIdx = 1:numel(obj.tracks)
                tr = obj.tracks(tIdx);
                bestDet = 0;
                bestDist = obj.assocDistThreshold;

                for dIdx = 1:numel(detections)
                    if assignedDets(dIdx), continue; end
                    det = detections(dIdx);
                    d = hypot(tr.x - det.x, tr.y - det.y);
                    if d < bestDist
                        bestDist = d;
                        bestDet = dIdx;
                    end
                end

                if bestDet > 0
                    % Update track with detection using Kalman Gain
                    det = detections(bestDet);
                    K = tr.P / (tr.P + eye(4) * 0.4);
                    residual = [det.x - tr.x; det.y - tr.y; det.vx - tr.vx; det.vy - tr.vy];
                    stateUpdate = K * residual;

                    tr.x  = tr.x  + stateUpdate(1);
                    tr.y  = tr.y  + stateUpdate(2);
                    tr.vx = tr.vx + stateUpdate(3);
                    tr.vy = tr.vy + stateUpdate(4);
                    tr.P  = (eye(4) - K) * tr.P;
                    tr.missedCount = 0;

                    if ~strcmp(det.type, 'unknown')
                        tr.type = det.type;
                    end
                    tr.confidence = min(0.99, tr.confidence + 0.05);

                    obj.tracks(tIdx) = tr;
                    assignedDets(bestDet) = true;
                    assignedTracks(tIdx) = true;
                else
                    obj.tracks(tIdx).missedCount = obj.tracks(tIdx).missedCount + 1;
                    obj.tracks(tIdx).confidence = max(0.1, obj.tracks(tIdx).confidence - 0.1);
                end
            end

            % 3. Initialize new tracks from unassigned detections
            for dIdx = 1:numel(detections)
                if ~assignedDets(dIdx)
                    det = detections(dIdx);
                    newTr = struct('id', obj.nextTrackId, ...
                                   'type', det.type, ...
                                   'x', det.x, 'y', det.y, ...
                                   'vx', det.vx, 'vy', det.vy, ...
                                   'P', eye(4) * 1.0, ...
                                   'age', 1, ...
                                   'missedCount', 0, ...
                                   'confidence', 0.65);
                    obj.nextTrackId = obj.nextTrackId + 1;
                    obj.tracks(end+1) = newTr; %#ok<AGROW>
                end
            end

            % 4. Prune old/stale tracks
            keep = [obj.tracks.missedCount] <= obj.maxMissedFrames;
            obj.tracks = obj.tracks(keep);

            fusedTracks = obj.tracks;
        end
    end
end
