import fs from "node:fs";
import path from "node:path";
import { readJson } from "./common.mjs";

const [, , runDirArg] = process.argv;
if (!runDirArg) {
  console.error("Usage: node scripts/render-final-answer-summary.mjs <run-dir>");
  process.exit(1);
}
const runDir = path.resolve(runDirArg);
const manifest = readJson(path.join(runDir, "project-cartographer-final-answer-manifest.json"));
const gate = readJson(path.join(runDir, "completeness-gate-report.json"));
const repoIndex = readJson(path.join(runDir, "repository-index.json"));
const unknownReport = readJson(path.join(runDir, "unknown-region-report.json"));
const commandSummary = readJson(path.join(runDir, "project-cartographer-command-summary.json"));
const sourceMap = readJson(path.join(runDir, "project-cartographer-source-map.json"));
const synthesisBoundary = readJson(path.join(runDir, "llm-synthesis-boundary.json"));
const humanGatePath = path.join(runDir, "human-gate-work-order.project-cartographer.json");
const humanGate = fs.existsSync(humanGatePath) ? readJson(humanGatePath) : null;
const validationSummaryPath = path.join(runDir, "project-cartographer-validation-summary.json");
const validationSummary = fs.existsSync(validationSummaryPath) ? readJson(validationSummaryPath) : null;
const atlasPath = path.join(runDir, "project-atlas.json");
const batchPlanPath = path.join(runDir, "module-batch-plan.json");
const readinessByModulePath = path.join(runDir, "dispatch-readiness-by-module.json");
const autopilotReportPath = path.join(runDir, "autopilot-run-report.json");
const handoffPacketPath = path.join(runDir, "project-handoff-packet.json");
const atlas = fs.existsSync(atlasPath) ? readJson(atlasPath) : null;
const batchPlan = fs.existsSync(batchPlanPath) ? readJson(batchPlanPath) : null;
const readinessByModule = fs.existsSync(readinessByModulePath) ? readJson(readinessByModulePath) : null;
const autopilotReport = fs.existsSync(autopilotReportPath) ? readJson(autopilotReportPath) : null;
const handoffPacket = fs.existsSync(handoffPacketPath) ? readJson(handoffPacketPath) : null;
const synthesisByClaim = new Map((synthesisBoundary.synthesized_items ?? [])
  .filter((item) => item.synthesis_kind === "final_answer_summary")
  .map((item) => [claimIdFromSynthesizedItem(item), item]));

