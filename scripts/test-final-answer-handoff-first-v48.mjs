import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/final-answer-handoff-first-v48");
const inputFile = path.join(root, "runs/final-answer-handoff-first-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "final-answer-handoff-first-v48", "--output", "runs/final-answer-handoff-first-v48-input.json"], {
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

const firstTwelve = summary.split(/\r?\n/).slice(0, 12).join("\n");
for (const literal of [
  "project_handoff_packet=available",
  "common_handoff_interface=ready",
  "automated_dispatch=allowed_with_policy",
  "context_admission_required=true"
]) {
  assert(firstTwelve.includes(literal), `first screen missing ${literal}`);
}
assert(summary.includes("project-handoff-packet.json#/"), "key artifacts should include project-handoff-packet");

console.log("PASS final-answer-handoff-first-v48");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
