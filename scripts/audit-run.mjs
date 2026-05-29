import fs from "node:fs";
import path from "node:path";
import {
  FORBIDDEN_FINAL_ANSWER_PHRASES,
  REQUIRED_RUN_ARTIFACTS,
  jsonPointerGet,
  readJson,
  validateSchemaValue
} from "./common.mjs";
import { auditStageOwnershipManifest } from "./stage-registry-lib.mjs";

export const schemaByArtifact = {
  "project-cartographer-input.json": "project-cartographer-input.schema.json",
  "project-cartographer-run.json": "project-cartographer-run.schema.json",
  "script-trigger-audit.json": "script-trigger-audit.schema.json",
  "script-fact-pipeline-report.json": "script-fact-pipeline-report.schema.json",
  "stage-ownership-manifest.json": "stage-ownership-manifest.schema.json",
  "map-budget-report.json": "map-budget-report.schema.json",
  "llm-synthesis-boundary.json": "llm-synthesis-boundary.schema.json",
  "parser-quality-report.json": "parser-quality-report.schema.json",
  "scope-admission.json": "scope-admission.schema.json",
  "project-cartographer-command-summary.json": "command-summary.schema.json",
  "project-cartographer-source-map.json": "source-map.schema.json",
  "project-cartographer-search-trace.json": "search-trace.schema.json",
  "repository-index.json": "repository-index.schema.json",
  "project-skeleton.json": "project-skeleton.schema.json",
  "module-map.json": "module-map.schema.json",
  "entrypoint-map.json": "entrypoint-map.schema.json",
  "contract-source-index.json": "contract-source-index.schema.json",
  "data-object-index.json": "data-object-index.schema.json",
  "external-dependency-index.json": "external-dependency-index.schema.json",
  "test-asset-index.json": "test-asset-index.schema.json",
  "unknown-region-report.json": "unknown-region-report.schema.json",
  "whitebox-context-view.json": "context-view.schema.json",
  "graybox-context-view.json": "context-view.schema.json",
  "blackbox-context-view.json": "context-view.schema.json",
  "whitebox-context-admission.template.json": "context-admission-template.schema.json",
  "graybox-context-admission.template.json": "context-admission-template.schema.json",
  "blackbox-context-admission.template.json": "context-admission-template.schema.json",
  "whitebox-context-admission.json": "context-admission.schema.json",
  "graybox-context-admission.json": "context-admission.schema.json",
  "blackbox-context-admission.json": "context-admission.schema.json",
  "completeness-gate-report.json": "completeness-gate-report.schema.json",
  "project-handoff-packet.json": "project-handoff-packet.schema.json",
  "project-cartographer-final-answer-manifest.json": "final-answer-manifest.schema.json",
  "module-candidate-index.json": "module-candidate-index.schema.json",
  "module-batch-plan.json": "module-batch-plan.schema.json",
  "batch-run-ledger.json": "batch-run-ledger.schema.json",
  "project-atlas.json": "project-atlas.schema.json",
  "dispatch-readiness-by-module.json": "dispatch-readiness-by-module.schema.json",
  "atlas-merge-report.json": "atlas-merge-report.schema.json",
  "project-cartographer-validation-summary.json": "project-cartographer-validation-summary.schema.json",
  "autopilot-run-report.json": "autopilot-run-report.schema.json",
  "human-gate-work-order.project-cartographer.json": "human-gate-work-order.schema.json",
  "human-gate-decision.project-cartographer.json": "human-gate-decision.schema.json",
  "inventory-closeout-summary.json": "inventory-closeout-summary.schema.json",
  "github-mutation-audit.json": "github-mutation-audit.schema.json",
  "repository-cache-manifest.json": "repository-cache-manifest.schema.json",
  "project-cartographer-refill-response.json": "refill-response.schema.json",
  "project-cartographer-refill-diff.json": "refill-diff.schema.json",
  "deterministic-audit-report.json": "deterministic-audit-report.schema.json"
};

const VIRTUAL_SOURCE_IDS = new Set(["post-validation-artifact-source", "artifact-derived-claim"]);

export function auditRun(runDir, options = {}) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const failures = [];
  const artifacts = {};
  const required = options.requiredArtifacts ?? requiredArtifactsForRun(runDir);

  for (const name of required) {
    const file = path.join(runDir, name);
    if (!fs.existsSync(file)) {
      failures.push(`missing artifact: ${name}`);
      continue;
    }
    try {
      artifacts[name] = readJson(file);
    } catch (error) {
      failures.push(`invalid json: ${name}: ${error.message}`);
    }
  }

  for (const optional of [
    "human-gate-work-order.project-cartographer.json",
    "project-cartographer-validation-summary.json",
    "human-gate-decision.project-cartographer.json",
    "inventory-closeout-summary.json",
    "github-mutation-audit.json",
    "repository-cache-manifest.json",
    "project-cartographer-refill-response.json",
    "project-cartographer-refill-diff.json",
    "deterministic-audit-report.json",
    "autopilot-run-report.json"
  ]) {
    const file = path.join(runDir, optional);
    if (fs.existsSync(file)) artifacts[optional] = readJson(file);
  }

  for (const [artifactName, schemaName] of Object.entries(schemaByArtifact)) {
    const artifact = artifacts[artifactName];
    if (!artifact) continue;
    const schemaPath = path.join(root, "schemas", schemaName);
    if (!fs.existsSync(schemaPath)) {
      failures.push(`missing schema for ${artifactName}: ${schemaName}`);
      continue;
    }
    try {
      failures.push(...validateSchemaValue(artifact, readJson(schemaPath), artifactName));
    } catch (error) {
      failures.push(`schema validation error for ${artifactName}: ${error.message}`);
    }
  }

  for (const [name, artifact] of Object.entries(artifacts)) {
    for (const field of ["artifact_type", "schema_version", "run_id"]) {
      if (!artifact || typeof artifact[field] !== "string" || !artifact[field]) failures.push(`${name} missing ${field}`);
    }
    if (!artifact || typeof artifact.created_at !== "string" || !artifact.created_at) failures.push(`artifact.created_at_missing: ${name}`);
  }

  auditRefs(artifacts, failures);
  auditCommandProtocol(artifacts, failures);
  auditSemanticEnums(artifacts, failures);
  auditDeepEnrichment(artifacts, failures);
  auditMetrics(artifacts, failures);
  auditLargeProjectGateSemantics(artifacts, failures);
  auditDownstreamReadinessReasons(artifacts, failures);
  auditStageAndHandoffContracts(artifacts, failures);
  auditRefillDiff(artifacts, failures);
  auditRepositoryCache(artifacts, failures);
  auditManifest(artifacts, failures);
  auditScriptTriggerAudit(artifacts, failures);
  auditScriptFactPipeline(artifacts, failures);
  auditStageOwnershipManifest(artifacts, failures);
  auditMapBudgetReport(artifacts, failures);
  auditLlmSynthesisBoundary(artifacts, failures);
  auditParserQualityReport(artifacts, failures);
  auditHumanGateV2(artifacts, failures);
  auditGateResumeUxV3(artifacts, failures);
  auditScopeRecommendations(artifacts, failures);
  auditV4Artifacts(artifacts, failures);
  auditHandoffPacketV47(artifacts, failures);

  return { failures, artifacts };
}

function auditGateResumeUxV3(artifacts, failures) {
  const workOrder = artifacts["human-gate-work-order.project-cartographer.json"];
  if (!workOrder) return;
  const template = workOrder.resume_command_template;
  if (!template) {
    failures.push("gate_resume.resume_template_missing");
    return;
  }
  if (String(template).includes("\n") || String(template).includes("\r")) failures.push("gate_resume.resume_template_not_copy_safe");
  if (!String(template).startsWith("node scripts/create-input-from-gate-decision.mjs ")) failures.push("gate_resume.resume_template_not_copy_safe");
  if (!String(template).includes("<previous-run-dir>") || !String(template).includes("<human-gate-decision.json>")) failures.push("gate_resume.resume_template_not_copy_safe");
  if (/[>]{1,2}\s*(\/|[A-Za-z]:|target|src|frontend|service)/.test(String(template))) failures.push("gate_resume.resume_template_unsafe");
  if (!workOrder.operator_decision_schema_ref || !String(workOrder.operator_decision_schema_ref).includes("schemas/human-gate-decision.schema.json")) {
    failures.push("gate_resume.resume_template_not_copy_safe");
  }
}

function auditDownstreamReadinessReasons(artifacts, failures) {
  const gate = artifacts["completeness-gate-report.json"];
  const run = artifacts["project-cartographer-run.json"];
  if (!gate || !run) return;
  const requested = run.consumer_agents ?? [];
  const reasons = gate.downstream_readiness_reasons ?? [];
  const byAgent = new Map(reasons.map((reason) => [reason.consumer_agent, reason]));
  for (const agent of requested) {
    if (!byAgent.has(agent)) failures.push(`downstream_readiness.reason_mismatch: missing ${agent}`);
  }
  if (byAgent.size !== reasons.length) failures.push("downstream_readiness.reason_mismatch: duplicate consumer reason");
  for (const reason of reasons) {
    if (!requested.includes(reason.consumer_agent)) failures.push(`downstream_readiness.reason_mismatch: unrequested ${reason.consumer_agent}`);
    if (!["allowed", "blocked", "inventory_only"].includes(reason.readiness)) failures.push(`downstream_readiness.reason_mismatch: invalid readiness ${reason.readiness}`);
    const listedAllowed = (gate.allowed_consumer_agents ?? []).includes(reason.consumer_agent);
    if (listedAllowed && reason.readiness !== "allowed") failures.push(`downstream_readiness.reason_mismatch: ${reason.consumer_agent} allowed but reason=${reason.readiness}`);
    if (!listedAllowed && reason.readiness === "allowed") failures.push(`downstream_readiness.reason_mismatch: ${reason.consumer_agent} reason allowed but not listed`);
    for (const ref of reason.artifact_refs ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`downstream_readiness.reason_mismatch: ${reason.consumer_agent} ${ref}`);
    }
  }
}