console.log(`# ${manifest.run_id} Project Cartographer Summary`);
console.log("");
if (handoffPacket) printCommonHandoffVerdict(handoffPacket);
if (atlas) printV4AtlasSummary(atlas, batchPlan, readinessByModule, autopilotReport);
section("Scope Verdict");
printClaim("scope_verdict");
printClaim("resolved_commit");
printClaim("index_depth");
if (handoffPacket) printHandoffVerdict(handoffPacket);
if (atlas) {
  printClaim("project_atlas_coverage");
  printClaim("module_batch_plan");
  printClaim("module_dispatch_readiness");
}
console.log("");
section("Index Summary");
printClaim("indexed_roots");
console.log(`- excluded_roots=${repoIndex.excluded_roots?.length ?? 0}`);
printClaim("unknown_regions");
console.log("");
section("Completeness Gate");
printClaim("completeness_gate");
printClaim("human_gate");
printClaim("human_gate_summary");
printClaim("human_gate_decisions");
printClaim("recommended_next_action");
console.log(`- allowed_consumer_agents=${gate.allowed_consumer_agents?.join(", ") || "none"}`);
for (const gap of gate.blocking_gaps ?? []) console.log(`- blocking_gap=${gap.gap_code} metric=${gap.metric} actual=${gap.actual} target=${gap.target}`);
if (humanGate) printHumanGateSummary(humanGate);
console.log("");
section("Consumer Views And Downstream Readiness");
printClaim("consumer_views");
printClaim("downstream_readiness");
printClaim("downstream_readiness_reasons");
printClaim("downstream_readiness_summary");
for (const reason of gate.downstream_readiness_reasons ?? []) {
  console.log(`- readiness_reason ${reason.consumer_agent} readiness=${reason.readiness} next_action=${reason.next_action} reason_codes=${(reason.reason_codes ?? []).join(",") || "none"}`);
}
printDownstreamReadinessSummary(gate);
console.log("");
section("Unknown Regions");
if (!unknownReport.unknown_regions?.length) console.log("- none");
for (const unknown of unknownReport.unknown_regions ?? []) {
  console.log(`- ${unknown.unknown_id}: ${unknown.path} impact=${unknown.estimated_impact} resolution=${unknown.required_resolution}`);
}
console.log("");
section("Trace");
console.log(`- commands_recorded=${commandSummary.commands?.length ?? 0}`);
console.log(`- source_refs_recorded=${sourceMap.source_refs?.length ?? 0}`);
console.log(`- synthesis_boundary_items=${synthesisBoundary.synthesized_items?.length ?? 0}`);
console.log(`- synthesis_boundary_metrics=${JSON.stringify(synthesisBoundary.metrics ?? {})}`);
console.log("");
section("Validation Summary");
printClaim("validation_summary");
printClaim("execution_summary");
if (validationSummary) {
  console.log(`- validate_run_passed=${validationSummary.validate_run_passed}`);
  console.log(`- validator_version=${validationSummary.validator_version}`);
  console.log(`- metrics_source_ref=${validationSummary.metrics_source_ref}`);
  console.log(`- validation_summary=${validationSummary.summary}`);
} else {
  console.log("- metric_unavailable:project-cartographer-validation-summary");
}
console.log("");
section("Quality Metrics Summary");
printClaim("quality_metrics_summary");
printQualityMetrics(validationSummary);
console.log("");
section("Execution Summary");
printExecutionSummary(validationSummary);
console.log("");
section("Synthesis Boundary");
for (const claim of manifest.allowed_claims ?? []) {
  const item = synthesisByClaim.get(claim.claim_id);
  console.log(`- claim=${claim.claim_id} synthesis_allowed=${item?.allowed_final_answer_claim === true} synthesis_item=${item?.item_id ?? "missing"}`);
}
console.log("");
section("Full Artifact Index");
for (const claim of manifest.allowed_claims ?? []) {
  for (const ref of claim.artifact_refs ?? []) console.log(`- ${ref}`);
}
console.log("");
section("Claim Boundary");
for (const forbidden of manifest.forbidden_claims ?? []) console.log(`- forbidden: ${forbidden}`);

function section(title) {
  console.log(`## ${title}`);
  console.log("");
}

