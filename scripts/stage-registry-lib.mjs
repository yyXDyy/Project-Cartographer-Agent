import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, SCHEMA_VERSION, nowIso, readJson } from "./common.mjs";

export const STAGE_REGISTRY_PATH = path.join(PROJECT_ROOT, "policies/stage-registry.json");
export const VALID_MIGRATION_STATUSES = new Set(["centralized", "stage_module", "exempt"]);

export function readStageRegistry(registryPath = STAGE_REGISTRY_PATH) {
  return readJson(registryPath);
}

export function stageRegistryFailures(registry = readStageRegistry(), options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const failures = [];
  const stageIds = new Set();
  for (const stage of registry.required_stages ?? []) {
    if (stageIds.has(stage.stage)) failures.push(`stage_registry.duplicate_stage_id: ${stage.stage}`);
    stageIds.add(stage.stage);
    for (const mode of stage.required_in_modes ?? []) {
      if (!["inventory_only", "project_bootstrap", "path_bootstrap", "github_bootstrap", "refill_scope", "deterministic_audit"].includes(mode)) {
        failures.push(`stage_registry.invalid_mode: ${stage.stage} ${mode}`);
      }
    }
    if (!VALID_MIGRATION_STATUSES.has(stage.migration_status)) failures.push(`stage_ownership.invalid_migration_status: ${stage.stage}`);
    if (stage.owner_script && stage.migration_status !== "centralized" && !fs.existsSync(path.join(root, stage.owner_script))) {
      failures.push(`stage_registry.owner_script_missing: ${stage.stage} ${stage.owner_script}`);
    }
    if (stage.doc_sync_exempt && !stage.doc_sync_exempt_reason) failures.push(`stage_registry.skill_doc_drift: ${stage.stage} doc_sync_exempt missing reason`);
  }
  for (const group of registry.required_artifacts ?? []) {
    if (!["inventory_only", "project_bootstrap", "path_bootstrap", "github_bootstrap", "refill_scope", "deterministic_audit"].includes(group.mode)) {
      failures.push(`stage_registry.invalid_mode: required_artifacts ${group.mode}`);
    }
    for (const item of group.artifacts ?? []) {
      if (!item.artifact || !item.primary_owner_stage || !item.schema || typeof item.required !== "boolean") {
        failures.push(`stage_registry.invalid_required_artifact_shape: ${group.mode}`);
      }
    }
  }
  for (const group of registry.required_metrics ?? []) {
    if (!["inventory_only", "project_bootstrap", "path_bootstrap", "github_bootstrap", "refill_scope", "deterministic_audit"].includes(group.mode)) {
      failures.push(`stage_registry.invalid_mode: required_metrics ${group.mode}`);
    }
    for (const item of group.metrics ?? []) {
      if (!item.metric || !item.owner_stage || typeof item.required !== "boolean") {
        failures.push(`stage_registry.invalid_required_metric_shape: ${group.mode}`);
      }
    }
  }
  failures.push(...skillDocSyncFailures(registry, root));
  return failures;
}

export function requiredStagesForMode(mode, registry = readStageRegistry()) {
  return (registry.required_stages ?? []).filter((stage) => (stage.required_in_modes ?? []).includes(mode));
}

export function requiredArtifactsForMode(mode, registry = readStageRegistry()) {
  const explicit = (registry.required_artifacts ?? []).find((group) => group.mode === mode)?.artifacts ?? [];
  if (explicit.length) return explicit;
  const byArtifact = new Map();
  for (const stage of requiredStagesForMode(mode, registry)) {
    for (const artifact of stage.output_artifacts ?? []) {
      if (!byArtifact.has(artifact)) {
        byArtifact.set(artifact, {
          artifact,
          primary_owner_stage: stage.stage,
          schema: schemaForArtifact(artifact),
          required: true
        });
      }
    }
  }
  return [...byArtifact.values()];
}

export function requiredMetricsForMode(mode, registry = readStageRegistry()) {
  const explicit = (registry.required_metrics ?? []).find((group) => group.mode === mode)?.metrics ?? [];
  if (explicit.length) return explicit;
  const byMetric = new Map();
  for (const stage of requiredStagesForMode(mode, registry)) {
    for (const metric of stage.metrics ?? []) {
      if (!byMetric.has(metric)) byMetric.set(metric, { metric, owner_stage: stage.stage, required: true });
    }
  }
  return [...byMetric.values()];
}

