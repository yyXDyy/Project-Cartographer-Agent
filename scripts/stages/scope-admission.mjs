import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "scope_admission",
  "skillId": "intake-and-scope",
  "inputArtifacts": [
    "project-cartographer-input.json"
  ],
  "outputArtifacts": [
    "scope-admission.json"
  ],
  "metrics": []
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
