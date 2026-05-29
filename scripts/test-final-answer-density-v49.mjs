import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { artifactRefCount, assert, prepareV49Run, root } from "./v49-test-utils.mjs";

const { runDir, summaryPath, summary } = prepareV49Run("final-answer-density-v49");
const firstScreen = summary.split(/\r?\n/).slice(0, 18).join("\n");
assert(artifactRefCount(firstScreen) <= 4, "valid summary should keep first-screen artifact density <=4");
assert(summary.includes("## Full Artifact Index"), "full artifact index must be preserved");

const badSummaryPath = path.join(runDir, "bad-density-summary.md");
const badSummary = summary.replace(
  "## Compact Handoff Verdict\n",
  "## Compact Handoff Verdict\n- repository-index.json#/\n- module-map.json#/\n- project-atlas.json#/\n- entrypoint-map.json#/\n- contract-source-index.json#/\n"
);
fs.writeFileSync(badSummaryPath, badSummary);
let failed = false;
try {
  execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, badSummaryPath], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
} catch (error) {
  failed = /v49\.artifact_density_first_screen_count/.test(String(error.stderr ?? error.stdout ?? error.message));
}
assert(failed, "validator must reject dense first-screen artifact list");
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });

console.log("PASS final-answer-density-v49");
