import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "contract_source_indexing",
  "skillId": "semantic-indexing",
  "inputArtifacts": [
    "entrypoint-map.json",
    "module-map.json"
  ],
  "outputArtifacts": [
    "contract-source-index.json"
  ],
  "metrics": [
    "contract_source_detection_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
