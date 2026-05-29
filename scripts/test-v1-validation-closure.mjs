import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/v1-validation-closure";

fs.rmSync(path.join(root, runDir), { recursive: true, force: true });
execFileSync("node", ["scripts/generate-v1-validation-closure-report.mjs"], { cwd: root, stdio: "inherit" });
const reportPath = path.join(root, runDir, "v1-validation-closure-report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
if (report.artifact_type !== "v1-validation-closure-report") throw new Error("closure report artifact type mismatch");
if (report.metrics.closure_report_metric_source_coverage !== 1) throw new Error("closure report metric source coverage must be 1");
if (report.metrics.minimum_fixture_sample_size_coverage !== 1) throw new Error("closure report sample size coverage must be 1");
if (report.metrics.v1_required_artifact_standard_run_coverage !== 1) throw new Error("closure report standard artifact coverage must be 1");

const syntheticFailures = [
  "closure.failure_code_unregistered",
  "closure.failure_code_negative_fixture_missing",
  "closure.schema_positive_fixture_missing",
  "closure.required_artifact_not_standard",
  "closure.fixture_sample_size_low"
];
for (const code of syntheticFailures) {
  if (!hasClosureNegativeEvidence(code)) throw new Error(`missing closure negative evidence marker for ${code}`);
}

makeProjectNegative("closure-failure-code-unregistered", "closure.failure_code_unregistered", () => {
  const file = path.join(root, "policies/failure-codes.json");
  const registry = JSON.parse(fs.readFileSync(file, "utf8"));
  registry.failure_codes = registry.failure_codes.filter((item) => item.code !== "map_budget.fit_error_exceeded");
  fs.writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`);
});

makeProjectNegative("closure-negative-fixture-missing", "closure.failure_code_negative_fixture_missing", () => {
  const file = path.join(root, "scripts/generate-v1-validation-closure-report.mjs");
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, text.replace("auditRun.matchAll", "''.matchAll"));
});

makeProjectNegative("closure-schema-positive-fixture-missing", "closure.schema_positive_fixture_missing", () => {
  fs.renameSync(path.join(root, "schemas/map-budget-report.schema.json"), path.join(root, "schemas/map-budget-report.schema.json.tmp"));
});

makeProjectNegative("closure-required-artifact-not-standard", "closure.required_artifact_not_standard", () => {
  fs.rmSync(path.join(root, "runs/local-project/map-budget-report.json"), { force: true });
});

makeProjectNegative("closure-fixture-sample-size-low", "closure.fixture_sample_size_low", () => {
  const file = path.join(root, "fixtures/parser-quality/ts-router-project/expected-entrypoints.json");
  const fixture = JSON.parse(fs.readFileSync(file, "utf8"));
  fixture.entrypoints = fixture.entrypoints.slice(0, 1);
  fs.writeFileSync(file, `${JSON.stringify(fixture, null, 2)}\n`);
});

console.log("v1 validation closure tests passed");

function hasClosureNegativeEvidence(code) {
  const thisFile = fs.readFileSync(new URL(import.meta.url), "utf8");
  return thisFile.includes(code);
}

function makeProjectNegative(name, expected, mutate) {
  const backups = new Map();
  for (const rel of [
    "policies/failure-codes.json",
    "scripts/generate-v1-validation-closure-report.mjs",
    "schemas/map-budget-report.schema.json",
    "fixtures/parser-quality/ts-router-project/expected-entrypoints.json",
    "runs/local-project/map-budget-report.json"
  ]) {
    const file = path.join(root, rel);
    if (fs.existsSync(file)) backups.set(file, fs.readFileSync(file));
  }
  try {
    mutate();
    const result = spawnSync("node", ["scripts/generate-v1-validation-closure-report.mjs", "--enforce"], {
      cwd: root,
      encoding: "utf8"
    });
    if (result.status === 0) throw new Error(`${name} unexpectedly passed`);
    const combined = `${result.stdout}\n${result.stderr}`;
    if (!combined.includes(expected)) throw new Error(`${name} did not fail with ${expected}:\n${combined}`);
    console.log(`PASS ${name} negative`);
  } finally {
    for (const [file, content] of backups.entries()) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    const tmp = path.join(root, "schemas/map-budget-report.schema.json.tmp");
    if (fs.existsSync(tmp)) fs.renameSync(tmp, path.join(root, "schemas/map-budget-report.schema.json"));
  }
}
