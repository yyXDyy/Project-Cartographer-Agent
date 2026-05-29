import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/handoff-packet-v47");
const inputFile = path.join(root, "runs/handoff-packet-v47-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "handoff-packet-v47", "--output", "runs/handoff-packet-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
const atlas = readJson(path.join(runDir, "project-atlas.json"));
assert(packet.whole_project_handoff_reference.status === "available", "whole project handoff reference should be available");
assert(packet.context_admission.required === true, "context admission should be required");
assert(packet.module_state_summary.total_modules === atlas.coverage_summary.total_module_count, "module total mismatch");
assert(packet.module_state_summary.deep_ready === atlas.coverage_summary.deep_ready_module_count, "deep ready mismatch");
assert(packet.metrics.handoff_packet_schema_valid_rate === 1, "handoff packet metric missing");

console.log("PASS handoff-packet-v47");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
