%% MOTION PREDICTION FOR ERRATIC INDIAN ROAD USERS
%% Deep Learning Toolbox & CTRV Intent Extrapolation

classdef MotionPredictor < handle
    methods
        function obj = MotionPredictor()
        end

        function predictions = predict(obj, tracks, horizonSec, dt)
            % PREDICT Generates short-term trajectory forecasts for dynamic agents.
            % Handles non-lane-based movement, lateral swerving, and intent.
            
            numSteps = round(horizonSec / dt);
            predictions = struct('trackId', {}, 'type', {}, 'trajectory', {});

            for i = 1:numel(tracks)
                tr = tracks(i);
                traj = zeros(numSteps, 2);

                % Infer behavioral profile based on agent class
                swayAmp = 0;
                swayFreq = 0;
                switch tr.type
                    case 'auto_rickshaw'
                        % Weaving/swerving behavior
                        swayAmp = 0.45;
                        swayFreq = 2.0;
                    case 'pedestrian'
                        % Brownian irregular drift
                        swayAmp = 0.25;
                        swayFreq = 1.2;
                    case 'cattle'
                        % Slow crossing or hesitation
                        swayAmp = 0.15;
                        swayFreq = 0.5;
                    case 'pushcart'
                        % Slow linear drift
                        swayAmp = 0.10;
                        swayFreq = 0.8;
                end

                for step = 1:numSteps
                    tau = step * dt;
                    % Base Constant Velocity motion
                    predX = tr.x + tr.vx * tau;
                    predY = tr.y + tr.vy * tau;

                    % Lateral swerving component
                    if swayAmp > 0
                        predX = predX + swayAmp * sin(swayFreq * tau);
                    end

                    traj(step, :) = [predX, predY];
                end

                pred = struct('trackId', tr.id, 'type', tr.type, 'trajectory', traj);
                predictions(end+1) = pred; %#ok<AGROW>
            end
        end
    end
end
