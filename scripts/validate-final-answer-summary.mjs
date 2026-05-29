import fs from "node:fs";
import path from "node:path";
import { FORBIDDEN_FINAL_ANSWER_PHRASES, readJson } from "./common.mjs";

const [, , runDirArg, summaryArg] = process.argv;
if (!runDirArg || !summaryArg) {
  console.error("Usage: node scripts/validate-final-answer-summary.mjs <run-dir> <summary.md>");
  process.exit(1);
}
const runDir = path.resolve(runDirArg);
const summaryPath = path.resolve(summaryArg);
const manifest = readJson(path.join(runDir, "project-cartographer-final-answer-manifest.json"));
const synthesisBoundary = readJson(path.join(runDir, "llm-synthesis-boundary.json"));
const unknownReport = readJson(path.join(runDir, "unknown-region-report.json"));
const humanGatePath = path.join(runDir, "human-gate-work-order.project-cartographer.json");
const humanGate = fs.existsSync(humanGatePath) ? readJson(humanGatePath) : null;
const validationSummaryPath = path.join(runDir, "project-cartographer-validation-summary.json");
const validationSummary = fs.existsSync(validationSummaryPath) ? readJson(validationSummaryPath) : null;
const atlasPath = path.join(runDir, "project-atlas.json");
const atlas = fs.existsSync(atlasPath) ? readJson(atlasPath) : null;
const readinessByModulePath = path.join(runDir, "dispatch-readiness-by-module.json");
const readinessByModule = fs.existsSync(readinessByModulePath) ? readJson(readinessByModulePath) : null;
const autopilotReportPath = path.join(runDir, "autopilot-run-report.json");
const autopilotReport = fs.existsSync(autopilotReportPath) ? readJson(autopilotReportPath) : null;
const handoffPacketPath = path.join(runDir, "project-handoff-packet.json");
const handoffPacket = fs.existsSync(handoffPacketPath) ? readJson(handoffPacketPath) : null;
const summary = fs.readFileSync(summaryPath, "utf8");
const failures = [];
const finalAnswerSynthesisByClaim = new Map((synthesisBoundary.synthesized_items ?? [])
  .filter((item) => item.synthesis_kind === "final_answer_summary")
  .map((item) => [claimIdFromSynthesizedItem(item), item]));
const manifestClaimIds = new Set((manifest.allowed_claims ?? []).map((claim) => claim.claim_id));

for (const phrase of FORBIDDEN_FINAL_ANSWER_PHRASES) {
  if (summary.toLowerCase().includes(phrase.toLowerCase())) {
    // Forbidden phrases may appear only in the explicit Claim Boundary section.
    const boundaryIndex = summary.indexOf("## Claim Boundary");
    const occurrence = summary.toLowerCase().indexOf(phrase.toLowerCase());
    if (boundaryIndex === -1 || occurrence < boundaryIndex) failures.push(`final_answer.project_overclaim: ${phrase}`);
  }
}

for (const section of manifest.required_sections ?? []) {
  const roughTitle = section.split(" ")[0];
  if (!summary.toLowerCase().includes(roughTitle.toLowerCase())) failures.push(`missing required final-answer section hint: ${section}`);
}

for (const match of summary.matchAll(/\bclaim=([A-Za-z0-9._:-]+)/g)) {
  const claimId = match[1];
  if (!manifestClaimIds.has(claimId) || !finalAnswerSynthesisByClaim.has(claimId)) {
    failures.push(`final_answer.synthesis_boundary_veto: ${claimId}`);
  }
}

for (const claim of manifest.allowed_claims ?? []) {
  const synthesis = finalAnswerSynthesisByClaim.get(claim.claim_id);
  const claimAppears = summary.includes(claim.text);
  if (!synthesis || synthesis.allowed_final_answer_claim !== true) {
    if (claimAppears) failures.push(`final_answer.synthesis_boundary_veto: ${claim.claim_id}`);
    continue;
  }
  if (claimAppears) {
    if (!Array.isArray(synthesis.input_artifact_refs) || !synthesis.input_artifact_refs.length) failures.push(`llm_synthesis.artifact_ref_missing: ${claim.claim_id}`);
    if (!Array.isArray(synthesis.source_refs) || !synthesis.source_refs.length) failures.push(`llm_synthesis.source_ref_missing: ${claim.claim_id}`);
    if (typeof synthesis.confidence !== "number") failures.push(`llm_synthesis.confidence_missing: ${claim.claim_id}`);
  } else {
    failures.push(`allowed claim missing from summary: ${claim.claim_id}`);
  }
}

