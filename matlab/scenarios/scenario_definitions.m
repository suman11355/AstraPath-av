%% SCENARIO DEFINITIONS FOR UNSTRUCTURED INDIAN ROADS
%% Automated Driving Toolbox Scenario Specification & Geometries

function scenario = loadScenarioDefinition(scenarioId)
    switch scenarioId
        case 'village_road'
            scenario = getVillageRoadScenario();
        case 'unsignalized_intersection'
            scenario = getUrbanIntersectionScenario();
        case 'highway_merging'
            scenario = getHighwayMergeScenario();
        case 'dense_market'
            scenario = getDenseMarketScenario();
        case 'cattle_crossing'
            scenario = getCattleCrossingScenario();
        otherwise
            error('Unknown scenario ID: %s', scenarioId);
    end
end

%% --- 1. Unmarked Village Road Scenario ---
function s = getVillageRoadScenario()
    s = struct();
    s.id = 'village_road';
    s.name = 'Unmarked Village Road';
    s.description = 'Single undivided narrow road with encroaching vendors, pedestrians walking on carriageway, cattle, and oncoming two-wheelers.';
    s.roadWidth = 4.2; % meters (lane-less single carriageway)
    s.targetSpeed = 7.0; % ~25 km/h
    s.egoStart = [0, 0, pi/2]; % [x, y, heading]
    
    % Main road centerline waypoints (meters)
    s.waypoints = [
        0,   0;
        1.5, 20;
        4.0, 50;
        2.5, 80;
        -1.0, 110;
        0,   140
    ];

    % Heterogeneous dynamic agents in Indian traffic
    s.actors = [
        struct('id', 1, 'type', 'cattle', 'x', 1.8, 'y', 32, 'vx', -0.3, 'vy', 0.1, 'length', 2.2, 'width', 1.2), ...
        struct('id', 2, 'type', 'pedestrian', 'x', -1.2, 'y', 22, 'vx', 0.4, 'vy', 0.8, 'length', 0.6, 'width', 0.6), ...
        struct('id', 3, 'type', 'pushcart', 'x', 1.5, 'y', 55, 'vx', -0.1, 'vy', 0.6, 'length', 1.8, 'width', 1.3), ...
        struct('id', 4, 'type', 'motorcycle', 'x', -0.8, 'y', 85, 'vx', 0.1, 'vy', -4.2, 'length', 2.0, 'width', 0.8), ...
        struct('id', 5, 'type', 'auto_rickshaw', 'x', 1.0, 'y', 115, 'vx', -0.2, 'vy', -3.5, 'length', 2.8, 'width', 1.5)
    ];
end

%% --- 2. Chaotic Unsignalized Urban Intersection Scenario ---
function s = getUrbanIntersectionScenario()
    s = struct();
    s.id = 'unsignalized_intersection';
    s.name = 'Unsignalized Intersection';
    s.description = 'Chaotic 4-way city crossing with no traffic signals; conflicting cross-traffic converging without formal right-of-way.';
    s.roadWidth = 7.5;
    s.targetSpeed = 6.0; % ~22 km/h
    s.egoStart = [0, -35, pi/2];
    
    s.waypoints = [
        0, -35;
        0, -15;
        0,   0;
        0,  15;
        0,  35
    ];

    s.actors = [
        struct('id', 1, 'type', 'auto_rickshaw', 'x', -25, 'y', 1.5, 'vx', 4.5, 'vy', 0.1, 'length', 2.8, 'width', 1.5), ...
        struct('id', 2, 'type', 'pedestrian', 'x', 5.0, 'y', -5.0, 'vx', -1.0, 'vy', 0.2, 'length', 0.6, 'width', 0.6), ...
        struct('id', 3, 'type', 'pedestrian', 'x', -4.0, 'y', 8.0, 'vx', 0.9, 'vy', -0.3, 'length', 0.6, 'width', 0.6), ...
        struct('id', 4, 'type', 'bus', 'x', 30, 'y', -2.0, 'vx', -3.8, 'vy', 0.0, 'length', 10.5, 'width', 2.6), ...
        struct('id', 5, 'type', 'motorcycle', 'x', -2.0, 'y', -20, 'vx', 0.2, 'vy', 5.5, 'length', 2.0, 'width', 0.8)
    ];
end

