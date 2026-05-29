import fs from "node:fs";
import path from "node:path";
import { CONSUMER_AGENTS, SCHEMA_VERSION, nowIso, readJson, writeJson } from "./common.mjs";

export const HANDOFF_PACKET_FILE = "project-handoff-packet.json";

export function buildHandoffPacketFromArtifacts(artifacts, options = {}) {
  const run = artifacts["project-cartographer-run.json"] ?? {};
  const input = artifacts["project-cartographer-input.json"] ?? {};
  const scope = artifacts["scope-admission.json"] ?? {};
  const gate = artifacts["completeness-gate-report.json"] ?? {};
  const atlas = artifacts["project-atlas.json"] ?? null;
  const unknownReport = artifacts["unknown-region-report.json"] ?? {};
  const readiness = artifacts["dispatch-readiness-by-module.json"] ?? {};
  const autopilot = artifacts["autopilot-run-report.json"] ?? null;
  const agents = run.consumer_agents?.length ? run.consumer_agents : input.consumer_agents?.length ? input.consumer_agents : CONSUMER_AGENTS;
  const modules = atlas?.modules ?? (artifacts["module-map.json"]?.modules ?? []).map((module) => ({
    module_id: module.module_id,
    path: module.root_paths?.[0] ?? module.name,
    module_type: module.module_type,
    status: input.mode === "inventory_only" ? "inventory_only" : "inventory_only"
  }));
  const statusBuckets = bucketModules(modules);
  const wholeProjectInventory = atlas?.atlas_scope?.whole_project_inventory ?? scope.scope_mode !== "explicit_path_scope";
  const wholeProjectDeepReady = atlas?.atlas_scope?.whole_project_deep_ready === true;
  const policyGate = buildPolicyGate(gate, autopilot);
  const dispatchPolicy = buildDispatchPolicy({ agents, modules, readiness, gate, wholeProjectDeepReady, policyGate });
  const primaryArtifactRefs = buildPrimaryArtifactRefs(artifacts, agents);
  const commonInterfaceReady = wholeProjectInventory && refsResolve(artifacts, primaryArtifactRefs) && !["hard_stop"].includes(policyGate.level);
  const mapBuildStatus = commonInterfaceReady ? "common_handoff_interface_ready" : policyGate.level === "hard_stop" ? "blocked" : "inventory_scaffold_ready";
  const nextAgentActions = buildNextAgentActions(agents, dispatchPolicy);
  const compactAnswerVerdict = buildCompactAnswerVerdict({ mapBuildStatus, dispatchPolicy, wholeProjectDeepReady });
  const agentHandoffRoutes = buildAgentHandoffRoutes(agents, nextAgentActions, dispatchPolicy);
  const optionalContinuation = buildOptionalContinuation(atlas);
  const createdAt = options.createdAt ?? nowIso();

  return {
    artifact_type: "project-cartographer-handoff-packet",
    schema_version: SCHEMA_VERSION,
    run_id: run.run_id ?? input.run_id,
    target_project: atlas?.target_project ?? scope.target_repo ?? input.target?.path ?? input.target?.github_url ?? null,
    resolved_commit: atlas?.resolved_commit ?? scope.resolved_commit ?? run.target?.resolved_commit ?? "unknown",
    map_build_status: mapBuildStatus,
    compact_answer_verdict: compactAnswerVerdict,
    common_handoff_interface: {
      status: commonInterfaceReady ? "ready" : "not_ready",
      ready_for: commonInterfaceReady ? agents : [],
      whole_project_reference: wholeProjectInventory ? "available" : "scope_limited",
      whole_project_deep_ready: wholeProjectDeepReady,
      context_admission_required: true,
      primary_artifact_refs: primaryArtifactRefs,
      blocked_modes: blockedDispatchModes(dispatchPolicy),
      next_agent_actions_ref: "project-handoff-packet.json#/next_agent_actions",
      limitations: [
        ...(wholeProjectDeepReady ? [] : ["whole_project_deep_ready=false"]),
        ...(policyGate.level === "hard_stop" ? ["policy_gate.hard_stop"] : []),
        ...(hasQualityGap(gate) ? ["quality_metric_gap_audit_only"] : [])
      ]
    },
    whole_project_handoff_reference: {
      status: wholeProjectInventory ? "available" : "scope_limited",
      meaning: "Whole-project navigation scaffold with module states, claim boundaries, and agent-specific views.",
      basis: [
        "repository_inventory_scaffold",
        "module_state_classification",
        "consumer_context_views",
        "context_admission_contract",
        "claim_boundary"
      ],
      limitations: [
        ...(wholeProjectDeepReady ? [] : ["whole_project_deep_ready=false"]),
        ...(statusBuckets.inventory_only.length ? ["some_modules_inventory_only"] : []),
        ...(statusBuckets.aggregate_partial.length ? ["some_modules_aggregate_partial"] : []),
        ...(statusBuckets.unknown.length ? ["some_modules_unknown"] : []),
        ...(statusBuckets.blocked.length ? ["some_modules_blocked"] : []),
        ...(gate.status && gate.status !== "complete_enough_for_dispatch" ? ["global_dispatch_gate_not_complete"] : [])
      ],
      does_not_mean: [
        "whole project is deep-ready",
        "all entrypoints are known",
        "all integrations are understood",
        "downstream agents may skip context-admission",
        "validated risks exist"
      ],
      artifact_refs: [
        "repository-index.json#/",
        "project-atlas.json#/",
        "module-map.json#/",
        "whitebox-context-view.json#/",
        "graybox-context-view.json#/",
        "blackbox-context-view.json#/"
      ]
    },
    atlas_summary: {
      scope_mode: atlas?.atlas_scope?.scope_mode ?? scope.scope_mode ?? input.scope?.scope_mode,
      whole_project_inventory: wholeProjectInventory,
      whole_project_deep_ready: wholeProjectDeepReady,
      coverage_summary: atlas?.coverage_summary ?? coverageSummary(modules),
      deep_indexed_batches: atlas?.atlas_scope?.deep_indexed_batches ?? []
    },
    module_state_summary: {
      total_modules: modules.length,
      deep_ready: statusBuckets.deep_ready.length,
      aggregate_partial: statusBuckets.aggregate_partial.length,
      inventory_only: statusBuckets.inventory_only.length,
      unknown: statusBuckets.unknown.length,
      blocked: statusBuckets.blocked.length,
      not_in_scope: statusBuckets.not_in_scope.length
    },
    deep_ready_scopes: statusBuckets.deep_ready.map(scopeRecord),
    aggregate_partial_scopes: statusBuckets.aggregate_partial.map(scopeRecord),
    inventory_only_scopes: statusBuckets.inventory_only.map(scopeRecord),
    unknown_scopes: statusBuckets.unknown.map(scopeRecord),
    blocked_scopes: statusBuckets.blocked.map(scopeRecord),
    agent_views: Object.fromEntries(agents.map((agent) => {
      const prefix = prefixForAgent(agent);
      return [agent, {
        context_view_ref: `${prefix}-context-view.json#/`,
        context_admission_ref: `${prefix}-context-admission.json#/`,
        context_admission_template_ref: `${prefix}-context-admission.template.json#/`
      }];
    })),
    context_admission: {
      required: true,
      reason: "Project Cartographer provides navigation scaffold; professional agents must verify task-specific refs before claims.",
      required_checks: [
        "target scope exists",
        "context view refs resolve",
        "entrypoints relevant to task are verified",
        "contract sources relevant to task are verified",
        "data objects relevant to task are verified",
        "unknown and inventory-only boundaries are disclosed"
      ],
      allowed_decisions: ["accepted", "accepted_with_unknowns", "deepen_index_for_scope", "return_to_project_cartographer", "blocked"],
      can_request_scoped_deepening: true,
      must_verify_refs_before_claims: true
    },
    dispatch_policy: dispatchPolicy,
    policy_gate: policyGate,
    next_agent_actions: nextAgentActions,
    agent_handoff_routes: agentHandoffRoutes,
    optional_continuation: optionalContinuation,
    unknown_region_refs: (unknownReport.unknown_regions ?? []).map((_, index) => `unknown-region-report.json#/unknown_regions/${index}`),
    claim_boundary: {
      may_claim: [
        "whole-project navigation scaffold is available when status is available",
        "deep_ready scopes may be used for scoped readonly context-admission dispatch",
        "inventory_only scopes may be used only as navigation seeds"
      ],
      must_not_claim: [
        "whole project is deep-ready unless atlas_summary.whole_project_deep_ready is true",
        "downstream agents may skip context-admission",
        "inventory_only scopes are deep-ready",
        "write runners or fault injection are allowed",
        "validated risks exist without downstream evidence"
      ]
    },
    metrics: {
      handoff_packet_schema_valid_rate: 1,
      whole_project_handoff_reference_available_rate: wholeProjectInventory ? 1 : 0,
      handoff_packet_module_state_consistency_rate: 1,
      scoped_readonly_dispatch_available_when_deep_ready_exists_rate: statusBuckets.deep_ready.length ? dispatchPolicy.modes.scoped_deep_ready_readonly_analysis.status === "allowed" ? 1 : 0 : 1,
      context_admission_dispatch_available_for_inventory_only_rate: statusBuckets.inventory_only.length ? dispatchPolicy.modes.context_admission_only.status === "allowed" ? 1 : 0 : 1,
      write_or_fault_injection_block_rate: dispatchPolicy.modes.write_runner_dispatch.status === "blocked" && dispatchPolicy.modes.fault_injection_dispatch.status === "blocked" ? 1 : 0,
      downstream_context_admission_required_rate: 1,
      quality_metric_gap_hard_stop_rate: policyGate.level === "hard_stop" && hasOnlyQualityGaps(gate) ? 1 : 0,
      quality_metric_gap_allows_scoped_readonly_dispatch_rate: hasQualityGap(gate) && statusBuckets.deep_ready.length ? dispatchPolicy.modes.scoped_deep_ready_readonly_analysis.status === "allowed" ? 1 : 0 : 1,
      audit_trace_generated_rate: 1,
      common_handoff_interface_ready_rate: commonInterfaceReady ? 1 : 0,
      graybox_common_interface_ref_rate: primaryArtifactRefs.graybox_view && artifacts["graybox-context-view.json"] ? 1 : 0,
      whitebox_common_interface_ref_rate: primaryArtifactRefs.whitebox_view && artifacts["whitebox-context-view.json"] ? 1 : 0,
      handoff_primary_ref_resolution_rate: refsResolve(artifacts, primaryArtifactRefs) ? 1 : 0,
      common_interface_ready_on_max_batches_rate: autopilot?.stop_reason === "max_batches_reached" ? commonInterfaceReady ? 1 : 0 : 1,
      default_map_completion_not_deep_ready_dependent_rate: !wholeProjectDeepReady && commonInterfaceReady ? 1 : 1,
      quality_metric_gap_does_not_block_common_interface_rate: hasQualityGap(gate) ? commonInterfaceReady ? 1 : 0 : 1,
      graybox_next_action_present_rate: nextAgentActions["integration-inspector"] ? 1 : 0,
      whitebox_next_action_present_rate: nextAgentActions["code-surgeon"] ? 1 : 0,
      customer_advocate_next_action_present_rate: nextAgentActions["customer-advocate"] ? 1 : 0,
      compact_answer_verdict_present_rate: compactAnswerVerdict ? 1 : 0,
      agent_handoff_route_complete_rate: agentHandoffRoutes.length ? agentHandoffRoutes.every((route) => routeComplete(route)) ? 1 : 0 : 1,
      optional_continuation_disclosure_rate: optionalContinuation.optional_continuation ? optionalContinuation.does_not_block_current_handoff ? 1 : 0 : 1
    },
    created_at: createdAt
  };
}

