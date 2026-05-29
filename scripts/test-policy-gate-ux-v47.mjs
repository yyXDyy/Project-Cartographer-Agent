import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/policy-gate-ux-v47");
const inputFile = path.join(root, "runs/policy-gate-ux-v47-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "policy-gate-ux-v47", "--output", "runs/policy-gate-ux-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.index.max_candidate_source_files = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
assert(packet.policy_gate.write_or_fault_injection === "blocked", "write/fault injection should be blocked");
assert(["audit_only", "hard_stop"].includes(packet.policy_gate.level), "policy gate level should be explicit");
if (packet.policy_gate.level !== "hard_stop") {
  assert(packet.policy_gate.scoped_readonly_dispatch === "allowed", "non-hard gate should allow scoped readonly dispatch");
}
assert(packet.metrics.audit_trace_generated_rate === 1, "audit trace metric should pass");

console.log("PASS policy-gate-ux-v47");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