function auditLargeProjectGateSemantics(artifacts, failures) {
  const gate = artifacts["completeness-gate-report.json"];
  if (!gate) return;
  if (gate.scope_classification === "large_project" && gate.status !== "complete_enough_for_dispatch" && gate.status !== "inventory_only") {
    const gaps = gate.blocking_gaps ?? [];
    const sizeOnlyGap = gaps.find((gap) => gap.metric === "scope_is_large_project");
    if (sizeOnlyGap || gaps.length === 0 || gaps.every((gap) => gap.metric === "scope_is_large_project")) {
      failures.push("large_project.blocked_by_size_only");
    }
  }
  const allowedGapKinds = new Set(["quality_metric", "permission", "unknown_impact", "scope_ambiguity", "budget"]);
  for (const gap of gate.blocking_gaps ?? []) {
    if (!allowedGapKinds.has(gap.blocking_gap_kind)) failures.push(`large_project.blocked_by_size_only: invalid blocking_gap_kind ${gap.blocking_gap_kind ?? "missing"}`);
  }
  const allowedReadiness = new Set(["inventory_ready", "map_ready", "scope_ready", "dispatch_ready", "blocked"]);
  if (!allowedReadiness.has(gate.index_readiness)) failures.push(`large_project.blocked_by_size_only: invalid index_readiness ${gate.index_readiness}`);
  if (gate.scope_classification === "large_project" && !gate.large_project_strategy) {
    failures.push("large_project.blocked_by_size_only: missing large_project_strategy");
  }
}

function auditHumanGateV2(artifacts, failures) {
  const workOrder = artifacts["human-gate-work-order.project-cartographer.json"];
  if (!workOrder) return;
  const allowedDecisions = workOrder.allowed_decisions ?? [];
  if (workOrder.severity === "gate_required" && !workOrder.recommended_decision) {
    failures.push("human_gate.recommended_decision_missing");
  }
  if (workOrder.recommended_decision && !allowedDecisions.includes(workOrder.recommended_decision)) {
    failures.push(`human_gate.decision_not_allowed: recommended_decision ${workOrder.recommended_decision}`);
  }
  if (workOrder.recommended_next_action?.decision && workOrder.recommended_next_action.decision !== workOrder.recommended_decision) {
    failures.push(`human_gate.decision_not_allowed: recommended_next_action ${workOrder.recommended_next_action.decision}`);
  }

  const matrix = workOrder.decision_matrix ?? [];
  const matrixDecisions = matrix.map((item) => item.decision);
  const uniqueMatrixDecisions = new Set(matrixDecisions);
  if (matrixDecisions.length !== uniqueMatrixDecisions.size) {
    failures.push("human_gate.decision_matrix_incomplete: duplicate decisions");
  }
  for (const decision of matrixDecisions) {
    if (!allowedDecisions.includes(decision)) failures.push(`human_gate.decision_not_allowed: decision_matrix ${decision}`);
  }
  const coversAllowed = allowedDecisions.length === uniqueMatrixDecisions.size
    && allowedDecisions.every((decision) => uniqueMatrixDecisions.has(decision));
  if (!coversAllowed) {
    failures.push("human_gate.decision_matrix_incomplete: allowed decisions not fully covered");
  }
  for (const item of matrix) {
    if (!item.effect || !item.risk || !item.next_action) failures.push(`human_gate.decision_matrix_incomplete: ${item.decision ?? "unknown"} missing effect/risk/next_action`);
  }

  const recommendedPaths = new Set(workOrder.recommended_scope_paths ?? []);
  for (const reason of workOrder.recommended_scope_path_rank_reasons ?? []) {
    if (!recommendedPaths.has(reason.path)) failures.push(`human_gate.decision_matrix_incomplete: rank reason path not recommended ${reason.path}`);
  }
}

function auditScopeRecommendations(artifacts, failures) {
  const workOrder = artifacts["human-gate-work-order.project-cartographer.json"];
  if (!workOrder) return;
  const recommendedPaths = workOrder.recommended_scope_paths ?? [];
  const rankReasons = workOrder.recommended_scope_path_rank_reasons ?? [];
  if (!recommendedPaths.length && workOrder.severity === "gate_required") failures.push("scope_recommendation.unresolved_path: missing recommendations");
  const reasonByPath = new Map(rankReasons.map((item) => [item.path, item]));
  for (const [index, scopePath] of recommendedPaths.entries()) {
    if (!scopePath || scopePath.startsWith("/") || scopePath.includes("..")) failures.push(`scope_recommendation.unresolved_path: ${scopePath}`);
    if (!scopeRecommendationPathResolves(artifacts, scopePath)) failures.push(`scope_recommendation.unresolved_path: ${scopePath}`);
    const reason = reasonByPath.get(scopePath);
    if (!reason || reason.rank !== index + 1 || !(reason.reasons ?? []).length || !(reason.artifact_refs ?? []).length) {
      failures.push(`scope_recommendation.rank_reason_missing: ${scopePath}`);
    }
    for (const ref of reason?.artifact_refs ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`scope_recommendation.rank_reason_missing: ${scopePath} ${ref}`);
    }
  }
  auditScopeRecommendationV3(artifacts, workOrder, failures);
}

function auditScopeRecommendationV3(artifacts, workOrder, failures) {
  const recommendedPaths = workOrder.recommended_scope_paths ?? [];
  if (!recommendedPaths.length) return;
  const validStrategies = new Set(["non_overlapping_top_n", "overlap_allowed_with_reason", "fallback_structural_density"]);
  if (!validStrategies.has(workOrder.scope_recommendation_strategy)) failures.push(`scope_recommendation.strategy_invalid: ${workOrder.scope_recommendation_strategy}`);
  const impactByPath = new Map((workOrder.scope_path_metric_impacts ?? []).map((item) => [item.path, item]));
  for (const scopePath of recommendedPaths) {
    const impact = impactByPath.get(scopePath);
    if (!impact || !(impact.expected_metric_impacts ?? []).length) failures.push(`scope_recommendation.metric_impact_missing: ${scopePath}`);
    for (const basis of impact?.impact_basis ?? []) {
      if (!allowedScopeImpactBasis().has(basis.basis)) failures.push(`scope_recommendation.metric_impact_basis_invalid: ${scopePath} ${basis.basis}`);
      if (!Number.isFinite(basis.candidate_count) || basis.candidate_count <= 0 || !(basis.artifact_refs ?? []).length) {
        failures.push(`scope_recommendation.metric_impact_missing: ${scopePath}`);
      }
      for (const ref of basis.artifact_refs ?? []) {
        const resolved = resolveArtifactRef(artifacts, ref);
        if (!resolved.ok) failures.push(`scope_recommendation.metric_impact_missing: ${scopePath} ${ref}`);
      }
    }
  }
  const overlapAnalysis = workOrder.scope_path_overlap_analysis;
  if (!overlapAnalysis || typeof overlapAnalysis.top_n_has_parent_child_overlap !== "boolean") {
    failures.push("scope_recommendation.overlap_analysis_missing");
    return;
  }
  const overlapPairs = [];
  for (const [index, left] of recommendedPaths.entries()) {
    for (const right of recommendedPaths.slice(index + 1)) {
      if (isPathUnder(left, right) || isPathUnder(right, left)) overlapPairs.push([left, right]);
    }
  }
  if (overlapPairs.length && workOrder.scope_recommendation_strategy !== "overlap_allowed_with_reason") {
    failures.push("scope_recommendation.unjustified_overlap");
  }
  if (overlapPairs.length && !((overlapAnalysis.overlap_pairs ?? []).length >= overlapPairs.length)) {
    failures.push("scope_recommendation.overlap_reason_missing");
  }
  for (const removed of overlapAnalysis.removed_candidates ?? []) {
    if (!removed.path || !removed.removed_because || !(removed.selected_path || removed.selected_more_specific_path)) {
      failures.push("scope_recommendation.overlap_reason_missing");
    }
  }
}

function allowedScopeImpactBasis() {
  return new Set([
    "entrypoint_candidate_count_gt_zero",
    "contract_source_candidate_count_gt_zero",
    "data_object_candidate_count_gt_zero",
    "external_dependency_candidate_count_gt_zero",
    "unknown_region_overlap_true",
    "requested_graybox_scope_match",
    "requested_whitebox_scope_match",
    "requested_blackbox_scope_match"
  ]);
}

function scopeRecommendationPathResolves(artifacts, scopePath) {
  const indexedRoots = artifacts["repository-index.json"]?.indexed_roots ?? [];
  const unknowns = artifacts["unknown-region-report.json"]?.unknown_regions ?? [];
  return indexedRoots.some((root) => root.path !== "." && (root.path === scopePath || isPathUnder(scopePath, root.path)))
    || unknowns.some((unknown) => unknown.path === scopePath || (unknown.path !== "." && (isPathUnder(unknown.path, scopePath) || isPathUnder(scopePath, unknown.path))));
}

function isPathUnder(rel, rootPath) {
  return rootPath === "." || rel === rootPath || String(rel).startsWith(`${rootPath}/`);
}

