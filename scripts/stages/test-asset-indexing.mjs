import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "test_asset_indexing",
  "skillId": "semantic-indexing",
  "inputArtifacts": [
    "module-map.json"
  ],
  "outputArtifacts": [
    "test-asset-index.json"
  ],
  "metrics": [
    "test_asset_index_present"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