function printV4AtlasSummary(atlasValue, batchPlanValue, readinessValue, autopilotValue) {
  const explicit = atlasValue.atlas_scope?.scope_mode === "explicit_path_scope";
  section("Scope Mode");
  console.log(`- scope_mode=${atlasValue.atlas_scope?.scope_mode}`);
  console.log(`- whole_project_inventory=${atlasValue.atlas_scope?.whole_project_inventory}`);
  console.log(`- whole_project_deep_ready=${atlasValue.atlas_scope?.whole_project_deep_ready}`);
  if (autopilotValue) {
    console.log("");
    section("Autopilot Status");
    console.log(`- autopilot_enabled=true`);
    console.log(`- autopilot_status=${autopilotValue.status}`);
    console.log(`- autopilot_batches_completed=${autopilotValue.batches?.length ?? 0}`);
    console.log(`- autopilot_stop_reason=${autopilotValue.stop_reason}`);
    console.log(`- root_atlas_total_modules=${autopilotValue.progress?.total_modules ?? atlasValue.coverage_summary?.total_module_count ?? 0}`);
    console.log(`- map_continuation_gate=${autopilotValue.gate_classification?.map_continuation_gate?.status ?? "unknown"}`);
    console.log(`- downstream_dispatch_gate=${autopilotValue.gate_classification?.downstream_dispatch_gate?.status ?? "unknown"}`);
    console.log(`- map_continuation_reason_codes=${(autopilotValue.gate_classification?.map_continuation_gate?.reason_codes ?? []).join(",") || "none"}`);
    console.log(`- downstream_dispatch_reason_codes=${(autopilotValue.gate_classification?.downstream_dispatch_gate?.reason_codes ?? []).join(",") || "none"}`);
    console.log("");
    section("Batches Completed");
    for (const batch of autopilotValue.batches ?? []) {
      console.log(`- batch=${batch.batch_id} source=${batch.source ?? "unknown"} paths=${(batch.paths ?? []).join(",") || "none"} deep_ready_delta=${batch.deep_ready_delta} aggregate_partial_delta=${batch.aggregate_partial_delta}`);
    }
    if (!(autopilotValue.batches ?? []).length) console.log("- none");
  }
  console.log("");
  if (explicit) {
    section("Explicit Scope Boundary");
    console.log(`- whole_project_readiness_claimed=false`);
    console.log(`- unscanned_module_status=not_in_scope`);
    console.log("");
    section("Deep Index Result");
    console.log(`- deep_indexed_batches=${(atlasValue.atlas_scope?.deep_indexed_batches ?? []).join(",") || "none"}`);
  } else {
    section("Project Inventory");
    console.log(`- total_module_count=${atlasValue.coverage_summary?.total_module_count ?? 0}`);
    console.log(`- inventory_only_module_count=${atlasValue.coverage_summary?.inventory_only_module_count ?? 0}`);
    console.log("");
    section("Batch Plan");
    const first = batchPlanValue?.selected_batches?.[0];
    console.log(`- first_batch_id=${first?.batch_id ?? "none"}`);
    console.log(`- first_batch_paths=${(first?.paths ?? []).join(",") || "none"}`);
    console.log(`- first_batch_auto_run=${batchPlanValue?.batch_policy?.auto_run_first_batch === true}`);
    console.log(`- policy_refs=${(first?.policy_refs ?? batchPlanValue?.batch_policy?.policy_refs ?? []).join(",") || "none"}`);
    console.log("");
    section("First Batch Result");
    console.log(`- deep_indexed_batches=${(atlasValue.atlas_scope?.deep_indexed_batches ?? []).join(",") || "none"}`);
  }
  console.log("");
  section("Project Atlas Coverage");
  for (const [key, value] of Object.entries(atlasValue.coverage_summary ?? {})) console.log(`- ${key}=${value}`);
  console.log("");
  section("Dispatch-Ready Modules");
  const deepReady = (atlasValue.modules ?? []).filter((module) => module.status === "deep_ready");
  if (!deepReady.length) console.log("- none");
  for (const module of deepReady) {
    const readiness = (readinessValue?.modules ?? []).find((item) => item.module_id === module.module_id);
    const allowedAgents = (readiness?.readiness ?? []).filter((item) => item.status === "allowed").map((item) => item.consumer_agent);
    console.log(`- module=${module.module_id} path=${module.path} allowed_consumer_agents=${allowedAgents.join(",") || "none"} artifact_ref=project-atlas.json#/modules`);
  }
  console.log("");
  section("Aggregate-Partial Modules");
  const aggregatePartial = (atlasValue.modules ?? []).filter((module) => module.status === "aggregate_partial");
  if (!aggregatePartial.length) console.log("- none");
  for (const module of aggregatePartial.slice(0, 20)) console.log(`- module=${module.module_id} path=${module.path} status=${module.status} dispatch_ready=false`);
  if (aggregatePartial.length > 20) console.log(`- truncated_aggregate_partial_module_count=${aggregatePartial.length - 20}`);
  if (!explicit) {
    console.log("");
    section("Inventory-Only Or Unknown Modules");
    const incomplete = (atlasValue.modules ?? []).filter((module) => ["inventory_only", "unknown", "blocked"].includes(module.status));
    if (!incomplete.length) console.log("- none");
    for (const module of incomplete.slice(0, 20)) console.log(`- module=${module.module_id} path=${module.path} status=${module.status}`);
    if (incomplete.length > 20) console.log(`- truncated_incomplete_module_count=${incomplete.length - 20}`);
    console.log("");
    section("Next Batch Recommendation");
    if (!atlasValue.next_batch_recommendations?.length) console.log("- none");
    for (const batch of atlasValue.next_batch_recommendations ?? []) {
      console.log(`- atlas_next_batch=${batch.batch_id} paths=${(batch.paths ?? []).join(",")} rank_reasons=${(batch.rank_reasons ?? []).join(",") || "none"}`);
    }
  }
  console.log("");
  section("Claim Boundary");
  for (const claim of atlasValue.claim_boundary?.may_claim ?? []) console.log(`- may_claim: ${claim}`);
  for (const claim of atlasValue.claim_boundary?.must_not_claim ?? []) console.log(`- must_not_claim: ${claim}`);
  console.log("");
}