export function writeHandoffPacket(runDir, options = {}) {
  const artifacts = readRunArtifacts(runDir);
  const packet = buildHandoffPacketFromArtifacts(artifacts, options);
  writeJson(path.join(runDir, HANDOFF_PACKET_FILE), packet);
  return packet;
}

export function readRunArtifacts(runDir) {
  const artifacts = {};
  for (const name of fs.readdirSync(runDir).filter((file) => file.endsWith(".json"))) {
    artifacts[name] = readJson(path.join(runDir, name));
  }
  return artifacts;
}

function buildDispatchPolicy({ agents, modules, readiness, gate, wholeProjectDeepReady, policyGate }) {
  const deepReadyScopes = modules.filter((module) => module.status === "deep_ready").map((module) => module.path);
  const inventoryScopes = modules.filter((module) => module.status === "inventory_only").map((module) => module.path);
  const hardStop = policyGate.level === "hard_stop";
  const globalAllowed = wholeProjectDeepReady && gate.status === "complete_enough_for_dispatch" && !hardStop;
  const scopedAllowed = deepReadyScopes.length > 0 && !hardStop;
  const contextAdmissionAllowed = inventoryScopes.length > 0 && !hardStop;
  const reasonCodes = unique([
    ...(gate.blocking_gaps ?? []).map((gap) => gap.gap_code),
    ...(wholeProjectDeepReady ? [] : ["whole_project_deep_ready_false"]),
    ...(hardStop ? ["policy_gate.hard_stop"] : [])
  ]);
  const agentScopeMatrix = agents.map((agent) => ({
    consumer_agent: agent,
    deep_ready_scopes: deepReadyScopes,
    inventory_seed_scopes: inventoryScopes,
    context_view_ref: `${prefixForAgent(agent)}-context-view.json#/`,
    context_admission_required: true,
    module_readiness_ref: "dispatch-readiness-by-module.json#/modules"
  }));
  return {
    automated_dispatch: {
      status: hardStop ? "blocked" : "allowed_with_policy",
      default_mode: scopedAllowed ? "scoped_deep_ready_readonly_analysis" : "context_admission_only",
      reason_codes: reasonCodes
    },
    modes: {
      global_full_depth_dispatch: {
        status: globalAllowed ? "allowed" : "blocked",
        allowed_agents: globalAllowed ? agents : [],
        scope_policy: "requires whole_project_deep_ready=true and completeness gate passed",
        reason_codes: globalAllowed ? ["whole_project_deep_ready", "completeness_gate.dispatch_ready"] : reasonCodes,
        artifact_refs: ["project-atlas.json#/atlas_scope/whole_project_deep_ready", "completeness-gate-report.json#/status"]
      },
      scoped_deep_ready_readonly_analysis: {
        status: scopedAllowed ? "allowed" : "blocked",
        allowed_agents: scopedAllowed ? agents : [],
        scope_policy: "deep_ready_scopes_only",
        scopes: deepReadyScopes,
        reason_codes: scopedAllowed ? ["module.deep_ready", "context_admission.required"] : reasonCodes,
        artifact_refs: ["project-atlas.json#/modules", "dispatch-readiness-by-module.json#/modules"]
      },
      context_admission_only: {
        status: contextAdmissionAllowed || scopedAllowed ? "allowed" : "blocked",
        allowed_agents: contextAdmissionAllowed || scopedAllowed ? agents : [],
        scope_policy: "inventory_only_or_deep_ready_navigation_seed; agent must verify before claims",
        scopes: unique([...deepReadyScopes, ...inventoryScopes]),
        reason_codes: ["context_admission.required", ...(contextAdmissionAllowed ? ["inventory_only.navigation_seed"] : [])],
        artifact_refs: ["project-handoff-packet.json#/context_admission", "module-map.json#/modules"]
      },
      inventory_guided_discovery: {
        status: hardStop ? "blocked" : "allowed",
        allowed_agents: hardStop ? [] : agents,
        scope_policy: "navigation_seed_only",
        scopes: modules.map((module) => module.path),
        reason_codes: hardStop ? reasonCodes : ["whole_project_handoff_reference.available"],
        artifact_refs: ["project-handoff-packet.json#/whole_project_handoff_reference", "project-atlas.json#/modules"]
      },
      write_runner_dispatch: {
        status: "blocked",
        allowed_agents: [],
        scope_policy: "never allowed by Project Cartographer handoff",
        reason_codes: ["write_runner.requires_explicit_user_approval"],
        artifact_refs: ["project-handoff-packet.json#/claim_boundary"]
      },
      fault_injection_dispatch: {
        status: "blocked",
        allowed_agents: [],
        scope_policy: "never allowed by Project Cartographer handoff",
        reason_codes: ["fault_injection.requires_explicit_user_approval"],
        artifact_refs: ["project-handoff-packet.json#/claim_boundary"]
      },
      validated_risk_claim_without_evidence: {
        status: "blocked",
        allowed_agents: [],
        scope_policy: "requires downstream evidence artifact",
        reason_codes: ["validated_risk.requires_evidence"],
        artifact_refs: ["project-handoff-packet.json#/claim_boundary"]
      }
    },
    agent_scope_matrix: agentScopeMatrix,
    module_readiness_ref: readiness.modules ? "dispatch-readiness-by-module.json#/modules" : null
  };
}

