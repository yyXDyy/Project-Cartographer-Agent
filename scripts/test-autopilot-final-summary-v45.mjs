import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/autopilot-runner-v45");
const summaryPath = path.join(runDir, "final-answer-summary.md");

if (!fs.existsSync(summaryPath)) {
  execFileSync("npm", ["run", "test:autopilot-runner-v45"], { cwd: root, stdio: "inherit" });
}
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });
const summary = fs.readFileSync(summaryPath, "utf8");
const report = readJson(path.join(runDir, "autopilot-run-report.json"));
assert(summary.includes("## Autopilot Status"), "summary should include autopilot status");
assert(summary.includes(`autopilot_stop_reason=${report.stop_reason}`), "summary should include stop reason");
assert(summary.includes("## Aggregate-Partial Modules"), "summary should include aggregate partial section");

console.log("PASS autopilot-final-summary-v45");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