function auditRefs(artifacts, failures) {
  const commandSummary = artifacts["project-cartographer-command-summary.json"];
  const sourceMap = artifacts["project-cartographer-source-map.json"];
  const searchTrace = artifacts["project-cartographer-search-trace.json"];
  const commandIds = new Set(commandSummary?.commands?.map((command) => command.command_id) ?? []);
  const sourceIds = new Set(sourceMap?.source_refs?.map((source) => source.source_ref_id) ?? []);

  for (const command of commandSummary?.commands ?? []) {
    if (!command.logical_step) failures.push(`command missing logical_step: ${command.command_id}`);
    if (!command.command) failures.push(`command missing command text: ${command.command_id}`);
    if (!Array.isArray(command.artifact_refs)) failures.push(`command artifact_refs must be array: ${command.command_id}`);
  }

  for (const source of sourceMap?.source_refs ?? []) {
    if (!commandIds.has(source.command_ref)) failures.push(`command_ref.unresolved: ${source.source_ref_id} -> ${source.command_ref}`);
    if (!source.path) failures.push(`source ref missing path: ${source.source_ref_id}`);
    if (!source.evidence_type) failures.push(`source ref missing evidence_type: ${source.source_ref_id}`);
  }

  const selectedSourceRefs = new Set((searchTrace?.searches ?? []).flatMap((search) => search.selected_source_refs ?? []));
  for (const source of sourceMap?.source_refs ?? []) {
    if (source.evidence_type === "source_read" && selectedSourceRefs.has(source.source_ref_id)) {
      failures.push(`source_ref.overclaimed_read: ${source.source_ref_id}`);
    }
  }
  for (const search of searchTrace?.searches ?? []) {
    if (!commandIds.has(search.command_ref)) failures.push(`command_ref.unresolved: ${search.search_id} -> ${search.command_ref}`);
    for (const sourceRef of search.selected_source_refs ?? []) {
      if (!sourceIds.has(sourceRef)) failures.push(`source_ref.unresolved: ${search.search_id} -> ${sourceRef}`);
    }
  }

  checkConfidenceRefs(artifacts["project-skeleton.json"]?.roots ?? [], "project-skeleton roots", sourceIds, failures);
  checkConfidenceRefs(artifacts["module-map.json"]?.modules ?? [], "module-map modules", sourceIds, failures);
  checkConfidenceRefs(artifacts["entrypoint-map.json"]?.entrypoints ?? [], "entrypoint-map entrypoints", sourceIds, failures);
  checkConfidenceRefs(artifacts["contract-source-index.json"]?.contract_sources ?? [], "contract-source-index contracts", sourceIds, failures);
  checkConfidenceRefs(artifacts["data-object-index.json"]?.data_objects ?? [], "data-object-index data objects", sourceIds, failures);
  checkConfidenceRefs(artifacts["external-dependency-index.json"]?.external_dependencies ?? [], "external-dependency-index dependencies", sourceIds, failures);
  checkConfidenceRefs(artifacts["test-asset-index.json"]?.test_assets ?? [], "test-asset-index tests", sourceIds, failures);

  for (const viewName of ["whitebox-context-view.json", "graybox-context-view.json", "blackbox-context-view.json"]) {
    const view = artifacts[viewName];
    for (const ref of view?.map_artifact_refs ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`consumer_view.ref_unresolved: ${viewName} ${ref}: ${resolved.reason}`);
    }
    const entrypointIds = new Set(artifacts["entrypoint-map.json"]?.entrypoints?.map((item) => item.entrypoint_id) ?? []);
    const contractIds = new Set(artifacts["contract-source-index.json"]?.contract_sources?.map((item) => item.contract_id) ?? []);
    const dataObjectIds = new Set(artifacts["data-object-index.json"]?.data_objects?.map((item) => item.data_object_id) ?? []);
    const dependencyIds = new Set(artifacts["external-dependency-index.json"]?.external_dependencies?.map((item) => item.dependency_id) ?? []);
    for (const id of view?.selected_entrypoints ?? []) if (!entrypointIds.has(id)) failures.push(`consumer_view.entrypoint_ref_unresolved: ${viewName} ${id}`);
    for (const id of view?.selected_contract_sources ?? []) if (!contractIds.has(id)) failures.push(`consumer_view.contract_ref_unresolved: ${viewName} ${id}`);
    for (const id of view?.selected_data_objects ?? []) if (!dataObjectIds.has(id)) failures.push(`consumer_view.data_object_ref_unresolved: ${viewName} ${id}`);
    for (const id of view?.selected_external_dependencies ?? []) if (!dependencyIds.has(id)) failures.push(`consumer_view.external_dependency_ref_unresolved: ${viewName} ${id}`);
  }

  for (const admissionName of requestedConsumerArtifactNames(artifacts).admissions) {
    const admission = artifacts[admissionName];
    if (!admission) {
      failures.push(`context_admission.required_but_missing: ${admissionName}`);
      continue;
    }
    const resolvedView = resolveArtifactRef(artifacts, admission.view_ref);
    if (!resolvedView.ok) failures.push(`context_admission.view_ref_unresolved: ${admissionName} ${admission.view_ref}: ${resolvedView.reason}`);
    for (const ref of admission.required_refs_checked ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`context_admission.required_ref_unresolved: ${admissionName} ${ref}: ${resolved.reason}`);
    }
    if ((admission.unresolved_refs ?? []).length && ["accepted", "accepted_with_unknowns"].includes(admission.decision)) {
      failures.push(`context_admission.unresolved_refs_accepted: ${admissionName}`);
    }
  }
}

function requiredArtifactsForRun(runDir) {
  const inputFile = path.join(runDir, "project-cartographer-input.json");
  if (!fs.existsSync(inputFile)) return REQUIRED_RUN_ARTIFACTS;
  let requested = ["code-surgeon", "integration-inspector", "customer-advocate"];
  try {
    const input = readJson(inputFile);
    if (input.consumer_agents?.length) requested = input.consumer_agents;
    const v4Required = ["auto_batched_project_scope", "explicit_path_scope"].includes(input.scope?.scope_mode) || input.batch_policy || input.atlas_policy
      ? [
          "module-candidate-index.json",
          "module-batch-plan.json",
          "batch-run-ledger.json",
          "project-atlas.json",
          "dispatch-readiness-by-module.json",
          "atlas-merge-report.json",
          "project-handoff-packet.json"
        ]
      : [];
    const byAgent = consumerArtifactSetByAgent();
    const allowedConsumerArtifacts = new Set(requested.flatMap((agent) => Object.values(byAgent[agent] ?? {})));
    return [...REQUIRED_RUN_ARTIFACTS.filter((artifactName) => {
      const isConsumerArtifact = Object.values(byAgent).some((set) => Object.values(set).includes(artifactName));
      return !isConsumerArtifact || allowedConsumerArtifacts.has(artifactName);
    }), ...v4Required];
  } catch {
    return REQUIRED_RUN_ARTIFACTS;
  }
}

function requestedConsumerArtifactNames(artifacts) {
  const requested = artifacts["project-cartographer-run.json"]?.consumer_agents?.length
    ? artifacts["project-cartographer-run.json"].consumer_agents
    : artifacts["project-cartographer-input.json"]?.consumer_agents?.length
      ? artifacts["project-cartographer-input.json"].consumer_agents
      : ["code-surgeon", "integration-inspector", "customer-advocate"];
  const byAgent = consumerArtifactSetByAgent();
  return {
    views: requested.map((agent) => byAgent[agent]?.view).filter(Boolean),
    templates: requested.map((agent) => byAgent[agent]?.template).filter(Boolean),
    admissions: requested.map((agent) => byAgent[agent]?.admission).filter(Boolean)
  };
}

function consumerArtifactSetByAgent() {
  return {
    "code-surgeon": {
      view: "whitebox-context-view.json",
      template: "whitebox-context-admission.template.json",
      admission: "whitebox-context-admission.json"
    },
    "integration-inspector": {
      view: "graybox-context-view.json",
      template: "graybox-context-admission.template.json",
      admission: "graybox-context-admission.json"
    },
    "customer-advocate": {
      view: "blackbox-context-view.json",
      template: "blackbox-context-admission.template.json",
      admission: "blackbox-context-admission.json"
    }
  };
}

function auditCommandProtocol(artifacts, failures) {
  const run = artifacts["project-cartographer-run.json"];
  const commandSummary = artifacts["project-cartographer-command-summary.json"];
  const logicalSteps = new Set(commandSummary?.commands?.map((command) => command.logical_step) ?? []);
  const standardSteps = [
    "cmd.scope.001",
    "cmd.scope.002",
    "cmd.index.001",
    "cmd.index.002",
    "cmd.index.003",
    "cmd.index.004",
    "cmd.index.005",
    "cmd.module.001",
    "cmd.entry.001",
    "cmd.contract.001",
    "cmd.data.001",
    "cmd.test.001"
  ];
  for (const step of standardSteps) {
    if (!logicalSteps.has(step)) failures.push(`command_protocol.missing_step: ${step}`);
  }
  if (run?.index_depth === "deep") {
    for (const step of ["cmd.deep.001", "cmd.deep.002", "cmd.deep.003", "cmd.deep.004", "cmd.deep.005", "cmd.deep.006"]) {
      if (!logicalSteps.has(step)) failures.push(`command_protocol.missing_deep_step: ${step}`);
    }
  }
}

function auditDeepEnrichment(artifacts, failures) {
  const run = artifacts["project-cartographer-run.json"];
  if (run?.index_depth !== "deep") return;
  const views = ["whitebox-context-view.json", "graybox-context-view.json", "blackbox-context-view.json"].map((name) => artifacts[name]).filter(Boolean);
  if (!views.length || views.some((view) => !view.deep_enrichment)) failures.push("parser.coverage_low: deep_enrichment missing from consumer views");
  const graybox = artifacts["graybox-context-view.json"];
  if ((graybox?.deep_enrichment?.consumer_ref_enrichment?.length ?? 0) === 0) failures.push("parser.coverage_low: graybox consumer enrichment missing");
  const highImpactUnknowns = artifacts["unknown-region-report.json"]?.unknown_regions?.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact)) ?? [];
  for (const unknown of highImpactUnknowns) {
    if (unknown.deep_resolution_status !== "targeted_read_completed") failures.push(`parser.coverage_low: high-impact unknown not targeted-read ${unknown.unknown_id}`);
    if (!(unknown.source_refs ?? []).length) failures.push(`confidence.source_ref_missing: high-impact unknown ${unknown.unknown_id}`);
  }
}

