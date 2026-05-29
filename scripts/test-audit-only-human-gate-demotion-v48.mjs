import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/audit-only-human-gate-demotion-v48");
const inputFile = path.join(root, "runs/audit-only-human-gate-demotion-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "audit-only-human-gate-demotion-v48", "--output", "runs/audit-only-human-gate-demotion-v48-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
const gatePath = path.join(runDir, "completeness-gate-report.json");
const gate = readJson(gatePath);
gate.status = "incomplete_needs_scope_narrowing";
gate.blocking_gaps = [{
  gap_code: "entrypoint_map.coverage_low",
  metric: "entrypoint_detection_rate",
  actual: 0.7347,
  target: 0.8,
  affected_consumer_agents: ["code-surgeon", "integration-inspector", "customer-advocate"],
  blocking_gap_kind: "quality_metric"
}];
gate.allowed_consumer_agents = [];
gate.downstream_readiness_reasons = ["code-surgeon", "integration-inspector", "customer-advocate"].map((agent) => ({
  consumer_agent: agent,
  readiness: "blocked",
  reason_codes: ["entrypoint_map.coverage_low"],
  required_metrics: [{ metric: "entrypoint_detection_rate", actual: 0.7347, target: 0.8 }],
  artifact_refs: ["completeness-gate-report.json#/blocking_gaps"],
  next_action: "approve_with_scope_or_deep_index"
}));
writeJson(gatePath, gate);
execFileSync("node", ["scripts/refresh-final-answer-boundary.mjs", runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
assert(packet.policy_gate.level === "audit_only", "fixture should produce audit-only policy gate");
const summaryPath = path.join(runDir, "final-answer-summary.md");
const summary = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, summary);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });
const firstTwentyFour = summary.split(/\r?\n/).slice(0, 24).join("\n");
assert(!/## Human Gate Summary|### Why Stopped|停止在 Human Gate|需要批准后继续使用地图|must approve/i.test(firstTwentyFour), "audit-only gate should not dominate first screen");
assert(summary.includes("## Audit / Limits"), "audit limits section should be present");
assert(summary.includes("audit_only_human_gate_primary_blocking=false"), "audit-only demotion marker should be present");

console.log("PASS audit-only-human-gate-demotion-v48");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
