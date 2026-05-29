import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v3-validation-closure-report.json");

const requiredCommands = [
  "npm run validate",
  "npm run verify:cartographer:v2",
  "npm run test:stage-registry-v3",
  "npm run test:stage-ownership-v3",
  "npm run test:human-gate-summary-v3",
  "npm run test:scope-recommendation-v3",
  "npm run test:downstream-readiness-summary-v3",
  "npm run test:execution-summary-v3",
  "npm run test:gate-resume-ux-v3"
];

const requiredArtifacts = [
  "policies/stage-registry.json",
  "schemas/stage-registry.schema.json",
  "schemas/stage-ownership-manifest.schema.json",
  "schemas/v3-validation-closure-report.schema.json",
  "scripts/stage-registry-lib.mjs",
  "scripts/test-stage-registry-v3.mjs",
  "scripts/test-stage-ownership-v3.mjs",
  "scripts/test-human-gate-summary-v3.mjs",
  "scripts/test-scope-recommendation-v3.mjs",
  "scripts/test-downstream-readiness-summary-v3.mjs",
  "scripts/test-execution-summary-v3.mjs",
  "scripts/test-gate-resume-ux-v3.mjs",
  "docs/project-cartographer-v3-execution-ledger.md"
];

const failureCodes = [
  "stage_registry.skill_doc_drift",
  "stage_registry.duplicate_stage_id",
  "stage_registry.invalid_mode",
  "stage_registry.invalid_required_artifact_shape",
  "stage_registry.invalid_required_metric_shape",
  "stage_ownership.required_stage_missing",
  "stage_ownership.artifact_owner_missing",
  "stage_ownership.metric_owner_missing",
  "stage_ownership.centralized_stage_remaining",
  "stage_ownership.invalid_migration_status",
  "command_ref.unresolved",
  "execution_summary.truth_source_missing",
  "execution_summary.field_false_negative",
  "execution_summary.field_false_positive",
  "human_gate.summary_missing",
  "scope_recommendation.unjustified_overlap",
  "scope_recommendation.metric_impact_missing",
  "scope_recommendation.metric_impact_basis_invalid",
  "downstream_readiness.summary_missing_agent",
  "final_answer.execution_claim_not_allowed",
  "gate_resume.resume_template_missing",
  "gate_resume.resume_template_unsafe",
  "gate_resume.resume_template_not_copy_safe",
  "gate_resume.auto_followup_overclaim"
];

const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({
  artifact,
  exists: fs.existsSync(path.join(root, artifact))
}));
const registry = readJson(path.join(root, "policies/failure-codes.json"));
const registryCodes = new Set((registry.failure_codes ?? []).map((item) => item.code));
const failureCodeCoverage = failureCodes.map((code) => ({
  code,
  registered: registryCodes.has(code),
  negative_fixture_covered: negativeFixtureCovered(code)
}));

const stageManifest = readOptionalJson(path.join(root, "runs/stage-ownership-v3-base/stage-ownership-manifest.json"));
const v2Closure = readOptionalJson(path.join(root, "runs/v2-validation-closure-report.json"));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v3 artifact is missing" })),
  ...failureCodeCoverage.filter((item) => !item.registered || !item.negative_fixture_covered).map((item) => ({ kind: "failure_code_coverage_missing", id: item.code, detail: JSON.stringify(item) }))
];
const commandPassRate = ratio(commandResults.filter((item) => item.passed).length, commandResults.length);
const report = {
  artifact_type: "project-cartographer-v3-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v3-closure",
  pr_status: {
    "PR-15a": statusFor(["npm run test:stage-registry-v3", "npm run test:stage-ownership-v3"]),
    "PR-15b": stageManifest?.metrics?.centralized_required_stage_count === 0 ? "verified" : "incomplete",
    "PR-16": statusFor(["npm run test:human-gate-summary-v3"]),
    "PR-17": statusFor(["npm run test:scope-recommendation-v3"]),
    "PR-18": statusFor(["npm run test:downstream-readiness-summary-v3"]),
    "PR-19": statusFor(["npm run test:execution-summary-v3"]),
    "PR-20": statusFor(["npm run test:gate-resume-ux-v3"]),
    "PR-21": openExceptions.length ? "incomplete" : "verified"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  failure_code_coverage: failureCodeCoverage,
  metric_results: {
    stage_skill_mapping_coverage: stageManifest?.metrics?.stage_skill_mapping_coverage ?? 0,
    stage_artifact_owner_coverage: stageManifest?.metrics?.stage_artifact_owner_coverage ?? 0,
    stage_metric_owner_coverage: stageManifest?.metrics?.stage_metric_owner_coverage ?? 0,
    stage_module_contract_coverage: stageManifest?.metrics?.stage_module_contract_coverage ?? 0,
    centralized_required_stage_count: stageManifest?.metrics?.centralized_required_stage_count ?? -1,
    human_gate_readable_summary_coverage: statusFor(["npm run test:human-gate-summary-v3"]) === "verified" ? 1 : 0,
    scope_rank_reason_display_rate: statusFor(["npm run test:scope-recommendation-v3"]) === "verified" ? 1 : 0,
    downstream_readiness_display_coverage: statusFor(["npm run test:downstream-readiness-summary-v3"]) === "verified" ? 1 : 0,
    execution_summary_manifest_coverage: statusFor(["npm run test:execution-summary-v3"]) === "verified" ? 1 : 0,
    gate_stop_before_followup_rate: statusFor(["npm run test:gate-resume-ux-v3"]) === "verified" ? 1 : 0,
    v3_required_artifact_standard_run_coverage: ratio(artifactResults.filter((item) => item.exists).length, artifactResults.length),
    v3_negative_fixture_coverage: ratio(failureCodeCoverage.filter((item) => item.negative_fixture_covered).length, failureCodeCoverage.length),
    v3_regression_suite_pass_rate: commandPassRate,
    v2_regression_suite_pass_rate: v2Closure?.metric_results?.v2_regression_suite_pass_rate ?? (statusFor(["npm run verify:cartographer:v2"]) === "verified" ? 1 : 0),
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};

if (report.pr_status["PR-15b"] !== "verified") {
  report.open_exceptions.push({ kind: "pr_incomplete", id: "PR-15b", detail: "required stages still centralized or stage module metrics missing" });
  report.open_exception_count = report.open_exceptions.length;
  report.metric_results.open_exception_count = report.open_exception_count;
}

const schemaFailures = validateSchemaValue(report, readJson(path.join(root, "schemas/v3-validation-closure-report.schema.json")), "v3-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v3 validation closure report written: ${reportPath}`);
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

function negativeFixtureCovered(code) {
  const haystack = [
    ...fs.readdirSync(path.join(root, "scripts")).filter((name) => name.startsWith("test-")).map((name) => fs.readFileSync(path.join(root, "scripts", name), "utf8")),
    fs.readFileSync(path.join(root, "docs/project-cartographer-optimization-plan-v3.md"), "utf8")
  ].join("\n");
  return haystack.includes(code);
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}

function ratio(numerator, denominator) {
  return denominator ? Math.round((numerator / denominator) * 10000) / 10000 : 1;
}