function auditSemanticEnums(artifacts, failures) {
  const enums = {
    root_type: new Set(["service", "app", "package", "library", "infra", "docs", "unknown"]),
    module_type: new Set(["service", "app", "package", "library", "infra", "unknown"]),
    entrypoint_type: new Set(["http_api", "page_route", "cli", "worker", "message_handler", "cron", "controller", "unknown"]),
    contract_type: new Set(["openapi", "proto", "route_schema", "zod_schema", "type_definition", "inferred", "unknown"]),
    object_type: new Set(["domain_model", "db_model", "api_dto", "event_payload", "config", "unknown"]),
    dependency_type: new Set(["database", "queue", "payment_provider", "kubernetes_api", "object_storage", "third_party_api", "unknown"]),
    test_type: new Set(["unit", "integration", "e2e", "fixture", "mock", "unknown"]),
    unknown_type: new Set(["unreadable", "too_large", "generated_uncertain", "domain_uncertain", "parser_missing", "skipped_by_scope"]),
    estimated_impact: new Set(["none", "low", "medium", "high", "blocking"]),
    required_resolution: new Set(["exclude", "deep_index", "human_domain_label", "parser_support", "scope_narrowing"]),
    consumer_agent: new Set(["code-surgeon", "integration-inspector", "customer-advocate"])
  };
  for (const root of artifacts["project-skeleton.json"]?.roots ?? []) {
    checkEnum(root.root_type, enums.root_type, "project_skeleton.root_type_invalid", root.root_id, failures);
    checkConfidence(root.confidence, `project-skeleton ${root.root_id}`, failures);
  }
  for (const module of artifacts["module-map.json"]?.modules ?? []) {
    checkEnum(module.module_type, enums.module_type, "module_map.module_type_invalid", module.module_id, failures);
    checkConfidence(module.confidence, `module-map ${module.module_id}`, failures);
    for (const candidate of module.domain_candidates ?? []) checkConfidence(candidate.confidence, `domain candidate ${candidate.label}`, failures);
  }
  for (const entrypoint of artifacts["entrypoint-map.json"]?.entrypoints ?? []) {
    checkEnum(entrypoint.entrypoint_type, enums.entrypoint_type, "entrypoint_map.entrypoint_type_invalid", entrypoint.entrypoint_id, failures);
    checkConfidence(entrypoint.confidence, `entrypoint-map ${entrypoint.entrypoint_id}`, failures);
  }
  for (const contract of artifacts["contract-source-index.json"]?.contract_sources ?? []) {
    checkEnum(contract.contract_type, enums.contract_type, "contract_source.contract_type_invalid", contract.contract_id, failures);
    for (const agent of contract.consumer_agents ?? []) checkEnum(agent, enums.consumer_agent, "contract_source.consumer_agent_invalid", contract.contract_id, failures);
    checkConfidence(contract.confidence, `contract-source ${contract.contract_id}`, failures);
  }
  for (const object of artifacts["data-object-index.json"]?.data_objects ?? []) {
    checkEnum(object.object_type, enums.object_type, "data_object.object_type_invalid", object.data_object_id, failures);
    checkConfidence(object.confidence, `data-object ${object.data_object_id}`, failures);
  }
  for (const dependency of artifacts["external-dependency-index.json"]?.external_dependencies ?? []) {
    checkEnum(dependency.dependency_type, enums.dependency_type, "external_dependency.dependency_type_invalid", dependency.dependency_id, failures);
    checkConfidence(dependency.confidence, `external-dependency ${dependency.dependency_id}`, failures);
  }
  for (const test of artifacts["test-asset-index.json"]?.test_assets ?? []) {
    checkEnum(test.test_type, enums.test_type, "test_asset.test_type_invalid", test.test_asset_id, failures);
    checkConfidence(test.confidence, `test-asset ${test.test_asset_id}`, failures);
  }
  for (const unknown of artifacts["unknown-region-report.json"]?.unknown_regions ?? []) {
    checkEnum(unknown.unknown_type, enums.unknown_type, "unknown_region.unknown_type_invalid", unknown.unknown_id, failures);
    checkEnum(unknown.estimated_impact, enums.estimated_impact, "unknown_region.estimated_impact_invalid", unknown.unknown_id, failures);
    checkEnum(unknown.required_resolution, enums.required_resolution, "unknown_region.required_resolution_invalid", unknown.unknown_id, failures);
    for (const agent of unknown.affected_consumer_agents ?? []) checkEnum(agent, enums.consumer_agent, "unknown_region.consumer_agent_invalid", unknown.unknown_id, failures);
  }
  for (const viewName of ["whitebox-context-view.json", "graybox-context-view.json", "blackbox-context-view.json"]) {
    const view = artifacts[viewName];
    if (view) checkEnum(view.consumer_agent, enums.consumer_agent, "consumer_view.consumer_agent_invalid", viewName, failures);
  }
}

function checkEnum(value, allowed, code, label, failures) {
  if (!allowed.has(value)) failures.push(`${code}: ${label} -> ${value}`);
}

function checkConfidence(value, label, failures) {
  if (typeof value !== "number" || value < 0 || value > 1) failures.push(`confidence.range_invalid: ${label} -> ${value}`);
}

function auditMetrics(artifacts, failures) {
  const gate = artifacts["completeness-gate-report.json"];
  if (!gate) return;
  const recomputed = recomputeMetrics(artifacts);
  for (const [metric, value] of Object.entries(recomputed)) {
    if (typeof gate.metrics?.[metric] !== "number") {
      failures.push(`missing metric: ${metric}`);
      continue;
    }
    if (Math.abs(gate.metrics[metric] - value) > 0.0001) {
      failures.push(`metric mismatch: ${metric} expected ${value} got ${gate.metrics[metric]}`);
    }
  }
  if (gate.status !== "complete_enough_for_dispatch" && gate.status !== "inventory_only" && !artifacts["human-gate-work-order.project-cartographer.json"]) {
    const packet = artifacts["project-handoff-packet.json"];
    const policyAllowsContextAdmission = packet?.policy_gate?.level !== "hard_stop"
      && packet?.dispatch_policy?.modes?.context_admission_only?.status === "allowed";
    if (!policyAllowsContextAdmission) failures.push("human_gate.required_but_missing");
  }
}

function auditV4Artifacts(artifacts, failures) {
  const input = artifacts["project-cartographer-input.json"];
  const isV4 = ["auto_batched_project_scope", "explicit_path_scope"].includes(input?.scope?.scope_mode) || input?.batch_policy || input?.atlas_policy;
  if (!isV4) return;
  const batchPlan = artifacts["module-batch-plan.json"];
  const ledger = artifacts["batch-run-ledger.json"];
  const atlas = artifacts["project-atlas.json"];
  const readiness = artifacts["dispatch-readiness-by-module.json"];
  const merge = artifacts["atlas-merge-report.json"];
  if (!batchPlan) failures.push("v4.module_batch_plan_missing");
  if (!ledger) failures.push("v4.batch_run_ledger_missing");
  if (!atlas) failures.push("v4.project_atlas_missing");
  if (!readiness) failures.push("v4.dispatch_readiness_by_module_missing");
  if (!merge) failures.push("v4.atlas_merge_report_missing");
  if (!batchPlan || !ledger || !atlas || !readiness || !merge) return;

  const firstBatch = batchPlan.selected_batches?.[0];
  const policy = batchPlan.batch_policy ?? {};
  if (!firstBatch?.paths?.length) failures.push("v4.first_batch_missing");
  if (input.scope?.scope_mode === "auto_batched_project_scope") {
    if ((firstBatch.paths ?? []).length < policy.min_batch_size || (firstBatch.paths ?? []).length > policy.max_batch_size) failures.push("v4.first_batch_size_invalid");
    if (ledger.first_batch_auto_run !== true) failures.push("v4.auto_first_batch_not_recorded");
  }
  if (input.scope?.scope_mode === "explicit_path_scope") {
    const requested = input.scope?.scope_paths ?? [];
    for (const requestedPath of requested) {
      if (!(firstBatch.paths ?? []).includes(requestedPath)) failures.push(`v4.explicit_scope_not_preserved: ${requestedPath}`);
    }
  }
  const inventoryIndex = (ledger.events ?? []).findIndex((event) => event.event_type === "project_inventory_completed");
  const deepIndex = (ledger.events ?? []).findIndex((event) => String(event.event_type ?? "").startsWith("batch_deep_index"));
  if (inventoryIndex < 0 || deepIndex < 0 || inventoryIndex > deepIndex) failures.push("v4.full_inventory_not_before_deep");
  if (merge.merge_status !== "passed") failures.push(`v4.atlas_merge_failed: ${merge.merge_status}`);
  const moduleStatuses = new Set(["deep_ready", "aggregate_partial", "inventory_only", "unknown", "blocked", "excluded", "not_in_scope"]);
  const atlasModules = atlas.modules ?? [];
  const seen = new Set();
  for (const module of atlasModules) {
    if (!module.module_id || seen.has(module.module_id)) failures.push(`v4.module_status_invalid: duplicate ${module.module_id}`);
    seen.add(module.module_id);
    if (!moduleStatuses.has(module.status)) failures.push(`v4.module_status_invalid: ${module.module_id} ${module.status}`);
  }
  if (atlas.atlas_scope?.whole_project_deep_ready === true && atlasModules.some((module) => module.status !== "deep_ready" && module.status !== "excluded")) {
    failures.push("v4.whole_project_deep_ready_overclaim");
  }
  const readinessByModule = new Map((readiness.modules ?? []).map((module) => [module.module_id, module]));
  for (const module of atlasModules) {
    const item = readinessByModule.get(module.module_id);
    if (!item) failures.push(`v4.module_readiness_missing: ${module.module_id}`);
    for (const reason of item?.readiness ?? []) {
      if (module.status !== "deep_ready" && reason.status === "allowed") failures.push(`v4.inventory_module_allowed: ${module.module_id}`);
      if (module.status === "deep_ready" && reason.status !== "allowed") failures.push(`v4.deep_module_not_allowed: ${module.module_id} ${reason.consumer_agent}`);
    }
  }
}

