import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/llm-synthesis-boundary";
const missingSourceDir = "runs/llm-synthesis-missing-source";
const missingArtifactDir = "runs/llm-synthesis-missing-artifact";
const missingConfidenceDir = "runs/llm-synthesis-missing-confidence";

for (const dir of [runDir, missingSourceDir, missingArtifactDir, missingConfidenceDir]) {
  fs.rmSync(path.join(root, dir), { recursive: true, force: true });
}

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", runDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", runDir], {
  cwd: root,
  stdio: "inherit"
});

const boundaryPath = path.join(root, runDir, "llm-synthesis-boundary.json");
const boundary = JSON.parse(fs.readFileSync(boundaryPath, "utf8"));
if (!boundary.synthesized_items.length) throw new Error("llm synthesis boundary should record synthesized items for local project");
if (!boundary.synthesized_items.some((item) => item.synthesis_kind === "module_naming")) throw new Error("missing module_naming synthesized item");
if (!boundary.synthesized_items.some((item) => item.synthesis_kind === "responsibility_candidate")) throw new Error("missing responsibility_candidate synthesized item");
if (!boundary.synthesized_items.some((item) => item.synthesis_kind === "final_answer_summary" && item.allowed_final_answer_claim)) throw new Error("missing allowed final answer synthesized item");
for (const metric of [
  "synthesized_item_source_ref_coverage",
  "synthesized_item_artifact_ref_coverage",
  "synthesized_item_confidence_coverage"
]) {
  if (boundary.metrics[metric] !== 1) throw new Error(`${metric} must equal 1`);
}

makeNegative(missingSourceDir, (badBoundary) => {
  badBoundary.synthesized_items[0].source_refs = [];
  badBoundary.metrics.synthesized_item_source_ref_coverage = 0;
}, "llm_synthesis.source_ref_missing");

makeNegative(missingArtifactDir, (badBoundary) => {
  badBoundary.synthesized_items[0].input_artifact_refs = [];
  badBoundary.metrics.synthesized_item_artifact_ref_coverage = 0;
}, "llm_synthesis.artifact_ref_missing");

makeNegative(missingConfidenceDir, (badBoundary) => {
  delete badBoundary.synthesized_items[0].confidence;
  badBoundary.metrics.synthesized_item_confidence_coverage = 0;
}, "llm_synthesis.confidence_missing");

console.log("LLM synthesis boundary tests passed");

function makeNegative(targetDir, mutate, expectedFailure) {
  fs.cpSync(path.join(root, runDir), path.join(root, targetDir), { recursive: true });
  const badPath = path.join(root, targetDir, "llm-synthesis-boundary.json");
  const badBoundary = JSON.parse(fs.readFileSync(badPath, "utf8"));
  mutate(badBoundary);
  fs.writeFileSync(badPath, `${JSON.stringify(badBoundary, null, 2)}\n`);
  const result = spawnSync("node", ["scripts/validate-run.mjs", targetDir], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status === 0) throw new Error(`${targetDir} unexpectedly passed`);
  const combined = `${result.stdout}\n${result.stderr}`;
  if (!combined.includes(expectedFailure)) {
    throw new Error(`${targetDir} did not fail with ${expectedFailure}:\n${combined}`);
  }
}
