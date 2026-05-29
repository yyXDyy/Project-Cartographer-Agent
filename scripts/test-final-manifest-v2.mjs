import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/final-manifest-v2-metrics-allowed");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir, "--print-metrics"], { cwd: root, stdio: "inherit" });

const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, rendered);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const manifest = readJson(path.join(baseRunDir, "project-cartographer-final-answer-manifest.json"));
const validationSummary = readJson(path.join(baseRunDir, "project-cartographer-validation-summary.json"));
for (const claimId of ["validation_summary", "quality_metrics_summary"]) {
  assert(manifest.allowed_claims.some((claim) => claim.claim_id === claimId), `manifest missing ${claimId}`);
}
assert(validationSummary.metrics_source_ref === "completeness-gate-report.json#/metrics", "metrics source ref mismatch");
for (const metric of requiredMetrics()) {
  assert(rendered.includes(`${metric}=`) || rendered.includes(`metric_unavailable:${metric}`), `summary missing ${metric}`);
}
console.log("PASS final-manifest-v2 metrics-allowed");

runSummaryNegative("non-manifest-metric", "final_answer.metric_claim_not_allowed", (runDir) => {
  const manifestFile = path.join(runDir, "project-cartographer-final-answer-manifest.json");
  const manifestValue = readJson(manifestFile);
  manifestValue.allowed_claims = manifestValue.allowed_claims.filter((claim) => !["validation_summary", "quality_metrics_summary"].includes(claim.claim_id));
  writeJson(manifestFile, manifestValue);
});

runSummaryNegative("stdout-only-metrics", "final_answer.metric_claim_not_allowed", (runDir) => {
  fs.rmSync(path.join(runDir, "project-cartographer-validation-summary.json"), { force: true });
});

runSummaryNegative("forbidden-validation-overclaim", "final_answer.project_overclaim", (runDir) => {
  const summaryFile = path.join(runDir, "final-answer-summary.md");
  fs.writeFileSync(summaryFile, `quality passed\n${fs.readFileSync(summaryFile, "utf8")}`);
});

function runSummaryNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, path.join(runDir, "final-answer-summary.md")], expected);
  console.log(`PASS final-manifest-v2 ${name} negative`);
}

function cloneRun(name) {
  const runDir = path.join(root, "runs", `final-manifest-v2-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  return runDir;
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

function requiredMetrics() {
  return [
    "repository_index_coverage_rate",
    "unknown_region_rate",
    "module_map_coverage_rate",
    "entrypoint_detection_rate",
    "contract_source_detection_rate",
    "consumer_view_generation_rate",
    "consumer_view_ref_resolution_rate"
  ];
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