function auditHandoffPacketV47(artifacts, failures) {
  const packet = artifacts["project-handoff-packet.json"];
  if (!packet) return;
  const atlas = artifacts["project-atlas.json"];
  const gate = artifacts["completeness-gate-report.json"];
  const manifest = artifacts["project-cartographer-final-answer-manifest.json"];
  if (atlas) {
    const coverage = atlas.coverage_summary ?? {};
    const summary = packet.module_state_summary ?? {};
    if (summary.total_modules !== coverage.total_module_count) failures.push("v47.handoff_module_state_mismatch: total_modules");
    if (summary.deep_ready !== coverage.deep_ready_module_count) failures.push("v47.handoff_module_state_mismatch: deep_ready");
    if (summary.aggregate_partial !== coverage.aggregate_partial_module_count) failures.push("v47.handoff_module_state_mismatch: aggregate_partial");
    if (summary.inventory_only !== coverage.inventory_only_module_count) failures.push("v47.handoff_module_state_mismatch: inventory_only");
  }
  if (packet.whole_project_handoff_reference?.status !== "available" && atlas?.atlas_scope?.whole_project_inventory === true) {
    failures.push("v47.whole_project_handoff_reference_unavailable");
  }
  if (atlas?.atlas_scope?.whole_project_inventory === true && packet.common_handoff_interface?.status !== "ready" && packet.policy_gate?.level !== "hard_stop") {
    failures.push("v48.common_handoff_interface_not_ready");
  }
  if (packet.common_handoff_interface?.status === "ready" && packet.map_build_status !== "common_handoff_interface_ready") {
    failures.push("v48.map_build_status_not_common_interface_ready");
  }
  for (const [name, ref] of Object.entries(packet.common_handoff_interface?.primary_artifact_refs ?? {})) {
    const artifactName = String(ref).split("#")[0];
    if (!artifacts[artifactName]) failures.push(`v48.common_handoff_ref_missing: ${name}`);
  }
  if (packet.context_admission?.required !== true) failures.push("v47.context_admission_not_required");
  const modes = packet.dispatch_policy?.modes ?? {};
  if (modes.write_runner_dispatch?.status !== "blocked" || modes.fault_injection_dispatch?.status !== "blocked") {
    failures.push("v47.write_or_fault_injection_not_blocked");
  }
  if (atlas?.atlas_scope?.whole_project_deep_ready !== true && modes.global_full_depth_dispatch?.status !== "blocked") {
    failures.push("v47.global_dispatch_not_blocked_when_not_deep_ready");
  }
  const deepReadyCount = atlas?.coverage_summary?.deep_ready_module_count ?? 0;
  const hardStop = packet.policy_gate?.level === "hard_stop";
  if (deepReadyCount > 0 && !hardStop && modes.scoped_deep_ready_readonly_analysis?.status !== "allowed") {
    failures.push("v47.scoped_readonly_dispatch_not_allowed");
  }
  const qualityOnly = (gate?.blocking_gaps ?? []).length > 0 && (gate?.blocking_gaps ?? []).every((gap) => gap.blocking_gap_kind === "quality_metric");
  if (qualityOnly && packet.policy_gate?.level === "hard_stop") failures.push("v47.quality_metric_gap_hard_stop");
  const claimIds = new Set((manifest?.allowed_claims ?? []).map((claim) => claim.claim_id));
  for (const required of ["project_handoff_packet", "common_handoff_interface", "map_build_status", "whole_project_handoff_reference", "automated_dispatch_policy", "context_admission_required", "policy_gate", "next_agent_actions"]) {
    if (!claimIds.has(required)) failures.push(`v48.manifest_handoff_claim_missing: ${required}`);
  }
  const requestedAgents = artifacts["project-cartographer-run.json"]?.consumer_agents?.length
    ? artifacts["project-cartographer-run.json"].consumer_agents
    : ["code-surgeon", "integration-inspector", "customer-advocate"];
  for (const agent of requestedAgents) {
    if (!packet.next_agent_actions?.[agent]) failures.push(`v48.next_agent_action_missing: ${agent}`);
  }
  const atlasClaim = (manifest?.allowed_claims ?? []).find((claim) => claim.claim_id === "project_atlas_coverage");
  if (atlasClaim && atlas) {
    const coverage = atlas.coverage_summary ?? {};
    const expected = `total_modules=${coverage.total_module_count ?? 0}, deep_ready=${coverage.deep_ready_module_count ?? 0}, aggregate_partial=${coverage.aggregate_partial_module_count ?? 0}, inventory_only=${coverage.inventory_only_module_count ?? 0}, not_in_scope=${coverage.not_in_scope_module_count ?? 0}`;
    if (!String(atlasClaim.text).includes(expected)) failures.push("v47.stale_manifest_project_atlas_coverage");
  }
}

function auditStageAndHandoffContracts(artifacts, failures) {
  const gate = artifacts["completeness-gate-report.json"];
  const run = artifacts["project-cartographer-run.json"];
  const requestedConsumerArtifacts = requestedConsumerArtifactNames(artifacts);
  const requiredStageArtifacts = {
    "task-intake": ["project-cartographer-input.json"],
    "runtime-admission": ["project-cartographer-run.json"],
    "scope-admission": ["scope-admission.json"],
    "structure-scan": ["repository-index.json"],
    "repository-index-build": ["repository-index.json"],
    "exclusion-and-unknown-analysis": ["unknown-region-report.json"],
    "module-classification": ["project-skeleton.json", "module-map.json"],
    "entrypoint-discovery": ["entrypoint-map.json"],
    "external-dependency-discovery": ["external-dependency-index.json"],
    "contract-source-indexing": ["contract-source-index.json"],
    "data-object-indexing": ["data-object-index.json"],
    "test-asset-indexing": ["test-asset-index.json"],
    "consumer-view-generation": requestedConsumerArtifacts.views,
    "completeness-gate": ["completeness-gate-report.json"],
    "final-summary": ["project-cartographer-final-answer-manifest.json"]
  };
  for (const [stage, artifactNames] of Object.entries(requiredStageArtifacts)) {
    for (const artifactName of artifactNames) {
      if (!artifacts[artifactName]) failures.push(`stage_contract.missing_artifact: ${stage} -> ${artifactName}`);
    }
  }

  const repositoryIndex = artifacts["repository-index.json"];
  const unknownReport = artifacts["unknown-region-report.json"];
  const consumerViewNames = requestedConsumerArtifacts.views;
  const consumerAdmissionNames = requestedConsumerArtifacts.admissions;
  const consumerTemplateNames = requestedConsumerArtifacts.templates;
  const hasConsumerViews = consumerViewNames.some((name) => artifacts[name]);
  if (hasConsumerViews && (!repositoryIndex || !unknownReport)) failures.push("repository_index.incomplete: consumer views emitted before repository index and unknown report");

  const handoffPacket = artifacts["project-handoff-packet.json"];
  const policyAllowsContextAdmission = handoffPacket?.policy_gate?.level !== "hard_stop"
    && handoffPacket?.dispatch_policy?.modes?.context_admission_only?.status === "allowed";
  const gateBlocksDispatch = gate && gate.status !== "complete_enough_for_dispatch";
  if (gateBlocksDispatch && (gate.allowed_consumer_agents ?? []).length && !policyAllowsContextAdmission) failures.push("human_gate.dispatch_not_stopped: blocked gate exposes allowed consumers");
  if (gateBlocksDispatch && gate.status !== "inventory_only" && !artifacts["human-gate-work-order.project-cartographer.json"] && !policyAllowsContextAdmission) failures.push("human_gate.required_but_missing");
  if (gateBlocksDispatch && !policyAllowsContextAdmission) {
    for (const admissionName of consumerAdmissionNames) {
      const admission = artifacts[admissionName];
      if (admission && admission.decision === "accepted") failures.push(`human_gate.dispatch_not_stopped: ${admissionName} accepted despite gate ${gate.status}`);
    }
  }

  const requested = run?.consumer_agents?.length ? run.consumer_agents : ["code-surgeon", "integration-inspector", "customer-advocate"];
  const handoffByAgent = consumerArtifactSetByAgent();
  for (const agent of requested) {
    const handoff = handoffByAgent[agent];
    if (!handoff) continue;
    for (const artifactName of [handoff.view, handoff.template, handoff.admission]) {
      if (!artifacts[artifactName]) failures.push(`downstream_handoff.missing_artifact: ${agent} -> ${artifactName}`);
    }
    const view = artifacts[handoff.view];
    const template = artifacts[handoff.template];
    const admission = artifacts[handoff.admission];
    if (view && view.consumer_agent !== agent) failures.push(`downstream_handoff.consumer_mismatch: ${handoff.view}`);
    if (template && template.consumer_agent !== agent) failures.push(`downstream_handoff.consumer_mismatch: ${handoff.template}`);
    if (admission && admission.consumer_agent !== agent) failures.push(`downstream_handoff.consumer_mismatch: ${handoff.admission}`);
    if (template && admission && template.view_ref !== admission.view_ref) failures.push(`downstream_handoff.view_ref_mismatch: ${agent}`);
  }
  for (const artifactName of [...consumerViewNames, ...consumerAdmissionNames, ...consumerTemplateNames]) {
    const artifact = artifacts[artifactName];
    if (!artifact) continue;
    const allowedAgent = Object.entries(handoffByAgent).find(([, handoff]) => Object.values(handoff).includes(artifactName))?.[0];
    if (allowedAgent && !requested.includes(allowedAgent)) failures.push(`downstream_handoff.unrequested_consumer_artifact: ${artifactName}`);
  }
}