function printHandoffVerdict(packet) {
  console.log("");
  section("Handoff Verdict");
  printClaim("whole_project_handoff_reference");
  printClaim("automated_dispatch_policy");
  printClaim("context_admission_required");
  printClaim("policy_gate");
  console.log(`- whole_project_handoff_reference=${packet.whole_project_handoff_reference?.status}`);
  console.log(`- whole_project_deep_ready=${packet.atlas_summary?.whole_project_deep_ready}`);
  console.log(`- automated_dispatch=${packet.dispatch_policy?.automated_dispatch?.status}`);
  console.log(`- context_admission_required=${packet.context_admission?.required}`);
  console.log(`- scoped_deep_ready_modules=${(packet.deep_ready_scopes ?? []).map((item) => item.path).join(",") || "none"}`);
  console.log(`- inventory_only_modules=${(packet.inventory_only_scopes ?? []).length}`);
  console.log(`- blocked_dispatch_modes=${Object.entries(packet.dispatch_policy?.modes ?? {}).filter(([, mode]) => mode.status === "blocked").map(([name]) => name).join(",") || "none"}`);
  console.log(`- next_agent_action=context_admission_then_scoped_analysis_or_scoped_deepening_request`);
  console.log("");
  section("Policy Gate");
  console.log(`- policy_gate.level=${packet.policy_gate?.level}`);
  console.log(`- policy_gate.map_continuation=${packet.policy_gate?.map_continuation}`);
  console.log(`- policy_gate.scoped_readonly_dispatch=${packet.policy_gate?.scoped_readonly_dispatch}`);
  console.log(`- policy_gate.global_full_depth_dispatch=${packet.policy_gate?.global_full_depth_dispatch}`);
  console.log(`- policy_gate.write_or_fault_injection=${packet.policy_gate?.write_or_fault_injection}`);
  console.log(`- policy_gate.reason_codes=${(packet.policy_gate?.reason_codes ?? []).join(",") || "none"}`);
  console.log("");
}

