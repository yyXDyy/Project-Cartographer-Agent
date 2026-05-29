import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "consumer_view_generation",
  "skillId": "view-generation",
  "inputArtifacts": [
    "module-map.json",
    "entrypoint-map.json",
    "contract-source-index.json",
    "data-object-index.json",
    "external-dependency-index.json",
    "unknown-region-report.json"
  ],
  "outputArtifacts": [
    "whitebox-context-view.json",
    "graybox-context-view.json",
    "blackbox-context-view.json",
    "whitebox-context-admission.template.json",
    "graybox-context-admission.template.json",
    "blackbox-context-admission.template.json",
    "whitebox-context-admission.json",
    "graybox-context-admission.json",
    "blackbox-context-admission.json"
  ],
  "metrics": [
    "consumer_view_generation_rate",
    "consumer_view_ref_resolution_rate"
  ]
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
