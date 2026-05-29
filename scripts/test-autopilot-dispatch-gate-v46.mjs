import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/autopilot-dispatch-gate-v46");
const inputFile = path.join(root, "runs/autopilot-dispatch-gate-v46-input.json");
const target = "/Users/yangxianghao/Desktop/work_space/sealos-works/sealos";

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "autopilot-dispatch-gate-v46", "--output", "runs/autopilot-dispatch-gate-v46-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.autopilot_policy.max_batches = 1;
input.autopilot_policy.batch_size = 3;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });

const report = readJson(path.join(runDir, "autopilot-run-report.json"));
const gate = readJson(path.join(runDir, "completeness-gate-report.json"));
assert(gate.allowed_consumer_agents.length === 0, "dispatch should stay blocked");
assert(report.batches.some((batch) => batch.source === "autopilot_continuation"), "autopilot should run continuation batch despite dispatch gate");
assert(report.metrics.continuation_batch_runs_despite_dispatch_gate_rate === 1, "continuation metric should pass");

console.log("PASS autopilot-dispatch-gate-v46");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
