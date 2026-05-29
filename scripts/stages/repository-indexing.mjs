import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "repository_indexing",
  "skillId": "repository-indexing",
  "inputArtifacts": [
    "project-cartographer-input.json"
  ],
  "outputArtifacts": [
    "repository-index.json"
  ],
  "metrics": [
    "repository_index_coverage_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
