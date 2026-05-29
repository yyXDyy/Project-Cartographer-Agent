import fs from "node:fs";
import path from "node:path";
import { auditRun } from "./audit-run.mjs";
import { nowIso, writeJson } from "./common.mjs";

const [, , runDirArg, ...args] = process.argv;
if (!runDirArg) {
  console.error("Usage: node scripts/validate-run.mjs <run-dir> [--print-metrics]");
  process.exit(1);
}

const { failures, artifacts } = auditRun(runDirArg);
if (failures.length) {
  console.error(`Run validation failed: ${runDirArg}`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const validationSummary = buildValidationSummary(runDirArg, artifacts);
writeJson(path.join(path.resolve(runDirArg), "project-cartographer-validation-summary.json"), validationSummary);
if (args.includes("--print-metrics") && artifacts["completeness-gate-report.json"]?.metrics) {
  console.log(JSON.stringify(artifacts["completeness-gate-report.json"].metrics, null, 2));
}

console.log(`Run validation passed: ${runDirArg}`);

function buildValidationSummary(runDir, artifactsValue) {
  const run = artifactsValue["project-cartographer-run.json"];
  const gate = artifactsValue["completeness-gate-report.json"];
  const runDirResolved = path.resolve(runDir);
  const validatedArtifacts = fs.readdirSync(path.resolve(runDir))
    .filter((name) => name.endsWith(".json"))
    .sort();
  const executionSummary = buildExecutionSummary(runDirResolved, artifactsValue);
  const metrics = {
    ...(gate?.metrics ?? {}),
    ...collectV4Metrics(artifactsValue)
  };
  return {
    artifact_type: "project-cartographer-validation-summary",
    schema_version: "project-cartographer-v1",
    run_id: run?.run_id ?? gate?.run_id ?? path.basename(path.resolve(runDir)),
    validate_run_passed: true,
    validated_artifacts: validatedArtifacts,
    metrics,
    metrics_source_ref: "completeness-gate-report.json#/metrics",
    execution_summary: executionSummary,
    summary: "validate-run passed with completeness metrics sourced from run artifacts.",
    validator_version: "project-cartographer-v3-pr19",
    created_at: nowIso()
  };
}

function collectV4Metrics(artifactsValue) {
  const out = {};
  for (const name of [
    "module-candidate-index.json",
    "module-batch-plan.json",
    "batch-run-ledger.json",
    "project-atlas.json",
    "dispatch-readiness-by-module.json",
    "atlas-merge-report.json",
    "autopilot-run-report.json",
    "project-handoff-packet.json"
  ]) {
    Object.assign(out, artifactsValue[name]?.metrics ?? {});
  }
  if (artifactsValue["module-batch-plan.json"]) {
    out.large_project_batch_plan_presence_rate = 1;
  }
  if (artifactsValue["project-atlas.json"] && artifactsValue["atlas-merge-report.json"]) {
    out.atlas_merge_success_rate = artifactsValue["atlas-merge-report.json"].merge_status === "passed" ? 1 : 0;
  }
  if (artifactsValue["project-handoff-packet.json"]) {
    Object.assign(out, artifactsValue["project-handoff-packet.json"].metrics ?? {});
  }
  return out;
}

function buildExecutionSummary(runDir, artifactsValue) {
  const humanGateDetected = Boolean(artifactsValue["human-gate-work-order.project-cartographer.json"]);
  return {
    adapter_input_generated: Boolean(artifactsValue["project-cartographer-input.json"]),
    runner_completed: artifactsValue["project-cartographer-run.json"]?.status === "completed",
    validate_run_completed: true,
    validate_run_status: "passed",
    final_summary_rendered: true,
    final_summary_validated: false,
    human_gate_detected: humanGateDetected,
    auto_followup_run_performed: hasAutoFollowupRun(artifactsValue)
  };
}

function hasAutoFollowupRun(artifactsValue) {
  const commands = artifactsValue["project-cartographer-command-summary.json"]?.commands ?? [];
  const gateDetected = Boolean(artifactsValue["human-gate-work-order.project-cartographer.json"]);
  if (!gateDetected) return false;
  return commands.some((command) => /create-input-from-gate-decision|run-refill-scope|scope follow-up/i.test(`${command.command} ${command.logical_step ?? ""} ${command.outputSummary ?? ""}`));
}