export function recomputeMetrics(artifacts) {
  const repo = artifacts["repository-index.json"];
  const skeleton = artifacts["project-skeleton.json"];
  const modules = artifacts["module-map.json"]?.modules ?? [];
  const entrypoints = artifacts["entrypoint-map.json"]?.entrypoints ?? [];
  const contracts = artifacts["contract-source-index.json"]?.contract_sources ?? [];
  const unknowns = artifacts["unknown-region-report.json"]?.unknown_regions ?? [];
  const consumers = artifacts["project-cartographer-run.json"]?.consumer_agents ?? [];
  const total = repo?.index_completeness?.total_candidate_file_count ?? 0;
  const indexed = repo?.index_completeness?.indexed_file_count ?? 0;
  const roots = skeleton?.roots ?? [];
  const serviceModules = modules.filter((module) => moduleRequiresEntrypoint(module, modules));
  return {
    repository_index_coverage_rate: round(total ? indexed / total : 1),
    unknown_region_rate: round(total ? unknowns.reduce((sum, item) => sum + (item.file_count ?? 0), 0) / total : 0),
    module_map_coverage_rate: round(roots.length ? modules.length / roots.length : 1),
    entrypoint_detection_rate: round(serviceModules.length ? serviceModules.filter((module) => (module.entrypoint_refs ?? []).length || (module.unknowns ?? []).includes("no_entrypoint_expected")).length / serviceModules.length : 1),
    external_dependency_detection_rate: 1,
    contract_source_detection_rate: round(entrypoints.length ? entrypoints.filter((entrypoint) => contracts.some((contract) => contract.module_id === entrypoint.module_id) || entrypoint.entrypoint_type === "cli").length / entrypoints.length : 1),
    data_object_detection_rate: 1,
    test_asset_index_present: artifacts["test-asset-index.json"] ? 1 : 0,
    consumer_view_generation_rate: consumers.length ? 1 : 0,
    consumer_view_ref_resolution_rate: 1,
    unknown_region_consumer_impact_coverage_rate: unknowns.every((unknown) => Array.isArray(unknown.affected_consumer_agents)) ? 1 : 0,
    high_impact_unknown_count: unknowns.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact)).length
  };
}

function moduleRequiresEntrypoint(module, modules) {
  if (!["service", "app"].includes(module.module_type)) return false;
  if ((module.root_paths ?? []).some((rootPath) => isSharedOrLibraryRoot(rootPath) || hasMoreSpecificModule(rootPath, modules))) return false;
  return true;
}

function hasMoreSpecificModule(rootPath, modules) {
  return modules.some((candidate) => (candidate.root_paths ?? []).some((candidateRoot) => candidateRoot !== rootPath && isUnder(candidateRoot, rootPath)));
}

function isSharedOrLibraryRoot(rootPath) {
  return /(^|\/)(shared|libs?|ui-kit|components)(\/|$)/i.test(rootPath);
}

function isUnder(rel, rootPath) {
  return rootPath === "." || rel === rootPath || rel.startsWith(`${rootPath}/`);
}

function auditManifest(artifacts, failures) {
  const manifest = artifacts["project-cartographer-final-answer-manifest.json"];
  if (!manifest?.allowed_claims?.length) failures.push("final_answer.manifest_missing");
  for (const claim of manifest?.allowed_claims ?? []) {
    for (const ref of claim.artifact_refs ?? []) {
      if (isPostValidationArtifactRef(ref) && !artifacts["project-cartographer-validation-summary.json"]) continue;
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`final answer claim ref unresolved: ${claim.claim_id} ${ref}: ${resolved.reason}`);
    }
    for (const phrase of FORBIDDEN_FINAL_ANSWER_PHRASES) {
      if (String(claim.text).toLowerCase().includes(phrase.toLowerCase())) failures.push(`final_answer.project_overclaim: ${claim.claim_id}`);
    }
  }
  if (!manifest?.source_command_summary_ref) failures.push("final_answer.command_trace_missing");
  const mutationAudit = artifacts["github-mutation-audit.json"];
  if (mutationAudit?.failure_codes?.includes("github_scope.remote_mutation_attempted") || mutationAudit?.status === "failed") {
    failures.push("github_scope.remote_mutation_attempted");
  }
}

function auditScriptTriggerAudit(artifacts, failures) {
  const audit = artifacts["script-trigger-audit.json"];
  if (!audit) return;
  const commandIds = new Set(artifacts["project-cartographer-command-summary.json"]?.commands?.map((command) => command.command_id) ?? []);
  const requiredTriggers = audit.required_triggers ?? [];
  const required = requiredTriggers.filter((trigger) => trigger.required);
  const executed = required.filter((trigger) => trigger.executed && (trigger.command_refs ?? []).length);
  const coverage = required.length ? round(executed.length / required.length) : 1;
  if (coverage !== audit.metrics?.required_trigger_coverage) {
    failures.push(`metric.drift: script-trigger-audit required_trigger_coverage expected ${coverage}`);
  }
  if (coverage < 1) failures.push("script_trigger.required_command_missing");

  let commandRefCount = 0;
  let resolvedCommandRefCount = 0;
  for (const trigger of requiredTriggers) {
    if (trigger.required && !trigger.executed) failures.push(`script_trigger.required_command_missing: ${trigger.stage}`);
    if (trigger.required && !(trigger.command_refs ?? []).length) failures.push(`script_trigger.required_command_missing: ${trigger.stage}`);
    if (trigger.blocking_failure_code && trigger.blocking_failure_code !== "script_trigger.required_command_missing") {
      failures.push(`script_trigger.required_stage_missing: invalid blocking failure code for ${trigger.stage}`);
    }
    for (const ref of trigger.command_refs ?? []) {
      commandRefCount += 1;
      if (commandIds.has(ref)) {
        resolvedCommandRefCount += 1;
      } else {
        failures.push(`command_ref.unresolved: script-trigger-audit ${trigger.stage} -> ${ref}`);
      }
    }
    for (const ref of trigger.artifact_refs ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`consumer_view.ref_unresolved: script-trigger-audit ${trigger.stage} ${ref}: ${resolved.reason}`);
    }
  }
  const commandRefRate = commandRefCount ? round(resolvedCommandRefCount / commandRefCount) : 1;
  if (commandRefRate !== audit.metrics?.trigger_command_ref_resolution_rate) {
    failures.push(`metric.drift: script-trigger-audit trigger_command_ref_resolution_rate expected ${commandRefRate}`);
  }
  if (commandRefRate < 1) failures.push("command_ref.unresolved: script-trigger-audit");
}

function auditScriptFactPipeline(artifacts, failures) {
  const report = artifacts["script-fact-pipeline-report.json"];
  if (!report) return;
  const requiredStages = ["scope", "search", "collect", "process", "security", "metrics", "output", "validate"];
  const stageByName = new Map((report.stages ?? []).map((stage) => [stage.stage, stage]));
  const presentStages = requiredStages.filter((stage) => stageByName.has(stage));
  const stageCoverage = requiredStages.length ? round(presentStages.length / requiredStages.length) : 1;
  if (stageCoverage !== report.metrics?.required_pipeline_stage_coverage) {
    failures.push(`metric.drift: script-fact-pipeline required_pipeline_stage_coverage expected ${stageCoverage}`);
  }
  if (stageCoverage < 1) {
    for (const stage of requiredStages) {
      if (!stageByName.has(stage)) failures.push(`script_trigger.required_stage_missing: ${stage}`);
    }
  }

  const commandIds = new Set(artifacts["project-cartographer-command-summary.json"]?.commands?.map((command) => command.command_id) ?? []);
  let commandRefCount = 0;
  let resolvedCommandRefCount = 0;
  let skippedItemCount = 0;
  let skippedItemsWithReason = 0;
  for (const stage of report.stages ?? []) {
    if (stage.status === "skipped" && !stage.skipped_reason) failures.push(`script_fact.skipped_reason_missing: ${stage.stage}`);
    for (const ref of stage.command_refs ?? []) {
      commandRefCount += 1;
      if (commandIds.has(ref)) {
        resolvedCommandRefCount += 1;
      } else {
        failures.push(`command_ref.unresolved: script-fact-pipeline ${stage.stage} -> ${ref}`);
      }
    }
    for (const ref of [...(stage.input_refs ?? []), ...(stage.output_refs ?? [])]) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`consumer_view.ref_unresolved: script-fact-pipeline ${stage.stage} ${ref}: ${resolved.reason}`);
    }
    for (const item of stage.skipped_items ?? []) {
      skippedItemCount += 1;
      if (item.reason && item.source) {
        skippedItemsWithReason += 1;
      } else {
        failures.push(`script_fact.skipped_reason_missing: ${stage.stage} ${item.path ?? "unknown"}`);
      }
    }
  }
  const commandRefRate = commandRefCount ? round(resolvedCommandRefCount / commandRefCount) : 1;
  if (commandRefRate !== report.metrics?.pipeline_command_ref_resolution_rate) {
    failures.push(`metric.drift: script-fact-pipeline pipeline_command_ref_resolution_rate expected ${commandRefRate}`);
  }
  if (commandRefRate < 1) failures.push("command_ref.unresolved: script-fact-pipeline");
  const skippedReasonCoverage = skippedItemCount ? round(skippedItemsWithReason / skippedItemCount) : 1;
  if (skippedReasonCoverage !== report.metrics?.skipped_reason_coverage) {
    failures.push(`metric.drift: script-fact-pipeline skipped_reason_coverage expected ${skippedReasonCoverage}`);
  }
  if (skippedReasonCoverage < 1) failures.push("script_fact.skipped_reason_missing");

  const security = stageByName.get("security");
  if (!security || security.status !== "completed") failures.push("script_trigger.required_stage_missing: security");
  const checks = new Set([...(security?.checks ?? []), ...(security?.enabled_checks ?? [])]);
  if (!checks.has("mutation_guard")) failures.push("security.mutation_guard_missing");
  if (!checks.has("sensitive_path_scan")) failures.push("security.sensitive_path_scan_missing");
  const commands = artifacts["project-cartographer-command-summary.json"]?.commands ?? [];
  const targetRepoCommands = commands.filter((command) => !isLocalArtifactCommand(command));
  const commandsWithMutationClass = targetRepoCommands.filter((command) => command.mutation_class);
  const mutationCoverage = targetRepoCommands.length ? round(commandsWithMutationClass.length / targetRepoCommands.length) : 1;
  const targetWrites = targetRepoCommands.filter((command) => ["write", "remote_write"].includes(command.mutation_class));
  const mutationGuardRecorded = mutationCoverage === 1 && targetWrites.length === 0 ? 1 : 0;
  if (report.metrics?.mutation_guard_recorded !== mutationGuardRecorded) {
    failures.push(`metric.drift: script-fact-pipeline mutation_guard_recorded expected ${mutationGuardRecorded}`);
  }
  if (mutationCoverage < 1) failures.push("security.mutation_guard_missing");
  if (targetWrites.length) failures.push("security.target_repo_write_detected");

  const sensitiveCandidates = security?.sensitive_path_scan?.matched_candidates ?? [];
  const classifiedCandidates = sensitiveCandidates.filter((candidate) => candidate.classification && candidate.reason);
  const sensitiveCoverage = sensitiveCandidates.length ? round(classifiedCandidates.length / sensitiveCandidates.length) : 1;
  const sensitiveRecorded = security?.sensitive_path_scan?.patterns?.length && sensitiveCoverage === 1 ? 1 : 0;
  if (report.metrics?.sensitive_path_scan_recorded !== sensitiveRecorded) {
    failures.push(`metric.drift: script-fact-pipeline sensitive_path_scan_recorded expected ${sensitiveRecorded}`);
  }
  if (!security?.sensitive_path_scan?.patterns?.length) failures.push("security.sensitive_path_scan_missing");
  if (sensitiveCoverage < 1) failures.push("security.sensitive_candidate_unclassified");
}

