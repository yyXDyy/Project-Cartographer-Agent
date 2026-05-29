import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/post-merge-manifest-refresh-v47");
const inputFile = path.join(root, "runs/post-merge-manifest-refresh-v47-input.json");
const target = path.join(root, "fixtures/generated-large-project");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "post-merge-manifest-refresh-v47", "--output", "runs/post-merge-manifest-refresh-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.batch_size = 1;
input.autopilot_policy.max_batches = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });

const atlas = readJson(path.join(runDir, "project-atlas.json"));
const manifest = readJson(path.join(runDir, "project-cartographer-final-answer-manifest.json"));
const claim = manifest.allowed_claims.find((item) => item.claim_id === "project_atlas_coverage");
const coverage = atlas.coverage_summary;
const expected = `total_modules=${coverage.total_module_count}, deep_ready=${coverage.deep_ready_module_count}, aggregate_partial=${coverage.aggregate_partial_module_count}, inventory_only=${coverage.inventory_only_module_count}, not_in_scope=${coverage.not_in_scope_module_count}`;
assert(claim.text.includes(expected), `stale project atlas coverage claim: ${claim.text}`);

console.log("PASS post-merge-manifest-refresh-v47");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
