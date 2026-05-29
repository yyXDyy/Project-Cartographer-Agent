import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/context-admission-contract-v47");
const inputFile = path.join(root, "runs/context-admission-contract-v47-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "context-admission-contract-v47", "--output", "runs/context-admission-contract-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const summary = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(path.join(runDir, "final-answer-summary.md"), summary);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, path.join(runDir, "final-answer-summary.md")], { cwd: root, stdio: "inherit" });

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
assert(packet.context_admission.required === true, "context admission should be required");
assert(packet.context_admission.can_request_scoped_deepening === true, "scoped deepening should be supported");
assert(packet.context_admission.must_verify_refs_before_claims === true, "refs must be verified before claims");
assert(summary.includes("context_admission_required=true"), "summary should disclose context admission");

console.log("PASS context-admission-contract-v47");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
