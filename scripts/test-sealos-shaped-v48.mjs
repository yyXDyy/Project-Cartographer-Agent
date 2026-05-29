import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/sealos-shaped-v48");
const inputFile = path.join(root, "runs/sealos-shaped-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "sealos-shaped-v48", "--output", "runs/sealos-shaped-v48-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.max_batches = 1;
input.autopilot_policy.batch_size = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
const atlas = readJson(path.join(runDir, "project-atlas.json"));
const summary = fs.readFileSync(path.join(runDir, "final-answer-summary.md"), "utf8");
assert(atlas.atlas_scope.whole_project_inventory === true, "whole project inventory should exist");
assert(atlas.atlas_scope.whole_project_deep_ready === false, "whole project should not be deep-ready");
assert(packet.common_handoff_interface.status === "ready", "common handoff should be ready");
assert(packet.dispatch_policy.automated_dispatch.status === "allowed_with_policy", "automated dispatch should be policy-allowed");
assert(packet.dispatch_policy.modes.global_full_depth_dispatch.status === "blocked", "global full dispatch should remain blocked");
assert(summary.includes("common_handoff_interface=ready"), "summary should show common handoff ready");
assert(summary.includes("automated_dispatch=allowed_with_policy"), "summary should show automated dispatch policy");

console.log("PASS sealos-shaped-v48");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
