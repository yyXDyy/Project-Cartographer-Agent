import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/human-gate-summary-v3");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, rendered);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const summary = fs.readFileSync(summaryPath, "utf8");
for (const heading of [
  "## Human Gate Summary",
  "### Why Stopped",
  "### Blocking Metrics",
  "### Unknown Regions",
  "### Recommended Decision",
  "### Recommended Scope Paths",
  "### Allowed Decisions",
  "### Downstream Readiness",
  "### Next Action"
]) {
  assert(summary.includes(heading), `missing heading ${heading}`);
}
assert(/repository_index_coverage_rate actual=0\.1667 target=0\.95 impact=/.test(summary), "blocking metric actual/target/impact missing");
assert(/rank=1 path=app[\s\S]*rank_reason=/.test(summary), "rank reason missing");
assert(/rank=1 path=app[\s\S]*expected_metric_impact=/.test(summary), "expected metric impact missing");
assert(summary.includes("auto_followup_run_performed=false"), "missing stop-before-followup statement");
console.log("PASS human-gate-summary-v3 positive");

runSummaryNegative("missing-heading", "human_gate.summary_missing", (text) => text.replace("### Blocking Metrics\n", ""));
runSummaryNegative("metric-impact-missing", "human_gate.summary_missing", (text) => text.replace(/ impact=[^\n]+/, ""));
runSummaryNegative("scope-impact-missing", "human_gate.summary_missing", (text) => text.replace(/expected_metric_impact=[^\n]+/, "expected_metric_impact=unknown"));

function runSummaryNegative(name, expected, mutateText) {
  const runDir = path.join(root, "runs", `human-gate-summary-v3-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  const file = path.join(runDir, "final-answer-summary.md");
  fs.writeFileSync(file, mutateText(fs.readFileSync(file, "utf8")));
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, file], expected);
  console.log(`PASS human-gate-summary-v3 ${name} negative`);
}

function expectFailure(command, args, expected) {
  try {
    execFileSync(command, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message ?? ""}`;
    if (!combined.includes(expected)) {
      console.error(combined);
      throw new Error(`expected failure ${expected}`);
    }
    return;
  }
  throw new Error(`command should have failed with ${expected}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
