import { SCHEMA_VERSION } from "./common.mjs";

export function buildFinalAnswerManifestFromArtifacts(artifacts) {
  const run = artifacts["project-cartographer-run.json"] ?? {};
  const scope = artifacts["scope-admission.json"] ?? {};
  const repoIndex = artifacts["repository-index.json"] ?? { indexed_roots: [] };
  const gate = artifacts["completeness-gate-report.json"] ?? { allowed_consumer_agents: [], downstream_readiness_reasons: [] };
  const unknownReport = artifacts["unknown-region-report.json"] ?? { unknown_regions: [] };
  const humanGate = artifacts["human-gate-work-order.project-cartographer.json"] ?? null;
  const atlas = artifacts["project-atlas.json"] ?? null;
  const batchPlan = artifacts["module-batch-plan.json"] ?? null;
  const readiness = artifacts["dispatch-readiness-by-module.json"] ?? null;
  const handoff = artifacts["project-handoff-packet.json"] ?? null;
  const views = ["whitebox-context-view.json", "graybox-context-view.json", "blackbox-context-view.json"]
    .map((name) => artifacts[name])
    .filter(Boolean);
  const claims = [
    { claim_id: "scope_verdict", text: `Scope mode ${scope.scope_mode} was admitted with status ${scope.admission_status}.`, artifact_refs: ["scope-admission.json#/"] },
    { claim_id: "resolved_commit", text: `Resolved commit is ${scope.resolved_commit}.`, artifact_refs: ["scope-admission.json#/resolved_commit"] },
    { claim_id: "index_depth", text: `Index depth is ${run.index_depth}.`, artifact_refs: ["project-cartographer-run.json#/index_depth"] },
    { claim_id: "indexed_roots", text: `Indexed roots: ${repoIndex.indexed_roots?.length ?? 0}.`, artifact_refs: ["repository-index.json#/indexed_roots"] },
    { claim_id: "unknown_regions", text: `Unknown regions: ${unknownReport.unknown_regions?.length ?? 0}.`, artifact_refs: ["unknown-region-report.json#/unknown_regions"] },
    { claim_id: "completeness_gate", text: `Completeness gate status is ${gate.status}.`, artifact_refs: ["completeness-gate-report.json#/status"] },
    { claim_id: "consumer_views", text: `Consumer views generated: ${views.length}.`, artifact_refs: views.map((view) => `${view.artifact_type}.json#/`) },
    { claim_id: "downstream_readiness", text: `Allowed consumer agents: ${gate.allowed_consumer_agents?.join(", ") || "none"}.`, artifact_refs: ["completeness-gate-report.json#/allowed_consumer_agents"] },
    { claim_id: "downstream_readiness_reasons", text: `Downstream readiness reasons recorded for ${gate.downstream_readiness_reasons?.length ?? 0} consumer agents.`, artifact_refs: ["completeness-gate-report.json#/downstream_readiness_reasons"] },
    { claim_id: "downstream_readiness_summary", text: `Downstream readiness summary covers ${gate.downstream_readiness_reasons?.length ?? 0} consumer agents.`, artifact_refs: ["completeness-gate-report.json#/downstream_readiness_reasons"] },
    {
      claim_id: "execution_summary",
      text: "Execution summary is sourced from project-cartographer-validation-summary.json.",
      artifact_refs: [
        "project-cartographer-validation-summary.json#/execution_summary",
        "project-cartographer-run.json#/",
        "project-cartographer-command-summary.json#/"
      ],
      allowed_fields: [
        "adapter_input_generated",
        "runner_completed",
        "validate_run_completed",
        "validate_run_status",
        "final_summary_rendered",
        "final_summary_validated",
        "human_gate_detected",
        "auto_followup_run_performed"
      ]
    },
    { claim_id: "validation_summary", text: "validate-run status is sourced from project-cartographer-validation-summary.json.", artifact_refs: ["project-cartographer-validation-summary.json#/summary"] },
    { claim_id: "quality_metrics_summary", text: "Quality metrics summary is sourced from project-cartographer-validation-summary.json.", artifact_refs: ["project-cartographer-validation-summary.json#/metrics"] }
  ];
  if (humanGate) {
    claims.push(
      { claim_id: "human_gate", text: `Human Gate required with severity ${humanGate.severity}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/"] },
      { claim_id: "human_gate_summary", text: humanGate.gate_reason_summary, artifact_refs: ["human-gate-work-order.project-cartographer.json#/gate_reason_summary"] },
      { claim_id: "human_gate_decisions", text: `Human Gate decisions available: ${humanGate.allowed_decisions.join(", ")}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/decision_matrix"] },
      { claim_id: "recommended_next_action", text: `Recommended next action is ${humanGate.recommended_next_action.decision}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/recommended_next_action"] }
    );
  }
  if (atlas) {
    const coverage = atlas.coverage_summary ?? {};
    claims.push(
      {
        claim_id: "project_atlas_coverage",
        text: `Project atlas coverage: total_modules=${coverage.total_module_count ?? 0}, deep_ready=${coverage.deep_ready_module_count ?? 0}, aggregate_partial=${coverage.aggregate_partial_module_count ?? 0}, inventory_only=${coverage.inventory_only_module_count ?? 0}, not_in_scope=${coverage.not_in_scope_module_count ?? 0}.`,
        artifact_refs: ["project-atlas.json#/coverage_summary"]
      },
      {
        claim_id: "module_batch_plan",
        text: `Module batch plan generated with ${(batchPlan?.selected_batches ?? []).length} selected batch(es).`,
        artifact_refs: ["module-batch-plan.json#/selected_batches"]
      },
      {
        claim_id: "module_dispatch_readiness",
        text: `Module-level downstream readiness generated for ${(readiness?.modules ?? []).length} module(s).`,
        artifact_refs: ["dispatch-readiness-by-module.json#/modules"]
      }
    );
  }
  if (handoff) {
    claims.push(
      {
        claim_id: "project_handoff_packet",
        text: "Project handoff packet is available.",
        artifact_refs: ["project-handoff-packet.json#/"]
      },
      {
        claim_id: "common_handoff_interface",
        text: `Common handoff interface is ${handoff.common_handoff_interface?.status}.`,
        artifact_refs: ["project-handoff-packet.json#/common_handoff_interface"]
      },
      {
        claim_id: "map_build_status",
        text: `Map build status is ${handoff.map_build_status}.`,
        artifact_refs: ["project-handoff-packet.json#/map_build_status"]
      },
      {
        claim_id: "whole_project_handoff_reference",
        text: `Whole-project handoff reference is ${handoff.whole_project_handoff_reference?.status}.`,
        artifact_refs: ["project-handoff-packet.json#/whole_project_handoff_reference/status"]
      },
      {
        claim_id: "automated_dispatch_policy",
        text: `Automated dispatch status is ${handoff.dispatch_policy?.automated_dispatch?.status}.`,
        artifact_refs: ["project-handoff-packet.json#/dispatch_policy/automated_dispatch/status"]
      },
      {
        claim_id: "context_admission_required",
        text: `Context admission required: ${handoff.context_admission?.required === true}.`,
        artifact_refs: ["project-handoff-packet.json#/context_admission"]
      },
      {
        claim_id: "policy_gate",
        text: `Policy gate level is ${handoff.policy_gate?.level}.`,
        artifact_refs: ["project-handoff-packet.json#/policy_gate"]
      },
      {
        claim_id: "next_agent_actions",
        text: `Next agent actions generated for ${Object.keys(handoff.next_agent_actions ?? {}).length} consumer agents.`,
        artifact_refs: ["project-handoff-packet.json#/next_agent_actions"]
      },
      {
        claim_id: "compact_answer_verdict",
        text: `Compact answer verdict reports handoff_status=${handoff.compact_answer_verdict?.handoff_status}, automated_dispatch=${handoff.compact_answer_verdict?.automated_dispatch}, context_admission_required=${handoff.compact_answer_verdict?.context_admission_required === true}.`,
        artifact_refs: ["project-handoff-packet.json#/compact_answer_verdict"]
      },
      {
        claim_id: "agent_handoff_routes",
        text: `Agent handoff routes generated for ${(handoff.agent_handoff_routes ?? []).length} consumer agents.`,
        artifact_refs: ["project-handoff-packet.json#/agent_handoff_routes"]
      },
      {
        claim_id: "optional_continuation",
        text: `Optional continuation does not block current handoff: ${handoff.optional_continuation?.does_not_block_current_handoff === true}.`,
        artifact_refs: ["project-handoff-packet.json#/optional_continuation"]
      }
    );
  }
  return {
    artifact_type: "project-cartographer-final-answer-manifest",
    schema_version: SCHEMA_VERSION,
    run_id: run.run_id ?? scope.run_id,
    allowed_claims: claims,
    forbidden_claims: [
      "all code understood",
      "all integrations covered",
      "whitebox risk validated",
      "graybox risk validated",
      "blackbox risk validated",
      "quality passed",
      "release ready",
      "downstream agents may skip context-admission",
      "whole project is deep-ready unless atlas says true",
      "write runners are allowed",
      "fault injection is allowed"
    ],
    required_sections: [
      "scope verdict",
      "resolved commit",
      "index depth",
      "indexed roots summary",
      "excluded roots summary",
      "unknown region summary",
      "completeness gate status",
      "consumer views generated",
      "downstream readiness",
      "compact handoff verdict",
      "agent handoff routes",
      "common handoff verdict",
      "handoff verdict",
      "policy gate",
      "optional continuation",
      "validation summary",
      "quality metrics summary",
      "full artifact index"
    ],
    source_command_summary_ref: "project-cartographer-command-summary.json#/",
    source_file_summary_ref: "project-cartographer-source-map.json#/"
  };
}

export function buildLlmSynthesisBoundaryFromArtifacts(artifacts) {
  const manifest = artifacts["project-cartographer-final-answer-manifest.json"];
  const moduleMap = artifacts["module-map.json"];
  const unknownReport = artifacts["unknown-region-report.json"];
  const synthesizedItems = [];
  for (const [index, module] of (moduleMap?.modules ?? []).entries()) {
    if ((module.source_refs ?? []).length) {
      synthesizedItems.push({
        item_id: `${module.module_id}:name`,
        field: `module-map.json#/modules/${index}/name`,
        synthesis_kind: "module_naming",
        input_artifact_refs: [`module-map.json#/modules/${index}/root_paths`, "project-skeleton.json#/roots"],
        source_refs: module.source_refs,
        confidence: module.confidence,
        unknown_refs: unknownRefsForModule(unknownReport, module),
        allowed_final_answer_claim: false
      });
    }
    for (const [candidateIndex, candidate] of (module.domain_candidates ?? []).entries()) {
      synthesizedItems.push({
        item_id: `${module.module_id}:domain:${candidateIndex}`,
        field: `module-map.json#/modules/${index}/domain_candidates/${candidateIndex}/label`,
        synthesis_kind: "responsibility_candidate",
        input_artifact_refs: [`module-map.json#/modules/${index}/root_paths`, "project-skeleton.json#/roots"],
        source_refs: candidate.source_refs ?? module.source_refs ?? [],
        confidence: candidate.confidence ?? module.confidence,
        unknown_refs: unknownRefsForModule(unknownReport, module),
        allowed_final_answer_claim: false
      });
    }
  }
  for (const [index, claim] of (manifest?.allowed_claims ?? []).entries()) {
    const sourceRefs = sourceRefsForArtifactRefs(artifacts, claim.artifact_refs ?? []);
    const referencesPostValidationArtifact = (claim.artifact_refs ?? []).some((ref) => String(ref).startsWith("project-cartographer-validation-summary.json#"));
    synthesizedItems.push({
      item_id: `final-answer-claim:${claim.claim_id}`,
      field: `project-cartographer-final-answer-manifest.json#/allowed_claims/${index}/text`,
      synthesis_kind: "final_answer_summary",
      input_artifact_refs: claim.artifact_refs ?? [],
      source_refs: sourceRefs.length ? sourceRefs : referencesPostValidationArtifact ? ["post-validation-artifact-source"] : ["artifact-derived-claim"],
      confidence: sourceRefs.length ? 0.9 : referencesPostValidationArtifact ? 0.8 : 0.75,
      unknown_refs: String(claim.claim_id ?? "").includes("unknown") ? (unknownReport?.unknown_regions ?? []).map((_, unknownIndex) => `unknown-region-report.json#/unknown_regions/${unknownIndex}`) : [],
      allowed_final_answer_claim: true
    });
  }
  const metrics = {
    synthesized_item_source_ref_coverage: synthesizedItems.length ? round(synthesizedItems.filter((item) => item.source_refs?.length).length / synthesizedItems.length) : 1,
    synthesized_item_artifact_ref_coverage: synthesizedItems.length ? round(synthesizedItems.filter((item) => item.input_artifact_refs?.length).length / synthesizedItems.length) : 1,
    synthesized_item_confidence_coverage: synthesizedItems.length ? round(synthesizedItems.filter((item) => typeof item.confidence === "number").length / synthesizedItems.length) : 1
  };
  return {
    artifact_type: "llm-synthesis-boundary",
    schema_version: SCHEMA_VERSION,
    run_id: manifest?.run_id,
    synthesized_items: synthesizedItems,
    metrics
  };
}

function sourceRefsForArtifactRefs(artifacts, refs) {
  const out = [];
  for (const ref of refs) {
    const artifactName = String(ref).split("#")[0];
    collectSourceRefs(artifacts[artifactName], out);
  }
  return unique(out);
}

function collectSourceRefs(value, target) {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) collectSourceRefs(item, target);
    return;
  }
  if (typeof value !== "object") return;
  if (Array.isArray(value.source_refs)) target.push(...value.source_refs);
  for (const child of Object.values(value)) collectSourceRefs(child, target);
}

function unknownRefsForModule(unknownReport, module) {
  const roots = module.root_paths ?? [];
  return (unknownReport?.unknown_regions ?? [])
    .map((unknown, index) => ({ unknown, index }))
    .filter(({ unknown }) => roots.some((rootPath) => isUnder(unknown.path, rootPath) || isUnder(rootPath, unknown.path)))
    .map(({ index }) => `unknown-region-report.json#/unknown_regions/${index}`);
}

function isUnder(rel, rootPath) {
  return rootPath === "." || rel === rootPath || String(rel).startsWith(`${rootPath}/`);
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}