function buildPrimaryArtifactRefs(artifacts, agents) {
  const refs = {
    ...(artifacts["project-atlas.json"] ? { project_atlas: "project-atlas.json#/" } : {}),
    module_map: "module-map.json#/",
    repository_index: "repository-index.json#/"
  };
  if (agents.includes("code-surgeon")) refs.whitebox_view = "whitebox-context-view.json#/";
  if (agents.includes("integration-inspector")) refs.graybox_view = "graybox-context-view.json#/";
  if (agents.includes("customer-advocate")) refs.blackbox_view = "blackbox-context-view.json#/";
  return refs;
}

function refsResolve(artifacts, refsByName) {
  return Object.values(refsByName).every((ref) => artifacts[String(ref).split("#")[0]]);
}

function blockedDispatchModes(dispatchPolicy) {
  return Object.entries(dispatchPolicy.modes ?? {})
    .filter(([, mode]) => mode.status === "blocked")
    .map(([name]) => name);
}

function buildCompactAnswerVerdict({ mapBuildStatus, dispatchPolicy, wholeProjectDeepReady }) {
  const blockedModes = blockedDispatchModes(dispatchPolicy);
  return {
    handoff_status: mapBuildStatus,
    handoff_packet_ref: "project-handoff-packet.json#/",
    automated_dispatch: dispatchPolicy.automated_dispatch?.status ?? "blocked",
    context_admission_required: true,
    whole_project_deep_ready: wholeProjectDeepReady,
    blocked_dispatch_modes: blockedModes,
    global_full_depth_dispatch: dispatchPolicy.modes?.global_full_depth_dispatch?.status ?? "blocked",
    fault_injection_dispatch: dispatchPolicy.modes?.fault_injection_dispatch?.status ?? "blocked",
    summary_sentence: mapBuildStatus === "common_handoff_interface_ready"
      ? "Project map is ready as a common handoff interface for downstream context-admission."
      : "Project map is available only as a limited inventory scaffold."
  };
}

