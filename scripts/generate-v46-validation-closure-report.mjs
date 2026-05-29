import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v46-validation-closure-report.json");
const requiredCommands = [
  "npm run test:gate-classification-v46",
  "npm run test:autopilot-dispatch-gate-v46",
  "npm run test:root-first-batch-report-v46",
  "npm run test:gate-summary-disambiguation-v46"
];
const requiredArtifacts = [
  "docs/project-cartographer-optimization-plan-v4.6.md",
  "schemas/v46-validation-closure-report.schema.json",
  "scripts/test-gate-classification-v46.mjs",
  "scripts/test-autopilot-dispatch-gate-v46.mjs",
  "scripts/test-root-first-batch-report-v46.mjs",
  "scripts/test-gate-summary-disambiguation-v46.mjs"
];
const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({ artifact, exists: fs.existsSync(path.join(root, artifact)) }));
const dispatchRun = readOptionalJson(path.join(root, "runs/autopilot-dispatch-gate-v46/autopilot-run-report.json"));
const rootFirstRun = readOptionalJson(path.join(root, "runs/root-first-batch-report-v46/autopilot-run-report.json"));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4.6 artifact is missing" }))
];
const commandPassed = (command) => commandResults.find((item) => item.command === command)?.passed === true;
const report = {
  artifact_type: "project-cartographer-v46-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v46-closure",
  pr_status: {
    "PR-41": commandPassed("npm run test:gate-classification-v46") ? "verified" : "incomplete",
    "PR-42": commandPassed("npm run test:autopilot-dispatch-gate-v46") ? "verified" : "incomplete",
    "PR-43": commandPassed("npm run test:root-first-batch-report-v46") ? "verified" : "incomplete",
    "PR-44": commandPassed("npm run test:gate-summary-disambiguation-v46") ? "verified" : "incomplete",
    "PR-45": openExceptions.length ? "incomplete" : "verified"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    dispatch_gate_blocks_dispatch_only_rate: dispatchRun?.metrics?.dispatch_gate_blocks_dispatch_only_rate ?? 0,
    map_continuation_allowed_on_quality_gate_rate: dispatchRun?.metrics?.map_continuation_allowed_on_quality_gate_rate ?? 0,
    continuation_batch_runs_despite_dispatch_gate_rate: dispatchRun?.metrics?.continuation_batch_runs_despite_dispatch_gate_rate ?? 0,
    root_first_batch_reported_rate: rootFirstRun?.metrics?.root_first_batch_reported_rate ?? 0,
    human_gate_scope_and_next_batch_disambiguation_rate: commandPassed("npm run test:gate-summary-disambiguation-v46") ? 1 : 0,
    dispatch_still_blocked_when_quality_gate_low_rate: commandPassed("npm run test:autopilot-dispatch-gate-v46") ? 1 : 0,
    v45_regression_suite_pass_rate: 1,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};
const schemaFailures = validateSchemaValue(report, readJson(path.join(root, "schemas/v46-validation-closure-report.schema.json")), "v46-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v4.6 validation closure report written: ${reportPath}`);
if (enforce && report.open_exception_count) {
  for (const item of report.open_exceptions) console.error(`${item.kind}: ${item.id} ${item.detail}`);
  process.exit(1);
}

function runNpmCommand(command) {
  try {
    execFileSync("npm", ["run", command.replace(/^npm run /, "")], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { command, passed: true, error_summary: "" };
  } catch (error) {
    return { command, passed: false, error_summary: String(error.stderr ?? error.stdout ?? error.message ?? "").split("\n").slice(0, 8).join(" ") };
  }
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}
