import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "completeness_gate",
  "skillId": "governance",
  "inputArtifacts": [
    "repository-index.json",
    "module-map.json",
    "entrypoint-map.json",
    "contract-source-index.json",
    "unknown-region-report.json"
  ],
  "outputArtifacts": [
    "completeness-gate-report.json"
  ],
  "metrics": [
    "repository_index_coverage_rate",
    "unknown_region_rate",
    "module_map_coverage_rate",
    "entrypoint_detection_rate",
    "contract_source_detection_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
