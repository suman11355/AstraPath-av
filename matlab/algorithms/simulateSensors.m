%% SENSOR MODELING - CAMERA, LIDAR, RADAR
%% Automated Driving Toolbox Multi-Modal Sensor Simulator

function detections = simulateSensors(scenario, ego, t)
    % SIMULATESENSORS Simulates Camera, LiDAR, and Radar detections in ego frame
    %
    % Camera: 60° FOV, range 65m, provides class label, position, visual bbox
    % LiDAR:  360° FOV, range 55m, provides accurate 3D point cluster centroid
    % Radar:  20° FOV, range 90m, provides range rate (Doppler radial velocity)

    detections = struct('id', {}, 'sensor', {}, 'type', {}, 'x', {}, 'y', {}, ...
                        'vx', {}, 'vy', {}, 'range', {}, 'azimuth', {}, 'confidence', {});

    for i = 1:numel(scenario.actors)
        actor = scenario.actors(i);
        
        % Current global position of actor
        actX = actor.x + actor.vx * t;
        actY = actor.y + actor.vy * t;

        % Relative coordinates in Ego Body Frame
        dx = actX - ego.x;
        dy = actY - ego.y;
        
        % Rotate into Ego heading frame
        relX =  dx * sin(ego.theta) - dy * cos(ego.theta); % lateral (left +)
        relY =  dx * cos(ego.theta) + dy * sin(ego.theta); % longitudinal (forward +)
        
        range = hypot(relX, relY);
        azimuth = atan2(relX, relY); % radians from boresight

        % 1. Camera Detection Model
        if range <= 65 && abs(azimuth) <= (30 * pi/180) && relY > 0
            noiseX = 0.25 * randn();
            noiseY = 0.40 * randn();
            det = struct('id', actor.id, 'sensor', 'camera', 'type', actor.type, ...
                         'x', relX + noiseX, 'y', relY + noiseY, ...
                         'vx', actor.vx, 'vy', actor.vy, ...
                         'range', range, 'azimuth', azimuth, 'confidence', 0.88);
            detections(end+1) = det; %#ok<AGROW>
        end

        % 2. LiDAR Detection Model
        if range <= 55 && relY > -10
            noiseX = 0.08 * randn();
            noiseY = 0.08 * randn();
            det = struct('id', actor.id, 'sensor', 'lidar', 'type', actor.type, ...
                         'x', relX + noiseX, 'y', relY + noiseY, ...
                         'vx', actor.vx, 'vy', actor.vy, ...
                         'range', range, 'azimuth', azimuth, 'confidence', 0.95);
            detections(end+1) = det; %#ok<AGROW>
        end

        % 3. Radar Detection Model
        if range <= 90 && abs(azimuth) <= (12 * pi/180) && relY > 0
            relVel = (actor.vx * dx + actor.vy * dy) / max(0.1, range);
            noiseRange = 0.35 * randn();
            det = struct('id', actor.id, 'sensor', 'radar', 'type', 'unknown', ...
                         'x', relX, 'y', relY + noiseRange, ...
                         'vx', relVel, 'vy', relVel, ...
                         'range', range + noiseRange, 'azimuth', azimuth, 'confidence', 0.92);
            detections(end+1) = det; %#ok<AGROW>
        end
    end
end
