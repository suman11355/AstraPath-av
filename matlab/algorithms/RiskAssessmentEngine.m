%% TIME-TO-COLLISION (TTC) & SPATIAL RISK ASSESSMENT
%% Automated Driving Toolbox Safety Analysis

classdef RiskAssessmentEngine < handle
    methods
        function obj = RiskAssessmentEngine()
        end

        function risks = assess(obj, ego, tracks, predictions)
            % ASSESS Computes TTC, lateral clearance, and collision probability
            % between ego vehicle and surrounding dynamic obstacles.

            risks = struct('trackId', {}, 'actorType', {}, 'distance', {}, ...
                           'ttc', {}, 'collisionProb', {}, 'riskLevel', {});

            for i = 1:numel(tracks)
                tr = tracks(i);

                % Relative longitudinal distance and velocity in ego coordinates
                distLong = tr.y; % meters ahead
                distLat  = tr.x; % lateral offset

                totalDist = hypot(distLong, distLat);

                % Relative closing speed (m/s)
                relSpeedLong = ego.v - tr.vy;

                % Compute TTC
                if distLong > 0 && relSpeedLong > 0.1
                    ttc = distLong / relSpeedLong;
                else
                    ttc = Inf;
                end

                % Lateral clearance factor (within vehicle driving corridor)
                inPath = abs(distLat) < 2.0;

                % Collision Probability Formulation
                if ttc < Inf && inPath
                    prob = max(0, min(1.0, 1.0 - (ttc / 4.5)));
                elseif totalDist < 4.0
                    prob = max(0, min(1.0, 1.0 - (totalDist / 4.0)));
                else
                    prob = 0.05;
                end

                % Risk level categorization
                if prob > 0.40 || ttc < 1.5
                    level = 'CRITICAL';
                elseif prob > 0.25 || ttc < 3.0
                    level = 'WARNING';
                elseif prob > 0.10 || ttc < 5.0
                    level = 'CAUTION';
                else
                    level = 'SAFE';
                end

                r = struct('trackId', tr.id, 'actorType', tr.type, ...
                           'distance', totalDist, 'ttc', ttc, ...
                           'collisionProb', prob, 'riskLevel', level);
                risks(end+1) = r; %#ok<AGROW>
            end
        end
    end
end