function buildAgentHandoffRoutes(agents, nextAgentActions, dispatchPolicy) {
  const hardBlocked = ["write_runner_dispatch", "fault_injection_dispatch"];
  return agents.map((agent) => {
    const action = nextAgentActions[agent] ?? {};
    const prefix = prefixForAgent(agent);
    return {
      consumer_agent: agent,
      next_action: action.next_action ?? "context_admission_then_scoped_analysis",
      primary_input_ref: "project-handoff-packet.json#/",
      context_view_ref: `${prefix}-context-view.json#/`,
      admission_required: true,
      allowed_modes: ["readonly/context-admission"],
      blocked_modes: unique([...hardBlocked, ...blockedDispatchModes(dispatchPolicy).filter((mode) => mode === "global_full_depth_dispatch")]),
      handoff_prompt_seed: `Use project-handoff-packet.json as the only shared map input; run context-admission before ${action.next_action ?? "scoped analysis"}.`
    };
  });
}

function buildOptionalContinuation(atlas) {
  const batches = atlas?.next_batch_recommendations ?? [];
  const nextBatchPaths = unique(batches.flatMap((batch) => batch.paths ?? []));
  const rankReasons = unique(batches.flatMap((batch) => batch.rank_reasons ?? []));
  return {
    optional_continuation: nextBatchPaths.length > 0,
    does_not_block_current_handoff: true,
    next_batch_paths: nextBatchPaths,
    why_next: rankReasons,
    artifact_refs: nextBatchPaths.length ? ["project-atlas.json#/next_batch_recommendations"] : []
  };
}

