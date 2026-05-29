import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/autopilot-runner-v45");
const inputFile = path.join(root, "runs/autopilot-runner-v45-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "autopilot-runner-v45", "--output", "runs/autopilot-runner-v45-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.autopilot_policy.max_batches = 2;
input.autopilot_policy.batch_size = 1;
input.batch_policy.first_batch_size = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });

const report = readJson(path.join(runDir, "autopilot-run-report.json"));
const atlas = readJson(path.join(runDir, "project-atlas.json"));
assert(report.status === "completed", "autopilot should complete");
assert(report.batches.length >= 1, "autopilot should execute at least one batch");
assert(report.metrics.autopilot_stop_reason_recording_rate === 1, "stop reason metric should pass");
assert(report.progress.total_modules === atlas.coverage_summary.total_module_count, "report should use root atlas total");
assert(fs.existsSync(path.join(runDir, "final-answer-summary.md")), "final summary should be rendered");

console.log("PASS autopilot-runner-v45");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
