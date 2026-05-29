import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/v48-final-answer-snapshot");
const inputFile = path.join(root, "runs/v48-final-answer-snapshot-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "v48-final-answer-snapshot", "--output", "runs/v48-final-answer-snapshot-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const summaryPath = path.join(runDir, "final-answer-summary.md");
const summary = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, summary);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });
for (const literal of [
  "## Common Handoff Verdict",
  "project_handoff_packet=available",
  "common_handoff_interface=ready",
  "automated_dispatch=allowed_with_policy",
  "## Key Handoff Artifacts",
  "## Ready For Agents",
  "context_admission_then_graybox_plan",
  "context_admission_then_whitebox_analysis"
]) {
  assert(summary.includes(literal), `snapshot missing ${literal}`);
}

console.log("PASS v48-final-answer-snapshot");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
