import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "project_handoff_packet",
  "skillId": "governance",
  "inputArtifacts": [
    "project-cartographer-run.json",
    "project-atlas.json",
    "dispatch-readiness-by-module.json",
    "completeness-gate-report.json"
  ],
  "outputArtifacts": [
    "project-handoff-packet.json"
  ],
  "metrics": [
    "handoff_packet_schema_valid_rate",
    "whole_project_handoff_reference_available_rate",
    "downstream_context_admission_required_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
