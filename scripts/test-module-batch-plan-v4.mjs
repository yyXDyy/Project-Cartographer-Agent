import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/module-batch-plan-v4");
const inputFile = path.join(root, "runs/module-batch-plan-v4-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "module-batch-plan-v4", "--output", "runs/module-batch-plan-v4-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const plan = readJson(path.join(runDir, "module-batch-plan.json"));
const first = plan.selected_batches[0];
assert(plan.metrics.batch_policy_source_coverage === 1, "batch policy source coverage should be 1");
assert(first.paths.length >= plan.batch_policy.min_batch_size, "first batch below min size");
assert(first.paths.length <= plan.batch_policy.max_batch_size, "first batch above max size");
assert(plan.metrics.first_batch_size_compliance_rate === 1, "first batch size compliance should be 1");
assert(plan.metrics.batch_rank_reason_coverage === 1, "rank reason coverage should be 1");
assert(plan.metrics.batch_metric_impact_coverage === 1, "metric impact coverage should be 1");
assert(first.policy_refs.includes("policies/batch-policy.json#/"), "batch plan should cite batch policy");
assert(first.overlap_analysis.has_parent_child_overlap === false, "first batch should not overlap");

console.log("PASS module-batch-plan-v4");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