%% --- 3. Highway Merging & Cut-ins Scenario ---
function s = getHighwayMergeScenario()
    s = struct();
    s.id = 'highway_merging';
    s.name = 'Highway Merging & Cut-ins';
    s.description = 'High-speed carriageway with heavily loaded slow trucks merging and an auto-rickshaw swerving across lanes.';
    s.roadWidth = 10.5;
    s.targetSpeed = 14.0; % ~50 km/h
    s.egoStart = [0, 0, pi/2];
    
    s.waypoints = [
        0,   0;
        0,  40;
        0,  80;
        0, 130;
        0, 180
    ];

    s.actors = [
        struct('id', 1, 'type', 'truck', 'x', 4.5, 'y', 45, 'vx', -0.5, 'vy', 7.5, 'length', 8.5, 'width', 2.5), ...
        struct('id', 2, 'type', 'auto_rickshaw', 'x', 3.8, 'y', 75, 'vx', -1.6, 'vy', 9.0, 'length', 2.8, 'width', 1.5), ...
        struct('id', 3, 'type', 'car', 'x', -3.5, 'y', 60, 'vx', 0.0, 'vy', 13.0, 'length', 4.5, 'width', 1.8), ...
        struct('id', 4, 'type', 'motorcycle', 'x', 1.2, 'y', 25, 'vx', -0.3, 'vy', 12.0, 'length', 2.0, 'width', 0.8)
    ];
end

%% --- 4. Dense Market Street Scenario ---
function s = getDenseMarketScenario()
    s = struct();
    s.id = 'dense_market';
    s.name = 'Dense Market Street';
    s.description = 'Crowded bazaar corridor packed with pushcart vendors, pedestrians shopping, and stop-and-go mixed traffic.';
    s.roadWidth = 5.0;
    s.targetSpeed = 4.0; % ~14 km/h (Creep mode)
    s.egoStart = [0, 0, pi/2];
    
    s.waypoints = [
        0,   0;
        0.5, 15;
        -0.8, 35;
        0.4, 55;
        0,   80
    ];

    s.actors = [
        struct('id', 1, 'type', 'pushcart', 'x', 1.6, 'y', 14, 'vx', 0.1, 'vy', 0.4, 'length', 1.8, 'width', 1.3), ...
        struct('id', 2, 'type', 'pushcart', 'x', -1.5, 'y', 28, 'vx', -0.1, 'vy', 0.3, 'length', 1.8, 'width', 1.3), ...
        struct('id', 3, 'type', 'pedestrian', 'x', 0.8, 'y', 20, 'vx', -0.5, 'vy', 0.2, 'length', 0.6, 'width', 0.6), ...
        struct('id', 4, 'type', 'pedestrian', 'x', -1.0, 'y', 42, 'vx', 0.7, 'vy', -0.1, 'length', 0.6, 'width', 0.6), ...
        struct('id', 5, 'type', 'pedestrian', 'x', 1.2, 'y', 52, 'vx', -0.6, 'vy', 0.1, 'length', 0.6, 'width', 0.6), ...
        struct('id', 6, 'type', 'bicycle', 'x', 0.2, 'y', 36, 'vx', 0.2, 'vy', 2.5, 'length', 1.8, 'width', 0.6)
    ];
end

%% --- 5. Sudden Cattle Crossing Scenario ---
function s = getCattleCrossingScenario()
    s = struct();
    s.id = 'cattle_crossing';
    s.name = 'Sudden Cattle Crossing';
    s.description = 'Quiet rural segment where a herd of cattle and herders step into carriageway mid-block, requiring emergency replanning.';
    s.roadWidth = 6.0;
    s.targetSpeed = 10.0; % ~36 km/h
    s.egoStart = [0, 0, pi/2];
    
    s.waypoints = [
        0,   0;
        0,  30;
        0,  60;
        0,  90;
        0, 120
    ];

    s.actors = [
        struct('id', 1, 'type', 'cattle', 'x', -8.0, 'y', 52, 'vx', 1.4, 'vy', 0.2, 'length', 2.4, 'width', 1.3), ...
        struct('id', 2, 'type', 'cattle', 'x', -10.5, 'y', 54, 'vx', 1.2, 'vy', 0.1, 'length', 2.3, 'width', 1.2), ...
        struct('id', 3, 'type', 'cattle', 'x', -9.0, 'y', 56, 'vx', 1.3, 'vy', 0.3, 'length', 2.4, 'width', 1.3), ...
        struct('id', 4, 'type', 'pedestrian', 'x', -12.0, 'y', 55, 'vx', 1.1, 'vy', 0.1, 'length', 0.6, 'width', 0.6)
    ];
end