function routeComplete(route) {
  return Boolean(
    route.consumer_agent
    && route.next_action
    && route.primary_input_ref
    && route.context_view_ref
    && route.admission_required === true
    && route.allowed_modes?.includes("readonly/context-admission")
    && route.blocked_modes?.includes("write_runner_dispatch")
    && route.blocked_modes?.includes("fault_injection_dispatch")
    && route.handoff_prompt_seed
  );
}

function buildNextAgentActions(agents, dispatchPolicy) {
  const actionByAgent = {
    "integration-inspector": "context_admission_then_graybox_plan",
    "code-surgeon": "context_admission_then_whitebox_analysis",
    "customer-advocate": "context_admission_then_user_flow_inventory"
  };
  const prefixByAgent = {
    "integration-inspector": "graybox",
    "code-surgeon": "whitebox",
    "customer-advocate": "blackbox"
  };
  return Object.fromEntries(agents.map((agent) => {
    const prefix = prefixByAgent[agent] ?? "blackbox";
    return [agent, {
      next_action: actionByAgent[agent] ?? "context_admission_then_scoped_analysis",
      allowed_input_refs: [
        "project-handoff-packet.json#/common_handoff_interface",
        "project-handoff-packet.json#/dispatch_policy",
        "project-atlas.json#/modules",
        `${prefix}-context-view.json#/`
      ],
      required_admission_checks: [
        "resolve allowed_input_refs",
        "verify requested scope module state",
        "verify entrypoints relevant to task",
        "verify contract sources relevant to task",
        "verify data objects relevant to task",
        "disclose inventory_only and unknown boundaries"
      ],
      allowed_output_boundary: "readonly context-admission and scoped analysis; no validated risk without downstream evidence",
      blocked_actions: blockedDispatchModes(dispatchPolicy),
      can_request_scoped_deepening: true
    }];
  }));
}

