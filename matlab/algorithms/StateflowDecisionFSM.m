%% STATEFLOW DECISION LOGIC FINITE STATE MACHINE
%% Stateflow Transition Logic for Unstructured Indian Road Driving

classdef StateflowDecisionFSM < handle
    properties
        currentState = 'Cruise';
        holdTimer = 0;
    end

    methods
        function obj = StateflowDecisionFSM()
            obj.currentState = 'Cruise';
            obj.holdTimer = 0;
        end

        function state = step(obj, ego, risks, scenarioId)
            % STEP Executes Stateflow transitions based on risk matrix,
            % clearance, and scenario context.

            minTTC = Inf;
            minDist = Inf;
            maxRiskLevel = 'SAFE';

            if ~isempty(risks)
                minTTC = min([risks.ttc]);
                minDist = min([risks.distance]);
                if any(strcmp({risks.riskLevel}, 'CRITICAL'))
                    maxRiskLevel = 'CRITICAL';
                elseif any(strcmp({risks.riskLevel}, 'WARNING'))
                    maxRiskLevel = 'WARNING';
                elseif any(strcmp({risks.riskLevel}, 'CAUTION'))
                    maxRiskLevel = 'CAUTION';
                end
            end

            % Stateflow Hierarchy & Guard Conditions
            switch obj.currentState
                case 'EmergencyBrake'
                    if strcmp(maxRiskLevel, 'SAFE') || (minDist > 5.0 && minTTC > 3.0)
                        obj.currentState = 'Stop';
                        obj.holdTimer = 0.5;
                    end

                case 'Stop'
                    if strcmp(maxRiskLevel, 'CRITICAL') || minDist < 2.5
                        obj.currentState = 'EmergencyBrake';
                    elseif obj.holdTimer > 0
                        obj.holdTimer = obj.holdTimer - 0.05;
                    elseif minDist > 6.0 && minTTC > 3.5
                        if strcmp(scenarioId, 'dense_market')
                            obj.currentState = 'Creep';
                        else
                            obj.currentState = 'Cruise';
                        end
                    end

                case 'Yield'
                    if strcmp(maxRiskLevel, 'CRITICAL') || minDist < 2.5
                        obj.currentState = 'EmergencyBrake';
                    elseif minDist < 4.0 || minTTC < 1.8
                        obj.currentState = 'Stop';
                        obj.holdTimer = 1.0;
                    elseif minTTC > 4.5 && minDist > 8.0
                        obj.currentState = 'Cruise';
                    end

                case 'Creep'
                    if strcmp(maxRiskLevel, 'CRITICAL') || minDist < 2.2
                        obj.currentState = 'EmergencyBrake';
                    elseif minDist < 3.5 || minTTC < 1.6
                        obj.currentState = 'Stop';
                        obj.holdTimer = 1.0;
                    elseif ~strcmp(scenarioId, 'dense_market') && minDist > 10.0
                        obj.currentState = 'Cruise';
                    end

                case 'Overtake'
                    if strcmp(maxRiskLevel, 'CRITICAL') || minDist < 2.5
                        obj.currentState = 'EmergencyBrake';
                    elseif minDist < 4.5 && minTTC < 2.0
                        obj.currentState = 'Yield';
                    elseif minDist > 12.0
                        obj.currentState = 'Cruise';
                    end

                case 'Cruise'
                    if strcmp(maxRiskLevel, 'CRITICAL') || minDist < 2.5
                        obj.currentState = 'EmergencyBrake';
                    elseif minDist < 5.0 || minTTC < 2.0
                        obj.currentState = 'Stop';
                        obj.holdTimer = 1.0;
                    elseif minTTC < 3.5 || strcmp(maxRiskLevel, 'WARNING')
                        obj.currentState = 'Yield';
                    elseif strcmp(scenarioId, 'dense_market')
                        obj.currentState = 'Creep';
                    elseif strcmp(scenarioId, 'highway_merging') && any(strcmp({risks.actorType}, 'truck')) && minDist < 15.0
                        obj.currentState = 'Overtake';
                    end
            end

            state = obj.currentState;
        end
    end
end
