import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/gate-classification-v46");
const inputFile = path.join(root, "runs/gate-classification-v46-input.json");
const target = "/Users/yangxianghao/Desktop/work_space/sealos-works/sealos";

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "gate-classification-v46", "--output", "runs/gate-classification-v46-input.json"], {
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
const classification = report.gate_classification;
assert(classification.downstream_dispatch_gate.status === "blocked", "dispatch gate should remain blocked");
assert(classification.map_continuation_gate.status === "allowed", "map continuation should be allowed for quality-only gate");
assert((classification.map_continuation_gate.non_blocking_gap_kinds ?? []).includes("quality_metric"), "quality metric should be non-blocking for continuation");

console.log("PASS gate-classification-v46");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
