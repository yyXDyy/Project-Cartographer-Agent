import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/atlas-merge-continuity-v45");
const inputFile = path.join(root, "runs/atlas-merge-continuity-v45-input.json");
const batchInput = path.join(root, "runs/atlas-merge-continuity-v45-batch-002-input.json");
const batchRunDir = path.join(runDir, "batches/batch-002");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "atlas-merge-continuity-v45", "--output", "runs/atlas-merge-continuity-v45-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.batch_size = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const before = readJson(path.join(runDir, "project-atlas.json"));
execFileSync("node", ["scripts/create-input-from-atlas-next-batch.mjs", runDir, "--batch-id", "batch-002", "--output", batchInput], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/run-project-cartographer.mjs", batchInput, batchRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", batchRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/merge-project-atlas.mjs", runDir, batchRunDir, "--batch-id", "batch-002"], { cwd: root, stdio: "inherit" });

const after = readJson(path.join(runDir, "project-atlas.json"));
const merge = readJson(path.join(runDir, "atlas-merge-report.json"));
assert(merge.merge_status === "passed", "merge should pass");
assert(before.coverage_summary.total_module_count === after.coverage_summary.total_module_count, "root module count must be preserved");
assert(merge.continuity_checks.root_total_modules_preserved === true, "continuity check must record root preservation");
assert(after.coverage_summary.deep_ready_module_count >= before.coverage_summary.deep_ready_module_count, "deep ready count should not regress");

console.log("PASS atlas-merge-continuity-v45");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