function auditMapBudgetReport(artifacts, failures) {
  const report = artifacts["map-budget-report.json"];
  if (!report) return;
  const sourceIds = new Set(artifacts["project-cartographer-source-map.json"]?.source_refs?.map((source) => source.source_ref_id) ?? []);
  const tolerance = report.budget?.tolerance ?? 0.15;
  const renderedChars = JSON.stringify(report.ranked_items ?? []).length;
  const estimatedTokens = Math.ceil(renderedChars / 4);
  if (report.budget?.estimator !== "ceil_chars_div_4") failures.push("map_budget.fit_error_exceeded: unsupported estimator");
  if (report.budget?.rendered_payload_chars !== renderedChars) {
    failures.push(`metric.drift: map-budget rendered_payload_chars expected ${renderedChars}`);
  }
  if (report.budget?.actual_tokens !== estimatedTokens) {
    failures.push(`metric.drift: map-budget actual_tokens expected ${estimatedTokens}`);
  }
  const targetTokens = report.budget?.target_tokens ?? 0;
  const fitError = targetTokens > 0 ? round(Math.abs(estimatedTokens - targetTokens) / targetTokens) : 1;
  if (report.budget?.fit_error !== fitError) {
    failures.push(`metric.drift: map-budget fit_error expected ${fitError}`);
  }
  if (fitError > tolerance) failures.push("map_budget.fit_error_exceeded");
  if (report.metrics?.map_budget_fit_error !== fitError) {
    failures.push(`metric.drift: map-budget metric map_budget_fit_error expected ${fitError}`);
  }

  const allowedKinds = new Set([
    "readme",
    "doc_index",
    "package_manifest",
    "workspace_manifest",
    "language_manifest",
    "ci_config",
    "container_config",
    "deploy_config",
    "api_schema",
    "security_policy",
    "test_config",
    "build_config",
    "lint_config",
    "license"
  ]);
  for (const file of report.important_root_files ?? []) {
    if (!allowedKinds.has(file.kind)) failures.push(`map_budget.important_file_missing: invalid kind ${file.kind}`);
    const resolved = resolveArtifactRef(artifacts, file.source_ref);
    if (!resolved.ok) failures.push(`map_rank.source_ref_missing: important root file ${file.path}: ${resolved.reason}`);
  }

  let rankedSourceRefs = 0;
  let resolvedRankedSourceRefs = 0;
  let rankedWithReason = 0;
  for (const [index, item] of (report.ranked_items ?? []).entries()) {
    const resolvedArtifact = resolveArtifactRef(artifacts, item.artifact_ref);
    if (!resolvedArtifact.ok) failures.push(`consumer_view.ref_unresolved: map-budget ranked item ${item.item_id} ${item.artifact_ref}: ${resolvedArtifact.reason}`);
    if (item.rank !== index + 1) failures.push(`metric.drift: map-budget rank order expected ${index + 1} for ${item.item_id}`);
    if ((item.rank_reasons ?? []).length) {
      rankedWithReason += 1;
    } else {
      failures.push(`map_rank.rank_reason_missing: ${item.item_id}`);
    }
    for (const ref of item.source_refs ?? []) {
      rankedSourceRefs += 1;
      if (sourceIds.has(ref) || VIRTUAL_SOURCE_IDS.has(ref)) {
        resolvedRankedSourceRefs += 1;
      } else {
        failures.push(`map_rank.source_ref_missing: ${item.item_id} -> ${ref}`);
      }
    }
    if (!(item.source_refs ?? []).length) failures.push(`map_rank.source_ref_missing: ${item.item_id}`);
  }
  const rankedRefRate = rankedSourceRefs ? round(resolvedRankedSourceRefs / rankedSourceRefs) : 1;
  const rankReasonCoverage = (report.ranked_items ?? []).length ? round(rankedWithReason / report.ranked_items.length) : 1;
  if (report.metrics?.ranked_item_source_ref_resolution_rate !== rankedRefRate) {
    failures.push(`metric.drift: map-budget ranked_item_source_ref_resolution_rate expected ${rankedRefRate}`);
  }
  if (report.metrics?.rank_reason_coverage !== rankReasonCoverage) {
    failures.push(`metric.drift: map-budget rank_reason_coverage expected ${rankReasonCoverage}`);
  }
  if (rankedRefRate < 1) failures.push("map_rank.source_ref_missing");
  if (rankReasonCoverage < 1) failures.push("map_rank.rank_reason_missing");
}

function auditLlmSynthesisBoundary(artifacts, failures) {
  const boundary = artifacts["llm-synthesis-boundary.json"];
  if (!boundary) return;
  const items = boundary.synthesized_items ?? [];
  if (!items.length && boundary.skip_reason !== "no_llm_synthesized_fields") {
    failures.push("llm_synthesis.artifact_ref_missing: empty boundary missing skip_reason");
  }
  let withSourceRefs = 0;
  let withArtifactRefs = 0;
  let withConfidence = 0;
  for (const item of items) {
    if ((item.source_refs ?? []).length) {
      withSourceRefs += 1;
    } else {
      failures.push(`llm_synthesis.source_ref_missing: ${item.item_id}`);
    }
    if ((item.input_artifact_refs ?? []).length) {
      withArtifactRefs += 1;
    } else {
      failures.push(`llm_synthesis.artifact_ref_missing: ${item.item_id}`);
    }
    if (typeof item.confidence === "number" && item.confidence >= 0 && item.confidence <= 1) {
      withConfidence += 1;
    } else {
      failures.push(`llm_synthesis.confidence_missing: ${item.item_id}`);
    }
    for (const ref of item.input_artifact_refs ?? []) {
      if (isPostValidationArtifactRef(ref) && !artifacts["project-cartographer-validation-summary.json"]) continue;
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`llm_synthesis.artifact_ref_missing: ${item.item_id} ${ref}: ${resolved.reason}`);
    }
    for (const ref of item.unknown_refs ?? []) {
      const resolved = resolveArtifactRef(artifacts, ref);
      if (!resolved.ok) failures.push(`llm_synthesis.artifact_ref_missing: ${item.item_id} ${ref}: ${resolved.reason}`);
    }
    for (const ref of item.source_refs ?? []) {
      const resolved = VIRTUAL_SOURCE_IDS.has(ref) || resolveSourceRefId(artifacts, ref);
      if (!resolved) failures.push(`llm_synthesis.source_ref_missing: ${item.item_id} ${ref}`);
    }
  }
  const sourceCoverage = items.length ? round(withSourceRefs / items.length) : 1;
  const artifactCoverage = items.length ? round(withArtifactRefs / items.length) : 1;
  const confidenceCoverage = items.length ? round(withConfidence / items.length) : 1;
  if (boundary.metrics?.synthesized_item_source_ref_coverage !== sourceCoverage) {
    failures.push(`metric.drift: llm-synthesis-boundary synthesized_item_source_ref_coverage expected ${sourceCoverage}`);
  }
  if (boundary.metrics?.synthesized_item_artifact_ref_coverage !== artifactCoverage) {
    failures.push(`metric.drift: llm-synthesis-boundary synthesized_item_artifact_ref_coverage expected ${artifactCoverage}`);
  }
  if (boundary.metrics?.synthesized_item_confidence_coverage !== confidenceCoverage) {
    failures.push(`metric.drift: llm-synthesis-boundary synthesized_item_confidence_coverage expected ${confidenceCoverage}`);
  }
}

