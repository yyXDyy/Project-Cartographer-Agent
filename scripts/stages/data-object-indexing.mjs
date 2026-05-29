import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "data_object_indexing",
  "skillId": "semantic-indexing",
  "inputArtifacts": [
    "module-map.json"
  ],
  "outputArtifacts": [
    "data-object-index.json"
  ],
  "metrics": [
    "data_object_detection_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