function printCommonHandoffVerdict(packet) {
  printCompactHandoffVerdict(packet);
  printAgentHandoffRoutes(packet);
  printCoverageSnapshot(packet);
  printLimits(packet);
  printOptionalContinuation(packet);
  printKeyHandoffArtifacts(packet);

  section("Common Handoff Verdict");
  console.log(`- project_handoff_packet=available`);
  console.log(`- common_handoff_interface=${packet.common_handoff_interface?.status}`);
  console.log(`- map_build_status=${packet.map_build_status}`);
  console.log(`- whole_project_handoff_reference=${packet.whole_project_handoff_reference?.status}`);
  console.log(`- whole_project_deep_ready=${packet.atlas_summary?.whole_project_deep_ready}`);
  console.log(`- automated_dispatch=${packet.dispatch_policy?.automated_dispatch?.status}`);
  console.log(`- context_admission_required=${packet.context_admission?.required}`);
  console.log(`- blocked_dispatch_modes=${(packet.common_handoff_interface?.blocked_modes ?? []).join(",") || "none"}`);
  printClaim("project_handoff_packet");
  printClaim("common_handoff_interface");
  printClaim("map_build_status");
  printClaim("whole_project_handoff_reference");
  printClaim("automated_dispatch_policy");
  printClaim("context_admission_required");
  printClaim("next_agent_actions");
  printClaim("compact_answer_verdict");
  printClaim("agent_handoff_routes");
  printClaim("optional_continuation");
  section("Ready For Agents");
  const actions = packet.next_agent_actions ?? {};
  for (const [agent, action] of Object.entries(actions)) {
    console.log(`- consumer_agent=${agent} next_action=${action.next_action} context_admission_required=true allowed_output_boundary=${action.allowed_output_boundary}`);
    console.log(`  required_admission_checks=${(action.required_admission_checks ?? []).join(",") || "none"}`);
    console.log(`  blocked_actions=${(action.blocked_actions ?? []).join(",") || "none"}`);
  }
  if (!Object.keys(actions).length) console.log("- none");
  console.log("");
  section("Audit / Limits");
  console.log(`- policy_gate.level=${packet.policy_gate?.level}`);
  console.log(`- policy_gate.map_continuation=${packet.policy_gate?.map_continuation}`);
  console.log(`- policy_gate.scoped_readonly_dispatch=${packet.policy_gate?.scoped_readonly_dispatch}`);
  console.log(`- policy_gate.global_full_depth_dispatch=${packet.policy_gate?.global_full_depth_dispatch}`);
  console.log(`- policy_gate.write_or_fault_injection=${packet.policy_gate?.write_or_fault_injection}`);
  console.log(`- audit_only_human_gate_primary_blocking=${packet.policy_gate?.level === "audit_only" ? "false" : "n/a"}`);
  console.log("");
}

function printCompactHandoffVerdict(packet) {
  const verdict = packet.compact_answer_verdict ?? {};
  console.log("## Compact Handoff Verdict");
  console.log(`- project_handoff_packet=available`);
  console.log(`- common_handoff_interface=${packet.common_handoff_interface?.status}`);
  console.log(`- handoff_status=${verdict.handoff_status ?? packet.map_build_status}`);
  console.log(`- handoff_packet=project-handoff-packet.json`);
  console.log(`- automated_dispatch=${verdict.automated_dispatch ?? packet.dispatch_policy?.automated_dispatch?.status}`);
  console.log(`- context_admission_required=${verdict.context_admission_required ?? packet.context_admission?.required}`);
  console.log(`- whole_project_deep_ready=${verdict.whole_project_deep_ready ?? packet.atlas_summary?.whole_project_deep_ready}`);
  console.log(`- global_full_depth_dispatch=${verdict.global_full_depth_dispatch ?? packet.dispatch_policy?.modes?.global_full_depth_dispatch?.status}`);
  console.log(`- fault_injection_dispatch=${verdict.fault_injection_dispatch ?? packet.dispatch_policy?.modes?.fault_injection_dispatch?.status}`);
  console.log("- project-handoff-packet.json 是灰盒、白盒、黑盒的通用交接入口。");
}

function printAgentHandoffRoutes(packet) {
  console.log("## Agent Handoff Routes");
  const routes = packet.agent_handoff_routes ?? [];
  if (!routes.length) {
    console.log("- none");
    return;
  }
  for (const route of routes) {
    console.log(`- ${route.consumer_agent} -> ${route.next_action}`);
  }
  for (const route of routes) {
    console.log(`  input_artifact=${artifactName(route.primary_input_ref)} admission=${route.admission_required ? "required" : "not_required"} allowed_mode=${(route.allowed_modes ?? []).join(",") || "none"} blocked_modes=${(route.blocked_modes ?? []).join(",") || "none"}`);
    console.log(`  context_view=${artifactName(route.context_view_ref)} handoff_prompt_seed=${route.handoff_prompt_seed}`);
  }
}

