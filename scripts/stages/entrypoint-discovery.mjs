import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "entrypoint_discovery",
  "skillId": "module-cartography",
  "inputArtifacts": [
    "module-map.json"
  ],
  "outputArtifacts": [
    "entrypoint-map.json"
  ],
  "metrics": [
    "entrypoint_detection_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