for (const item of synthesisBoundary.synthesized_items ?? []) {
  if (item.synthesis_kind !== "final_answer_summary" || item.allowed_final_answer_claim !== true) continue;
  const claimId = claimIdFromSynthesizedItem(item);
  if (!manifest.allowed_claims?.some((claim) => claim.claim_id === claimId)) {
    failures.push(`final_answer.synthesis_boundary_veto: ${claimId}`);
  }
}
for (const unknown of unknownReport.unknown_regions ?? []) {
  if (["medium", "high", "blocking"].includes(unknown.estimated_impact) && !summary.includes(unknown.unknown_id)) {
    failures.push(`unknown_region.hidden: ${unknown.unknown_id}`);
  }
}

if (humanGate) auditHumanGateSummary(humanGate, summary, failures);
const failuresBeforeDownstream = failures.length;
auditDownstreamReadinessSummary(runDir, summary, failures);
const downstreamSummaryFailed = failures.length > failuresBeforeDownstream;
auditExecutionSummary(runDir, validationSummary, manifest, summary, failures);
auditValidationAndMetricClaims(validationSummary, manifest, summary, failures);
auditV4Summary(atlas, readinessByModule, summary, failures);
auditAutopilotSummary(autopilotReport, summary, failures);
auditHandoffSummary(handoffPacket, manifest, atlas, summary, failures, { skipNextAgentActions: downstreamSummaryFailed });
auditV49AnswerUx(handoffPacket, manifest, atlas, summary, failures);