function printCoverageSnapshot(packet) {
  console.log("");
  section("Coverage Snapshot");
  console.log(`- whole_project_handoff_reference=${packet.whole_project_handoff_reference?.status}`);
  console.log(`- total_modules=${packet.module_state_summary?.total_modules ?? 0}`);
  console.log(`- deep_ready=${packet.module_state_summary?.deep_ready ?? 0}`);
  console.log(`- aggregate_partial=${packet.module_state_summary?.aggregate_partial ?? 0}`);
  console.log(`- inventory_only=${packet.module_state_summary?.inventory_only ?? 0}`);
  console.log(`- unknown=${packet.module_state_summary?.unknown ?? 0}`);
  console.log(`- blocked=${packet.module_state_summary?.blocked ?? 0}`);
}

function printLimits(packet) {
  section("Limits");
  console.log(`- global_full_depth_dispatch=${packet.dispatch_policy?.modes?.global_full_depth_dispatch?.status}`);
  console.log(`- write_runner_dispatch=${packet.dispatch_policy?.modes?.write_runner_dispatch?.status}`);
  console.log(`- fault_injection_dispatch=${packet.dispatch_policy?.modes?.fault_injection_dispatch?.status}`);
  console.log(`- context_admission_required=${packet.context_admission?.required}`);
  console.log(`- whole_project_deep_ready=${packet.atlas_summary?.whole_project_deep_ready}`);
}

function printOptionalContinuation(packet) {
  const continuation = packet.optional_continuation ?? {};
  section("Optional Continuation");
  console.log(`- optional_continuation=${continuation.optional_continuation === true}`);
  console.log(`- does_not_block_current_handoff=${continuation.does_not_block_current_handoff === true}`);
  console.log(`- next_batch_paths=${(continuation.next_batch_paths ?? []).join(",") || "none"}`);
  console.log(`- why_next=${(continuation.why_next ?? []).join(",") || "none"}`);
}

function printKeyHandoffArtifacts(packet) {
  section("Key Handoff Artifacts");
  console.log("- project-handoff-packet.json#/");
  for (const ref of Object.values(packet.common_handoff_interface?.primary_artifact_refs ?? {})) console.log(`- ${ref}`);
}

function printClaim(id) {
  const claim = manifest.allowed_claims?.find((item) => item.claim_id === id);
  const synthesis = synthesisByClaim.get(id);
  if (claim && synthesis?.allowed_final_answer_claim === true) console.log(`- claim=${claim.claim_id} ${claim.text}`);
}

function artifactName(ref) {
  return String(ref ?? "").split("#")[0] || "none";
}

