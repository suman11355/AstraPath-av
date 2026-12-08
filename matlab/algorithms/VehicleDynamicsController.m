%% VEHICLE DYNAMICS & MOTION CONTROL
%% Vehicle Dynamics Blockset Bicycle Model & Stanley Lateral Controller

classdef VehicleDynamicsController < handle
    properties
        wheelbase = 2.7;        % meters (Indian passenger car / sedan)
        maxSteerAngle = 0.55;   % ~31.5 degrees
        kStanley = 1.2;         % Stanley cross-track error gain
        kpSpeed = 0.8;          % Longitudinal PID proportional gain
        kiSpeed = 0.05;         % Longitudinal PID integral gain
        speedErrorIntegral = 0;
    end

    methods
        function obj = VehicleDynamicsController()
        end

        function [egoNext, throttle, brake, steerCmd] = step(obj, ego, plannedPath, drivingState, dt)
            % STEP Updates vehicle kinematic state along planned trajectory

            % 1. Target Speed determination based on Driving State
            switch drivingState
                case 'EmergencyBrake'
                    targetV = 0.0;
                case 'Stop'
                    targetV = 0.0;
                case 'Yield'
                    targetV = 2.5; % ~9 km/h
                case 'Creep'
                    targetV = 2.0; % ~7 km/h
                case 'Overtake'
                    targetV = 8.5; % ~30 km/h
                case 'Cruise'
                    targetV = 6.5; % ~23 km/h
                otherwise
                    targetV = 5.0;
            end

            % 2. Longitudinal Control (Throttle / Brake)
            speedErr = targetV - ego.v;
            obj.speedErrorIntegral = obj.speedErrorIntegral + speedErr * dt;
            accCmd = obj.kpSpeed * speedErr + obj.kiSpeed * obj.speedErrorIntegral;

            if strcmp(drivingState, 'EmergencyBrake')
                accCmd = -9.0; % Hard emergency deceleration
                throttle = 0.0;
                brake = 1.0;
            elseif accCmd >= 0
                accCmd = min(2.5, accCmd);
                throttle = min(1.0, accCmd / 2.5);
                brake = 0.0;
            else
                accCmd = max(-6.0, accCmd);
                throttle = 0.0;
                brake = min(1.0, -accCmd / 6.0);
            end

            % 3. Lateral Control: Stanley Controller
            if size(plannedPath, 1) >= 2
                % Lookahead point on path (lookahead index 4 ~ 4 meters ahead)
                targetIdx = min(size(plannedPath, 1), 4);
                pathPt = plannedPath(targetIdx, :);
                nextPt = plannedPath(min(size(plannedPath, 1), targetIdx + 1), :);

                % Path heading angle
                pathHeading = atan2(nextPt(2) - pathPt(2), nextPt(1) - pathPt(1));
                headingError = angdiff(ego.theta, pathHeading);

                % Cross-track error (distance from front axle to path line)
                crossTrackErr = (ego.x - pathPt(1)) * sin(pathHeading) - (ego.y - pathPt(2)) * cos(pathHeading);

                % Stanley steering law: delta = headingErr + atan2(k * e, v)
                steerCmd = -headingError + atan2(obj.kStanley * crossTrackErr, max(1.0, ego.v));
                steerCmd = max(-obj.maxSteerAngle, min(obj.maxSteerAngle, steerCmd));
            else
                steerCmd = 0;
            end

            % 4. Kinematic Bicycle Model Integration
            % dx/dt = v * cos(theta)
            % dy/dt = v * sin(theta)
            % dtheta/dt = (v / L) * tan(delta)
            % dv/dt = a
            egoNext = ego;
            egoNext.a = accCmd;
            egoNext.v = max(0, ego.v + accCmd * dt);
            egoNext.steering = steerCmd;
            egoNext.theta = ego.theta + (egoNext.v / obj.wheelbase) * tan(steerCmd) * dt;
            egoNext.x = ego.x + egoNext.v * cos(egoNext.theta) * dt;
            egoNext.y = ego.y + egoNext.v * sin(egoNext.theta) * dt;
            egoNext.distanceCovered = ego.distanceCovered + egoNext.v * dt;
        end
    end
end

%% Helper for angle difference normalization (-pi to pi)
function d = angdiff(a, b)
    d = mod(a - b + pi, 2*pi) - pi;
end