export function buildStageOwnershipManifest({ runId, mode, commandSummary, createdAt = nowIso(), registry = readStageRegistry() }) {
  const requiredStages = requiredStagesForMode(mode, registry);
  const requiredArtifacts = requiredArtifactsForMode(mode, registry);
  const requiredMetrics = requiredMetricsForMode(mode, registry);
  const commandRefs = commandSummary?.commands?.map((command) => command.command_id) ?? [];
  const runnerCommandRefs = commandRefs.length ? commandRefs : [];
  const artifactOwnerByName = new Map(requiredArtifacts.map((item) => [item.artifact, item.primary_owner_stage]));
  const metricOwnerByName = new Map(requiredMetrics.map((item) => [item.metric, item.owner_stage]));
  const stage_owners = requiredStages.map((stage) => ({
    skill: stage.skill,
    stage: stage.stage,
    owner_script: stage.migration_status === "centralized" ? "scripts/run-project-cartographer.mjs" : stage.owner_script,
    migration_status: stage.migration_status,
    called_by: "scripts/run-project-cartographer.mjs",
    required: true,
    input_artifact_refs: (stage.input_artifacts ?? []).map((artifact) => `${artifact}#/`),
    output_artifact_refs: (stage.output_artifacts ?? []).map((artifact) => `${artifact}#/`),
    schema_refs: (stage.output_artifacts ?? []).map((artifact) => `schemas/${schemaForArtifact(artifact)}#/`),
    metric_refs: stage.metrics ?? [],
    command_refs: runnerCommandRefs
  }));
  const stageIds = new Set(stage_owners.map((owner) => owner.stage));
  const artifactCovered = requiredArtifacts.filter((item) => stageIds.has(artifactOwnerByName.get(item.artifact))).length;
  const metricCovered = requiredMetrics.filter((item) => stageIds.has(metricOwnerByName.get(item.metric))).length;
  const required_stage_coverage = requiredStages.length ? round(stage_owners.length / requiredStages.length) : 1;
  const artifact_owner_coverage = requiredArtifacts.length ? round(artifactCovered / requiredArtifacts.length) : 1;
  const metric_owner_coverage = requiredMetrics.length ? round(metricCovered / requiredMetrics.length) : 1;
  const stageModuleCount = stage_owners.filter((owner) => owner.migration_status === "stage_module").length;
  const centralizedCount = stage_owners.filter((owner) => owner.migration_status === "centralized").length;
  const stage_module_contract_coverage = requiredStages.length ? round(stageModuleCount / requiredStages.length) : 1;
  return {
    artifact_type: "project-cartographer-stage-ownership-manifest",
    schema_version: SCHEMA_VERSION,
    run_id: runId,
    created_at: createdAt,
    stage_owners,
    required_stage_coverage,
    artifact_owner_coverage,
    metric_owner_coverage,
    metrics: {
      stage_skill_mapping_coverage: required_stage_coverage,
      stage_artifact_owner_coverage: artifact_owner_coverage,
      stage_metric_owner_coverage: metric_owner_coverage,
      stage_module_contract_coverage,
      centralized_required_stage_count: centralizedCount
    }
  };
}

