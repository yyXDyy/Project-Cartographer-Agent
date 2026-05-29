import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/map-build-status-v48");
const inputFile = path.join(root, "runs/map-build-status-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "map-build-status-v48", "--output", "runs/map-build-status-v48-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
const gatePath = path.join(runDir, "completeness-gate-report.json");
const gate = readJson(gatePath);
gate.status = "incomplete_needs_scope_narrowing";
gate.blocking_gaps = [
  {
    gap_code: "entrypoint_map.coverage_low",
    metric: "entrypoint_detection_rate",
    actual: 0.7347,
    target: 0.8,
    affected_consumer_agents: ["code-surgeon", "integration-inspector", "customer-advocate"],
    blocking_gap_kind: "quality_metric"
  }
];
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
for (const name of ["whitebox-context-admission.json", "graybox-context-admission.json", "blackbox-context-admission.json"]) {
  const file = path.join(runDir, name);
  const admission = readJson(file);
  admission.decision = "blocked";
  admission.reason_codes = ["entrypoint_map.coverage_low"];
  writeJson(file, admission);
}
execFileSync("node", ["scripts/refresh-final-answer-boundary.mjs", runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
assert(packet.map_build_status === "common_handoff_interface_ready", "quality gap should not block common interface ready");
assert(packet.common_handoff_interface.status === "ready", "common handoff should remain ready under quality gap");
assert(packet.dispatch_policy.modes.global_full_depth_dispatch.status === "blocked", "global full dispatch should be blocked when not whole-project deep-ready");
assert(packet.dispatch_policy.modes.context_admission_only.status === "allowed", "context admission should remain allowed");
assert(packet.metrics.quality_metric_gap_does_not_block_common_interface_rate === 1, "quality gap metric should pass");

console.log("PASS map-build-status-v48");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
