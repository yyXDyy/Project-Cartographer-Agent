import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/autopilot-dispatch-gate-v46");
const summaryPath = path.join(runDir, "final-answer-summary.md");

if (!fs.existsSync(summaryPath)) {
  execFileSync("npm", ["run", "test:autopilot-dispatch-gate-v46"], { cwd: root, stdio: "inherit" });
}
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });
const summary = fs.readFileSync(summaryPath, "utf8");
const atlas = readJson(path.join(runDir, "project-atlas.json"));
const humanGate = readJson(path.join(runDir, "human-gate-work-order.project-cartographer.json"));

assert(summary.includes("map_continuation_gate=allowed"), "summary should show continuation gate");
assert(summary.includes("downstream_dispatch_gate=blocked"), "summary should show dispatch gate");
for (const scopePath of humanGate.recommended_scope_paths ?? []) assert(summary.includes(scopePath), `missing human gate scope ${scopePath}`);
for (const batch of atlas.next_batch_recommendations ?? []) {
  for (const scopePath of batch.paths ?? []) assert(summary.includes(scopePath), `missing atlas next batch path ${scopePath}`);
}
assert(summary.includes("atlas_next_batch="), "atlas next batch should be explicitly labeled");

console.log("PASS gate-summary-disambiguation-v46");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
