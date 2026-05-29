import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "external_dependency_discovery",
  "skillId": "module-cartography",
  "inputArtifacts": [
    "module-map.json"
  ],
  "outputArtifacts": [
    "external-dependency-index.json"
  ],
  "metrics": [
    "external_dependency_detection_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
