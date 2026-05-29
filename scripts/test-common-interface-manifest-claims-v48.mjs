import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/common-interface-manifest-claims-v48");
const inputFile = path.join(root, "runs/common-interface-manifest-claims-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "common-interface-manifest-claims-v48", "--output", "runs/common-interface-manifest-claims-v48-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const manifest = readJson(path.join(runDir, "project-cartographer-final-answer-manifest.json"));
const claimIds = new Set(manifest.allowed_claims.map((claim) => claim.claim_id));
for (const claimId of [
  "project_handoff_packet",
  "common_handoff_interface",
  "map_build_status",
  "automated_dispatch_policy",
  "context_admission_required",
  "next_agent_actions"
]) {
  assert(claimIds.has(claimId), `manifest missing ${claimId}`);
}
const summaryPath = path.join(runDir, "final-answer-summary.md");
fs.writeFileSync(summaryPath, execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" }));
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });

console.log("PASS common-interface-manifest-claims-v48");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
