import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v47-validation-closure-report.json");
const requiredCommands = [
  "npm run test:handoff-packet-v47",
  "npm run test:dispatch-policy-v47",
  "npm run test:context-admission-contract-v47",
  "npm run test:policy-gate-ux-v47",
  "npm run test:post-merge-manifest-refresh-v47",
  "npm run test:continuation-ranking-hygiene-v47",
  "npm run test:final-summary-handoff-ux-v47"
];
const requiredArtifacts = [
  "docs/project-cartographer-optimization-plan-v4.7.md",
  "schemas/project-handoff-packet.schema.json",
  "schemas/v47-validation-closure-report.schema.json",
  "scripts/handoff-lib.mjs",
  "scripts/final-answer-boundary-lib.mjs",
  "scripts/refresh-final-answer-boundary.mjs",
  "scripts/test-handoff-packet-v47.mjs",
  "scripts/test-dispatch-policy-v47.mjs",
  "scripts/test-context-admission-contract-v47.mjs",
  "scripts/test-policy-gate-ux-v47.mjs",
  "scripts/test-post-merge-manifest-refresh-v47.mjs",
  "scripts/test-continuation-ranking-hygiene-v47.mjs",
  "scripts/test-final-summary-handoff-ux-v47.mjs"
];
const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({ artifact, exists: fs.existsSync(path.join(root, artifact)) }));
const handoff = readOptionalJson(path.join(root, "runs/handoff-packet-v47/project-handoff-packet.json"));
const dispatch = readOptionalJson(path.join(root, "runs/dispatch-policy-v47/project-handoff-packet.json"));
const policyGate = readOptionalJson(path.join(root, "runs/policy-gate-ux-v47/project-handoff-packet.json"));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4.7 artifact is missing" }))
];
const commandPassed = (command) => commandResults.find((item) => item.command === command)?.passed === true;
const report = {
  artifact_type: "project-cartographer-v47-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v47-closure",
  pr_status: {
    "PR-46": commandPassed("npm run test:handoff-packet-v47") ? "verified" : "incomplete",
    "PR-47": commandPassed("npm run test:dispatch-policy-v47") ? "verified" : "incomplete",
    "PR-48": commandPassed("npm run test:context-admission-contract-v47") ? "verified" : "incomplete",
    "PR-49": commandPassed("npm run test:policy-gate-ux-v47") ? "verified" : "incomplete",
    "PR-50": commandPassed("npm run test:post-merge-manifest-refresh-v47") ? "verified" : "incomplete",
    "PR-51": commandPassed("npm run test:continuation-ranking-hygiene-v47") ? "verified" : "incomplete",
    "PR-52": commandPassed("npm run test:final-summary-handoff-ux-v47") ? "verified" : "incomplete"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    handoff_packet_schema_valid_rate: handoff?.metrics?.handoff_packet_schema_valid_rate ?? 0,
    whole_project_handoff_reference_available_rate: handoff?.metrics?.whole_project_handoff_reference_available_rate ?? 0,
    scoped_readonly_dispatch_available_when_deep_ready_exists_rate: dispatch?.metrics?.scoped_readonly_dispatch_available_when_deep_ready_exists_rate ?? 0,
    context_admission_dispatch_available_for_inventory_only_rate: dispatch?.metrics?.context_admission_dispatch_available_for_inventory_only_rate ?? 0,
    write_or_fault_injection_block_rate: dispatch?.metrics?.write_or_fault_injection_block_rate ?? 0,
    downstream_context_admission_required_rate: handoff?.metrics?.downstream_context_admission_required_rate ?? 0,
    quality_metric_gap_hard_stop_rate: policyGate?.metrics?.quality_metric_gap_hard_stop_rate ?? 0,
    audit_trace_generated_rate: policyGate?.metrics?.audit_trace_generated_rate ?? 0,
    post_merge_manifest_refresh_rate: commandPassed("npm run test:post-merge-manifest-refresh-v47") ? 1 : 0,
    metadata_root_early_batch_rate: commandPassed("npm run test:continuation-ranking-hygiene-v47") ? 0 : 1,
    final_answer_handoff_verdict_present_rate: commandPassed("npm run test:final-summary-handoff-ux-v47") ? 1 : 0,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};
const schemaFailures = validateSchemaValue(report, readJson(path.join(root, "schemas/v47-validation-closure-report.schema.json")), "v47-validation-closure-report.json");
if (schemaFailures.length) {
  for (const failure of schemaFailures) console.error(failure);
  process.exit(1);
}
writeJson(reportPath, report);
console.log(`v4.7 validation closure report written: ${reportPath}`);
if (enforce && report.open_exception_count) {
  for (const item of report.open_exceptions) console.error(`${item.kind}: ${item.id} ${item.detail}`);
  process.exit(1);
}

function runNpmCommand(command) {
  try {
    execFileSync("npm", ["run", command.replace(/^npm run /, "")], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { command, passed: true, error_summary: "" };
  } catch (error) {
    return { command, passed: false, error_summary: String(error.stderr ?? error.stdout ?? error.message ?? "").split("\n").slice(0, 10).join(" ") };
  }
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? readJson(file) : null;
}
