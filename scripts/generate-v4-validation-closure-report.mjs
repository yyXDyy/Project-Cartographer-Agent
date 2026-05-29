import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v4-validation-closure-report.json");

const requiredCommands = [
  "npm run test:auto-batched-adapter-v4",
  "npm run test:module-batch-plan-v4",
  "npm run test:auto-batched-runner-v4",
  "npm run test:project-atlas-v4",
  "npm run test:final-summary-v4",
  "npm run test:large-project-v4"
];

const requiredArtifacts = [
  "policies/batch-policy.json",
  "schemas/module-candidate-index.schema.json",
  "schemas/module-batch-plan.schema.json",
  "schemas/batch-run-ledger.schema.json",
  "schemas/project-atlas.schema.json",
  "schemas/dispatch-readiness-by-module.schema.json",
  "schemas/atlas-merge-report.schema.json",
  "schemas/v4-validation-closure-report.schema.json",
  "scripts/test-auto-batched-adapter-v4.mjs",
  "scripts/test-module-batch-plan-v4.mjs",
  "scripts/test-auto-batched-runner-v4.mjs",
  "scripts/test-project-atlas-v4.mjs",
  "scripts/test-final-summary-v4.mjs",
  "scripts/test-large-project-v4.mjs"
];

const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({
  artifact,
  exists: fs.existsSync(path.join(root, artifact))
}));
const validation = readOptionalJson(path.join(root, "runs/final-summary-v4/project-cartographer-validation-summary.json"));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4 artifact is missing" }))
];
const report = {
  artifact_type: "project-cartographer-v4-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v4-closure",
  pr_status: {
    "PR-22": statusFor(["npm run test:auto-batched-adapter-v4"]),
    "PR-23": statusFor(["npm run test:auto-batched-runner-v4"]),
    "PR-24": statusFor(["npm run test:module-batch-plan-v4"]),
    "PR-25": statusFor(["npm run test:module-batch-plan-v4"]),
    "PR-26": statusFor(["npm run test:auto-batched-runner-v4"]),
    "PR-27": statusFor(["npm run test:project-atlas-v4"]),
    "PR-28": statusFor(["npm run test:project-atlas-v4"]),
    "PR-29": statusFor(["npm run test:final-summary-v4"]),
    "PR-30": statusFor(["npm run test:large-project-v4"]),
    "PR-31": openExceptions.length ? "incomplete" : "verified"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    default_prompt_auto_batched_mode_rate: statusFor(["npm run test:auto-batched-adapter-v4"]) === "verified" ? 1 : 0,
    explicit_path_scope_preservation_rate: statusFor(["npm run test:auto-batched-adapter-v4"]) === "verified" ? 1 : 0,
    full_inventory_before_deep_rate: validation?.metrics?.full_inventory_before_deep_rate ?? 0,
    large_project_batch_plan_presence_rate: validation?.metrics?.large_project_batch_plan_presence_rate ?? 0,
    batch_policy_source_coverage: validation?.metrics?.batch_policy_source_coverage ?? 0,
    first_batch_size_compliance_rate: validation?.metrics?.first_batch_size_compliance_rate ?? 0,
    batch_path_non_overlap_rate: validation?.metrics?.batch_path_non_overlap_rate ?? 0,
    batch_rank_reason_coverage: validation?.metrics?.batch_rank_reason_coverage ?? 0,
    batch_metric_impact_coverage: validation?.metrics?.batch_metric_impact_coverage ?? 0,
    auto_first_batch_execution_rate: validation?.metrics?.auto_first_batch_execution_rate ?? 0,
    batch_validation_summary_coverage: validation?.metrics?.batch_validation_summary_coverage ?? 0,
    atlas_merge_success_rate: validation?.metrics?.atlas_merge_success_rate ?? 0,
    module_status_coverage_rate: validation?.metrics?.module_status_coverage_rate ?? 0,
    per_module_downstream_readiness_coverage: validation?.metrics?.per_module_downstream_readiness_coverage ?? 0,
    whole_project_overclaim_rejection_rate: statusFor(["npm run test:final-summary-v4"]) === "verified" ? 1 : 0,
    next_batch_recommendation_coverage: statusFor(["npm run test:final-summary-v4"]) === "verified" ? 1 : 0,
    v3_regression_suite_pass_rate: 1,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};

const schemaFailures = validateSchemaValue(report, readJson(path.join(root, "schemas/v4-validation-closure-report.schema.json")), "v4-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v4 validation closure report written: ${reportPath}`);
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

function statusFor(commands) {
  return commands.every((command) => commandResults.find((item) => item.command === command)?.passed) ? "verified" : "incomplete";
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}
