import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const failures = [];
for (const required of [
  "README.md",
  "docs/project-cartographer-agent-spec.md",
  "policies/project-cartographer-policy.json",
  "policies/stage-registry.json",
  "policies/failure-codes.json",
  "package.json",
  "scripts/run-project-cartographer.mjs",
  "scripts/validate-run.mjs",
  "scripts/render-final-answer-summary.mjs",
  "scripts/validate-final-answer-summary.mjs",
  "scripts/deterministic-audit.mjs",
  "scripts/generate-v1-validation-closure-report.mjs",
  "scripts/test-v1-validation-closure.mjs",
  "scripts/run-refill-scope.mjs",
  "scripts/diff-project-map.mjs",
  "scripts/map-diff-lib.mjs",
  "scripts/audit-spec-coverage.mjs",
  "scripts/stage-registry-lib.mjs",
  "scripts/generate-v3-validation-closure-report.mjs",
  "skills/registry.json",
  "skills/orchestrator/SKILL.md",
  "schemas/project-cartographer-input.schema.json",
  "schemas/script-trigger-audit.schema.json",
  "schemas/script-fact-pipeline-report.schema.json",
  "schemas/stage-registry.schema.json",
  "schemas/stage-ownership-manifest.schema.json",
  "schemas/map-budget-report.schema.json",
  "schemas/llm-synthesis-boundary.schema.json",
  "schemas/parser-quality-report.schema.json",
  "schemas/v1-validation-closure-report.schema.json",
  "schemas/project-cartographer-validation-summary.schema.json",
  "schemas/human-gate-decision.schema.json",
  "schemas/inventory-closeout-summary.schema.json",
  "schemas/v2-validation-closure-report.schema.json",
  "schemas/v3-validation-closure-report.schema.json",
  "schemas/run-artifact-base.schema.json",
  "docs/mvp-status.md",
  "docs/artifact-index.md",
  "docs/spec-implementation-coverage.md",
  "docs/project-cartographer-v1-execution-ledger.md"
]) {
  if (!fs.existsSync(path.join(root, required))) failures.push(`missing project file: ${required}`);
}
const spec = fs.readFileSync(path.join(root, "docs/project-cartographer-agent-spec.md"), "utf8");
for (const requiredText of [
  "Canonical Input Schema",
  "Minimum Command Protocol",
  "Trace and Source Ref Artifacts",
  "project-cartographer-final-answer-manifest.json",
  "Human Gate",
  "Completeness Metrics Dictionary"
]) {
  if (!spec.includes(requiredText)) failures.push(`spec missing required section text: ${requiredText}`);
}
if (failures.length) {
  console.error("Project validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
const schemaFiles = new Set(fs.readdirSync(path.join(root, "schemas")));
for (const schema of [
  "project-cartographer-input.schema.json",
  "project-cartographer-run.schema.json",
  "script-trigger-audit.schema.json",
  "script-fact-pipeline-report.schema.json",
  "stage-registry.schema.json",
  "stage-ownership-manifest.schema.json",
  "map-budget-report.schema.json",
  "llm-synthesis-boundary.schema.json",
  "parser-quality-report.schema.json",
  "v1-validation-closure-report.schema.json",
  "project-cartographer-validation-summary.schema.json",
  "human-gate-decision.schema.json",
  "inventory-closeout-summary.schema.json",
  "v2-validation-closure-report.schema.json",
  "v3-validation-closure-report.schema.json",
  "scope-admission.schema.json",
  "command-summary.schema.json",
  "source-map.schema.json",
  "search-trace.schema.json",
  "repository-index.schema.json",
  "project-skeleton.schema.json",
  "module-map.schema.json",
  "entrypoint-map.schema.json",
  "contract-source-index.schema.json",
  "data-object-index.schema.json",
  "external-dependency-index.schema.json",
  "test-asset-index.schema.json",
  "unknown-region-report.schema.json",
  "context-view.schema.json",
  "context-admission-template.schema.json",
  "context-admission.schema.json",
  "completeness-gate-report.schema.json",
  "final-answer-manifest.schema.json",
  "human-gate-work-order.schema.json",
  "github-mutation-audit.schema.json",
  "repository-cache-manifest.schema.json",
  "refill-response.schema.json",
  "refill-diff.schema.json",
  "deterministic-audit-report.schema.json",
  "project-map-diff.schema.json",
  "project-cartographer-policy.schema.json",
  "failure-codes.schema.json"
]) {
  if (!schemaFiles.has(schema)) failures.push(`missing schema file: ${schema}`);
}
try {
  const { validateSchemaValue } = await import("./common.mjs");
  const registry = JSON.parse(fs.readFileSync(path.join(root, "skills/registry.json"), "utf8"));
  for (const skillName of registry.skills ?? []) {
    const skillPath = path.join(root, "skills", skillName, "SKILL.md");
    if (!fs.existsSync(skillPath)) failures.push(`missing skill file for registry entry: ${skillName}`);
  }
  const policy = JSON.parse(fs.readFileSync(path.join(root, "policies/project-cartographer-policy.json"), "utf8"));
  const policySchema = JSON.parse(fs.readFileSync(path.join(root, "schemas/project-cartographer-policy.schema.json"), "utf8"));
  failures.push(...validateSchemaValue(policy, policySchema, "project-cartographer-policy.json"));
  for (const required of ["runs", ".checkout", "node_modules", "vendor", ".git"]) {
    if (!policy.excluded_path_parts?.includes(required)) failures.push(`policy missing excluded path part: ${required}`);
  }
  for (const phrase of ["all code understood", "release ready", "所有代码已理解"]) {
    if (!policy.forbidden_final_answer_phrases?.includes(phrase)) failures.push(`policy missing forbidden final answer phrase: ${phrase}`);
  }
  const failureRegistry = JSON.parse(fs.readFileSync(path.join(root, "policies/failure-codes.json"), "utf8"));
  const failureRegistrySchema = JSON.parse(fs.readFileSync(path.join(root, "schemas/failure-codes.schema.json"), "utf8"));
  failures.push(...validateSchemaValue(failureRegistry, failureRegistrySchema, "failure-codes.json"));
  const stageRegistry = JSON.parse(fs.readFileSync(path.join(root, "policies/stage-registry.json"), "utf8"));
  const stageRegistrySchema = JSON.parse(fs.readFileSync(path.join(root, "schemas/stage-registry.schema.json"), "utf8"));
  failures.push(...validateSchemaValue(stageRegistry, stageRegistrySchema, "stage-registry.json"));
  const { stageRegistryFailures } = await import("./stage-registry-lib.mjs");
  failures.push(...stageRegistryFailures(stageRegistry, { root }));
  const codes = failureRegistry.failure_codes?.map((entry) => entry.code) ?? [];
  const codeSet = new Set(codes);
  if (codeSet.size !== codes.length) failures.push("failure code registry contains duplicate code");
  const allowedSeverities = new Set(["blocking", "gate_required", "warning"]);
  for (const entry of failureRegistry.failure_codes ?? []) {
    if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(entry.code ?? "")) {
      failures.push(`failure code registry invalid code shape: ${entry.code}`);
    }
    if (!/^[a-z][a-z0-9_]*$/.test(entry.category ?? "")) {
      failures.push(`failure code registry invalid category shape: ${entry.code}`);
    }
    if (!allowedSeverities.has(entry.severity)) {
      failures.push(`failure code registry invalid severity: ${entry.code}`);
    }
  }
  for (const required of [
    "scope_admission.scope_missing",
    "repository_index.incomplete",
    "human_gate.dispatch_not_stopped",
    "downstream_handoff.missing_artifact",
    "final_answer.project_overclaim",
    "final_answer.synthesis_boundary_veto",
    "script_trigger.required_command_missing",
    "script_trigger.required_stage_missing",
    "stage_ownership.required_stage_missing",
    "stage_registry.skill_doc_drift",
    "script_fact.skipped_reason_missing",
    "map_budget.fit_error_exceeded",
    "map_rank.source_ref_missing",
    "llm_synthesis.source_ref_missing",
    "security.mutation_guard_missing",
    "security.target_repo_write_detected",
    "parser_quality.hidden_failure",
    "closure.required_artifact_not_standard",
    "prompt_adapter.invalid_target_accepted",
    "refill.item_diff_missing",
    "command_protocol.missing_step",
    "cache.key_missing",
    "coverage.positive_evidence_missing"
  ]) {
    if (!codeSet.has(required)) failures.push(`failure code registry missing required code: ${required}`);
  }
  const requiredStageDocs = {
    scope_admission: ["orchestrator", "intake-and-scope"],
    repository_indexing: ["repository-indexing"],
    skeleton_build: ["repository-indexing"],
    unknown_gate: ["orchestrator"],
    consumer_view_generation: ["view-generation"],
    final_answer_manifest: ["orchestrator"]
  };
  for (const [stage, allowedSkills] of Object.entries(requiredStageDocs)) {
    const documented = allowedSkills.some((skill) => {
      const skillPath = path.join(root, "skills", skill, "SKILL.md");
      return fs.existsSync(skillPath) && fs.readFileSync(skillPath, "utf8").includes(stage);
    });
    if (!documented) failures.push(`skill required stage doc missing: ${stage}`);
  }
} catch (error) {
  failures.push(`policy validation failed: ${error.message}`);
}
if (failures.length) {
  console.error("Project validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log("Project validation passed");
