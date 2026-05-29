import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/root-first-batch-report-v46");
const inputFile = path.join(root, "runs/root-first-batch-report-v46-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "root-first-batch-report-v46", "--output", "runs/root-first-batch-report-v46-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.autopilot_policy.max_batches = 1;
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.batch_size = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });

const report = readJson(path.join(runDir, "autopilot-run-report.json"));
const first = report.batches[0];
assert(first?.batch_id === "batch-001", "first reported batch should be batch-001");
assert(first?.source === "root_run_first_batch", "root first batch source should be recorded");
assert(report.metrics.root_first_batch_reported_rate === 1, "root first batch metric should pass");

console.log("PASS root-first-batch-report-v46");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
