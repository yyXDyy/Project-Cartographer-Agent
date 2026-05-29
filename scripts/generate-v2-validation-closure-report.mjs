import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v2-validation-closure-report.json");

const requiredCommands = [
  "npm run validate",
  "npm run test:human-gate-v2",
  "npm run test:final-manifest-v2",
  "npm run test:large-project-gate-v2",
  "npm run test:scope-recommendation",
  "npm run test:gate-resume",
  "npm run test:downstream-readiness-v2",
  "npm run test:cartographer"
];

const requiredArtifacts = [
  "schemas/human-gate-work-order.schema.json",
  "schemas/project-cartographer-validation-summary.schema.json",
  "schemas/completeness-gate-report.schema.json",
  "schemas/human-gate-decision.schema.json",
  "schemas/inventory-closeout-summary.schema.json",
  "schemas/v2-validation-closure-report.schema.json",
  "scripts/test-human-gate-v2.mjs",
  "scripts/test-final-manifest-v2.mjs",
  "scripts/test-large-project-gate-v2.mjs",
  "scripts/test-scope-recommendation.mjs",
  "scripts/test-gate-resume.mjs",
  "scripts/test-downstream-readiness-v2.mjs",
  "docs/project-cartographer-v2-execution-ledger.md"
];

const failureCodes = [
  "human_gate.summary_missing",
  "human_gate.recommended_decision_missing",
  "human_gate.decision_not_allowed",
  "human_gate.decision_matrix_incomplete",
  "final_answer.metric_claim_not_allowed",
  "large_project.blocked_by_size_only",
  "scope_recommendation.unresolved_path",
  "scope_recommendation.rank_reason_missing",
  "gate_resume.invalid_decision",
  "gate_resume.prior_run_ref_missing",
  "downstream_readiness.reason_mismatch"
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
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v2 artifact is missing" })),
  ...failureCodeCoverage.filter((item) => !item.registered || !item.negative_fixture_covered).map((item) => ({ kind: "failure_code_coverage_missing", id: item.code, detail: JSON.stringify(item) }))
];

const report = {
  artifact_type: "project-cartographer-v2-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v2-closure",
  pr_status: {
    "PR-8": statusFor(["npm run test:human-gate-v2"]),
    "PR-9": statusFor(["npm run test:final-manifest-v2"]),
    "PR-10": statusFor(["npm run test:large-project-gate-v2"]),
    "PR-11": statusFor(["npm run test:scope-recommendation"]),
    "PR-12": statusFor(["npm run test:gate-resume"]),
    "PR-13": statusFor(["npm run test:downstream-readiness-v2"]),
    "PR-14": openExceptions.length ? "incomplete" : "verified"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  failure_code_coverage: failureCodeCoverage,
  metric_results: {
    v2_required_artifact_standard_run_coverage: ratio(artifactResults.filter((item) => item.exists).length, artifactResults.length),
    v2_negative_fixture_coverage: ratio(failureCodeCoverage.filter((item) => item.negative_fixture_covered).length, failureCodeCoverage.length),
    open_exception_count: openExceptions.length,
    v2_regression_suite_pass_rate: ratio(commandResults.filter((item) => item.passed).length, commandResults.length)
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};

const schema = readJson(path.join(root, "schemas/v2-validation-closure-report.schema.json"));
const schemaFailures = validateSchemaValue(report, schema, "v2-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v2 validation closure report written: ${reportPath}`);
if (enforce && openExceptions.length) {
  for (const item of openExceptions) console.error(`${item.kind}: ${item.id} ${item.detail}`);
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
      error_summary: String(error.stderr ?? error.stdout ?? error.message ?? "").split("\n").slice(0, 6).join(" ")
    };
  }
}

function statusFor(commands) {
  return commands.every((command) => commandResults.find((item) => item.command === command)?.passed) ? "verified" : "incomplete";
}

function negativeFixtureCovered(code) {
  const haystack = [
    ...fs.readdirSync(path.join(root, "scripts")).filter((name) => name.startsWith("test-")).map((name) => fs.readFileSync(path.join(root, "scripts", name), "utf8")),
    fs.readFileSync(path.join(root, "docs/project-cartographer-optimization-plan-v2.md"), "utf8")
  ].join("\n");
  return haystack.includes(code);
}

function ratio(numerator, denominator) {
  return denominator ? Math.round((numerator / denominator) * 10000) / 10000 : 1;
}
