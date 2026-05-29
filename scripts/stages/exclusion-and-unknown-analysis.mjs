import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "exclusion_and_unknown_analysis",
  "skillId": "repository-indexing",
  "inputArtifacts": [
    "repository-index.json"
  ],
  "outputArtifacts": [
    "unknown-region-report.json"
  ],
  "metrics": [
    "unknown_region_rate",
    "unknown_region_consumer_impact_coverage_rate",
    "high_impact_unknown_count"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