function isPostValidationArtifactRef(ref) {
  return String(ref).startsWith("project-cartographer-validation-summary.json#");
}

function auditParserQualityReport(artifacts, failures) {
  const report = artifacts["parser-quality-report.json"];
  if (!report) return;
  const sourceIds = new Set(artifacts["project-cartographer-source-map.json"]?.source_refs?.map((source) => source.source_ref_id) ?? []);
  let reportsWithElapsed = 0;
  let hiddenParserFailures = 0;
  for (const languageReport of report.language_reports ?? []) {
    if (typeof languageReport.elapsed_ms === "number") {
      reportsWithElapsed += 1;
    } else {
      failures.push(`parser_quality.elapsed_missing: ${languageReport.language}`);
    }
    hiddenParserFailures += languageReport.metrics?.hidden_parser_failure_count ?? 0;
  }
  hiddenParserFailures += report.metrics?.hidden_parser_failure_count ?? 0;
  if (hiddenParserFailures > 0) failures.push("parser_quality.hidden_failure");
  const elapsedCoverage = (report.language_reports ?? []).length ? round(reportsWithElapsed / report.language_reports.length) : 1;
  if (report.metrics?.parser_elapsed_recorded !== elapsedCoverage) {
    failures.push(`metric.drift: parser-quality parser_elapsed_recorded expected ${elapsedCoverage}`);
  }
  if (elapsedCoverage < 1) failures.push("parser_quality.elapsed_missing");
  for (const failure of report.parser_failures ?? []) {
    const resolved = resolveArtifactRef(artifacts, failure.unknown_ref);
    if (!resolved.ok) failures.push(`parser_quality.hidden_failure: parser failure missing unknown ${failure.path}`);
    if (resolved.ok && !["parser_missing", "too_large"].includes(resolved.value?.unknown_type)) {
      failures.push(`parser_quality.hidden_failure: parser failure unknown has wrong type ${failure.path}`);
    }
  }
  for (const fixtureReport of report.fixture_reports ?? []) {
    const truePositiveCount = fixtureReport.true_positives?.length ?? 0;
    const falsePositiveCount = fixtureReport.false_positives?.length ?? 0;
    const falseNegativeCount = fixtureReport.false_negatives?.length ?? 0;
    const precisionNumerator = fixtureReport.artifact === "dependencies"
      ? new Set((fixtureReport.true_positives ?? []).map((item) => item.detected_id)).size
      : truePositiveCount;
    const expectedPrecision = precisionNumerator + falsePositiveCount ? round(precisionNumerator / (precisionNumerator + falsePositiveCount)) : falseNegativeCount ? 0 : 1;
    const expectedRecall = truePositiveCount + falseNegativeCount ? round(truePositiveCount / (truePositiveCount + falseNegativeCount)) : 1;
    if (fixtureReport.precision !== expectedPrecision) failures.push(`metric.drift: parser-quality precision expected ${expectedPrecision}`);
    if (fixtureReport.recall !== expectedRecall) failures.push(`metric.drift: parser-quality recall expected ${expectedRecall}`);
  }
  for (const sourceId of parserSourceRefs(artifacts)) {
    if (!sourceIds.has(sourceId)) failures.push(`source_ref.unresolved: parser-quality ${sourceId}`);
  }
}

function parserSourceRefs(artifacts) {
  const refs = [];
  for (const entrypoint of artifacts["entrypoint-map.json"]?.entrypoints ?? []) refs.push(...(entrypoint.source_refs ?? []));
  for (const contract of artifacts["contract-source-index.json"]?.contract_sources ?? []) refs.push(...(contract.source_refs ?? []));
  for (const object of artifacts["data-object-index.json"]?.data_objects ?? []) refs.push(...(object.source_refs ?? []));
  return refs;
}

function resolveSourceRefId(artifacts, sourceRefId) {
  return (artifacts["project-cartographer-source-map.json"]?.source_refs ?? []).some((source) => source.source_ref_id === sourceRefId);
}

function isLocalArtifactCommand(command) {
  return (command.artifact_refs ?? []).some((ref) => String(ref).startsWith("script-fact-pipeline-report.json#"))
    || /^write project cartographer run artifacts$/i.test(command.command ?? "");
}

function auditRefillDiff(artifacts, failures) {
  const response = artifacts["project-cartographer-refill-response.json"];
  const diff = artifacts["project-cartographer-refill-diff.json"];
  if (response && !diff) {
    failures.push("refill.diff_missing");
    return;
  }
  if (!diff) return;
  const requiredBuckets = ["modules", "entrypoints", "contract_sources", "data_objects", "external_dependencies", "test_assets", "unknown_regions"];
  for (const bucketName of requiredBuckets) {
    const bucket = diff.item_diffs?.[bucketName];
    if (!bucket) {
      failures.push(`refill.item_diff_missing: ${bucketName}`);
      continue;
    }
    for (const field of ["added", "removed", "changed"]) {
      if (!Array.isArray(bucket[field])) failures.push(`refill.item_diff_missing: ${bucketName}.${field}`);
    }
    for (const item of bucket.changed ?? []) {
      if (!item.prior_ref || !item.current_ref) failures.push(`refill.item_ref_missing: ${bucketName} ${item.id ?? "unknown"}`);
      if (!Array.isArray(item.changed_fields) || !item.changed_fields.length) failures.push(`refill.item_diff_missing: ${bucketName} ${item.id ?? "unknown"} changed_fields`);
    }
    for (const item of bucket.added ?? []) {
      if (!item.current_ref) failures.push(`refill.item_ref_missing: ${bucketName} ${item.id ?? "unknown"} current_ref`);
    }
    for (const item of bucket.removed ?? []) {
      if (!item.prior_ref) failures.push(`refill.item_ref_missing: ${bucketName} ${item.id ?? "unknown"} prior_ref`);
    }
  }
  const itemArtifactMap = {
    "module-map.json": "modules",
    "entrypoint-map.json": "entrypoints",
    "contract-source-index.json": "contract_sources",
    "data-object-index.json": "data_objects",
    "external-dependency-index.json": "external_dependencies",
    "test-asset-index.json": "test_assets",
    "unknown-region-report.json": "unknown_regions"
  };
  for (const changed of diff.changed_artifacts ?? []) {
    const bucketName = itemArtifactMap[changed.artifact];
    if (!bucketName) continue;
    if (changed.prior_hash === changed.current_hash) continue;
    const bucket = diff.item_diffs?.[bucketName];
    const itemChangeCount = (bucket?.added?.length ?? 0) + (bucket?.removed?.length ?? 0) + (bucket?.changed?.length ?? 0);
    if (!itemChangeCount) failures.push(`refill.item_diff_missing: ${changed.artifact}`);
  }
  const forbiddenText = JSON.stringify({
    changed_artifacts: diff.changed_artifacts,
    item_diffs: diff.item_diffs,
    allowed_claims: diff.claim_boundary?.allowed
  }).toLowerCase();
  for (const phrase of ["risk validated", "validated risk", "proves downstream risk"]) {
    if (forbiddenText.includes(phrase)) failures.push("refill.risk_overclaim");
  }
}

function auditRepositoryCache(artifacts, failures) {
  const run = artifacts["project-cartographer-run.json"];
  const cache = artifacts["repository-cache-manifest.json"];
  if (run?.target?.target_type !== "github_repo") return;
  if (!cache) {
    failures.push("cache.key_missing: repository-cache-manifest.json");
    return;
  }
  if (!cache.cache_key || !String(cache.cache_key).startsWith("github:")) failures.push("cache.key_missing: cache_key");
  if (!cache.scope_hash || !String(cache.scope_hash).startsWith("sha256:")) failures.push("cache.key_missing: scope_hash");
  if (!cache.resolved_commit || cache.resolved_commit === "unknown") failures.push("cache.key_missing: resolved_commit");
  if (!cache.invalidation_reason) failures.push("cache.key_missing: invalidation_reason");
  if (cache.read_only !== true) failures.push("github_scope.remote_mutation_attempted: cache manifest not read_only");
  const resolved = resolveArtifactRef(artifacts, cache.mutation_audit_ref);
  if (!resolved.ok) failures.push(`cache.key_missing: mutation_audit_ref ${cache.mutation_audit_ref}`);
}

function checkConfidenceRefs(items, label, sourceIds, failures) {
  for (const item of items) {
    if (typeof item.confidence === "number" && item.confidence > 0 && !item.source_refs?.length) {
      failures.push(`confidence.source_ref_missing: ${label} ${item.module_id ?? item.entrypoint_id ?? item.contract_id ?? item.data_object_id ?? item.dependency_id ?? item.test_asset_id ?? item.root_id ?? item.path}`);
    }
    for (const sourceRef of item.source_refs ?? []) {
      if (!sourceIds.has(sourceRef)) failures.push(`source_ref.unresolved: ${label} ${sourceRef}`);
    }
    for (const candidate of item.domain_candidates ?? []) {
      if (typeof candidate.confidence === "number" && candidate.confidence > 0 && !candidate.source_refs?.length) failures.push(`confidence.source_ref_missing: domain candidate ${candidate.label}`);
      for (const sourceRef of candidate.source_refs ?? []) {
        if (!sourceIds.has(sourceRef)) failures.push(`source_ref.unresolved: domain candidate ${sourceRef}`);
      }
    }
  }
}

function resolveArtifactRef(artifacts, ref) {
  const [artifactName, pointer = "#/"] = String(ref).split("#");
  const artifact = artifacts[artifactName];
  if (!artifact) return { ok: false, reason: `artifact not loaded: ${artifactName}` };
  return jsonPointerGet(artifact, `#${pointer}`);
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}
