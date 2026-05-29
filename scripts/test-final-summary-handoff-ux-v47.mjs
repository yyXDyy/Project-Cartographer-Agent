import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/final-summary-handoff-ux-v47");
const inputFile = path.join(root, "runs/final-summary-handoff-ux-v47-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "final-summary-handoff-ux-v47", "--output", "runs/final-summary-handoff-ux-v47-input.json"], {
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
  "## Handoff Verdict",
  "whole_project_handoff_reference=available",
  "automated_dispatch=allowed_with_policy",
  "context_admission_required=true",
  "next_agent_action=context_admission_then_scoped_analysis_or_scoped_deepening_request",
  "## Policy Gate",
  "policy_gate.write_or_fault_injection=blocked"
]) {
  assert(summary.includes(literal), `summary missing ${literal}`);
}

const skill = fs.readFileSync(path.join(root, "skills/orchestrator/SKILL.md"), "utf8");
for (const literal of [
  "project-handoff-packet.json",
  "quality-metric Human Gate is a policy/audit trace",
  "context-admission dispatch",
  "global_full_depth_dispatch",
  "Do not tell the user that quality-metric Human Gate means all progress must stop"
]) {
  assert(skill.includes(literal), `orchestrator skill missing ${literal}`);
}

console.log("PASS final-summary-handoff-ux-v47");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
