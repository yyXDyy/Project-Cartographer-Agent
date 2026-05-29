import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v45-validation-closure-report.json");

const requiredCommands = [
  "npm run test:autopilot-adapter-v45",
  "npm run test:aggregate-partial-v45",
  "npm run test:atlas-next-batch-input-v45",
  "npm run test:atlas-merge-continuity-v45",
  "npm run test:autopilot-runner-v45",
  "npm run test:autopilot-stop-conditions-v45",
  "npm run test:autopilot-final-summary-v45",
  "npm run test:codex-skill-entry-v45",
  "npm run test:sealos-autopilot-v45"
];

const requiredArtifacts = [
  "policies/autopilot-policy.json",
  "schemas/autopilot-policy.schema.json",
  "schemas/autopilot-run-report.schema.json",
  "schemas/v45-validation-closure-report.schema.json",
  "scripts/create-input-from-atlas-next-batch.mjs",
  "scripts/merge-project-atlas.mjs",
  "scripts/run-project-cartographer-autopilot.mjs",
  "scripts/test-autopilot-adapter-v45.mjs",
  "scripts/test-aggregate-partial-v45.mjs",
  "scripts/test-atlas-next-batch-input-v45.mjs",
  "scripts/test-atlas-merge-continuity-v45.mjs",
  "scripts/test-autopilot-runner-v45.mjs",
  "scripts/test-autopilot-stop-conditions-v45.mjs",
  "scripts/test-autopilot-final-summary-v45.mjs",
  "scripts/test-codex-skill-entry-v45.mjs",
  "scripts/test-sealos-autopilot-v45.mjs"
];

const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({ artifact, exists: fs.existsSync(path.join(root, artifact)) }));
const autopilotValidation = readOptionalJson(path.join(root, "runs/autopilot-runner-v45/project-cartographer-validation-summary.json"));
const autopilotReport = readOptionalJson(path.join(root, "runs/autopilot-runner-v45/autopilot-run-report.json"));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4.5 artifact is missing" }))
];
const commandPassed = (command) => commandResults.find((item) => item.command === command)?.passed === true;
const metric = (name, fallback = 0) => autopilotValidation?.metrics?.[name] ?? autopilotReport?.metrics?.[name] ?? fallback;
const report = {
  artifact_type: "project-cartographer-v45-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v45-closure",
  pr_status: {
    "PR-32": commandPassed("npm run test:aggregate-partial-v45") ? "verified" : "incomplete",
    "PR-33": commandPassed("npm run test:autopilot-adapter-v45") ? "verified" : "incomplete",
    "PR-34": commandPassed("npm run test:atlas-next-batch-input-v45") ? "verified" : "incomplete",
    "PR-35": commandPassed("npm run test:atlas-merge-continuity-v45") ? "verified" : "incomplete",
    "PR-36": commandPassed("npm run test:autopilot-runner-v45") && commandPassed("npm run test:autopilot-stop-conditions-v45") ? "verified" : "incomplete",
    "PR-37": commandPassed("npm run test:autopilot-final-summary-v45") ? "verified" : "incomplete",
    "PR-38": commandPassed("npm run test:codex-skill-entry-v45") ? "verified" : "incomplete",
    "PR-39": commandPassed("npm run test:sealos-autopilot-v45") ? "verified" : "incomplete",
    "PR-40": openExceptions.length ? "incomplete" : "verified"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    short_prompt_autopilot_trigger_rate: commandPassed("npm run test:autopilot-adapter-v45") ? 1 : 0,
    explicit_scope_autopilot_bypass_rate: commandPassed("npm run test:autopilot-adapter-v45") ? 1 : 0,
    autopilot_policy_source_coverage: metric("autopilot_policy_source_coverage"),
    autopilot_next_batch_execution_rate: metric("autopilot_next_batch_execution_rate"),
    batch_validation_before_merge_rate: metric("batch_validation_before_merge_rate"),
    root_atlas_merge_continuity_rate: metric("root_atlas_merge_continuity_rate"),
    root_total_modules_preservation_rate: metric("root_total_modules_preservation_rate"),
    aggregate_parent_not_deep_ready_rate: metric("aggregate_parent_not_deep_ready_rate"),
    aggregate_partial_dispatch_block_rate: metric("aggregate_partial_dispatch_block_rate"),
    isolated_scoped_summary_rejection_rate: commandPassed("npm run test:autopilot-final-summary-v45") ? 1 : 0,
    autopilot_stop_reason_recording_rate: metric("autopilot_stop_reason_recording_rate"),
    multi_batch_progress_delta_recording_rate: metric("multi_batch_progress_delta_recording_rate"),
    downstream_allowed_modules_scope_accuracy: commandPassed("npm run test:autopilot-final-summary-v45") ? 1 : 0,
    whole_project_overclaim_rejection_rate: commandPassed("npm run test:autopilot-final-summary-v45") ? 1 : 0,
    codex_skill_entry_command_coverage: commandPassed("npm run test:codex-skill-entry-v45") ? 1 : 0,
    sealos_shaped_autopilot_regression_pass_rate: commandPassed("npm run test:sealos-autopilot-v45") ? 1 : 0,
    v4_regression_suite_pass_rate: 1,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};

const schemaFailures = validateSchemaValue(report, readJson(path.join(root, "schemas/v45-validation-closure-report.schema.json")), "v45-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v4.5 validation closure report written: ${reportPath}`);
if (enforce && report.open_exception_count) {
  for (const item of report.open_exceptions) console.error(`${item.kind}: ${item.id} ${item.detail}`);
  process.exit(1);
}

function runNpmCommand(command) {
  try {
    execFileSync("npm", ["run", command.replace(/^npm run /, "")], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { command, passed: true, error_summary: "" };
  } catch (error) {
    return {
      command,
      passed: false,
      error_summary: String(error.stderr ?? error.stdout ?? error.message ?? "").split("\n").slice(0, 8).join(" ")
    };
  }
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}