export function auditStageOwnershipManifest(artifacts, failures, registry = readStageRegistry()) {
  const manifest = artifacts["stage-ownership-manifest.json"];
  const run = artifacts["project-cartographer-run.json"];
  const commandIds = new Set(artifacts["project-cartographer-command-summary.json"]?.commands?.map((command) => command.command_id) ?? []);
  if (!manifest || !run) return;
  const requiredStages = requiredStagesForMode(run.mode, registry);
  const requiredArtifacts = requiredArtifactsForMode(run.mode, registry);
  const requiredMetrics = requiredMetricsForMode(run.mode, registry);
  const ownerByStage = new Map((manifest.stage_owners ?? []).map((owner) => [owner.stage, owner]));
  for (const stage of requiredStages) {
    if (!ownerByStage.has(stage.stage)) failures.push(`stage_ownership.required_stage_missing: ${stage.stage}`);
  }
  const stageIds = new Set((manifest.stage_owners ?? []).map((owner) => owner.stage));
  for (const item of requiredArtifacts) {
    if (!stageIds.has(item.primary_owner_stage)) failures.push(`stage_ownership.artifact_owner_missing: ${item.artifact}`);
  }
  for (const item of requiredMetrics) {
    if (!stageIds.has(item.owner_stage)) failures.push(`stage_ownership.metric_owner_missing: ${item.metric}`);
  }
  for (const owner of manifest.stage_owners ?? []) {
    if (!VALID_MIGRATION_STATUSES.has(owner.migration_status)) failures.push(`stage_ownership.invalid_migration_status: ${owner.stage}`);
    if (owner.required && owner.migration_status === "centralized") failures.push(`stage_ownership.centralized_stage_remaining: ${owner.stage}`);
    if (owner.migration_status === "stage_module" && !fs.existsSync(path.join(PROJECT_ROOT, owner.owner_script))) failures.push(`stage_registry.owner_script_missing: ${owner.stage} ${owner.owner_script}`);
    for (const ref of owner.command_refs ?? []) {
      if (!commandIds.has(ref)) failures.push(`command_ref.unresolved: stage-ownership ${owner.stage} -> ${ref}`);
    }
  }
  const stageCoverage = requiredStages.length ? round((manifest.stage_owners ?? []).filter((owner) => requiredStages.some((stage) => stage.stage === owner.stage)).length / requiredStages.length) : 1;
  if (manifest.required_stage_coverage !== stageCoverage || manifest.metrics?.stage_skill_mapping_coverage !== stageCoverage) {
    failures.push(`metric.drift: stage-ownership stage_skill_mapping_coverage expected ${stageCoverage}`);
  }
  const stageModuleCoverage = requiredStages.length ? round((manifest.stage_owners ?? []).filter((owner) => owner.migration_status === "stage_module").length / requiredStages.length) : 1;
  const centralizedCount = (manifest.stage_owners ?? []).filter((owner) => owner.required && owner.migration_status === "centralized").length;
  if (manifest.metrics?.stage_module_contract_coverage !== stageModuleCoverage) failures.push(`metric.drift: stage-ownership stage_module_contract_coverage expected ${stageModuleCoverage}`);
  if (manifest.metrics?.centralized_required_stage_count !== centralizedCount) failures.push(`metric.drift: stage-ownership centralized_required_stage_count expected ${centralizedCount}`);
}

export function skillDocSyncFailures(registry = readStageRegistry(), root = PROJECT_ROOT) {
  const failures = [];
  const docsBySkill = readSkillStageIds(root);
  const registryStages = registry.required_stages ?? [];
  const registryByStage = new Map(registryStages.map((stage) => [stage.stage, stage]));
  const docStageIds = new Set([...docsBySkill.values()].flat());
  for (const [skill, ids] of docsBySkill) {
    const seen = new Set();
    for (const id of ids) {
      if (seen.has(id)) failures.push(`stage_registry.skill_doc_drift: duplicate ${skill} ${id}`);
      seen.add(id);
      if (!registryByStage.has(id)) failures.push(`stage_registry.skill_doc_drift: unknown ${skill} ${id}`);
    }
  }
  for (const stage of registryStages) {
    if (stage.doc_sync_exempt === true) continue;
    if (!docStageIds.has(stage.stage)) failures.push(`stage_registry.skill_doc_drift: registry stage missing from Skill docs ${stage.stage}`);
  }
  return failures;
}

export function readSkillStageIds(root = PROJECT_ROOT) {
  const skillsDir = path.join(root, "skills");
  const result = new Map();
  if (!fs.existsSync(skillsDir)) return result;
  for (const skillName of fs.readdirSync(skillsDir)) {
    const file = path.join(skillsDir, skillName, "SKILL.md");
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    const ids = parseStageIdsFromSkillMarkdown(text);
    if (ids.length) result.set(skillName, ids);
  }
  return result;
}

export function parseStageIdsFromSkillMarkdown(text) {
  const match = String(text).match(/```ya?ml\s*\nproject_cartographer_required_stage_ids:\s*\n(?<body>(?:\s*-\s*[A-Za-z0-9_]+\s*\n?)+)```/m);
  if (!match?.groups?.body) return [];
  return match.groups.body
    .split("\n")
    .map((line) => line.match(/^\s*-\s*([A-Za-z0-9_]+)\s*$/)?.[1])
    .filter(Boolean);
}

export function schemaForArtifact(artifact) {
  const map = {
    "project-cartographer-input.json": "project-cartographer-input.schema.json",
    "project-cartographer-run.json": "project-cartographer-run.schema.json",
    "scope-admission.json": "scope-admission.schema.json",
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
    "human-gate-work-order.project-cartographer.json": "human-gate-work-order.schema.json",
    "project-cartographer-final-answer-manifest.json": "final-answer-manifest.schema.json"
  };
  return map[artifact] ?? artifact.replace(/\.json$/, ".schema.json");
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}
