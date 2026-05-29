import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/dispatch-policy-v47");
const inputFile = path.join(root, "runs/dispatch-policy-v47-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "dispatch-policy-v47", "--output", "runs/dispatch-policy-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.enabled = false;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
const modes = packet.dispatch_policy.modes;
assert(modes.scoped_deep_ready_readonly_analysis.status === "allowed", "scoped readonly dispatch should be allowed when deep-ready exists");
assert(modes.context_admission_only.status === "allowed", "context admission dispatch should be allowed");
assert(modes.global_full_depth_dispatch.status === "blocked", "global full dispatch should be blocked when whole project is not deep-ready");
assert(modes.write_runner_dispatch.status === "blocked", "write runner dispatch should be blocked");
assert(modes.fault_injection_dispatch.status === "blocked", "fault injection dispatch should be blocked");

console.log("PASS dispatch-policy-v47");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