function printHumanGateSummary(workOrder) {
  const auditOnly = handoffPacket?.policy_gate?.level === "audit_only";
  console.log("");
  section(auditOnly ? "Human Gate Audit Trace" : "Human Gate Summary");
  console.log(auditOnly ? "### Audit Reason" : "### Why Stopped");
  console.log("");
  console.log(`- human_gate.gate_reason_summary=${workOrder.gate_reason_summary}`);
  console.log("- human_gate.trigger_codes:");
  for (const code of workOrder.trigger_codes ?? []) console.log(`  - ${code}`);
  console.log(`- human_gate.severity=${workOrder.severity}`);
  console.log("");
  console.log("### Blocking Metrics");
  console.log("");
  console.log("- human_gate.blocking_metrics:");
  if (!workOrder.blocking_metrics?.length) console.log("  - none actual=none target=none impact=none");
  for (const metric of workOrder.blocking_metrics ?? []) {
    console.log(`  - ${metric.metric} actual=${metric.actual} target=${metric.target} impact=${blockingMetricImpact(metric.metric)}`);
  }
  console.log("");
  console.log("### Unknown Regions");
  console.log("");
  console.log("- human_gate.unknown_regions:");
  if (!workOrder.unknown_regions?.length) console.log("  - none");
  for (const unknown of workOrder.unknown_regions ?? []) console.log(`  - ${unknown}`);
  console.log("");
  console.log(auditOnly ? "### Optional Continuation" : "### Recommended Decision");
  console.log("");
  console.log(`- human_gate.recommended_decision=${workOrder.recommended_decision}`);
  console.log(`- human_gate.recommended_next_action: decision=${workOrder.recommended_next_action?.decision} script=${workOrder.recommended_next_action?.script} expected_output_dir=${workOrder.recommended_next_action?.expected_output_dir}`);
  console.log("");
  console.log("### Recommended Scope Paths");
  console.log("");
  console.log("- human_gate.recommended_scope_paths:");
  if (!workOrder.recommended_scope_paths?.length) console.log("  - none");
  const rankReasonByPath = new Map((workOrder.recommended_scope_path_rank_reasons ?? []).map((item) => [item.path, item]));
  for (const scopePath of workOrder.recommended_scope_paths ?? []) {
    const reason = rankReasonByPath.get(scopePath);
    const metricImpact = (workOrder.scope_path_metric_impacts ?? []).find((item) => item.path === scopePath);
    console.log(`  - rank=${reason?.rank ?? "unknown"} path=${scopePath}`);
    console.log(`    rank_reason=${(reason?.reasons ?? []).join(",") || "missing"}`);
    console.log(`    expected_metric_impact=${(metricImpact?.expected_metric_impacts ?? []).join(",") || metricImpactForRankReasons(reason?.reasons ?? []).join(",") || "unknown"}`);
    console.log(`    impact_basis=${(metricImpact?.impact_basis ?? []).map((basis) => `${basis.basis}:${basis.candidate_count}`).join(",") || "missing"}`);
    console.log(`    artifact_refs=${(reason?.artifact_refs ?? []).join(",") || "missing"}`);
  }
  console.log(`- human_gate.scope_recommendation_strategy=${workOrder.scope_recommendation_strategy ?? "missing"}`);
  console.log(`- human_gate.scope_path_overlap_analysis.top_n_has_parent_child_overlap=${workOrder.scope_path_overlap_analysis?.top_n_has_parent_child_overlap ?? "missing"}`);
  for (const removed of workOrder.scope_path_overlap_analysis?.removed_candidates ?? []) {
    console.log(`  - removed_path=${removed.path} removed_because=${removed.removed_because} selected_path=${removed.selected_path ?? removed.selected_more_specific_path}`);
  }
  console.log("");
  console.log("### Allowed Decisions");
  console.log("");
  console.log(`- human_gate.allowed_decisions=${(workOrder.allowed_decisions ?? []).join(", ") || "none"}`);
  console.log("- human_gate.decision_matrix:");
  for (const item of workOrder.decision_matrix ?? []) {
    const nextAction = item.next_action?.script ?? item.next_action?.expected_output ?? "unspecified";
    console.log(`  - ${item.decision}: effect=${item.effect}; risk=${item.risk}; next_action=${nextAction}`);
  }
  console.log("");
  console.log("### Downstream Readiness");
  console.log("");
  for (const reason of gate.downstream_readiness_reasons ?? []) {
    const metrics = (reason.required_metrics ?? []).map((metric) => `${metric.metric}:actual=${metric.actual}:target=${metric.target}`).join(",") || "none";
    console.log(`- ${reason.consumer_agent}: readiness=${reason.readiness} reason_codes=${(reason.reason_codes ?? []).join(",") || "none"} blocking_metrics=${metrics} next_action=${reason.next_action}`);
  }
  console.log("");
  console.log("### Next Action");
  console.log("");
  console.log(`- recommended_decision=${workOrder.recommended_next_action?.decision}`);
  console.log(`- script=${workOrder.recommended_next_action?.script}`);
  console.log(`- expected_output_dir=${workOrder.recommended_next_action?.expected_output_dir}`);
  console.log(`- resume_command_template=${workOrder.resume_command_template}`);
  console.log("- auto_followup_run_performed=false");
}

