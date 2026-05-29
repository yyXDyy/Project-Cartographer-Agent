import { createStageModule } from "./stage-contract.mjs";

const stage = createStageModule({
  "stageId": "task_intake",
  "skillId": "intake-and-scope",
  "inputArtifacts": [],
  "outputArtifacts": [
    "project-cartographer-input.json"
  ],
  "metrics": []
});

export const stageId = stage.stageId;
export const skillId = stage.skillId;
export const inputArtifacts = stage.inputArtifacts;
export const outputArtifacts = stage.outputArtifacts;
export const metrics = stage.metrics;
export const runStage = stage.runStage;
