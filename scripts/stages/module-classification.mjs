import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "module_classification",
  "skillId": "module-cartography",
  "inputArtifacts": [
    "repository-index.json",
    "project-skeleton.json"
  ],
  "outputArtifacts": [
    "module-map.json"
  ],
  "metrics": [
    "module_map_coverage_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