if (failures.length) {
  console.error(`Final answer validation failed: ${summaryPath}`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Final answer validation passed: ${summaryPath}`);

function claimIdFromSynthesizedItem(item) {
  return String(item.item_id ?? "").replace(/^final-answer-claim:/, "");
}

function auditHumanGateSummary(workOrder, summaryText, failuresValue) {
  const auditOnly = handoffPacket?.policy_gate?.level === "audit_only";
  const humanGateHeading = auditOnly ? "## Human Gate Audit Trace" : "## Human Gate Summary";
  const reasonHeading = auditOnly ? "### Audit Reason" : "### Why Stopped";
  const decisionHeading = auditOnly ? "### Optional Continuation" : "### Recommended Decision";
  const requiredHeadings = [
    humanGateHeading,
    reasonHeading,
    "### Blocking Metrics",
    "### Unknown Regions",
    decisionHeading,
    "### Recommended Scope Paths",
    "### Allowed Decisions",
    "### Downstream Readiness",
    "### Next Action"
  ];
  for (const heading of requiredHeadings) {
    if (!summaryText.includes(heading)) failuresValue.push(`human_gate.summary_missing: heading:${heading}`);
  }
  const humanGateBlock = sectionText(summaryText, humanGateHeading, "## Trace");
  if (!humanGateBlock) failuresValue.push(`human_gate.summary_missing: block:${humanGateHeading}`);
  const requiredLiterals = [
    "human_gate.trigger_codes",
    "human_gate.severity",
    "human_gate.gate_reason_summary",
    "human_gate.blocking_metrics",
    "human_gate.unknown_regions",
    "human_gate.allowed_decisions",
    "human_gate.recommended_decision",
    "human_gate.decision_matrix",
    "human_gate.recommended_scope_paths",
    "human_gate.recommended_next_action"
  ];
  const missing = requiredLiterals.filter((literal) => !summaryText.includes(literal));
  for (const code of workOrder.trigger_codes ?? []) {
    if (!summaryText.includes(code)) missing.push(`trigger:${code}`);
  }
  if (workOrder.severity && !summaryText.includes(workOrder.severity)) missing.push(`severity:${workOrder.severity}`);
  if (workOrder.gate_reason_summary && !summaryText.includes(workOrder.gate_reason_summary)) missing.push("gate_reason_summary:text");
  for (const metric of workOrder.blocking_metrics ?? []) {
    const metricLine = linesContaining(humanGateBlock || summaryText, metric.metric)
      .find((line) => line.includes("actual=") && line.includes("target=")) ?? "";
    if (!metricLine || !metricLine.includes(String(metric.actual)) || !metricLine.includes(String(metric.target)) || !metricLine.includes("impact=")) {
      missing.push(`metric:${metric.metric}`);
    }
  }
  for (const unknownId of workOrder.unknown_regions ?? []) {
    if (!summaryText.includes(unknownId)) missing.push(`unknown:${unknownId}`);
  }
  for (const decision of workOrder.allowed_decisions ?? []) {
    if (!summaryText.includes(decision)) missing.push(`decision:${decision}`);
  }
  if (workOrder.recommended_decision && !summaryText.includes(workOrder.recommended_decision)) missing.push("recommended_decision:value");
  for (const item of workOrder.decision_matrix ?? []) {
    if (!summaryText.includes(item.decision) || !summaryText.includes(item.effect) || !summaryText.includes(item.risk)) {
      missing.push(`decision_matrix:${item.decision}`);
    }
  }
  for (const scopePath of workOrder.recommended_scope_paths ?? []) {
    if (!summaryText.includes(scopePath)) missing.push(`scope_path:${scopePath}`);
    const pathBlock = linesAfterContaining(humanGateBlock || summaryText, `path=${scopePath}`, 5);
    if (!/rank_reason=/.test(pathBlock) || /rank_reason=missing/.test(pathBlock)) missing.push(`scope_rank_reason:${scopePath}`);
    if (!/expected_metric_impact=/.test(pathBlock) || /expected_metric_impact=unknown(?:\s|$)/.test(pathBlock)) missing.push(`scope_metric_impact:${scopePath}`);
    if (!/impact_basis=/.test(pathBlock) || /impact_basis=missing/.test(pathBlock)) missing.push(`scope_impact_basis:${scopePath}`);
  }
  const nextAction = workOrder.recommended_next_action ?? {};
  if (nextAction.decision && !summaryText.includes(nextAction.decision)) missing.push("recommended_next_action:decision");
  if (nextAction.script && !summaryText.includes(nextAction.script)) missing.push("recommended_next_action:script");
  if (nextAction.expected_output_dir && !summaryText.includes(nextAction.expected_output_dir)) missing.push("recommended_next_action:expected_output_dir");
  if (!workOrder.resume_command_template || !summaryText.includes(workOrder.resume_command_template)) missing.push("resume_command_template");
  if (!summaryText.includes("auto_followup_run_performed=false")) missing.push("next_action:no_auto_followup_statement");

  if (missing.length) failuresValue.push(`human_gate.summary_missing: ${[...new Set(missing)].join(", ")}`);
  if (auditOnly) {
    const firstScreen = summaryText.split(/\r?\n/).slice(0, 24).join("\n");
    if (/## Human Gate Summary|### Why Stopped|停止在 Human Gate|需要批准后继续使用地图|must approve/i.test(firstScreen)) {
      failuresValue.push("v48.audit_only_human_gate_primary_blocking_wording");
    }
    if (!summaryText.includes("audit_only_human_gate_primary_blocking=false")) {
      failuresValue.push("v48.audit_only_human_gate_demotion_missing");
    }
  }
}

function auditDownstreamReadinessSummary(runDirValue, summaryText, failuresValue) {
  const gate = readJson(path.join(runDirValue, "completeness-gate-report.json"));
  const reasons = gate.downstream_readiness_reasons ?? [];
  if (!summaryText.includes("### Downstream Readiness Summary")) failuresValue.push("downstream_readiness.summary_missing_agent: heading");
  for (const reason of reasons) {
    const line = linesContaining(summaryText, `consumer_agent=${reason.consumer_agent}`).find((item) => item.includes("status=")) ?? "";
    if (!line) {
      failuresValue.push(`downstream_readiness.summary_missing_agent: ${reason.consumer_agent}`);
      continue;
    }
    if (!line.includes(`status=${reason.readiness}`)) failuresValue.push(`downstream_readiness.summary_missing_agent: ${reason.consumer_agent} status`);
    for (const code of reason.reason_codes ?? []) {
      if (!line.includes(code)) failuresValue.push(`downstream_readiness.summary_missing_agent: ${reason.consumer_agent} reason ${code}`);
    }
    if (reason.readiness === "blocked") {
      for (const metric of reason.required_metrics ?? []) {
        if (!line.includes(metric.metric) || !line.includes(`actual=${metric.actual}`) || !line.includes(`target=${metric.target}`)) {
          failuresValue.push(`downstream_readiness.summary_missing_agent: ${reason.consumer_agent} metric ${metric.metric}`);
        }
      }
    }
  }
}

function auditV4Summary(atlasValue, readinessValue, summaryText, failuresValue) {
  if (!atlasValue) return;
  const defaultHeadings = [
    "## Scope Mode",
    "## Project Atlas Coverage",
    "## Dispatch-Ready Modules",
    "## Claim Boundary"
  ];
  for (const heading of defaultHeadings) {
    if (!summaryText.includes(heading)) failuresValue.push(`v4.summary_missing: ${heading}`);
  }
  const explicit = atlasValue.atlas_scope?.scope_mode === "explicit_path_scope";
  const required = explicit
    ? ["## Explicit Scope Boundary", "## Deep Index Result"]
    : ["## Project Inventory", "## Batch Plan", "## First Batch Result", "## Inventory-Only Or Unknown Modules", "## Next Batch Recommendation"];
  for (const heading of required) {
    if (!summaryText.includes(heading)) failuresValue.push(`v4.summary_missing: ${heading}`);
  }
  if (atlasValue.atlas_scope?.whole_project_deep_ready !== true) {
    const forbidden = [
      /whole project is deep-ready/i,
      /the project is dispatch-ready/i,
      /all modules are dispatch-ready/i,
      /全项目.*dispatch-ready/i,
      /整个项目.*deep-ready/i
    ];
    for (const line of summaryText.split(/\r?\n/)) {
      const boundaryLine = /^\s*-\s*(forbidden|must_not_claim):/i.test(line);
      for (const pattern of forbidden) {
        if (pattern.test(line) && !boundaryLine) failuresValue.push("v4.whole_project_overclaim");
      }
    }
  }
  const deepReadyModules = (atlasValue.modules ?? []).filter((module) => module.status === "deep_ready");
  const aggregatePartialModules = (atlasValue.modules ?? []).filter((module) => module.status === "aggregate_partial");
  for (const module of deepReadyModules) {
    if (!summaryText.includes(module.module_id) || !summaryText.includes(module.path)) failuresValue.push(`v4.dispatch_ready_module_missing: ${module.module_id}`);
    const readiness = (readinessValue?.modules ?? []).find((item) => item.module_id === module.module_id);
    const allowed = (readiness?.readiness ?? []).filter((item) => item.status === "allowed").map((item) => item.consumer_agent);
    for (const agent of allowed) {
      if (!summaryText.includes(agent)) failuresValue.push(`v4.module_consumer_missing: ${module.module_id} ${agent}`);
    }
  }
  for (const module of aggregatePartialModules) {
    if (!summaryText.includes("## Aggregate-Partial Modules")) failuresValue.push("v4.aggregate_partial_section_missing");
    if (!summaryText.includes(module.module_id) || !summaryText.includes(module.path)) failuresValue.push(`v4.aggregate_partial_module_missing: ${module.module_id}`);
    const readiness = (readinessValue?.modules ?? []).find((item) => item.module_id === module.module_id);
    if ((readiness?.readiness ?? []).some((item) => item.status === "allowed")) failuresValue.push(`v4.aggregate_partial_module_allowed: ${module.module_id}`);
  }
  if (!explicit && (atlasValue.next_batch_recommendations ?? []).length) {
    for (const batch of atlasValue.next_batch_recommendations ?? []) {
      for (const scopePath of batch.paths ?? []) {
        if (!summaryText.includes(scopePath)) failuresValue.push(`v4.next_batch_missing: ${scopePath}`);
      }
    }
  }
  if (explicit && !summaryText.includes("whole_project_readiness_claimed=false")) failuresValue.push("v4.explicit_scope_boundary_missing");
}

function auditAutopilotSummary(autopilotValue, summaryText, failuresValue) {
  if (!autopilotValue) return;
  for (const literal of [
    "## Autopilot Status",
    "autopilot_enabled=true",
    `autopilot_batches_completed=${autopilotValue.batches?.length ?? 0}`,
    `autopilot_stop_reason=${autopilotValue.stop_reason}`,
    `root_atlas_total_modules=${autopilotValue.progress?.total_modules ?? 0}`,
    `map_continuation_gate=${autopilotValue.gate_classification?.map_continuation_gate?.status ?? "unknown"}`,
    `downstream_dispatch_gate=${autopilotValue.gate_classification?.downstream_dispatch_gate?.status ?? "unknown"}`,
    "## Batches Completed"
  ]) {
    if (!summaryText.includes(literal)) failuresValue.push(`v45.autopilot_summary_missing: ${literal}`);
  }
  for (const batch of autopilotValue.batches ?? []) {
    if (!summaryText.includes(`batch=${batch.batch_id}`) || !summaryText.includes(`source=${batch.source ?? "unknown"}`)) {
      failuresValue.push(`v46.batch_summary_missing: ${batch.batch_id}`);
    }
  }
}

function auditHandoffSummary(packet, manifestValue, atlasValue, summaryText, failuresValue, options = {}) {
  if (!packet) return;
  for (const literal of [
    "## Common Handoff Verdict",
    "project_handoff_packet=available",
    `common_handoff_interface=${packet.common_handoff_interface?.status}`,
    `map_build_status=${packet.map_build_status}`,
    "## Handoff Verdict",
    `whole_project_handoff_reference=${packet.whole_project_handoff_reference?.status}`,
    `whole_project_deep_ready=${packet.atlas_summary?.whole_project_deep_ready}`,
    `automated_dispatch=${packet.dispatch_policy?.automated_dispatch?.status}`,
    `context_admission_required=${packet.context_admission?.required}`,
    "next_agent_action=context_admission_then_scoped_analysis_or_scoped_deepening_request",
    "## Policy Gate",
    `policy_gate.level=${packet.policy_gate?.level}`,
    `policy_gate.scoped_readonly_dispatch=${packet.policy_gate?.scoped_readonly_dispatch}`,
    `policy_gate.global_full_depth_dispatch=${packet.policy_gate?.global_full_depth_dispatch}`,
    `policy_gate.write_or_fault_injection=${packet.policy_gate?.write_or_fault_injection}`
  ]) {
    if (!summaryText.includes(literal)) failuresValue.push(`v47.handoff_summary_missing: ${literal}`);
  }
  const firstTwelveLines = summaryText.split(/\r?\n/).slice(0, 12).join("\n");
  for (const literal of [
    "project_handoff_packet=available",
    "common_handoff_interface=ready",
    "automated_dispatch=allowed_with_policy",
    "context_admission_required=true"
  ]) {
    if (packet.common_handoff_interface?.status === "ready" && !firstTwelveLines.includes(literal)) {
      failuresValue.push(`v48.handoff_headline_missing: ${literal}`);
    }
  }
  for (const requiredClaim of ["project_handoff_packet", "common_handoff_interface", "map_build_status", "whole_project_handoff_reference", "automated_dispatch_policy", "context_admission_required", "policy_gate", "next_agent_actions"]) {
    if (!(manifestValue.allowed_claims ?? []).some((claim) => claim.claim_id === requiredClaim)) {
      failuresValue.push(`v48.manifest_handoff_claim_missing: ${requiredClaim}`);
    }
  }
  if (packet.map_build_status === "common_handoff_interface_ready" && packet.common_handoff_interface?.status !== "ready") {
    failuresValue.push("v48.map_build_status_interface_mismatch");
  }
  for (const [agent, action] of Object.entries(packet.next_agent_actions ?? {})) {
    if (!options.skipNextAgentActions && (!summaryText.includes(`consumer_agent=${agent}`) || !summaryText.includes(`next_action=${action.next_action}`))) {
      failuresValue.push(`v48.next_agent_action_missing: ${agent}`);
      failuresValue.push(`downstream_readiness.summary_missing_agent: ${agent} next_action`);
    }
    if (!(action.required_admission_checks ?? []).length) failuresValue.push(`v48.next_agent_action_checks_missing: ${agent}`);
  }
  const atlasClaim = (manifestValue.allowed_claims ?? []).find((claim) => claim.claim_id === "project_atlas_coverage");
  if (atlasValue && atlasClaim) {
    const coverage = atlasValue.coverage_summary ?? {};
    const expected = `total_modules=${coverage.total_module_count ?? 0}, deep_ready=${coverage.deep_ready_module_count ?? 0}, aggregate_partial=${coverage.aggregate_partial_module_count ?? 0}, inventory_only=${coverage.inventory_only_module_count ?? 0}, not_in_scope=${coverage.not_in_scope_module_count ?? 0}`;
    if (!String(atlasClaim.text).includes(expected)) failuresValue.push("v47.stale_manifest_project_atlas_coverage");
  }
}

function auditV49AnswerUx(packet, manifestValue, atlasValue, summaryText, failuresValue) {
  if (!packet) return;
  const firstScreen = summaryText.split(/\r?\n/).slice(0, 18).join("\n");
  const verdict = packet.compact_answer_verdict ?? {};
  const requiredFirstScreen = [
    `handoff_status=${verdict.handoff_status ?? packet.map_build_status}`,
    "handoff_packet=project-handoff-packet.json",
    `automated_dispatch=${verdict.automated_dispatch ?? packet.dispatch_policy?.automated_dispatch?.status}`,
    "context_admission_required=true",
    `whole_project_deep_ready=${verdict.whole_project_deep_ready ?? packet.atlas_summary?.whole_project_deep_ready}`,
    `global_full_depth_dispatch=${verdict.global_full_depth_dispatch ?? packet.dispatch_policy?.modes?.global_full_depth_dispatch?.status}`,
    `fault_injection_dispatch=${verdict.fault_injection_dispatch ?? packet.dispatch_policy?.modes?.fault_injection_dispatch?.status}`
  ];
  for (const literal of requiredFirstScreen) {
    if (!firstScreen.includes(literal)) failuresValue.push(`v49.compact_verdict_first_screen_missing: ${literal}`);
  }
  if (!firstScreen.includes("project-handoff-packet.json 是灰盒、白盒、黑盒的通用交接入口。")) {
    failuresValue.push("v49.handoff_packet_entrypoint_missing");
  }
  const routeBlock = sectionText(summaryText, "## Agent Handoff Routes", "## Coverage Snapshot");
  if (!routeBlock) failuresValue.push("v49.agent_routes_section_missing");
  const requiredRoutes = [
    "integration-inspector -> context_admission_then_graybox_plan",
    "code-surgeon -> context_admission_then_whitebox_analysis",
    "customer-advocate -> context_admission_then_user_flow_inventory"
  ];
  for (const route of requiredRoutes) {
    if (!routeBlock.includes(route)) failuresValue.push(`v49.agent_route_missing: ${route}`);
  }
  for (const route of packet.agent_handoff_routes ?? []) {
    const routeDetail = linesAfterContaining(routeBlock || summaryText, `${route.consumer_agent} -> ${route.next_action}`, 8);
    if (!routeDetail.includes("input_artifact=project-handoff-packet.json")) failuresValue.push(`v49.agent_route_input_missing: ${route.consumer_agent}`);
    if (!routeDetail.includes("admission=required")) failuresValue.push(`v49.agent_route_admission_missing: ${route.consumer_agent}`);
    if (!routeDetail.includes("allowed_mode=readonly/context-admission")) failuresValue.push(`v49.agent_route_allowed_mode_missing: ${route.consumer_agent}`);
    if (!routeDetail.includes("write_runner_dispatch") || !routeDetail.includes("fault_injection_dispatch")) failuresValue.push(`v49.agent_route_blocked_modes_missing: ${route.consumer_agent}`);
  }
  const routeIndex = summaryText.indexOf("## Agent Handoff Routes");
  const fullArtifactIndex = summaryText.indexOf("## Full Artifact Index");
  if (fullArtifactIndex === -1) failuresValue.push("v49.full_artifact_index_missing");
  if (routeIndex === -1 || (fullArtifactIndex !== -1 && fullArtifactIndex < routeIndex)) failuresValue.push("v49.artifact_list_before_routes");
  const firstScreenArtifactCount = artifactRefCount(firstScreen);
  if (firstScreenArtifactCount > 4) failuresValue.push(`v49.artifact_density_first_screen_count:${firstScreenArtifactCount}`);
  if (!summaryText.includes("## Full Artifact Index") || !summaryText.includes("project-handoff-packet.json#/") || !summaryText.includes("module-map.json#/")) {
    failuresValue.push("v49.full_artifact_index_incomplete");
  }
  const continuation = packet.optional_continuation ?? {};
  if ((atlasValue?.next_batch_recommendations ?? []).length || continuation.optional_continuation) {
    const optionalBlock = sectionText(summaryText, "## Optional Continuation", "## Key Handoff Artifacts");
    if (!optionalBlock) failuresValue.push("v49.optional_continuation_section_missing");
    for (const literal of [
      "optional_continuation=true",
      "does_not_block_current_handoff=true",
      "next_batch_paths=",
      "why_next="
    ]) {
      if (!optionalBlock.includes(literal)) failuresValue.push(`v49.optional_continuation_missing: ${literal}`);
    }
    if (/blocks current handoff|阻断当前 handoff|需要批准后才能使用地图/i.test(optionalBlock)) {
      failuresValue.push("v49.next_batch_blocks_current_handoff_wording");
    }
  }
  const claimIds = new Set((manifestValue.allowed_claims ?? []).map((claim) => claim.claim_id));
  for (const claimId of ["compact_answer_verdict", "agent_handoff_routes", "optional_continuation"]) {
    if (!claimIds.has(claimId)) failuresValue.push(`v49.manifest_claim_missing: ${claimId}`);
  }
}

function artifactRefCount(text) {
  const matches = text.match(/\b[\w.-]+\.(?:json|md)#?\/?/g) ?? [];
  return new Set(matches).size;
}

function auditExecutionSummary(runDirValue, validationSummaryValue, manifestValue, summaryText, failuresValue) {
  const manifestClaim = (manifestValue.allowed_claims ?? []).find((claim) => claim.claim_id === "execution_summary");
  const execution = validationSummaryValue?.execution_summary;
  if (!manifestClaim || !execution) {
    if (summaryText.includes("## Execution Summary") || /runner_completed|validate_run_completed|final_summary_validated/.test(summaryText)) {
      failuresValue.push("final_answer.execution_claim_not_allowed");
    }
    return;
  }
  if (!summaryText.includes("## Execution Summary")) failuresValue.push("final_answer.execution_claim_not_allowed: missing section");
  const truth = executionTruth(runDirValue);
  for (const [field, expected] of Object.entries(truth)) {
    const actual = execution[field];
    if (actual !== expected) {
      if (actual === true && expected === undefined) failuresValue.push(`execution_summary.truth_source_missing: ${field}`);
      else if (actual === false && expected === true) failuresValue.push(`execution_summary.field_false_negative: ${field}`);
      else if (actual === true && expected === false) failuresValue.push(`execution_summary.field_false_positive: ${field}`);
      else failuresValue.push(`execution_summary.field_mismatch: ${field}`);
    }
    if (!summaryText.includes(`${field}=${actual}`)) failuresValue.push(`final_answer.execution_claim_not_allowed: missing ${field}`);
  }
  for (const line of summaryText.split(/\r?\n/)) {
    const match = line.match(/^-\s+([A-Za-z0-9_]+)=/);
    if (!match) continue;
    const field = match[1];
    if (/^(command_completed|runner_completed|validate_run_completed|validate_run_status|final_summary_rendered|final_summary_validated|human_gate_detected|auto_followup_run_performed|adapter_input_generated)$/.test(field) && !(field in execution)) {
      failuresValue.push(`final_answer.execution_claim_not_allowed: ${field}`);
    }
  }
  if (/scoped follow-up ran|auto follow-up ran|自动续跑|已自动续跑/i.test(summaryText) && execution.auto_followup_run_performed !== true) {
    failuresValue.push("gate_resume.auto_followup_overclaim");
  }
}

function executionTruth(runDirValue) {
  const inputExists = fs.existsSync(path.join(runDirValue, "project-cartographer-input.json"));
  const runPath = path.join(runDirValue, "project-cartographer-run.json");
  const run = fs.existsSync(runPath) ? readJson(runPath) : null;
  const validationExists = fs.existsSync(path.join(runDirValue, "project-cartographer-validation-summary.json"));
  const finalSummaryPath = path.join(runDirValue, "final-answer-summary.md");
  const commandSummaryPath = path.join(runDirValue, "project-cartographer-command-summary.json");
  const commandSummary = fs.existsSync(commandSummaryPath) ? readJson(commandSummaryPath) : null;
  const humanGateExists = fs.existsSync(path.join(runDirValue, "human-gate-work-order.project-cartographer.json"));
  return {
    adapter_input_generated: inputExists,
    runner_completed: run?.status === "completed",
    validate_run_completed: validationExists,
    validate_run_status: validationExists ? "passed" : "failed",
    final_summary_rendered: true,
    final_summary_validated: false,
    human_gate_detected: humanGateExists,
    auto_followup_run_performed: humanGateExists && (commandSummary?.commands ?? []).some((command) => /create-input-from-gate-decision|run-refill-scope|scope follow-up/i.test(`${command.command} ${command.logical_step ?? ""} ${command.outputSummary ?? ""}`))
  };
}

function sectionText(text, startHeading, endHeading) {
  const start = text.indexOf(startHeading);
  if (start === -1) return "";
  const end = endHeading ? text.indexOf(endHeading, start + startHeading.length) : -1;
  return end === -1 ? text.slice(start) : text.slice(start, end);
}

function lineContaining(text, literal) {
  return text.split(/\r?\n/).find((line) => line.includes(literal)) ?? "";
}

function linesContaining(text, literal) {
  return text.split(/\r?\n/).filter((line) => line.includes(literal));
}

function linesAfterContaining(text, literal, count) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(literal));
  if (index === -1) return "";
  return lines.slice(index, index + count + 1).join("\n");
}

function auditValidationAndMetricClaims(validationSummaryValue, manifestValue, summaryText, failuresValue) {
  const metricClaimIds = new Set(["validation_summary", "quality_metrics_summary"]);
  const manifestClaimIdsValue = new Set((manifestValue.allowed_claims ?? []).map((claim) => claim.claim_id));
  const mentionsValidation = /validate_run_passed|validator_version|metrics_source_ref|validation_summary=|Quality Metrics Summary|repository_index_coverage_rate|unknown_region_rate|module_map_coverage_rate|entrypoint_detection_rate|contract_source_detection_rate|consumer_view_generation_rate|consumer_view_ref_resolution_rate/.test(summaryText);
  if (mentionsValidation && (!manifestClaimIdsValue.has("validation_summary") || !manifestClaimIdsValue.has("quality_metrics_summary") || !validationSummaryValue)) {
    failuresValue.push("final_answer.metric_claim_not_allowed");
    return;
  }
  for (const claimId of metricClaimIds) {
    if (manifestClaimIdsValue.has(claimId)) continue;
    if (summaryText.includes(`claim=${claimId}`)) failuresValue.push(`final_answer.metric_claim_not_allowed: ${claimId}`);
  }
  if (!validationSummaryValue) return;
  if (validationSummaryValue.metrics_source_ref !== "completeness-gate-report.json#/metrics") {
    failuresValue.push("final_answer.metric_claim_not_allowed: invalid metrics source");
  }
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
    const hasMetric = typeof validationSummaryValue.metrics?.[metric] === "number";
    const expectedText = hasMetric ? `${metric}=${validationSummaryValue.metrics[metric]}` : `metric_unavailable:${metric}`;
    if (!summaryText.includes(expectedText)) {
      failuresValue.push(`final_answer.metric_claim_not_allowed: missing ${expectedText}`);
    }
  }
}
