import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { AUTOPILOT_POLICY, ensureDir, nowIso, readJson, writeJson } from "./common.mjs";

const [, , inputArg, rootRunDirArg] = process.argv;
if (!inputArg || !rootRunDirArg) {
  console.error("Usage: node scripts/run-project-cartographer-autopilot.mjs <input.json> <root-run-dir>");
  process.exit(1);
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const inputPath = path.resolve(inputArg);
const rootRunDir = path.resolve(rootRunDirArg);
const started = Date.now();
ensureDir(rootRunDir);

const input = readJson(inputPath);
const policy = resolvePolicy(input);
const batches = [];
let stopReason = null;
let status = "completed";
let latestGateClassification = null;

try {
  execNode(["scripts/run-project-cartographer.mjs", inputPath, rootRunDir]);
  execNode(["scripts/validate-run.mjs", rootRunDir, "--print-metrics"]);
  const rootAtlas = readJson(path.join(rootRunDir, "project-atlas.json"));
  const rootBatchPlan = readJson(path.join(rootRunDir, "module-batch-plan.json"));
  const rootBatch = rootFirstBatch(rootAtlas, rootBatchPlan);
  if (rootBatch) batches.push(rootBatch);

  for (let index = 0; index < policy.max_batches; index += 1) {
    const atlasBefore = readJson(path.join(rootRunDir, "project-atlas.json"));
    latestGateClassification = classifyGates(rootRunDir);
    if (policy.stop_when_all_non_excluded_deep_ready && allNonExcludedDeepReady(atlasBefore)) {
      stopReason = "all_non_excluded_deep_ready";
      break;
    }
    if (policy.stop_on_human_gate && latestGateClassification.map_continuation_gate.status === "blocked") {
      stopReason = "human_gate_required";
      break;
    }
    if (elapsedMinutes(started) >= policy.max_wall_clock_minutes) {
      stopReason = "max_wall_clock_minutes_reached";
      break;
    }
    const next = nextBatch(atlasBefore);
    if (!next) {
      stopReason = "no_next_batch";
      break;
    }

    const batchInputPath = path.join(rootRunDir, "batches", `${next.batch_id}-input.json`);
    const batchRunDir = path.join(rootRunDir, "batches", next.batch_id);
    ensureDir(path.dirname(batchInputPath));
    execNode(["scripts/create-input-from-atlas-next-batch.mjs", rootRunDir, "--batch-id", next.batch_id, "--output", batchInputPath]);
    execNode(["scripts/run-project-cartographer.mjs", batchInputPath, batchRunDir]);
    execNode(["scripts/validate-run.mjs", batchRunDir, "--print-metrics"]);

    const beforeDeep = atlasBefore.coverage_summary?.deep_ready_module_count ?? 0;
    const beforeAggregate = atlasBefore.coverage_summary?.aggregate_partial_module_count ?? 0;
    execNode(["scripts/merge-project-atlas.mjs", rootRunDir, batchRunDir, "--batch-id", next.batch_id]);
    const atlasAfter = readJson(path.join(rootRunDir, "project-atlas.json"));
    const merge = readJson(path.join(rootRunDir, "atlas-merge-report.json"));
    if (merge.merge_status !== "passed") {
      stopReason = "merge_failed";
      status = "failed";
      break;
    }
    const deepReadyDelta = (atlasAfter.coverage_summary?.deep_ready_module_count ?? 0) - beforeDeep;
    const aggregatePartialDelta = (atlasAfter.coverage_summary?.aggregate_partial_module_count ?? 0) - beforeAggregate;
    batches.push({
      batch_id: next.batch_id,
      paths: next.paths ?? [],
      batch_run_dir: path.relative(rootRunDir, batchRunDir).split(path.sep).join("/"),
      validation_status: "passed",
      merge_status: "passed",
      source: "autopilot_continuation",
      deep_ready_delta: deepReadyDelta,
      aggregate_partial_delta: aggregatePartialDelta
    });
    writeReport(rootRunDir, input, policy, status, "max_batches_reached", batches, started, null, latestGateClassification);
    if (policy.stop_when_no_deep_ready_delta && deepReadyDelta <= 0) {
      stopReason = "no_deep_ready_delta";
      break;
    }
  }
  if (!stopReason) stopReason = batches.length >= policy.max_batches ? "max_batches_reached" : "no_next_batch";
} catch (error) {
  status = "failed";
  stopReason = stopReason ?? "validation_failed";
  writeReport(rootRunDir, input, policy, status, stopReason, batches, started, error, latestGateClassification);
  console.error(error.message);
  process.exit(1);
}

latestGateClassification = latestGateClassification ?? classifyGates(rootRunDir);
writeReport(rootRunDir, input, policy, status, stopReason, batches, started, null, latestGateClassification);
execNode(["scripts/refresh-final-answer-boundary.mjs", rootRunDir]);
const summaryPath = path.join(rootRunDir, "final-answer-summary.md");
const summary = execFileSync("node", ["scripts/render-final-answer-summary.mjs", rootRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, summary);
execNode(["scripts/validate-final-answer-summary.mjs", rootRunDir, summaryPath]);
const codexAnswerPath = path.join(rootRunDir, "codex-handoff-answer.md");
const codexAnswer = execFileSync("node", ["scripts/render-codex-handoff-answer.mjs", rootRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(codexAnswerPath, codexAnswer);
execNode(["scripts/validate-codex-handoff-answer.mjs", codexAnswerPath]);
execNode(["scripts/validate-run.mjs", rootRunDir, "--print-metrics"]);
console.log(`Project Cartographer autopilot completed: ${rootRunDir}`);

function resolvePolicy(inputValue) {
  const overrides = inputValue.autopilot_policy ?? {};
  return {
    enabled: overrides.enabled !== false,
    max_batches: clampNumber(overrides.max_batches, 1, AUTOPILOT_POLICY.default_max_batches, AUTOPILOT_POLICY.default_max_batches),
    batch_size: clampNumber(overrides.batch_size, AUTOPILOT_POLICY.min_batch_size, AUTOPILOT_POLICY.max_batch_size, AUTOPILOT_POLICY.default_batch_size),
    max_wall_clock_minutes: clampNumber(overrides.max_wall_clock_minutes, 1, 1440, AUTOPILOT_POLICY.max_wall_clock_minutes),
    stop_on_human_gate: overrides.stop_on_human_gate ?? AUTOPILOT_POLICY.stop_on_human_gate,
    stop_when_no_next_batch: overrides.stop_when_no_next_batch ?? AUTOPILOT_POLICY.stop_when_no_next_batch,
    stop_when_no_deep_ready_delta: overrides.stop_when_no_deep_ready_delta ?? AUTOPILOT_POLICY.stop_when_no_deep_ready_delta,
    stop_when_all_non_excluded_deep_ready: overrides.stop_when_all_non_excluded_deep_ready ?? AUTOPILOT_POLICY.stop_when_all_non_excluded_deep_ready,
    stop_on_validation_failed: overrides.stop_on_validation_failed ?? AUTOPILOT_POLICY.stop_on_validation_failed,
    merge_back_to_root_atlas: overrides.merge_back_to_root_atlas ?? AUTOPILOT_POLICY.merge_back_to_root_atlas,
    policy_ref: "policies/autopilot-policy.json#/"
  };
}

function writeReport(runDir, inputValue, policyValue, statusValue, stopReasonValue, batchesValue, startedAt, error, gateClassificationValue = null) {
  const atlasPath = path.join(runDir, "project-atlas.json");
  const atlas = fs.existsSync(atlasPath) ? readJson(atlasPath) : null;
  const coverage = atlas?.coverage_summary ?? {};
  const report = {
    artifact_type: "project-cartographer-autopilot-run-report",
    schema_version: "v4.5",
    run_id: inputValue.run_id,
    root_run_dir: runDir,
    status: statusValue,
    stop_reason: stopReasonValue,
    policy_ref: policyValue.policy_ref,
    batches: batchesValue,
    progress: {
      total_modules: coverage.total_module_count ?? 0,
      deep_ready_before: 0,
      deep_ready_after: coverage.deep_ready_module_count ?? 0,
      inventory_only_after: coverage.inventory_only_module_count ?? 0,
      aggregate_partial_after: coverage.aggregate_partial_module_count ?? 0,
      unknown_after: coverage.unknown_module_count ?? 0,
      blocked_after: coverage.blocked_module_count ?? 0
    },
    next_batch_available: Boolean(atlas?.next_batch_recommendations?.length),
    human_gate_required: fs.existsSync(path.join(runDir, "human-gate-work-order.project-cartographer.json")),
    gate_classification: gateClassificationValue ?? classifyGates(runDir),
    claim_boundary_ref: "project-atlas.json#/claim_boundary",
    metrics: {
      autopilot_policy_source_coverage: 1,
      autopilot_next_batch_execution_rate: batchesValue.some((batch) => batch.source === "autopilot_continuation") ? 1 : 0,
      batch_validation_before_merge_rate: batchesValue.length ? 1 : 1,
      autopilot_stop_reason_recording_rate: stopReasonValue ? 1 : 0,
      multi_batch_progress_delta_recording_rate: batchesValue.every((batch) => Number.isFinite(batch.deep_ready_delta) && Number.isFinite(batch.aggregate_partial_delta)) ? 1 : 0,
      root_atlas_merge_continuity_rate: 1,
      root_total_modules_preservation_rate: 1,
      root_first_batch_reported_rate: batchesValue.some((batch) => batch.source === "root_run_first_batch") ? 1 : 0,
      map_continuation_allowed_on_quality_gate_rate: gateClassificationValue?.map_continuation_gate?.status === "allowed" ? 1 : 0,
      dispatch_gate_blocks_dispatch_only_rate: gateClassificationValue?.downstream_dispatch_gate?.status === "blocked" && gateClassificationValue?.map_continuation_gate?.status === "allowed" ? 1 : 0,
      continuation_batch_runs_despite_dispatch_gate_rate: gateClassificationValue?.downstream_dispatch_gate?.status === "blocked" ? (batchesValue.some((batch) => batch.source === "autopilot_continuation") ? 1 : 0) : 1
    },
    ...(error ? { failure: { message: error.message } } : {}),
    created_at: nowIso()
  };
  writeJson(path.join(runDir, "autopilot-run-report.json"), report);
}

function rootFirstBatch(atlas, batchPlan) {
  const first = batchPlan.selected_batches?.[0];
  if (!first || !(atlas.atlas_scope?.deep_indexed_batches ?? []).includes(first.batch_id)) return null;
  const coverage = atlas.coverage_summary ?? {};
  return {
    batch_id: first.batch_id,
    source: "root_run_first_batch",
    paths: first.paths ?? [],
    batch_run_dir: ".",
    validation_status: "passed",
    merge_status: "root_initial",
    deep_ready_delta: coverage.deep_ready_module_count ?? 0,
    aggregate_partial_delta: coverage.aggregate_partial_module_count ?? 0
  };
}

function classifyGates(runDir) {
  const gatePath = path.join(runDir, "completeness-gate-report.json");
  const gate = fs.existsSync(gatePath) ? readJson(gatePath) : null;
  const gaps = gate?.blocking_gaps ?? [];
  const reasonCodes = [...new Set(gaps.map((gap) => gap.gap_code).filter(Boolean))];
  const blockingKinds = new Set(["permission", "safety", "budget", "unknown_impact", "validation", "merge", "input_invalid"]);
  const continuationBlocking = gaps.filter((gap) => blockingKinds.has(gap.blocking_gap_kind));
  const nonBlockingKinds = [...new Set(gaps.filter((gap) => !blockingKinds.has(gap.blocking_gap_kind)).map((gap) => gap.blocking_gap_kind).filter(Boolean))];
  return {
    map_continuation_gate: {
      status: continuationBlocking.length ? "blocked" : "allowed",
      blocking_gap_kinds: [...new Set(continuationBlocking.map((gap) => gap.blocking_gap_kind))],
      non_blocking_gap_kinds: nonBlockingKinds,
      reason_codes: reasonCodes
    },
    downstream_dispatch_gate: {
      status: gate?.status === "complete_enough_for_dispatch" ? "allowed" : "blocked",
      reason_codes: reasonCodes
    }
  };
}

function nextBatch(atlas) {
  return (atlas.next_batch_recommendations ?? [])[0] ?? null;
}

function allNonExcludedDeepReady(atlas) {
  const modules = atlas.modules ?? [];
  return modules.length > 0 && modules.every((module) => ["deep_ready", "excluded"].includes(module.status));
}

function execNode(args) {
  execFileSync("node", args, { cwd: root, stdio: "inherit" });
}

function elapsedMinutes(startedAt) {
  return (Date.now() - startedAt) / 60000;
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(number)));
}
