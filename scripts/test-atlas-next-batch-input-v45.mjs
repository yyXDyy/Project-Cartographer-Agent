import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/atlas-next-batch-input-v45");
const inputFile = path.join(root, "runs/atlas-next-batch-input-v45-input.json");
const batchInput = path.join(root, "runs/atlas-next-batch-input-v45-batch-002-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "atlas-next-batch-input-v45", "--output", "runs/atlas-next-batch-input-v45-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.batch_size = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/create-input-from-atlas-next-batch.mjs", runDir, "--batch-id", "batch-002", "--output", batchInput], { cwd: root, stdio: "inherit" });
const generated = readJson(batchInput);
const atlas = readJson(path.join(runDir, "project-atlas.json"));
const next = atlas.next_batch_recommendations[0];

assert(generated.scope.scope_mode === "explicit_path_scope", "batch input should use explicit_path_scope");
assert(JSON.stringify(generated.scope.scope_paths) === JSON.stringify(next.paths), "batch input paths must match next batch");
assert(generated.continuation.root_run_dir === runDir, "continuation root run dir mismatch");
assert(generated.continuation.merge_back_to_root_atlas === true, "batch input should merge back to root atlas");

console.log("PASS atlas-next-batch-input-v45");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
