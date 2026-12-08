# Adaptive AV — MATLAB & Simulink Co-Simulation Pipeline

Theme: *Smart Vehicles · Autonomous Navigation*  
*Adaptive Path Planning and Collision Avoidance for Autonomous Vehicles on Unstructured Indian Roads*

---

## Overview

This directory provides the complete MATLAB, Simulink, and RoadRunner reference implementation for the Adaptive Autonomous Vehicle Platform, mapped directly to MathWorks toolboxes:

* **RoadRunner:** 3D procedural scenes for an unmarked village road and an unsignalized urban intersection (`matlab/roadrunner/`).
* **Automated Driving Toolbox:** Multi-sensor models (Camera, LiDAR, Radar) and Extended Kalman Filter (EKF) sensor fusion multi-target tracker (`matlab/algorithms/SensorFusionEngine.m`).
* **Deep Learning Toolbox:** Non-lane-based short-term trajectory prediction for erratic Indian traffic agents (`matlab/algorithms/MotionPredictor.m`).
* **Stateflow:** Finite state machine decision logic (`matlab/algorithms/StateflowDecisionFSM.m`) with 6 operational modes: `Cruise`, `Yield`, `Stop`, `Overtake`, `Creep`, and `EmergencyBrake`.
* **Navigation Toolbox:** Quintic polynomial candidate trajectory template generation (9 candidates) with multi-objective cost optimization and emergency replanning (`matlab/algorithms/AdaptivePathPlanner.m`).
* **Vehicle Dynamics Blockset:** Kinematic & dynamic bicycle model with Stanley lateral path-following controller and longitudinal PID throttle/brake actuation (`matlab/algorithms/VehicleDynamicsController.m`).

---

## Quick Start (MATLAB)

### 1. Run Master Closed-Loop Evaluation Pipeline

Open MATLAB (R2022b or later recommended) and run:

```matlab
cd matlab
results = run_pipeline(); % Evaluates all 5 required scenarios
```

To run an individual scenario:
```matlab
results = run_pipeline('village_road');
% Available scenarios:
%   'village_road'
%   'unsignalized_intersection'
%   'highway_merging'
%   'dense_market'
%   'cattle_crossing'
```

### 2. Inspect RoadRunner 3D Scenes & Export

Inspect the RoadRunner scene models:
```matlab
roadrunner_export_guide();
```

Scene asset files:
* `matlab/roadrunner/village_road.rrscene.json`: Unmarked carriageway, dirt shoulders, tea stalls, stray cattle paths, pothole clusters.
* `matlab/roadrunner/urban_intersection.rrscene.json`: 4-way unsignalized junction, informal turning lanes, pedestrians, parked tempos.

### 3. Simulink Co-Simulation Setup

Configure the workspace signal buses and model parameters:
```matlab
cd matlab/simulink
setup_simulink_model();
```

---

## Scenarios & Indian Road Dynamics

| Scenario ID | Name | Road Type | Challenging Road Elements |
| :--- | :--- | :--- | :--- |
| `village_road` | Unmarked Village Road | Lane-less dirt & asphalt (4.2m) | Encroaching fruit stalls, cows, jaywalkers, oncoming bikes |
| `unsignalized_intersection` | Urban Intersection | 4-way unsignalized crossing (7.5m) | Multi-directional auto-rickshaws, city buses, shoppers crossing |
| `highway_merging` | Highway Merge & Cut-ins | Divided highway (10.5m) | Slow overloaded commercial trucks, sudden auto-rickshaw swerves |
| `dense_market` | Dense Market Street | Narrow bazaar corridor (5.0m) | Pushcart vendors, high pedestrian density, stop-and-go creep |
| `cattle_crossing` | Sudden Cattle Crossing | Rural highway (6.0m) | Sudden herd crossing carriageway mid-block, emergency braking |

---

## Evaluated Benchmark Metrics

Each run automatically computes and outputs:
1. **Replanning Latency ($ms$):** Execution time of candidate scoring and path update cycle.
2. **Path Smoothness ($0 - 100\%$):** Evaluated from the integral of vehicle jerk: $Jerk = \frac{d(a)}{dt}$.
3. **Scenario Completion Rate (%):** Proportion of designated road corridor safely traversed.
4. **Collision Count:** Number of safety envelope penetrations (target: **0**).
5. **Minimum TTC ($s$):** Lowest observed Time-to-Collision across dynamic obstacle tracks.
6. **Safety Score ($0 - 100$):** Weighted safety metric incorporating clearance, smoothness, and completion.