function printDownstreamReadinessSummary(gateValue) {
  console.log("");
  console.log("### Downstream Readiness Summary");
  console.log("");
  for (const reason of gateValue.downstream_readiness_reasons ?? []) {
    const metrics = (reason.required_metrics ?? []).map((metric) => `${metric.metric}:actual=${metric.actual}:target=${metric.target}`).join(",") || "none";
    const allowedScope = (gateValue.allowed_consumer_agents ?? []).includes(reason.consumer_agent) ? "current_scope" : "none";
    console.log(`- consumer_agent=${reason.consumer_agent} status=${reason.readiness} reason_codes=${(reason.reason_codes ?? []).join(",") || "none"} blocking_metrics=${metrics} allowed_scope=${allowedScope} next_action=${reason.next_action}`);
  }
}

function printExecutionSummary(validationSummaryValue) {
  const execution = validationSummaryValue?.execution_summary;
  if (!execution) {
    console.log("- metric_unavailable:execution_summary");
    return;
  }
  for (const field of [
    "adapter_input_generated",
    "runner_completed",
    "validate_run_completed",
    "validate_run_status",
    "final_summary_rendered",
    "final_summary_validated",
    "human_gate_detected",
    "auto_followup_run_performed"
  ]) {
    console.log(`- ${field}=${execution[field]}`);
  }
}

function blockingMetricImpact(metric) {
  const map = {
    repository_index_coverage_rate: "repository inventory incomplete; downstream dispatch disabled",
    unknown_region_rate: "unknown regions exceed policy; scope must be narrowed or deep indexed",
    high_impact_unknown_count: "high-impact unknowns require operator decision",
    module_map_coverage_rate: "module map incomplete; consumer views may miss owners",
    entrypoint_detection_rate: "entrypoint map insufficient; whitebox and blackbox views blocked",
    contract_source_detection_rate: "contract sources insufficient; graybox integration boundaries blocked",
    consumer_view_generation_rate: "consumer views incomplete; downstream dispatch disabled",
    consumer_view_ref_resolution_rate: "consumer view refs unresolved; downstream dispatch disabled"
  };
  return map[metric] ?? "metric below target; downstream readiness blocked";
}

function metricImpactForRankReasons(reasons) {
  const impacts = [];
  if (reasons.includes("entrypoint_candidates_detected")) impacts.push("entrypoint_detection_rate");
  if (reasons.includes("contract_source_candidates_detected")) impacts.push("contract_source_detection_rate");
  if (reasons.includes("data_object_candidates_detected")) impacts.push("data_object_detection_rate");
  if (reasons.includes("unknown_impact_overlap")) impacts.push("unknown_region_rate");
  if (reasons.includes("explicit_prompt_path_match")) impacts.push("requested_scope_alignment");
  if (reasons.includes("module_rank_signal")) impacts.push("module_map_coverage_rate");
  if (reasons.includes("blocking_gap_followup_candidate")) impacts.push("blocking_gap_followup");
  return [...new Set(impacts)];
}

function printQualityMetrics(validationSummaryValue) {
  const requiredMetrics = [
    "repository_index_coverage_rate",
    "unknown_region_rate",
    "module_map_coverage_rate",
    "entrypoint_detection_rate",
    "contract_source_detection_rate",
    "consumer_view_generation_rate",
    "consumer_view_ref_resolution_rate"
  ];
  for (const metric of requiredMetrics) {
    if (typeof validationSummaryValue?.metrics?.[metric] === "number") {
      console.log(`- ${metric}=${validationSummaryValue.metrics[metric]}`);
    } else {
      console.log(`- metric_unavailable:${metric}`);
    }
  }
}

function claimIdFromSynthesizedItem(item) {
  return String(item.item_id ?? "").replace(/^final-answer-claim:/, "");
}
