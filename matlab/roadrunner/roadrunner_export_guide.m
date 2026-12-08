%% ROADRUNNER & MATLAB AUTOMATED DRIVING TOOLBOX INTEGRATION GUIDE
%% Programmatic Scene Import, Scenario Synthesis & OpenDRIVE Export

function roadrunner_export_guide()
    % ROADRUNNER_EXPORT_GUIDE Demonstrates how to bridge MathWorks RoadRunner
    % 3D scenes with Automated Driving Toolbox drivingScenario objects.
    %
    % Typical Workflow:
    %   1. Design custom Indian road scenes in RoadRunner (village road, urban intersection).
    %   2. Export OpenDRIVE (.xodr) or ASAM OpenSCENARIO (.xosc).
    %   3. Import into MATLAB drivingScenario using roadrunnerSetup or drivingScenario.
    %   4. Co-simulate with Simulink and Unreal Engine 3D visualization.

    fprintf('=========================================================================\n');
    fprintf('  ROADRUNNER TO MATLAB / SIMULINK SCENARIO PIPELINE\n');
    fprintf('  MathWorks RoadRunner · Automated Driving Toolbox\n');
    fprintf('=========================================================================\n\n');

    fprintf('1. Loading RoadRunner Village Road Scene Specification...\n');
    villageFile = fullfile(fileparts(mfilename('fullpath')), 'village_road.rrscene.json');
    if exist(villageFile, 'file')
        rawText = fileread(villageFile);
        sceneData = jsondecode(rawText);
        fprintf('   Scene Name: %s\n', sceneData.sceneName);
        fprintf('   Carriageway: %s (Lane markings: %d)\n', ...
            sceneData.roadNetwork.carriagewayType, sceneData.roadNetwork.laneMarkings);
        fprintf('   Surface Friction: %.2f | Roughness IRI: %.1f\n', ...
            sceneData.roadNetwork.surface.frictionCoefficient, sceneData.roadNetwork.surface.roughnessIRI);
        fprintf('   Potholes Modeled: %d\n', numel(sceneData.roadNetwork.surface.potholes));
        fprintf('   Actors Configured: %d\n\n', numel(sceneData.trafficAgents));
    end

    fprintf('2. Creating MATLAB drivingScenario from Scene...\n');
    scenario = drivingScenario('SampleTime', 0.05);

    % Define road coordinates from RoadRunner geometry
    roadCenters = [
        0,   0, 0;
        1.5, 20, 0;
        4.0, 50, 0;
        2.5, 80, 0;
        -1.0, 110, 0;
        0,   140, 0
    ];
    roadWidth = 4.2;
    road(scenario, roadCenters, roadWidth, 'Name', 'UnmarkedVillageRoad');

    % Add Ego Vehicle
    egoCar = vehicle(scenario, 'ClassID', 1, 'Position', [0 0 0], 'Yaw', 90, ...
        'Length', 4.5, 'Width', 1.9, 'Height', 1.5, 'Name', 'AutonomousVehicle');

    % Add Heterogeneous Indian Traffic Agents
    cow = actor(scenario, 'ClassID', 8, 'Position', [1.8 32 0], ...
        'Length', 2.2, 'Width', 1.2, 'Height', 1.4, 'Name', 'Cattle');

    ped = actor(scenario, 'ClassID', 6, 'Position', [-1.2 22 0], ...
        'Length', 0.6, 'Width', 0.6, 'Height', 1.7, 'Name', 'Pedestrian');

    pushcart = actor(scenario, 'ClassID', 9, 'Position', [1.5 55 0], ...
        'Length', 1.8, 'Width', 1.3, 'Height', 1.2, 'Name', 'Pushcart');

    fprintf('   Successfully synthesized drivingScenario object with %d actors.\n\n', ...
        numel(scenario.Actors));

    fprintf('3. Simulink Co-Simulation Bridge Ready:\n');
    fprintf('   - Blockset: Automated Driving Toolbox / Scenario Reader\n');
    fprintf('   - Unreal Engine: "Simulation 3D Scene Configuration" set to RoadRunner Scene\n');
    fprintf('   - Sensors: Simulation 3D Camera, Simulation 3D Lidar, Simulation 3D Radar\n\n');
end