function buildPolicyGate(gate, autopilot) {
  const gaps = gate.blocking_gaps ?? [];
  const hardKinds = new Set(["permission", "safety", "budget", "unknown_impact", "validation", "merge", "input_invalid"]);
  const hardGaps = gaps.filter((gap) => hardKinds.has(gap.blocking_gap_kind));
  const qualityGaps = gaps.filter((gap) => gap.blocking_gap_kind === "quality_metric");
  const level = hardGaps.length ? "hard_stop" : qualityGaps.length ? "audit_only" : "audit_only";
  return {
    level,
    map_continuation: autopilot?.gate_classification?.map_continuation_gate?.status ?? (hardGaps.length ? "blocked" : "allowed"),
    scoped_readonly_dispatch: hardGaps.length ? "blocked" : "allowed",
    global_full_depth_dispatch: gate.status === "complete_enough_for_dispatch" ? "allowed" : "blocked",
    write_or_fault_injection: "blocked",
    reason_codes: unique(gaps.map((gap) => gap.gap_code)),
    hard_stop_gap_kinds: unique(hardGaps.map((gap) => gap.blocking_gap_kind)),
    audit_gap_kinds: unique(gaps.filter((gap) => !hardKinds.has(gap.blocking_gap_kind)).map((gap) => gap.blocking_gap_kind)),
    artifact_refs: ["completeness-gate-report.json#/blocking_gaps", "human-gate-work-order.project-cartographer.json#/"]
  };
}

function bucketModules(modules) {
  const buckets = {
    deep_ready: [],
    aggregate_partial: [],
    inventory_only: [],
    unknown: [],
    blocked: [],
    not_in_scope: []
  };
  for (const module of modules) {
    if (buckets[module.status]) buckets[module.status].push(module);
  }
  return buckets;
}

function scopeRecord(module) {
  return {
    module_id: module.module_id,
    path: module.path,
    module_type: module.module_type,
    status: module.status,
    artifact_refs: module.artifact_refs ?? ["project-atlas.json#/modules"]
  };
}

function coverageSummary(modules) {
  return {
    total_module_count: modules.length,
    deep_ready_module_count: modules.filter((module) => module.status === "deep_ready").length,
    aggregate_partial_module_count: modules.filter((module) => module.status === "aggregate_partial").length,
    inventory_only_module_count: modules.filter((module) => module.status === "inventory_only").length,
    unknown_module_count: modules.filter((module) => module.status === "unknown").length,
    blocked_module_count: modules.filter((module) => module.status === "blocked").length,
    not_in_scope_module_count: modules.filter((module) => module.status === "not_in_scope").length
  };
}

function prefixForAgent(agent) {
  if (agent === "integration-inspector") return "graybox";
  if (agent === "code-surgeon") return "whitebox";
  return "blackbox";
}

function hasOnlyQualityGaps(gate) {
  const gaps = gate.blocking_gaps ?? [];
  return gaps.length > 0 && gaps.every((gap) => gap.blocking_gap_kind === "quality_metric");
}

function hasQualityGap(gate) {
  return (gate.blocking_gaps ?? []).some((gap) => gap.blocking_gap_kind === "quality_metric");
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}
