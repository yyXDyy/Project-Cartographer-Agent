import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { readStageRegistry, stageRegistryFailures } from "./stage-registry-lib.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/stage-registry-v3-base");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const registry = readStageRegistry();
const positiveFailures = stageRegistryFailures(registry, { root });
if (positiveFailures.length) throw new Error(`positive registry failed: ${positiveFailures.join(", ")}`);

expectRegistryFailure("duplicate-stage-id", "stage_registry.duplicate_stage_id", (value) => {
  value.required_stages.push({ ...value.required_stages[0] });
});

expectRegistryFailure("invalid-mode", "stage_registry.invalid_mode", (value) => {
  value.required_stages[0].required_in_modes = ["bad_mode"];
});

expectRegistryFailure("invalid-required-artifact-shape", "stage_registry.invalid_required_artifact_shape", (value) => {
  value.required_artifacts = [{ mode: "project_bootstrap", artifacts: [{ artifact: "x.json" }] }];
});

expectRegistryFailure("invalid-required-metric-shape", "stage_registry.invalid_required_metric_shape", (value) => {
  value.required_metrics = [{ mode: "project_bootstrap", metrics: [{ metric: "x" }] }];
});

expectSkillDocFailure("skill-doc-drift", "stage_registry.skill_doc_drift", () => {
  const file = path.join(root, "skills/repository-indexing/SKILL.md");
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, text.replace("  - skeleton_build\n", "  - skeleton_build\n  - not_in_registry\n"));
  return () => fs.writeFileSync(file, text);
});

console.log("PASS stage-registry-v3");

function expectRegistryFailure(name, expected, mutate) {
  const value = JSON.parse(JSON.stringify(registry));
  mutate(value);
  const failures = stageRegistryFailures(value, { root });
  if (!failures.some((failure) => failure.includes(expected))) {
    throw new Error(`${name} expected ${expected}, got ${failures.join(", ")}`);
  }
  console.log(`PASS stage-registry-v3 ${name} negative`);
}

function expectSkillDocFailure(name, expected, mutate) {
  const restore = mutate();
  try {
    const failures = stageRegistryFailures(registry, { root });
    if (!failures.some((failure) => failure.includes(expected))) {
      throw new Error(`${name} expected ${expected}, got ${failures.join(", ")}`);
    }
    console.log(`PASS stage-registry-v3 ${name} negative`);
  } finally {
    restore();
  }
}
