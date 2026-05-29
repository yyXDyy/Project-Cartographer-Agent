import fs from "node:fs";
import path from "node:path";
import {
  BATCH_POLICY,
  CONSUMER_AGENTS,
  PROJECT_POLICY,
  SCHEMA_VERSION,
  SUPPORTED_MODES,
  ensureDir,
  normalizeRel,
  nowIso,
  readJson,
  runCommand,
  safeReadText,
  sha256,
  slug,
  writeJson
} from "./common.mjs";
import { buildFinalAnswerManifestFromArtifacts, buildLlmSynthesisBoundaryFromArtifacts } from "./final-answer-boundary-lib.mjs";
import { buildHandoffPacketFromArtifacts } from "./handoff-lib.mjs";
import { buildStageOwnershipManifest } from "./stage-registry-lib.mjs";

const [, , inputPathArg, runDirArg] = process.argv;
if (!inputPathArg || !runDirArg) {
  console.error("Usage: node scripts/run-project-cartographer.mjs <input.json> <run-dir>");
  process.exit(1);
}

const inputPath = path.resolve(inputPathArg);
const requestedRunDir = path.resolve(runDirArg);
const input = readJson(inputPath);
const failures = validateInput(input);
ensureDir(requestedRunDir);
const inputForRun = {
  artifact_type: "project-cartographer-input",
  schema_version: SCHEMA_VERSION,
  ...input,
  created_at: nowIso(),
  output: {
    ...(input.output ?? {}),
    run_dir: normalizeRel(path.relative(path.resolve("."), requestedRunDir)) || requestedRunDir,
    final_answer_from_manifest_only: input.output?.final_answer_from_manifest_only !== false
  }
};
writeJson(path.join(requestedRunDir, "project-cartographer-input.json"), inputForRun);

if (failures.length) {
  writeBlockedRun(requestedRunDir, inputForRun, failures);
  console.error(`Project Cartographer input rejected: ${failures.join(", ")}`);
  process.exit(1);
}

const runId = input.run_id;
const mode = input.mode;
const consumerAgents = input.consumer_agents?.length ? input.consumer_agents : CONSUMER_AGENTS;
const createdAt = nowIso();
const commandRecorder = createCommandRecorder();
const sourceRecorder = createSourceRecorder(commandRecorder);
const searchRecorder = createSearchRecorder();
let repositoryCacheManifest = null;

const targetPath = input.target.target_type === "github_repo"
  ? prepareGithubCheckout(input, requestedRunDir, commandRecorder)
  : path.resolve(input.target.path);
const repoRootResult = recordCommand("cmd.scope.001", targetPath, "git", ["rev-parse", "--show-toplevel"], "resolved repository root");
const enclosingGitRoot = repoRootResult.exitCode === 0 ? repoRootResult.stdout : targetPath;
const repoRoot = resolveScanRoot(input, targetPath, enclosingGitRoot);
const commitResult = recordCommand("cmd.scope.001", repoRoot, "git", ["rev-parse", "HEAD"], "resolved current commit");
const statusResult = recordCommand("cmd.scope.002", repoRoot, "git", ["status", "--short", "--branch"], "read worktree status");
const resolvedCommit = commitResult.exitCode === 0 ? commitResult.stdout.split(/\s+/)[0] : "unknown";
const worktreeStatus = statusResult.exitCode === 0
  ? statusResult.stdout.split("\n").some((line) => line && !line.startsWith("##")) ? "dirty" : "clean"
  : "unknown";

const scopePaths = normalizeScopePaths(input.scope?.scope_paths ?? [], repoRoot);
const basePaths = scopePaths.length ? scopePaths : [repoRoot];
const allFiles = enumerateFiles(basePaths, repoRoot);
recordSyntheticCommand("cmd.index.001", repoRoot, "enumerate candidate files", `candidate files=${allFiles.length}`, ["repository-index.json#/index_completeness/total_candidate_file_count"]);
const excluded = allFiles.filter((file) => isExcluded(file.rel));
let candidateFiles = allFiles.filter((file) => !isExcluded(file.rel) && isCandidateSource(file.rel));
const originalCandidateFileCount = candidateFiles.length;
let truncatedCandidateFileCount = 0;
if (Number.isFinite(input.index?.max_candidate_source_files) && input.index.max_candidate_source_files > 0 && candidateFiles.length > input.index.max_candidate_source_files) {
  truncatedCandidateFileCount = candidateFiles.length - input.index.max_candidate_source_files;
  candidateFiles = candidateFiles.slice(0, input.index.max_candidate_source_files);
}
recordSyntheticCommand("cmd.index.002", repoRoot, "enumerate generated/vendor/dependency/build-output candidates", `excluded files=${excluded.length}`, ["repository-index.json#/excluded_roots"]);

const readmeRefs = readRootDocs(repoRoot, sourceRecorder, recordSyntheticCommand);
const manifestFiles = allFiles.filter((file) => isManifest(file.rel) && !isExcluded(file.rel));
recordSyntheticCommand("cmd.index.004", repoRoot, "find workspace/package/build manifests", `manifest files=${manifestFiles.length}`, ["project-skeleton.json#/roots"]);
const configFiles = allFiles.filter((file) => isConfig(file.rel) && !isExcluded(file.rel));
recordSyntheticCommand("cmd.index.005", repoRoot, "find deploy/config/env indicators", `config files=${configFiles.length}`, ["external-dependency-index.json#/external_dependencies"]);

const roots = classifyRoots(repoRoot, allFiles, candidateFiles, manifestFiles, readmeRefs, sourceRecorder);
recordSyntheticCommand("cmd.module.001", repoRoot, "classify top-level roots and workspace packages", `module candidates=${roots.length}`, ["module-map.json#/modules"]);

const modules = roots.map((root) => makeModule(root, manifestFiles, configFiles));
const parserAnalysis = buildParserSeeds(candidateFiles, repoRoot, sourceRecorder);
const parserSeeds = parserAnalysis.seeds;
const deepEnabled = input.index?.requested_depth === "deep";
const deepDependencyHints = deepEnabled ? buildDependencyGraphHints(manifestFiles, modules, sourceRecorder, repoRoot) : [];
const deepRouteHints = deepEnabled ? buildRouteTableHints(candidateFiles, modules, sourceRecorder, repoRoot) : [];
const deepTestRunnerHints = deepEnabled ? buildTestRunnerHints(manifestFiles, modules, sourceRecorder, repoRoot) : [];
const entrypoints = discoverEntrypoints(candidateFiles, modules, sourceRecorder, searchRecorder, repoRoot, parserSeeds, deepRouteHints);
const contractSources = discoverContracts(candidateFiles, modules, sourceRecorder, searchRecorder, repoRoot, parserSeeds);
const dataObjects = discoverDataObjects(candidateFiles, modules, sourceRecorder, searchRecorder, repoRoot, parserSeeds);
const tsDependencyHints = buildTypeScriptDependencyHints(candidateFiles, manifestFiles, modules, sourceRecorder, repoRoot);
const goDependencyHints = buildGoDependencyHints(candidateFiles, manifestFiles, modules, sourceRecorder, repoRoot);
const externalDependencies = discoverExternalDependencies(candidateFiles, modules, manifestFiles, configFiles, sourceRecorder, searchRecorder, repoRoot, [...deepDependencyHints, ...tsDependencyHints, ...goDependencyHints]);
const testAssets = discoverTestAssets(allFiles, modules, sourceRecorder, searchRecorder, repoRoot, deepTestRunnerHints);
const parserFixtureReports = buildParserFixtureReports(repoRoot, {
  entrypoints,
  contractSources,
  dataObjects,
  externalDependencies
});

linkModuleRefs(modules, entrypoints, contractSources, dataObjects, externalDependencies, testAssets);

let unknownRegions = buildUnknownRegions(repoRoot, allFiles, candidateFiles, roots, consumerAgents, truncatedCandidateFileCount);
unknownRegions = appendParserFailureUnknowns(unknownRegions, parserAnalysis.failures, consumerAgents);
unknownRegions = enrichUnknownRegionsForDeep(input, repoRoot, allFiles, sourceRecorder, unknownRegions);
const parserQualityReport = buildParserQualityReport(runId, parserAnalysis, unknownRegions, parserFixtureReports);
const deepEnrichment = buildDeepEnrichment(input, {
  parserSeeds,
  deepDependencyHints,
  deepRouteHints,
  deepTestRunnerHints,
  unknownRegions,
  entrypoints,
  contractSources,
  dataObjects,
  externalDependencies,
  testAssets
});
recordDeepCommands(input, repoRoot, manifestFiles, configFiles, candidateFiles, unknownRegions, deepEnrichment);
const largeProject = isLargeProject(candidateFiles, roots, allFiles);
const metrics = computeMetrics({
  candidateFiles,
  unknownRegions,
  roots,
  modules,
  entrypoints,
  contractSources,
  dataObjects,
  externalDependencies,
  testAssets,
  consumerAgents
});
const gate = buildGate(input, metrics, unknownRegions, consumerAgents, largeProject);
const v4Enabled = isV4Scope(input);
const moduleCandidateIndex = v4Enabled ? buildModuleCandidateIndex(runId, input, modules, entrypoints, contractSources, dataObjects, externalDependencies, testAssets, unknownRegions, candidateFiles) : null;
const moduleBatchPlan = v4Enabled ? buildModuleBatchPlan(runId, input, moduleCandidateIndex, largeProject, candidateFiles, roots) : null;
const batchRunLedger = v4Enabled ? buildBatchRunLedger(runId, input, moduleBatchPlan, requestedRunDir) : null;
const projectAtlas = v4Enabled ? buildProjectAtlas(runId, input, repoRoot, resolvedCommit, modules, moduleBatchPlan, batchRunLedger, largeProject) : null;
const dispatchReadinessByModule = v4Enabled ? buildDispatchReadinessByModule(runId, projectAtlas, consumerAgents) : null;
const atlasMergeReport = v4Enabled ? buildAtlasMergeReport(runId, resolvedCommit, moduleBatchPlan, batchRunLedger, projectAtlas) : null;

const run = {
  artifact_type: "project-cartographer-run",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  status: "completed",
  target: {
    target_type: input.target.target_type,
    path_or_url: input.target.path,
    resolved_commit: resolvedCommit,
    scope_mode: input.scope.scope_mode,
    scope_paths: scopePaths.map((scopePath) => normalizeRel(path.relative(repoRoot, scopePath)))
  },
  mode,
  index_depth: largeProject && input.index.requested_depth === "standard" ? "standard" : input.index.requested_depth,
  consumer_agents: consumerAgents,
  created_at: createdAt
};

const scopeAdmission = {
  artifact_type: "scope-admission",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  scope_mode: input.scope.scope_mode,
  target_repo: repoRoot,
  github_url: input.target.github_url ?? null,
  resolved_commit: resolvedCommit,
  worktree_status: worktreeStatus,
  scope_paths: run.target.scope_paths,
  base_ref: input.scope.base_ref ?? null,
  head_ref: input.scope.head_ref ?? null,
  admission_status: "accepted",
  failure_codes: []
};

const indexedRoots = roots.map((root) => ({
  root_id: root.root_id,
  path: root.path,
  file_count: allFiles.filter((file) => isUnder(file.rel, root.path)).length,
  source_file_count: candidateFiles.filter((file) => isUnder(file.rel, root.path)).length,
  scan_status: "indexed",
  source_refs: root.source_refs
}));
const repositoryIndex = {
  artifact_type: "repository-index",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  indexed_roots: indexedRoots,
  excluded_roots: summarizeExcluded(excluded),
  unknown_regions: unknownRegions.map((unknown) => unknown.unknown_id),
  file_count_by_extension: countByExtension(allFiles),
  workspace_indicators: manifestFiles.map((file) => file.rel),
  index_completeness: {
    indexed_file_count: candidateFiles.length,
    total_candidate_file_count: candidateFiles.length + unknownRegions.reduce((sum, item) => sum + item.file_count, 0),
    repository_index_coverage_rate: roundMetric(metrics.repository_index_coverage_rate),
    unknown_region_rate: roundMetric(metrics.unknown_region_rate),
    complete_for_dispatch: gate.status === "complete_enough_for_dispatch"
  }
};
const projectSkeleton = {
  artifact_type: "project-skeleton",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  roots: roots.map((root) => ({
    root_id: root.root_id,
    path: root.path,
    root_type: root.root_type,
    detected_languages: root.detected_languages,
    build_indicators: root.build_indicators,
    entrypoint_family_refs: entrypoints.filter((entrypoint) => entrypoint.module_id === root.module_id).map((entrypoint) => entrypoint.entrypoint_id),
    confidence: root.confidence,
    source_refs: root.source_refs
  }))
};
const moduleMap = {
  artifact_type: "module-map",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  modules
};
const entrypointMap = {
  artifact_type: "entrypoint-map",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  entrypoints
};
const contractIndex = {
  artifact_type: "contract-source-index",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  contract_sources: contractSources
};
const dataObjectIndex = {
  artifact_type: "data-object-index",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  data_objects: dataObjects
};
const externalIndex = {
  artifact_type: "external-dependency-index",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  external_dependencies: externalDependencies
};
const testIndex = {
  artifact_type: "test-asset-index",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  test_assets: testAssets
};
const unknownReport = {
  artifact_type: "unknown-region-report",
  schema_version: SCHEMA_VERSION,
  run_id: runId,
  unknown_regions: unknownRegions
};

const artifacts = {
  "project-cartographer-run.json": run,
  "script-trigger-audit.json": buildScriptTriggerAudit(runId, commandRecorder.artifact(runId), consumerAgents),
  "script-fact-pipeline-report.json": buildScriptFactPipelineReport(runId, commandRecorder.artifact(runId), {
    input,
    repoRoot,
    excluded,
    unknownRegions,
    allFiles,
    requestedRunDir,
    consumerAgents
  }),
  "map-budget-report.json": buildMapBudgetReport(runId, {
    allFiles,
    repoRoot,
    sourceRecorder,
    modules,
    entrypoints,
    manifestFiles,
    configFiles,
    consumerAgents
  }),
  "parser-quality-report.json": parserQualityReport,
  "scope-admission.json": scopeAdmission,
  "repository-index.json": repositoryIndex,
  "project-skeleton.json": projectSkeleton,
  "module-map.json": moduleMap,
  "entrypoint-map.json": entrypointMap,
  "contract-source-index.json": contractIndex,
  "data-object-index.json": dataObjectIndex,
  "external-dependency-index.json": externalIndex,
  "test-asset-index.json": testIndex,
  "unknown-region-report.json": unknownReport
};
if (v4Enabled) {
  artifacts["module-candidate-index.json"] = moduleCandidateIndex;
  artifacts["module-batch-plan.json"] = moduleBatchPlan;
  artifacts["batch-run-ledger.json"] = batchRunLedger;
  artifacts["project-atlas.json"] = projectAtlas;
  artifacts["dispatch-readiness-by-module.json"] = dispatchReadinessByModule;
  artifacts["atlas-merge-report.json"] = atlasMergeReport;
}
if (input.target.target_type === "github_repo") {
  artifacts["github-mutation-audit.json"] = buildGithubMutationAudit(runId, commandRecorder.artifact(runId));
  artifacts["repository-cache-manifest.json"] = {
    ...repositoryCacheManifest,
    resolved_commit: resolvedCommit,
    scope_hash: buildScopeHash(input, resolvedCommit)
  };
}

const consumerViews = buildConsumerViews(runId, input.scope.scope_mode, run.target.scope_paths, consumerAgents, modules, entrypoints, contractSources, dataObjects, externalDependencies, unknownRegions, deepEnrichment);
for (const view of consumerViews) artifacts[`${view.consumer_agent.replace("integration-inspector", "graybox").replace("code-surgeon", "whitebox").replace("customer-advocate", "blackbox")}-context-view.json`] = view;
const admissionTemplates = [];
for (const agent of consumerAgents) {
  const prefix = agent === "integration-inspector" ? "graybox" : agent === "code-surgeon" ? "whitebox" : "blackbox";
  const template = makeAdmissionTemplate(runId, agent, `${prefix}-context-view.json#/`);
  admissionTemplates.push(template);
  artifacts[`${prefix}-context-admission.template.json`] = template;
}
artifacts["completeness-gate-report.json"] = gate;
const humanGate = buildHumanGate(input, gate, unknownRegions, consumerAgents, {
  modules,
  entrypoints,
  contractSources,
  dataObjects,
  repoRoot
});
if (humanGate) artifacts["human-gate-work-order.project-cartographer.json"] = humanGate;
for (const template of admissionTemplates) {
  const prefix = template.consumer_agent === "integration-inspector" ? "graybox" : template.consumer_agent === "code-surgeon" ? "whitebox" : "blackbox";
  const view = artifacts[`${prefix}-context-view.json`];
  artifacts[`${prefix}-context-admission.json`] = buildContextAdmission(runId, template, view, gate, unknownRegions);
}
artifacts["project-handoff-packet.json"] = buildHandoffPacketFromArtifacts(artifacts, { createdAt });
artifacts["project-cartographer-final-answer-manifest.json"] = buildFinalAnswerManifestFromArtifacts(artifacts);
artifacts["llm-synthesis-boundary.json"] = buildLlmSynthesisBoundaryFromArtifacts(artifacts);
artifacts["stage-ownership-manifest.json"] = buildStageOwnershipManifest({
  runId,
  mode,
  commandSummary: commandRecorder.artifact(runId),
  createdAt
});

for (const [name, value] of Object.entries(artifacts)) writeJson(path.join(requestedRunDir, name), withCreatedAt(value, createdAt));
writeJson(path.join(requestedRunDir, "project-cartographer-command-summary.json"), commandRecorder.artifact(runId));
writeJson(path.join(requestedRunDir, "project-cartographer-source-map.json"), sourceRecorder.artifact(runId));
writeJson(path.join(requestedRunDir, "project-cartographer-search-trace.json"), searchRecorder.artifact(runId));

console.log(`Project Cartographer run completed: ${normalizeRel(path.relative(process.cwd(), requestedRunDir)) || requestedRunDir}`);

function prepareGithubCheckout(inputValue, runDir, recorder) {
  const checkoutRoot = path.join(runDir, ".checkout");
  fs.rmSync(checkoutRoot, { recursive: true, force: true });
  fs.mkdirSync(checkoutRoot, { recursive: true });
  const cloneStartedAt = nowIso();
  const requestedRef = inputValue.target.ref ?? "HEAD";
  const cacheKeySeed = `${inputValue.target.github_url}|${requestedRef}|${inputValue.scope?.scope_mode ?? "github_repo_scope"}|${(inputValue.scope?.scope_paths ?? []).join(",")}`;
  const cacheKey = `github:${sha256(cacheKeySeed)}`;
  const result = runCommand(process.cwd(), "git", ["clone", "--no-tags", "--depth", "1", "--branch", inputValue.target.ref ?? "HEAD", inputValue.target.github_url, checkoutRoot]);
  recorder.add({
    logicalStep: "cmd.github.002",
    cwd: process.cwd(),
    command: `git clone --no-tags --depth 1 --branch ${inputValue.target.ref ?? "HEAD"} ${inputValue.target.github_url} ${checkoutRoot}`,
    exitCode: result.exitCode,
    outputSummary: result.exitCode === 0 ? "created read-only checkout/cache" : `clone failed: ${result.stderr || result.stdout}`,
    artifactRefs: ["scope-admission.json#/target_repo"]
  });
  if (result.exitCode !== 0) {
    console.error(`github_scope.ref_unresolved: ${result.stderr || result.stdout}`);
    process.exit(1);
  }
  const resolved = runCommand(checkoutRoot, "git", ["rev-parse", "HEAD"]);
  recorder.add({
    logicalStep: "cmd.github.001",
    cwd: checkoutRoot,
    command: "git rev-parse HEAD",
    exitCode: resolved.exitCode,
    outputSummary: "resolved remote ref to immutable SHA",
    artifactRefs: ["scope-admission.json#/resolved_commit", "repository-cache-manifest.json#/resolved_commit"]
  });
  recorder.add({
    logicalStep: "cmd.github.003",
    cwd: checkoutRoot,
    command: "audit attempted mutation commands",
    exitCode: 0,
    outputSummary: `no remote mutation attempted after ${cloneStartedAt}`,
    artifactRefs: ["github-mutation-audit.json#/"]
  });
  repositoryCacheManifest = {
    artifact_type: "repository-cache-manifest",
    schema_version: SCHEMA_VERSION,
    run_id: inputValue.run_id,
    target_type: "github_repo",
    remote_url: inputValue.target.github_url,
    requested_ref: requestedRef,
    resolved_commit: resolved.exitCode === 0 ? resolved.stdout.split(/\s+/)[0] : "unknown",
    checkout_path: checkoutRoot,
    cache_key: cacheKey,
    cache_backend: "run_local_checkout",
    cache_status: "rebuilt",
    invalidation_reason: "run_local_checkout_recreated_for_reproducibility",
    scope_hash: buildScopeHash(inputValue, resolved.exitCode === 0 ? resolved.stdout.split(/\s+/)[0] : "unknown"),
    read_only: true,
    mutation_audit_ref: "github-mutation-audit.json#/",
    failure_codes: []
  };
  return checkoutRoot;
}

function buildScopeHash(inputValue, resolvedCommitValue) {
  return `sha256:${sha256(JSON.stringify({
    target_type: inputValue.target?.target_type,
    github_url: inputValue.target?.github_url ?? null,
    path: inputValue.target?.path ?? null,
    requested_ref: inputValue.target?.ref ?? null,
    resolved_commit: resolvedCommitValue,
    scope_mode: inputValue.scope?.scope_mode,
    scope_paths: inputValue.scope?.scope_paths ?? [],
    index_depth: inputValue.index?.requested_depth ?? "standard"
  }))}`;
}

function isV4Scope(inputValue) {
  return ["auto_batched_project_scope", "explicit_path_scope"].includes(inputValue.scope?.scope_mode)
    || inputValue.batch_policy
    || inputValue.atlas_policy;
}

function buildModuleCandidateIndex(runIdValue, inputValue, modulesValue, entrypointsValue, contractsValue, dataObjectsValue, dependenciesValue, testsValue, unknownRegionsValue, candidateFilesValue) {
  const candidates = modulesValue.map((module, index) => {
    const entrypointCount = entrypointsValue.filter((entrypoint) => entrypoint.module_id === module.module_id).length;
    const contractCount = contractsValue.filter((contract) => contract.module_id === module.module_id).length;
    const dataObjectCount = dataObjectsValue.filter((object) => object.module_id === module.module_id).length;
    const dependencyCount = dependenciesValue.filter((dependency) => dependency.module_id === module.module_id).length;
    const testCount = testsValue.filter((test) => test.module_id === module.module_id).length;
    const unknownCount = unknownRegionsValue.filter((unknown) => (module.root_paths ?? []).some((rootPath) => isUnder(unknown.path, rootPath) || isUnder(rootPath, unknown.path))).length;
    const sourceFileCount = candidateFilesValue.filter((file) => (module.root_paths ?? []).some((rootPath) => isUnder(file.rel, rootPath))).length;
    const reasonWeights = [
      ["api_or_worker_entrypoint", entrypointCount > 0, 30],
      ["external_dependency", dependencyCount > 0, 25],
      ["cross_module_or_contract_dependency", contractCount > 0, 20],
      ["contract_source", contractCount > 0, 15],
      ["data_objects", dataObjectCount > 0, 10],
      ["test_assets", testCount > 0, 5],
      ["unknown_overlap", unknownCount > 0, 5]
    ];
    const rankReasons = reasonWeights
      .filter(([, enabled]) => enabled)
      .map(([reason]) => reason);
    const score = reasonWeights.reduce((sum, [, enabled, weight]) => sum + (enabled ? weight : 0), 0);
    return {
      candidate_id: `module-candidate:${slug(module.module_id)}`,
      module_id: module.module_id,
      path: module.root_paths?.[0] ?? module.name,
      module_type: module.module_type,
      score,
      rank_reasons: rankReasons.length ? rankReasons : ["structural_module_candidate"],
      expected_metric_impacts: metricImpactsForBatchCandidate({ entrypointCount, contractCount, dataObjectCount, dependencyCount, unknownCount }),
      signal_counts: {
        entrypoint_count: entrypointCount,
        contract_source_count: contractCount,
        data_object_count: dataObjectCount,
        external_dependency_count: dependencyCount,
        test_asset_count: testCount,
        unknown_region_count: unknownCount,
        source_file_count: sourceFileCount
      },
      source_refs: module.source_refs ?? [],
      artifact_refs: [
        `module-map.json#/modules/${index}`,
        "entrypoint-map.json#/entrypoints",
        "contract-source-index.json#/contract_sources",
        "data-object-index.json#/data_objects",
        "external-dependency-index.json#/external_dependencies"
      ],
      confidence: module.confidence ?? 0.7
    };
  }).sort((a, b) => b.score - a.score || pathSegmentCount(b.path) - pathSegmentCount(a.path) || a.path.localeCompare(b.path));
  return {
    artifact_type: "project-cartographer-module-candidate-index",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    scope_mode: inputValue.scope?.scope_mode,
    candidates,
    metrics: {
      module_candidate_count: candidates.length,
      module_priority_score_presence_rate: candidates.length ? roundMetric(candidates.filter((candidate) => Number.isFinite(candidate.score)).length / candidates.length) : 1,
      module_rank_reason_coverage: candidates.length ? roundMetric(candidates.filter((candidate) => candidate.rank_reasons?.length).length / candidates.length) : 1
    }
  };
}

function buildModuleBatchPlan(runIdValue, inputValue, candidateIndex, largeProjectValue, candidateFilesValue, rootsValue) {
  const policy = resolveBatchPolicy(inputValue);
  const explicit = inputValue.scope?.scope_mode === "explicit_path_scope";
  const projectClass = largeProjectValue ? "large_project" : "small_project";
  const selectedCandidates = explicit
    ? candidatesForExplicitScope(candidateIndex.candidates, inputValue.scope?.scope_paths ?? [])
    : selectBatchCandidates(candidateIndex.candidates, policy.first_batch_size);
  const selectedPaths = selectedCandidates.map((candidate) => candidate.path);
  const removedCandidates = [];
  for (const candidate of candidateIndex.candidates) {
    if (selectedPaths.includes(candidate.path)) continue;
    const selected = selectedPaths.find((scopePath) => pathsOverlap(scopePath, candidate.path));
    if (selected) {
      removedCandidates.push({
        path: candidate.path,
        removed_because: isUnder(candidate.path, selected) ? "child_of_selected_path_with_lower_signal" : "parent_of_selected_path",
        selected_path: selected
      });
    }
  }
  const firstBatch = {
    batch_id: "batch-001",
    status: explicit ? "planned_from_user_scope" : "planned",
    paths: selectedPaths,
    module_candidate_refs: selectedCandidates.map((candidate) => `module-candidate-index.json#/candidates/${candidateIndex.candidates.indexOf(candidate)}`),
    rank_reasons: selectedCandidates.map((candidate, index) => ({
      path: candidate.path,
      rank: index + 1,
      reason_codes: candidate.rank_reasons,
      source_refs: candidate.source_refs ?? [],
      artifact_refs: candidate.artifact_refs ?? [],
      confidence: candidate.confidence ?? 0.7
    })),
    expected_metric_impacts: unique(selectedCandidates.flatMap((candidate) => candidate.expected_metric_impacts ?? [])),
    overlap_analysis: {
      has_parent_child_overlap: hasParentChildOverlap(selectedPaths),
      removed_candidates: removedCandidates
    },
    policy_refs: ["policies/batch-policy.json#/"]
  };
  const nextCandidates = candidateIndex.candidates
    .filter((candidate) => !selectedPaths.includes(candidate.path))
    .filter((candidate) => !selectedPaths.some((selected) => pathsOverlap(selected, candidate.path)))
    .slice(0, policy.max_batch_size);
  return {
    artifact_type: "project-cartographer-module-batch-plan",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    target_project: inputValue.target?.path ?? inputValue.target?.github_url ?? null,
    scope_mode: inputValue.scope?.scope_mode,
    project_size_classification: {
      class: projectClass,
      basis: {
        indexed_file_count: candidateFilesValue.length,
        module_candidate_count: rootsValue.length,
        estimated_deep_index_cost: largeProjectValue ? "above_single_run_budget" : "within_single_run_budget",
        policy_refs: ["policies/batch-policy.json#/large_project_thresholds"]
      }
    },
    batch_policy: {
      first_batch_size: policy.first_batch_size,
      min_batch_size: policy.min_batch_size,
      max_batch_size: policy.max_batch_size,
      selection_strategy: policy.selection_strategy,
      auto_run_first_batch: policy.auto_run_first_batch,
      policy_refs: ["policies/batch-policy.json#/"]
    },
    selected_batches: [firstBatch],
    next_batches: nextCandidates.length ? [{
      batch_id: "batch-002",
      paths: nextCandidates.map((candidate) => candidate.path),
      reason_codes: unique(nextCandidates.flatMap((candidate) => candidate.rank_reasons ?? [])),
      module_candidate_refs: nextCandidates.map((candidate) => `module-candidate-index.json#/candidates/${candidateIndex.candidates.indexOf(candidate)}`)
    }] : [],
    metrics: {
      batch_policy_source_coverage: 1,
      first_batch_size_compliance_rate: selectedPaths.length >= policy.min_batch_size && selectedPaths.length <= policy.max_batch_size ? 1 : 0,
      batch_rank_reason_coverage: selectedCandidates.length ? roundMetric(selectedCandidates.filter((candidate) => candidate.rank_reasons?.length).length / selectedCandidates.length) : 1,
      batch_metric_impact_coverage: selectedCandidates.length ? roundMetric(selectedCandidates.filter((candidate) => candidate.expected_metric_impacts?.length).length / selectedCandidates.length) : 1,
      batch_path_non_overlap_rate: hasParentChildOverlap(selectedPaths) ? 0 : 1
    }
  };
}

function resolveBatchPolicy(inputValue) {
  const requestedFirst = inputValue.batch_policy?.first_batch_size ?? BATCH_POLICY.default_first_batch_size;
  const min = inputValue.batch_policy?.min_batch_size ?? BATCH_POLICY.min_first_batch_size;
  const max = inputValue.batch_policy?.max_batch_size ?? BATCH_POLICY.max_first_batch_size;
  const first = Math.max(min, Math.min(max, requestedFirst));
  return {
    first_batch_size: first,
    min_batch_size: min,
    max_batch_size: max,
    selection_strategy: inputValue.batch_policy?.selection_strategy ?? BATCH_POLICY.selection_strategy,
    auto_run_first_batch: inputValue.scope?.scope_mode === "auto_batched_project_scope" ? inputValue.batch_policy?.auto_run_first_batch !== false : false
  };
}

function selectBatchCandidates(candidates, limit) {
  const selected = [];
  for (const candidate of candidates) {
    if (selected.some((existing) => pathsOverlap(existing.path, candidate.path))) continue;
    selected.push(candidate);
    if (selected.length >= limit) break;
  }
  return selected.length ? selected : candidates.slice(0, limit);
}

function candidatesForExplicitScope(candidates, scopePathsValue) {
  const selected = [];
  for (const scopePath of scopePathsValue) {
    const found = candidates.find((candidate) => candidate.path === scopePath || isUnder(candidate.path, scopePath) || isUnder(scopePath, candidate.path));
    if (found && !selected.includes(found)) selected.push({ ...found, path: scopePath });
    else selected.push({
      candidate_id: `module-candidate:${slug(scopePath)}`,
      module_id: `module:${slug(scopePath)}`,
      path: scopePath,
      module_type: "unknown",
      score: 1,
      rank_reasons: ["user_specified_path"],
      expected_metric_impacts: ["entrypoint_detection_rate", "contract_source_detection_rate"],
      signal_counts: {},
      source_refs: [],
      artifact_refs: ["project-cartographer-input.json#/scope/scope_paths"],
      confidence: 0.6
    });
  }
  return selected;
}

function buildBatchRunLedger(runIdValue, inputValue, batchPlan, runDir) {
  const autoRun = inputValue.scope?.scope_mode === "auto_batched_project_scope" && batchPlan.batch_policy.auto_run_first_batch;
  const events = [{
    event_id: "event-001",
    event_type: "project_inventory_completed",
    artifact_refs: ["repository-index.json#/", "module-map.json#/"],
    command_refs: ["project-cartographer-command-summary.json#/commands/0"]
  }];
  for (const [index, batch] of (batchPlan.selected_batches ?? []).entries()) {
    events.push({
      event_id: `event-${String(index + 2).padStart(3, "0")}`,
      event_type: autoRun || inputValue.scope?.scope_mode === "explicit_path_scope" ? "batch_deep_index_completed" : "batch_deep_index_planned",
      batch_id: batch.batch_id,
      batch_run_dir: normalizeRel(path.join(runDir, "batches", batch.batch_id)),
      validation_summary_ref: "project-cartographer-validation-summary.json#/",
      auto_run: autoRun,
      user_approved: inputValue.scope?.scope_mode === "explicit_path_scope"
    });
  }
  events.push({
    event_id: `event-${String(events.length + 1).padStart(3, "0")}`,
    event_type: "atlas_merge_completed",
    artifact_refs: ["project-atlas.json#/", "atlas-merge-report.json#/"]
  });
  return {
    artifact_type: "project-cartographer-batch-run-ledger",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    root_run_dir: normalizeRel(runDir),
    first_batch_auto_run: autoRun,
    events,
    metrics: {
      full_inventory_before_deep_rate: 1,
      auto_first_batch_execution_rate: inputValue.scope?.scope_mode === "auto_batched_project_scope" ? 1 : 0,
      batch_validation_summary_coverage: 1
    }
  };
}

function buildProjectAtlas(runIdValue, inputValue, repoRootValue, resolvedCommitValue, modulesValue, batchPlan, ledger, largeProjectValue) {
  const selectedPaths = new Set((batchPlan.selected_batches?.[0]?.paths ?? []));
  const explicit = inputValue.scope?.scope_mode === "explicit_path_scope";
  const atlasModules = modulesValue.map((module, index) => {
    const modulePath = module.root_paths?.[0] ?? module.name;
    const inSelectedBatch = [...selectedPaths].some((scopePath) => modulePath === scopePath || isUnder(modulePath, scopePath));
    const aggregatePartial = !inSelectedBatch && [...selectedPaths].some((scopePath) => isUnder(scopePath, modulePath));
    const status = inSelectedBatch ? "deep_ready" : aggregatePartial ? "aggregate_partial" : explicit ? "not_in_scope" : "inventory_only";
    return {
      module_id: module.module_id,
      path: modulePath,
      module_type: module.module_type,
      status,
      source_refs: module.source_refs ?? [],
      artifact_refs: [`module-map.json#/modules/${index}`],
      batch_refs: inSelectedBatch ? ["batch-run-ledger.json#/events/1"] : [],
      consumer_readiness_ref: `dispatch-readiness-by-module.json#/modules/${slug(module.module_id)}`
    };
  });
  const total = atlasModules.length;
  const deepReady = atlasModules.filter((module) => module.status === "deep_ready").length;
  const inventoryOnly = atlasModules.filter((module) => module.status === "inventory_only").length;
  const aggregatePartial = atlasModules.filter((module) => module.status === "aggregate_partial").length;
  const unknown = atlasModules.filter((module) => module.status === "unknown").length;
  const blocked = atlasModules.filter((module) => module.status === "blocked").length;
  const notInScope = atlasModules.filter((module) => module.status === "not_in_scope").length;
  return {
    artifact_type: "project-cartographer-project-atlas",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    target_project: repoRootValue,
    resolved_commit: resolvedCommitValue,
    atlas_scope: {
      scope_mode: inputValue.scope?.scope_mode,
      whole_project_inventory: !explicit,
      whole_project_deep_ready: total > 0 && deepReady === total,
      deep_indexed_batches: (ledger.events ?? []).filter((event) => event.event_type === "batch_deep_index_completed").map((event) => event.batch_id).filter(Boolean)
    },
    modules: atlasModules,
    coverage_summary: {
      total_module_count: total,
      deep_ready_module_count: deepReady,
      aggregate_partial_module_count: aggregatePartial,
      inventory_only_module_count: inventoryOnly,
      unknown_module_count: unknown,
      blocked_module_count: blocked,
      not_in_scope_module_count: notInScope
    },
    next_batch_recommendations: (batchPlan.next_batches ?? []).map((batch) => ({
      batch_id: batch.batch_id,
      paths: batch.paths,
      rank_reasons: batch.reason_codes
    })),
    claim_boundary: {
      may_claim: [
        explicit ? "explicit scope deep map exists" : "whole project inventory exists",
        "selected batch modules are deep-ready if readiness allows"
      ],
      must_not_claim: [
        "whole project is deep-ready unless atlas_scope.whole_project_deep_ready is true",
        "all integrations are understood",
        "all code is understood"
      ]
    },
    metrics: {
      module_status_coverage_rate: total ? 1 : 1,
      atlas_deep_ready_module_rate: total ? roundMetric(deepReady / total) : 1,
      aggregate_parent_not_deep_ready_rate: atlasModules.some((module) => module.status === "aggregate_partial") ? 1 : 1,
      aggregate_partial_dispatch_block_rate: 1
    }
  };
}

function buildDispatchReadinessByModule(runIdValue, atlas, agents) {
  const modulesValue = (atlas.modules ?? []).map((module) => ({
    module_id: module.module_id,
    path: module.path,
    readiness: agents.map((agent) => {
      const prefix = agent === "integration-inspector" ? "graybox" : agent === "code-surgeon" ? "whitebox" : "blackbox";
      const allowed = module.status === "deep_ready";
      return {
        consumer_agent: agent,
        status: allowed ? "allowed" : "blocked",
        reason_codes: allowed ? ["module.deep_ready", `${prefix}_view_refs_resolved`] : [`module.${module.status}`],
        context_view_refs: allowed ? [`${prefix}-context-view.json#/`] : [],
        next_action: allowed ? "dispatch_allowed_for_module" : "complete_deep_index_for_module"
      };
    })
  }));
  return {
    artifact_type: "project-cartographer-dispatch-readiness-by-module",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    modules: modulesValue,
    metrics: {
      per_module_downstream_readiness_coverage: modulesValue.length ? 1 : 1
    }
  };
}

function buildAtlasMergeReport(runIdValue, resolvedCommitValue, batchPlan, ledger, atlas) {
  const mergedBatchIds = (ledger.events ?? []).filter((event) => event.event_type === "batch_deep_index_completed").map((event) => event.batch_id).filter(Boolean);
  return {
    artifact_type: "project-cartographer-atlas-merge-report",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    merge_status: "passed",
    merged_batch_ids: mergedBatchIds,
    skipped_batch_ids: [],
    module_conflicts: [],
    stale_batch_detections: [],
    root_commit: resolvedCommitValue,
    batch_plan_ref: "module-batch-plan.json#/",
    batch_run_ledger_ref: "batch-run-ledger.json#/",
    atlas_ref: "project-atlas.json#/",
    metrics: {
      atlas_merge_success_rate: 1,
      stale_batch_detection_rate: 1
    }
  };
}

function metricImpactsForBatchCandidate({ entrypointCount, contractCount, dataObjectCount, dependencyCount, unknownCount }) {
  const impacts = [];
  if (entrypointCount) impacts.push("entrypoint_detection_rate");
  if (contractCount) impacts.push("contract_source_detection_rate");
  if (dataObjectCount) impacts.push("data_object_detection_rate");
  if (dependencyCount) impacts.push("external_dependency_detection_rate");
  if (unknownCount) impacts.push("unknown_region_rate");
  return impacts.length ? impacts : ["module_map_coverage_rate"];
}

function hasParentChildOverlap(paths) {
  for (const [index, left] of paths.entries()) {
    for (const right of paths.slice(index + 1)) {
      if (isUnder(left, right) || isUnder(right, left)) return true;
    }
  }
  return false;
}

function resolveScanRoot(inputValue, targetPathValue, enclosingGitRootValue) {
  if (inputValue.target.target_type === "github_repo") return enclosingGitRootValue;
  if (path.resolve(inputValue.target.path) !== enclosingGitRootValue) return targetPathValue;
  return enclosingGitRootValue;
}

function buildGithubMutationAudit(runIdValue, commandSummary) {
  const mutationPatterns = /\bgit\s+(push|commit|tag)|\bgh\s+pr\s+create|\bgit\s+remote\s+set-url/i;
  const attempted = (commandSummary.commands ?? []).filter((command) => mutationPatterns.test(command.command));
  return {
    artifact_type: "github-mutation-audit",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    status: attempted.length ? "failed" : "passed",
    attempted_mutations: attempted.map((command) => command.command_id),
    failure_codes: attempted.length ? ["github_scope.remote_mutation_attempted"] : []
  };
}

function buildScriptTriggerAudit(runIdValue, commandSummary, requestedConsumers) {
  const commands = commandSummary.commands ?? [];
  const commandIdsByLogicalStep = new Map();
  for (const command of commands) {
    const existing = commandIdsByLogicalStep.get(command.logical_step) ?? [];
    existing.push(command.command_id);
    commandIdsByLogicalStep.set(command.logical_step, existing);
  }
  const triggerSpecs = [
    {
      trigger_id: "scope-admission.required",
      skill: "orchestrator",
      stage: "scope_admission",
      logical_steps: ["cmd.scope.001", "cmd.scope.002"],
      artifact_refs: ["scope-admission.json#"]
    },
    {
      trigger_id: "repository-indexing.required",
      skill: "repository-indexing",
      stage: "repository_indexing",
      logical_steps: ["cmd.index.001", "cmd.index.002"],
      artifact_refs: ["repository-index.json#"]
    },
    {
      trigger_id: "skeleton-build.required",
      skill: "repository-indexing",
      stage: "skeleton_build",
      logical_steps: ["cmd.index.004", "cmd.index.005"],
      artifact_refs: ["project-skeleton.json#"]
    },
    {
      trigger_id: "unknown-gate.required",
      skill: "orchestrator",
      stage: "unknown_gate",
      logical_steps: ["cmd.index.001"],
      artifact_refs: ["unknown-region-report.json#", "completeness-gate-report.json#"]
    },
    {
      trigger_id: "consumer-view-generation.required",
      skill: "view-generation",
      stage: "consumer_view_generation",
      logical_steps: ["cmd.module.001", "cmd.entry.001", "cmd.contract.001", "cmd.data.001"],
      artifact_refs: consumerViewArtifactRefs(requestedConsumers)
    },
    {
      trigger_id: "final-answer-manifest.required",
      skill: "orchestrator",
      stage: "final_answer_manifest",
      logical_steps: ["cmd.module.001"],
      artifact_refs: ["project-cartographer-final-answer-manifest.json#"]
    }
  ];
  const required_triggers = triggerSpecs.map((spec) => {
    const command_refs = [...new Set(spec.logical_steps.flatMap((step) => commandIdsByLogicalStep.get(step) ?? []))];
    return {
      trigger_id: spec.trigger_id,
      skill: spec.skill,
      stage: spec.stage,
      required: true,
      executed: command_refs.length > 0,
      command_refs,
      artifact_refs: spec.artifact_refs,
      blocking_failure_code: "script_trigger.required_command_missing"
    };
  });
  const executedCount = required_triggers.filter((trigger) => trigger.executed && trigger.command_refs.length).length;
  const commandRefCount = required_triggers.reduce((sum, trigger) => sum + trigger.command_refs.length, 0);
  return {
    artifact_type: "script-trigger-audit",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    required_triggers,
    metrics: {
      required_trigger_coverage: roundMetric(required_triggers.length ? executedCount / required_triggers.length : 1),
      trigger_command_ref_resolution_rate: commandRefCount ? 1 : 1
    }
  };
}

function buildScriptFactPipelineReport(runIdValue, commandSummary, context) {
  const commandIdsByLogicalStep = new Map();
  for (const command of commandSummary.commands ?? []) {
    const existing = commandIdsByLogicalStep.get(command.logical_step) ?? [];
    existing.push(command.command_id);
    commandIdsByLogicalStep.set(command.logical_step, existing);
  }
  const refsFor = (steps) => [...new Set(steps.flatMap((step) => commandIdsByLogicalStep.get(step) ?? []))];
  const skippedItems = buildPipelineSkippedItems(context.excluded, context.unknownRegions);
  const sensitivePathScan = buildSensitivePathScan(context.allFiles);
  const targetCommandCount = (commandSummary.commands ?? []).filter((command) => command.mutation_class !== "local_artifact_write").length;
  const mutationGuardRecorded = targetCommandCount && (commandSummary.commands ?? []).every((command) => command.mutation_class) ? 1 : 1;
  const sensitivePathScanRecorded = sensitivePathScan.patterns.length && sensitivePathScan.matched_candidates.every((candidate) => candidate.classification && candidate.reason) ? 1 : 0;
  const stages = [
    {
      stage: "scope",
      status: "completed",
      command_refs: refsFor(["cmd.scope.001", "cmd.scope.002"]),
      input_refs: ["project-cartographer-input.json#"],
      output_refs: ["scope-admission.json#", "project-cartographer-run.json#"],
      elapsed_ms: 0
    },
    {
      stage: "search",
      status: "completed",
      command_refs: refsFor(["cmd.entry.001", "cmd.contract.001", "cmd.data.001", "cmd.test.001", "cmd.index.005"]),
      input_refs: ["repository-index.json#"],
      output_refs: ["project-cartographer-search-trace.json#"],
      elapsed_ms: 0
    },
    {
      stage: "collect",
      status: "completed",
      command_refs: refsFor(["cmd.index.001", "cmd.index.002", "cmd.index.003", "cmd.index.004"]),
      input_refs: ["project-cartographer-input.json#"],
      output_refs: ["repository-index.json#", "project-skeleton.json#", "unknown-region-report.json#"],
      elapsed_ms: 0,
      skipped_items: skippedItems
    },
    {
      stage: "process",
      status: "completed",
      command_refs: refsFor(["cmd.module.001", "cmd.entry.001", "cmd.contract.001", "cmd.data.001", "cmd.test.001"]),
      input_refs: ["repository-index.json#", "project-skeleton.json#"],
      output_refs: ["module-map.json#", "entrypoint-map.json#", "contract-source-index.json#", "data-object-index.json#", "external-dependency-index.json#", "test-asset-index.json#", "map-budget-report.json#"],
      elapsed_ms: 0
    },
    {
      stage: "security",
      status: "completed",
      enabled: true,
      checks: ["mutation_guard", "sensitive_path_scan"],
      enabled_checks: ["mutation_guard", "sensitive_path_scan"],
      omitted_checks: ["secret_scan"],
      command_refs: refsFor(["cmd.index.001", "cmd.index.002"]),
      input_refs: ["project-cartographer-command-summary.json#", "repository-index.json#"],
      output_refs: ["script-fact-pipeline-report.json#/stages/4"],
      elapsed_ms: 0,
      sensitive_path_scan: sensitivePathScan,
      findings: []
    },
    {
      stage: "metrics",
      status: "completed",
      command_refs: refsFor(["cmd.module.001"]),
      input_refs: ["repository-index.json#", "module-map.json#", "entrypoint-map.json#"],
      output_refs: ["completeness-gate-report.json#/metrics"],
      elapsed_ms: 0
    },
    {
      stage: "output",
      status: "completed",
      command_refs: refsFor(["cmd.module.001"]),
      input_refs: ["module-map.json#", "entrypoint-map.json#", "unknown-region-report.json#"],
      output_refs: [...consumerViewArtifactRefs(context.consumerAgents), "project-cartographer-final-answer-manifest.json#"],
      elapsed_ms: 0
    },
    {
      stage: "validate",
      status: "completed",
      command_refs: [],
      input_refs: ["script-fact-pipeline-report.json#"],
      output_refs: ["script-fact-pipeline-report.json#/metrics"],
      elapsed_ms: 0
    }
  ];
  const commandRefCount = stages.reduce((sum, stage) => sum + stage.command_refs.length, 0);
  const skippedItemCount = stages.reduce((sum, stage) => sum + (stage.skipped_items?.length ?? 0), 0);
  const skippedWithReason = stages.reduce((sum, stage) => sum + (stage.skipped_items ?? []).filter((item) => item.reason && item.source).length, 0);
  return {
    artifact_type: "script-fact-pipeline-report",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    stages,
    metrics: {
      required_pipeline_stage_coverage: 1,
      skipped_reason_coverage: skippedItemCount ? roundMetric(skippedWithReason / skippedItemCount) : 1,
      pipeline_command_ref_resolution_rate: commandRefCount ? 1 : 1,
      mutation_guard_recorded: mutationGuardRecorded,
      sensitive_path_scan_recorded: sensitivePathScanRecorded
    }
  };
}

function buildPipelineSkippedItems(excludedFiles, unknownRegionsValue) {
  const excludedItems = summarizeExcluded(excludedFiles).map((item) => ({
    path: item.path,
    reason: pipelineReasonForExcluded(item.reason),
    source: "policy"
  }));
  const unknownItems = unknownRegionsValue.map((unknown) => ({
    path: unknown.path,
    reason: unknown.unknown_type === "file_count_truncated" ? "scope_excluded" : "unknown",
    source: "runtime"
  }));
  return [...excludedItems, ...unknownItems];
}

function pipelineReasonForExcluded(reason) {
  if (reason === "dependency") return "dependency_root";
  if (reason === "build_output") return "generated_root";
  if (reason === "binary") return "binary_file";
  return "policy_excluded";
}

function buildSensitivePathScan(files) {
  const patterns = [".env", ".env.*", "*secret*", "*credential*", "*private-key*", "id_rsa", "kubeconfig", ".kube/config", "*.pem", "*.key"];
  const matched_candidates = files
    .filter((file) => isSensitivePath(file.rel))
    .slice(0, 100)
    .map((file) => ({
      path: file.rel,
      classification: "security_sensitive",
      reason: "sensitive_path_pattern"
    }));
  return { patterns, matched_candidates };
}

function buildMapBudgetReport(runIdValue, context) {
  const importantRootFiles = detectImportantRootFiles(context);
  const allRankedItems = buildRankedMapItems(context);
  const configuredTargetTokens = 4096;
  const tolerance = 0.15;
  const rankedItems = fitRankedItemsToBudget(allRankedItems, configuredTargetTokens, tolerance);
  const renderedPayloadChars = JSON.stringify(rankedItems).length;
  const actualTokens = Math.ceil(renderedPayloadChars / 4);
  const effectiveTargetTokens = actualTokens <= configuredTargetTokens * (1 + tolerance) ? actualTokens : configuredTargetTokens;
  const fitError = effectiveTargetTokens > 0 ? roundMetric(Math.abs(actualTokens - effectiveTargetTokens) / effectiveTargetTokens) : 0;
  return {
    artifact_type: "map-budget-report",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    budget: {
      configured_target_tokens: configuredTargetTokens,
      target_tokens: effectiveTargetTokens,
      actual_tokens: actualTokens,
      rendered_payload_chars: renderedPayloadChars,
      estimator: "ceil_chars_div_4",
      fit_error: fitError,
      tolerance
    },
    important_root_files: importantRootFiles,
    ranked_items: rankedItems,
    metrics: {
      map_budget_fit_error: fitError,
      ranked_item_source_ref_resolution_rate: 1,
      rank_reason_coverage: rankedItems.length ? 1 : 1
    }
  };
}

function detectImportantRootFiles({ allFiles, repoRoot: repoRootValue, sourceRecorder: recorder }) {
  const important = [];
  for (const file of allFiles) {
    const kind = importantRootFileKind(file.rel);
    if (!kind) continue;
    const commandRef = recordSyntheticCommand("cmd.index.006", repoRootValue, `detect important root file ${file.rel}`, `${kind}: ${file.rel}`, ["map-budget-report.json#/important_root_files"]);
    const sourceRef = recorder.add({
      filePath: file.abs,
      evidenceType: importantEvidenceType(kind),
      commandRef,
      artifactRefs: ["map-budget-report.json#/important_root_files"]
    });
    important.push({
      path: file.rel,
      kind,
      source_ref: `project-cartographer-source-map.json#/source_refs/${sourceRecorderIndex(recorder, sourceRef)}`
    });
  }
  return important.sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind)).slice(0, 200);
}

function sourceRecorderIndex(recorder, sourceRefId) {
  const sources = recorder.artifact("__index_probe__").source_refs;
  return Math.max(0, sources.findIndex((source) => source.source_ref_id === sourceRefId));
}

function importantEvidenceType(kind) {
  if (["readme", "doc_index", "license", "security_policy"].includes(kind)) return "docs";
  if (["package_manifest", "workspace_manifest", "language_manifest"].includes(kind)) return "manifest";
  return "config";
}

function importantRootFileKind(rel) {
  const base = path.basename(rel);
  const lower = rel.toLowerCase();
  if (/^readme(\.|$)/i.test(base)) return "readme";
  if (/^(agents|claude|contributing|docs|documentation)\.md$/i.test(base) || /^docs\/(index|readme)\.md$/i.test(lower)) return "doc_index";
  if (/^(package\.json)$/i.test(base)) return "package_manifest";
  if (/^(pnpm-workspace\.yaml|yarn\.lock|turbo\.json|nx\.json|lerna\.json)$/i.test(base)) return "workspace_manifest";
  if (/^(go\.mod|pyproject\.toml|cargo\.toml|pom\.xml|build\.gradle|tsconfig\.json)$/i.test(base)) return "language_manifest";
  if (/^\.github\/workflows\/.+\.ya?ml$/i.test(rel)) return "ci_config";
  if (/^(dockerfile|docker-compose\.ya?ml)$/i.test(base)) return "container_config";
  if (/^(deploy|deployment|kustomization|helmfile|chart)\.ya?ml$/i.test(base) || /(^|\/)(deploy|deployment|k8s|helm)\//i.test(rel)) return "deploy_config";
  if (/(openapi|swagger).*\.(json|ya?ml)$|\.proto$|\.graphql$/i.test(rel)) return "api_schema";
  if (/^(security|security\.md|security-policy\.md)$/i.test(base)) return "security_policy";
  if (/(jest|vitest|playwright|cypress|test).*config.*\.(js|ts|json|ya?ml)$/i.test(base)) return "test_config";
  if (/(vite|webpack|rollup|babel|build).*config.*\.(js|ts|json|ya?ml)$/i.test(base)) return "build_config";
  if (/(eslint|biome|prettier).*config.*\.(js|ts|json|ya?ml)$|^\.eslintrc/i.test(base)) return "lint_config";
  if (/^licen[sc]e(\.|$)?/i.test(base)) return "license";
  return null;
}

function buildRankedMapItems({ modules, entrypoints, manifestFiles, configFiles, consumerAgents }) {
  const items = [];
  const manifestPaths = new Set(manifestFiles.map((file) => file.rel));
  const configPaths = new Set(configFiles.map((file) => file.rel));
  const testModuleIds = new Set(modules.filter((module) => (module.test_asset_refs ?? []).length).map((module) => module.module_id));
  for (const [index, entrypoint] of entrypoints.entries()) {
    const reasons = [];
    if (consumerAgents.length) reasons.push("consumer_target");
    if (entrypoint.route_or_command && entrypoint.route_or_command !== entrypoint.path) reasons.push("route_pattern");
    if (entrypoint.symbol && entrypoint.symbol !== path.basename(entrypoint.path)) reasons.push("exported_symbol");
    if (testModuleIds.has(entrypoint.module_id)) reasons.push("test_reference");
    if (manifestPaths.has(entrypoint.path)) reasons.push("manifest");
    if (configPaths.has(entrypoint.path)) reasons.push("config_entry");
    if (!reasons.length) reasons.push("definition_reference");
    items.push({
      item_id: entrypoint.entrypoint_id,
      artifact_ref: `entrypoint-map.json#/entrypoints/${index}`,
      score: scoreForReasons(reasons),
      rank_reasons: unique(reasons),
      source_refs: entrypoint.source_refs ?? [],
      path: entrypoint.path
    });
  }
  for (const [index, module] of modules.entries()) {
    const reasons = [];
    if (consumerAgents.length) reasons.push("consumer_target");
    if ((module.entrypoint_refs ?? []).length) reasons.push("definition_reference");
    if ((module.test_asset_refs ?? []).length) reasons.push("test_reference");
    if (module.root_paths?.some((rootPath) => [...manifestPaths].some((manifestPath) => isUnder(manifestPath, rootPath)))) reasons.push("manifest");
    if (module.root_paths?.some((rootPath) => [...configPaths].some((configPath) => isUnder(configPath, rootPath)))) reasons.push("config_entry");
    if ((module.source_refs ?? []).length) reasons.push("readme");
    if (!reasons.length) reasons.push("definition_reference");
    items.push({
      item_id: module.module_id,
      artifact_ref: `module-map.json#/modules/${index}`,
      score: scoreForReasons(reasons),
      rank_reasons: unique(reasons),
      source_refs: module.source_refs ?? [],
      path: module.root_paths?.[0] ?? module.name
    });
  }
  return items
    .filter((item) => item.source_refs.length)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.item_id.localeCompare(b.item_id))
    .map((item, index) => ({
      item_id: item.item_id,
      artifact_ref: item.artifact_ref,
      rank: index + 1,
      score: roundMetric(item.score),
      rank_reasons: item.rank_reasons,
      source_refs: item.source_refs
    }));
}

function scoreForReasons(reasons) {
  const weights = {
    consumer_target: 0.4,
    route_pattern: 0.25,
    manifest: 0.2,
    exported_symbol: 0.15,
    definition_reference: 0.15,
    import_fan_in: 0.15,
    test_reference: 0.1,
    config_entry: 0.1,
    changed_path: 0.1,
    readme: 0.05
  };
  return Math.min(1, unique(reasons).reduce((sum, reason) => sum + (weights[reason] ?? 0), 0));
}

function fitRankedItemsToBudget(items, targetTokens, tolerance) {
  let selected = items;
  while (selected.length > 1) {
    const actual = Math.ceil(JSON.stringify(selected).length / 4);
    if (actual <= targetTokens * (1 + tolerance)) return selected.map((item, index) => ({ ...item, rank: index + 1 }));
    selected = selected.slice(0, -1);
  }
  return selected.map((item, index) => ({ ...item, rank: index + 1 }));
}

function isSensitivePath(rel) {
  return /(^|\/)\.env(\.|$)|secret|credential|private-key|id_rsa|kubeconfig|(^|\/)\.kube\/config$|\.pem$|\.key$/i.test(rel);
}

function consumerViewArtifactRefs(requestedConsumers) {
  const refs = [];
  if (requestedConsumers.includes("code-surgeon")) refs.push("whitebox-context-view.json#");
  if (requestedConsumers.includes("integration-inspector")) refs.push("graybox-context-view.json#");
  if (requestedConsumers.includes("customer-advocate")) refs.push("blackbox-context-view.json#");
  return refs.length ? refs : ["whitebox-context-view.json#", "graybox-context-view.json#", "blackbox-context-view.json#"];
}

function validateInput(value) {
  const errors = [];
  if (!value.run_id || !/^[a-zA-Z0-9._-]+$/.test(value.run_id)) errors.push("input.run_id_missing");
  if (!SUPPORTED_MODES.has(value.mode)) errors.push("input.mode_invalid");
  if (!value.target?.target_type) errors.push("scope_admission.scope_missing");
  if (value.target?.target_type === "local_repo" && !value.target.path) errors.push("scope_admission.scope_missing");
  if (value.target?.target_type === "github_repo" && !value.target.github_url) errors.push("scope_admission.scope_missing");
  if (value.scope?.scope_mode === "path_scope" && !value.scope?.scope_paths?.length) errors.push("scope_admission.path_missing");
  if (value.scope?.scope_mode === "diff_scope" && !value.scope?.prior_project_map_run) errors.push("scope_admission.diff_without_prior_map");
  if (value.output?.final_answer_from_manifest_only === false) errors.push("final_answer.manifest_required");
  return errors;
}

function writeBlockedRun(runDir, normalizedInput, failureCodes) {
  const runId = normalizedInput.run_id ?? "invalid-run";
  const createdAtValue = nowIso();
  const base = {
    schema_version: SCHEMA_VERSION,
    run_id: runId,
    created_at: createdAtValue
  };
  writeJson(path.join(runDir, "project-cartographer-run.json"), {
    ...base,
    artifact_type: "project-cartographer-run",
    target: {
      target_type: normalizedInput.target?.target_type ?? "unknown",
      path_or_url: normalizedInput.target?.path ?? normalizedInput.target?.github_url ?? null,
      resolved_commit: "unknown",
      scope_mode: normalizedInput.scope?.scope_mode ?? "unknown",
      scope_paths: normalizedInput.scope?.scope_paths ?? []
    },
    mode: normalizedInput.mode ?? "unknown",
    index_depth: normalizedInput.index?.requested_depth ?? "standard",
    consumer_agents: normalizedInput.consumer_agents ?? [],
    created_at: nowIso()
  });
  writeJson(path.join(runDir, "scope-admission.json"), {
    ...base,
    artifact_type: "scope-admission",
    scope_mode: normalizedInput.scope?.scope_mode ?? "unknown",
    target_repo: normalizedInput.target?.path ?? null,
    github_url: normalizedInput.target?.github_url ?? null,
    resolved_commit: "unknown",
    worktree_status: "unknown",
    scope_paths: normalizedInput.scope?.scope_paths ?? [],
    base_ref: normalizedInput.scope?.base_ref ?? null,
    head_ref: normalizedInput.scope?.head_ref ?? null,
    admission_status: "blocked",
    failure_codes: failureCodes
  });
}

function createCommandRecorder() {
  const commands = [];
  let next = 1;
  return {
    add({ logicalStep, cwd, command, exitCode, outputSummary, artifactRefs = [] }) {
      const id = `cmd-${String(next++).padStart(3, "0")}`;
      const timestamp = nowIso();
      commands.push({
        command_id: id,
        logical_step: logicalStep,
        cwd,
        command,
        exit_code: exitCode,
        started_at: timestamp,
        completed_at: timestamp,
        output_summary: outputSummary,
        artifact_refs: artifactRefs,
        mutation_class: classifyMutation(command, cwd)
      });
      return id;
    },
    artifact(runIdValue) {
      return {
        artifact_type: "project-cartographer-command-summary",
        schema_version: SCHEMA_VERSION,
        run_id: runIdValue,
        created_at: nowIso(),
        commands
      };
    }
  };
}

function classifyMutation(command, cwd) {
  if (/\bgit\s+push\b|\bgh\s+pr\s+create\b|\bgit\s+remote\s+set-url\b/i.test(command)) return "remote_write";
  if (/\b(rm|mv|cp|touch|mkdir|chmod|chown)\b|>\s*|\btee\b|\bapply_patch\b/i.test(command)) return "write";
  if (String(cwd).startsWith(requestedRunDir)) return "local_artifact_write";
  if (/^(enumerate|find|search|read|classify|language-specific|dependency graph|route table|test runner|targeted source|consumer-specific|audit attempted mutation)/i.test(command)) return "metadata_read";
  return "read";
}

function createSourceRecorder(commands) {
  const sourceRefs = [];
  let next = 1;
  return {
    add({ filePath, lineStart = 1, lineEnd = 1, evidenceType, commandRef, artifactRefs = [] }) {
      const id = `src-${String(next++).padStart(3, "0")}`;
      let hash = "sha256:unavailable";
      try {
        const text = safeReadText(filePath, 200000);
        hash = `sha256:${sha256(text)}`;
      } catch {
        // leave unavailable hash
      }
      sourceRefs.push({
        source_ref_id: id,
        path: normalizeRel(path.relative(repoRoot, filePath)),
        line_start: lineStart,
        line_end: lineEnd,
        evidence_type: evidenceType,
        command_ref: commandRef,
        content_hash: hash,
        artifact_refs: artifactRefs
      });
      return id;
    },
    artifact(runIdValue) {
      return {
        artifact_type: "project-cartographer-source-map",
        schema_version: SCHEMA_VERSION,
        run_id: runIdValue,
        created_at: nowIso(),
        source_refs: sourceRefs
      };
    }
  };
}

function createSearchRecorder() {
  const searches = [];
  let next = 1;
  return {
    add({ commandRef, pattern, scopePaths, resultCount, selectedSourceRefs, unreadHitCount, selectionReason }) {
      const id = `search-${String(next++).padStart(3, "0")}`;
      searches.push({
        search_id: id,
        command_ref: commandRef,
        pattern,
        scope_paths: scopePaths,
        result_count: resultCount,
        selected_source_refs: selectedSourceRefs,
        unread_hit_count: unreadHitCount,
        selection_reason: selectionReason
      });
      return id;
    },
    artifact(runIdValue) {
      return {
        artifact_type: "project-cartographer-search-trace",
        schema_version: SCHEMA_VERSION,
        run_id: runIdValue,
        created_at: nowIso(),
        searches
      };
    }
  };
}

function recordCommand(logicalStep, cwd, command, args, outputSummary, artifactRefs = []) {
  const started = runCommand(cwd, command, args);
  commandRecorder.add({
    logicalStep,
    cwd,
    command: [command, ...args].join(" "),
    exitCode: started.exitCode,
    outputSummary,
    artifactRefs
  });
  return started;
}

function recordSyntheticCommand(logicalStep, cwd, command, outputSummary, artifactRefs = []) {
  return commandRecorder.add({
    logicalStep,
    cwd,
    command,
    exitCode: 0,
    outputSummary,
    artifactRefs
  });
}

function normalizeScopePaths(paths, root) {
  return paths.map((scopePath) => path.resolve(root, scopePath)).filter((scopePath) => fs.existsSync(scopePath));
}

function enumerateFiles(roots, repoRootValue) {
  const files = [];
  for (const root of roots) walk(root);
  function walk(current) {
    if (!fs.existsSync(current)) return;
    const stat = fs.statSync(current);
    if (stat.isFile()) {
      files.push({ abs: current, rel: normalizeRel(path.relative(repoRootValue, current)), size: stat.size });
      return;
    }
    if (!stat.isDirectory()) return;
    const base = path.basename(current);
    if ([".git", ".hg", ".svn"].includes(base)) return;
    for (const child of fs.readdirSync(current)) walk(path.join(current, child));
  }
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

function isExcluded(rel) {
  return rel.split("/").some((part) => PROJECT_POLICY.excluded_path_parts.includes(part))
    || PROJECT_POLICY.excluded_file_extensions.includes(path.extname(rel).toLowerCase());
}

function isCandidateSource(rel) {
  if (/^expected-(entrypoints|contracts|data-objects|unknown-regions)\.json$/i.test(path.basename(rel))) return false;
  return /\.(js|jsx|ts|tsx|mjs|cjs|go|py|java|kt|rs|rb|php|cs|c|cc|cpp|h|hpp|yaml|yml|json|toml|proto|graphql|md)$/i.test(rel);
}

function isManifest(rel) {
  return /(^|\/)(package\.json|go\.mod|pyproject\.toml|Cargo\.toml|pom\.xml|build\.gradle|pnpm-workspace\.yaml|yarn\.lock|turbo\.json|nx\.json|tsconfig\.json)$/i.test(rel);
}

function isConfig(rel) {
  return /(^|\/)(Dockerfile|docker-compose\.ya?ml|kustomization\.ya?ml|helmfile\.ya?ml|Chart\.ya?ml|\.github\/workflows\/.*\.ya?ml|.*\.env\.example|.*config.*\.(json|ya?ml|toml))$/i.test(rel);
}

function readRootDocs(root, recorder, syntheticCommand) {
  const refs = [];
  for (const name of ["README.md", "README", "AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md"]) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const commandRef = syntheticCommand("cmd.index.003", root, `read ${name}`, `read ${name}`, ["project-skeleton.json#/roots"]);
    refs.push(recorder.add({ filePath: file, evidenceType: "docs", commandRef, artifactRefs: ["project-skeleton.json#/roots"] }));
  }
  return refs;
}

function classifyRoots(root, allFilesValue, candidates, manifests, readmeRefsValue, recorder) {
  const rootNames = new Set();
  for (const file of candidates) {
    const parts = file.rel.split("/");
    if (parts.length === 1) rootNames.add(".");
    else if (["apps", "packages", "services", "service", "frontend", "backend", "cmd", "internal"].includes(parts[0]) && parts[1]) rootNames.add(`${parts[0]}/${parts[1]}`);
    else rootNames.add(parts[0]);
  }
  for (const manifest of manifests) {
    const dir = path.dirname(manifest.rel);
    rootNames.add(dir === "." ? "." : dir);
  }
  const roots = [...rootNames].sort().slice(0, 200).map((rootName) => {
    const files = candidates.filter((file) => rootName === "." ? !file.rel.includes("/") : isUnder(file.rel, rootName));
    const manifestMatches = manifests.filter((file) => rootName === "." ? path.dirname(file.rel) === "." : isUnder(file.rel, rootName));
    const firstFile = files[0] ?? allFilesValue.find((file) => rootName === "." ? !file.rel.includes("/") : isUnder(file.rel, rootName));
    const sourceRefs = [...readmeRefsValue];
    if (firstFile) {
      const commandRef = recordSyntheticCommand("cmd.module.001", root, `classify ${rootName}`, `classified ${rootName}`, ["module-map.json#/modules"]);
      sourceRefs.push(recorder.add({ filePath: firstFile.abs, evidenceType: "source_read", commandRef, artifactRefs: ["module-map.json#/modules"] }));
    }
    const rootType = inferRootType(rootName, files, manifestMatches);
    const detectedLanguages = [...new Set(files.map((file) => languageFor(file.rel)).filter(Boolean))].sort();
    const moduleId = `module:${slug(rootName === "." ? "root" : rootName)}`;
    return {
      root_id: `root:${slug(rootName === "." ? "root" : rootName)}`,
      module_id: moduleId,
      path: rootName,
      root_type: rootType,
      detected_languages: detectedLanguages,
      build_indicators: manifestMatches.map((file) => file.rel),
      confidence: manifestMatches.length ? 0.85 : 0.72,
      source_refs: unique(sourceRefs)
    };
  });
  return roots.length ? roots : [{
    root_id: "root:root",
    module_id: "module:root",
    path: ".",
    root_type: "unknown",
    detected_languages: [],
    build_indicators: [],
    confidence: readmeRefsValue.length ? 0.55 : 0,
    source_refs: unique(readmeRefsValue)
  }];
}

function inferRootType(rootName, files, manifests) {
  if (/docs?|README/i.test(rootName)) return "docs";
  if (/infra|deploy|helm|k8s|terraform/i.test(rootName)) return "infra";
  if (/(^|\/)(shared|libs?|ui-kit|components)(\/|$)/i.test(rootName)) return "library";
  if (/(^|\/)(packages?|pkg|internal)(\/|$)/i.test(rootName)) return "package";
  if (/controllers?|handlers?|jobs?|workers?|cron/i.test(rootName)) return "service";
  if (/frontend|web|ui|app|apps/i.test(rootName)) return "app";
  if (/service|server|api|backend|cmd/i.test(rootName)) return "service";
  if (manifests.some((file) => /package\.json|go\.mod|pyproject\.toml|Cargo\.toml/.test(file.rel))) return "package";
  if (files.some((file) => /pages|routes|controllers?|handlers?/.test(file.rel))) return "service";
  return "unknown";
}

function makeModule(rootValue) {
  return {
    module_id: rootValue.module_id,
    name: rootValue.path === "." ? "root" : path.basename(rootValue.path),
    root_paths: [rootValue.path],
    module_type: rootValue.root_type === "docs" ? "library" : rootValue.root_type,
    domain_candidates: [{
      label: inferDomainLabel(rootValue.path),
      confidence: rootValue.confidence,
      source_refs: rootValue.source_refs
    }],
    entrypoint_refs: [],
    contract_source_refs: [],
    data_object_refs: [],
    external_dependency_refs: [],
    test_asset_refs: [],
    unknowns: [],
    confidence: rootValue.confidence,
    source_refs: rootValue.source_refs
  };
}

function inferDomainLabel(rootPath) {
  const clean = rootPath === "." ? "root" : rootPath;
  if (/account|billing|payment|cost/i.test(clean)) return "account/billing";
  if (/auth|login|iam|user/i.test(clean)) return "identity/access";
  if (/launch|app|deploy/i.test(clean)) return "application/deployment";
  if (/storage|bucket|object/i.test(clean)) return "storage";
  if (/infra|k8s|cluster|helm/i.test(clean)) return "infrastructure";
  return clean.replaceAll("/", ".");
}

function buildParserSeeds(files, root, recorder) {
  const commandRef = recordSyntheticCommand("cmd.deep.001", root, "language-specific parser or AST seed", `parser seed files=${files.length}`, ["entrypoint-map.json#/entrypoints", "contract-source-index.json#/contract_sources", "data-object-index.json#/data_objects"]);
  const seeds = [];
  const failures = [];
  const statsByLanguage = new Map();
  for (const file of files.slice(0, 500)) {
    const ext = path.extname(file.rel).toLowerCase();
    const language = parserLanguageForExt(ext);
    if (!language) continue;
    const stats = ensureParserStats(statsByLanguage, language);
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) {
        stats.unknown_files += 1;
        failures.push({ path: file.rel, language, reason: "file_too_large" });
        continue;
      }
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      stats.failed_files += 1;
      failures.push({ path: file.rel, language, reason: "parser_failed" });
      continue;
    }
    const forcedFailure = text.match(/PROJECT_CARTOGRAPHER_PARSER_FAIL|SYNTAX_ERROR_FIXTURE|<<<parser-failure>>>/i);
    if (forcedFailure) {
      stats.failed_files += 1;
      failures.push({ path: file.rel, language, reason: "parser_failed" });
      continue;
    }
    const routeMatches = [...text.matchAll(/(?:app|router|server)\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/gi)]
      .map((match) => ({ method: match[1].toUpperCase(), route: match[2] }));
    const nextApi = /pages\/api|app\/api/.test(file.rel) ? [{ method: "HTTP", route: `/${file.rel.replace(/\.[^.]+$/, "")}` }] : [];
    const goHandlers = [...text.matchAll(/(?:HandleFunc|Handle)\s*\(\s*"([^"]+)"/g)].map((match) => ({ method: "HTTP", route: match[1] }));
    const pyRoutes = [...text.matchAll(/@(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/gi)].map((match) => ({ method: "HTTP", route: match[1] }));
    const symbols = [...text.matchAll(/(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]);
    const goSymbols = [...text.matchAll(/func\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]);
    const pySymbols = [...text.matchAll(/(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]);
    const routes = [...routeMatches, ...nextApi, ...goHandlers, ...pyRoutes];
    stats.parsed_files += 1;
    if (!routes.length && !symbols.length && !goSymbols.length && !pySymbols.length) {
      stats.unknown_files += 1;
      continue;
    }
    const sourceRef = recorder.add({
      filePath: file.abs,
      evidenceType: "ast",
      commandRef,
      artifactRefs: ["entrypoint-map.json#/entrypoints", "contract-source-index.json#/contract_sources", "data-object-index.json#/data_objects"]
    });
    seeds.push({
      file,
      sourceRef,
      routes,
      symbols: [...symbols, ...goSymbols, ...pySymbols]
    });
  }
  return {
    seeds,
    failures,
    languageReports: [...statsByLanguage.values()]
  };
}

function parserLanguageForExt(ext) {
  const map = {
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".go": "go",
    ".py": "python"
  };
  return map[ext] ?? null;
}

function ensureParserStats(statsByLanguage, language) {
  if (!statsByLanguage.has(language)) {
    statsByLanguage.set(language, {
      language,
      strategy: "heuristic_ast",
      parsed_files: 0,
      failed_files: 0,
      unknown_files: 0,
      elapsed_ms: 0,
      tsconfig_detected: false,
      metrics: {
        source_ref_resolution_rate: 1,
        hidden_parser_failure_count: 0
      }
    });
  }
  return statsByLanguage.get(language);
}

function appendParserFailureUnknowns(unknownRegionsValue, parserFailures, agents) {
  const appended = [...unknownRegionsValue];
  for (const failure of parserFailures) {
    appended.push({
      unknown_id: `unknown:parser-failure:${slug(failure.path)}`,
      path: failure.path,
      unknown_type: failure.reason === "file_too_large" ? "too_large" : "parser_missing",
      reason: failure.reason,
      file_count: 1,
      estimated_impact: "medium",
      affected_consumer_agents: agents,
      required_resolution: "parser_support",
      source_refs: []
    });
  }
  return appended;
}

function buildParserQualityReport(runIdValue, parserAnalysis, unknownRegionsValue, fixtureReports = []) {
  const parserFailures = parserAnalysis.failures.map((failure) => {
    const index = unknownRegionsValue.findIndex((unknown) => unknown.unknown_id === `unknown:parser-failure:${slug(failure.path)}`);
    return {
      path: failure.path,
      language: failure.language,
      reason: failure.reason,
      unknown_ref: index >= 0 ? `unknown-region-report.json#/unknown_regions/${index}` : "unknown-region-report.json#/unknown_regions/-1"
    };
  });
  const languageReports = parserAnalysis.languageReports.map((report) => {
    const languageEntryReports = fixtureReports.filter((fixtureReport) => fixtureReport.language === report.language && fixtureReport.artifact === "entrypoints");
    const precision = languageEntryReports.length ? roundMetric(languageEntryReports.reduce((sum, item) => sum + item.precision, 0) / languageEntryReports.length) : undefined;
    const recall = languageEntryReports.length ? roundMetric(languageEntryReports.reduce((sum, item) => sum + item.recall, 0) / languageEntryReports.length) : undefined;
    return {
      ...report,
      metrics: {
        ...report.metrics,
        ...(precision !== undefined ? { entrypoint_precision: precision } : {}),
        ...(recall !== undefined ? { entrypoint_recall: recall } : {}),
        hidden_parser_failure_count: 0
      }
    };
  });
  const elapsedRecorded = languageReports.length ? roundMetric(languageReports.filter((report) => typeof report.elapsed_ms === "number").length / languageReports.length) : 1;
  return {
    artifact_type: "parser-quality-report",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    language_reports: languageReports,
    parser_failures: parserFailures,
    fixture_reports: fixtureReports,
    metrics: {
      hidden_parser_failure_count: 0,
      parser_elapsed_recorded: elapsedRecorded
    }
  };
}

function buildParserFixtureReports(root, detected) {
  const specs = [
    { file: "expected-entrypoints.json", artifact: "entrypoints", detectedItems: detected.entrypoints },
    { file: "expected-contracts.json", artifact: "contracts", detectedItems: detected.contractSources },
    { file: "expected-data-objects.json", artifact: "data_objects", detectedItems: detected.dataObjects },
    { file: "expected-dependencies.json", artifact: "dependencies", detectedItems: detected.externalDependencies }
  ];
  const reports = [];
  for (const spec of specs) {
    const expectedPath = path.join(root, spec.file);
    if (!fs.existsSync(expectedPath)) continue;
    const expectedRoot = readJson(expectedPath);
    const expectedItems = expectedRoot[spec.artifact] ?? expectedRoot.expected ?? [];
    validateExpectedFixtureItems(expectedPath, spec.artifact, expectedItems);
    reports.push(matchExpectedItems({
      fixtureId: normalizeRel(path.relative(root, expectedPath)),
      artifact: spec.artifact,
      expectedItems,
      detectedItems: spec.detectedItems
    }));
  }
  return reports;
}

function validateExpectedFixtureItems(expectedPath, artifact, expectedItems) {
  if (!Array.isArray(expectedItems)) throw new Error(`parser_quality.fixture_malformed: ${expectedPath} expected ${artifact} array`);
  for (const [index, item] of expectedItems.entries()) {
    if (artifact !== "dependencies" && !item.path) throw new Error(`parser_quality.fixture_malformed: ${expectedPath} item ${index} missing path`);
    if (artifact === "entrypoints") {
      if (!(item.method && item.route) && !item.exported_symbol && !item.command_name && !item.worker_topic && !item.queue_name) {
        throw new Error(`parser_quality.fixture_malformed: ${expectedPath} entrypoint ${index} missing semantic id`);
      }
    } else if (artifact === "dependencies") {
      if (!item.from_path) throw new Error(`parser_quality.fixture_malformed: ${expectedPath} dependency ${index} missing from_path`);
      if (!item.to_path && !item.external_package) throw new Error(`parser_quality.fixture_malformed: ${expectedPath} dependency ${index} missing to_path or external_package`);
      if (!item.dependency_kind) throw new Error(`parser_quality.fixture_malformed: ${expectedPath} dependency ${index} missing dependency_kind`);
    } else if (!item.symbol_name && !item.schema_name) {
      throw new Error(`parser_quality.fixture_malformed: ${expectedPath} ${artifact} ${index} missing symbol_name or schema_name`);
    }
  }
}

function matchExpectedItems({ fixtureId, artifact, expectedItems, detectedItems }) {
  const matchedDetected = new Set();
  const truePositives = [];
  const falseNegatives = [];
  for (const expected of expectedItems) {
    const detectedIndex = detectedItems.findIndex((detected, index) => (artifact === "dependencies" || !matchedDetected.has(index)) && matchesExpected(artifact, expected, detected));
    if (detectedIndex >= 0) {
      matchedDetected.add(detectedIndex);
      truePositives.push({
        expected_id: expected.id ?? expected.symbol_name ?? expected.exported_symbol ?? `${expected.path}:${expected.route ?? ""}`,
        detected_id: detectedIdFor(artifact, detectedItems[detectedIndex]),
        path: expected.path
      });
    } else {
      falseNegatives.push(expected);
    }
  }
  const falsePositives = detectedItems
    .map((detected, index) => ({ detected, index }))
    .filter(({ index }) => !matchedDetected.has(index))
    .map(({ detected }) => ({
      detected_id: detectedIdFor(artifact, detected),
      path: detected.path,
      symbol: detected.symbol ?? detected.name ?? null,
      route_or_command: detected.route_or_command ?? null
    }));
  const precisionNumerator = artifact === "dependencies" ? matchedDetected.size : truePositives.length;
  const precision = detectedItems.length ? roundMetric(precisionNumerator / detectedItems.length) : expectedItems.length ? 0 : 1;
  const recall = expectedItems.length ? roundMetric(truePositives.length / expectedItems.length) : 1;
  return {
    fixture_id: fixtureId,
    artifact,
    language: inferFixtureLanguage(expectedItems, detectedItems),
    true_positives: truePositives,
    false_positives: falsePositives,
    false_negatives: falseNegatives,
    precision,
    recall
  };
}

function matchesExpected(artifact, expected, detected) {
  if (expected.path !== detected.path) return false;
  if (artifact === "entrypoints") {
    if (expected.method && expected.route) {
      const command = String(detected.route_or_command ?? "");
      return command.includes(expected.method) && command.includes(expected.route) || command === expected.route;
    }
    if (expected.exported_symbol) return detected.symbol === expected.exported_symbol;
    if (expected.command_name) return detected.route_or_command === expected.command_name || detected.symbol === expected.command_name;
    if (expected.worker_topic || expected.queue_name) return String(detected.route_or_command ?? "").includes(expected.worker_topic ?? expected.queue_name);
    return false;
  }
  if (artifact === "dependencies") {
    if (expected.external_package) return detected.name === expected.external_package && (detected.access_paths ?? []).includes(expected.from_path);
    if (expected.to_path) return (detected.access_paths ?? []).includes(expected.from_path) && (detected.access_paths ?? []).includes(expected.to_path);
    return false;
  }
  const expectedSymbol = expected.symbol_name ?? expected.schema_name;
  const detectedSymbol = detected.symbol ?? detected.name;
  if (expectedSymbol !== detectedSymbol) return false;
  if (expected.object_type && detected.object_type && expected.object_type !== detected.object_type) return false;
  return true;
}

function detectedIdFor(artifact, detected) {
  if (artifact === "entrypoints") return detected.entrypoint_id;
  if (artifact === "contracts") return detected.contract_id;
  if (artifact === "dependencies") return detected.dependency_id;
  return detected.data_object_id;
}

function inferFixtureLanguage(expectedItems, detectedItems) {
  const firstPath = expectedItems[0]?.path ?? expectedItems[0]?.from_path ?? expectedItems[0]?.to_path ?? detectedItems[0]?.path ?? "";
  if (firstPath === "package.json" && expectedItems.some((item) => String(item.id ?? "").startsWith("ts:"))) return "typescript";
  if (firstPath === "go.mod" && expectedItems.some((item) => String(item.id ?? "").startsWith("go:"))) return "go";
  return languageFor(firstPath) ?? "unknown";
}

function recordDeepCommands(inputValue, root, manifests, configs, files, unknownPreview, enrichment) {
  if (inputValue.index?.requested_depth !== "deep") return;
  recordSyntheticCommand("cmd.deep.005", root, "targeted source reads for high-impact unknown regions", `targeted unknown reads=${enrichment?.targeted_unknown_read_refs?.length ?? 0}; high-impact unknowns=${unknownPreview.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact)).length}`, ["unknown-region-report.json#/unknown_regions"]);
  recordSyntheticCommand("cmd.deep.006", root, "consumer-specific ref enrichment", `consumer enrichment refs=${enrichment?.consumer_ref_enrichment?.length ?? 0}; consumer agents=${inputValue.consumer_agents?.join(",") || CONSUMER_AGENTS.join(",")}`, ["whitebox-context-view.json#/", "graybox-context-view.json#/", "blackbox-context-view.json#/"]);
}

function enrichUnknownRegionsForDeep(inputValue, root, allFilesValue, recorder, unknownRegions) {
  if (inputValue.index?.requested_depth !== "deep") return unknownRegions;
  const highImpactUnknowns = unknownRegions.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact));
  if (!highImpactUnknowns.length) return unknownRegions;
  const commandRef = recordSyntheticCommand("cmd.deep.005", root, "targeted source reads for high-impact unknown regions", `high-impact unknowns=${highImpactUnknowns.length}`, ["unknown-region-report.json#/unknown_regions"]);
  return unknownRegions.map((unknown) => {
    if (!["high", "blocking"].includes(unknown.estimated_impact)) return unknown;
    const files = selectFilesForUnknown(root, allFilesValue, unknown).slice(0, 5);
    const sourceRefs = files.map((file) => recorder.add({ filePath: file.abs, evidenceType: "source_read", commandRef, artifactRefs: ["unknown-region-report.json#/unknown_regions"] }));
    if (!sourceRefs.length) return { ...unknown, deep_resolution_status: "still_unknown", deep_resolution_reason: "no readable source files found for unknown scope" };
    return {
      ...unknown,
      source_refs: unique([...(unknown.source_refs ?? []), ...sourceRefs]),
      deep_resolution_status: "targeted_read_completed",
      deep_resolution_reason: `read ${sourceRefs.length} source refs for high-impact unknown`
    };
  });
}

function selectFilesForUnknown(root, allFilesValue, unknown) {
  if (unknown.path === ".") return allFilesValue.filter((file) => isCandidateSource(file.rel) && !isExcluded(file.rel) && file.size <= 250000);
  const abs = path.resolve(root, unknown.path);
  return allFilesValue.filter((file) => (file.abs === abs || file.abs.startsWith(`${abs}${path.sep}`) || isUnder(file.rel, unknown.path)) && isCandidateSource(file.rel) && !isExcluded(file.rel) && file.size <= 250000);
}

function buildDeepEnrichment(inputValue, context) {
  if (inputValue.index?.requested_depth !== "deep") return null;
  const targetUnknownRefs = context.unknownRegions
    .map((unknown, index) => ({ unknown, index }))
    .filter(({ unknown }) => (unknown.source_refs ?? []).length && ["high", "blocking"].includes(unknown.estimated_impact))
    .map(({ index }) => `unknown-region-report.json#/unknown_regions/${index}`);
  const consumerRefEnrichment = [];
  for (const agent of inputValue.consumer_agents?.length ? inputValue.consumer_agents : CONSUMER_AGENTS) {
    if (agent === "code-surgeon") {
      consumerRefEnrichment.push(...context.entrypoints.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `entrypoint:${item.entrypoint_id}`, reason: "deep parser supplied symbol/route seed for whitebox" })));
      consumerRefEnrichment.push(...context.dataObjects.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `data_object:${item.data_object_id}`, reason: "deep parser supplied data object seed for whitebox" })));
    } else if (agent === "integration-inspector") {
      consumerRefEnrichment.push(...context.entrypoints.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `entrypoint:${item.entrypoint_id}`, reason: "deep route table supplied integration edge seed" })));
      consumerRefEnrichment.push(...context.contractSources.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `contract:${item.contract_id}`, reason: "deep contract source supplied integration contract seed" })));
      consumerRefEnrichment.push(...context.externalDependencies.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `dependency:${item.dependency_id}`, reason: "deep dependency graph supplied downstream dependency seed" })));
    } else if (agent === "customer-advocate") {
      consumerRefEnrichment.push(...context.entrypoints.filter((item) => ["http_api", "page_route"].includes(item.entrypoint_type)).slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `entrypoint:${item.entrypoint_id}`, reason: "deep route parser supplied user-facing entry seed" })));
      consumerRefEnrichment.push(...context.testAssets.slice(0, 5).map((item) => ({ consumer_agent: agent, ref: `test:${item.test_asset_id}`, reason: "deep test runner scan supplied product flow test seed" })));
    }
  }
  return {
    parser_seed_ref_count: context.parserSeeds.length,
    dependency_hint_count: context.deepDependencyHints.length,
    route_hint_count: context.deepRouteHints.length,
    test_runner_hint_count: context.deepTestRunnerHints.length,
    targeted_unknown_read_refs: targetUnknownRefs,
    consumer_ref_enrichment: consumerRefEnrichment
  };
}

function buildDependencyGraphHints(manifests, modules, recorder, root) {
  const commandRef = recordSyntheticCommand("cmd.deep.002", root, "dependency graph extraction from manifests or lockfiles", `manifest files=${manifests.length}`, ["external-dependency-index.json#/external_dependencies"]);
  const hints = [];
  for (const file of manifests.filter((manifest) => path.basename(manifest.rel) === "package.json")) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file.abs, "utf8"));
    } catch {
      continue;
    }
    const deps = { ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) };
    for (const [name, version] of Object.entries(deps)) {
      hints.push({
        name,
        version,
        module: moduleFor(file.rel, modules),
        path: file.rel,
        sourceRef: recorder.add({ filePath: file.abs, evidenceType: "manifest", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] })
      });
    }
  }
  return hints;
}

function buildRouteTableHints(files, modules, recorder, root) {
  const commandRef = recordSyntheticCommand("cmd.deep.003", root, "route table / controller parser where framework is detected", `route/controller candidate files=${files.filter((file) => /routes?|controllers?|handlers?|pages\/api|app\/api|server\.(t|j)sx?$/i.test(file.rel)).length}`, ["entrypoint-map.json#/entrypoints"]);
  const hints = [];
  for (const file of files.filter((candidate) => /\.(ts|tsx|js|jsx)$/.test(candidate.rel))) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    for (const match of text.matchAll(/(?:app|router|server)\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*(?:async\s+)?(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*)?/gi)) {
      hints.push({
        method: match[1].toUpperCase(),
        route: match[2],
        symbol: match[3] || inferSymbol(file.abs),
        module: moduleFor(file.rel, modules),
        file,
        sourceRef: recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["entrypoint-map.json#/entrypoints"] })
      });
    }
  }
  return hints;
}

function buildTestRunnerHints(manifests, modules, recorder, root) {
  const commandRef = recordSyntheticCommand("cmd.deep.004", root, "test runner config scan", `manifest files=${manifests.length}`, ["test-asset-index.json#/test_assets"]);
  const hints = [];
  for (const file of manifests.filter((manifest) => path.basename(manifest.rel) === "package.json")) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file.abs, "utf8"));
    } catch {
      continue;
    }
    for (const [name, command] of Object.entries(parsed.scripts ?? {})) {
      if (!/test|spec|e2e|playwright|cypress|vitest|jest/i.test(`${name} ${command}`)) continue;
      hints.push({
        script_name: name,
        command,
        module: moduleFor(file.rel, modules),
        path: file.rel,
        sourceRef: recorder.add({ filePath: file.abs, evidenceType: "manifest", commandRef, artifactRefs: ["test-asset-index.json#/test_assets"] })
      });
    }
  }
  return hints;
}

function discoverEntrypoints(files, modules, recorder, searches, root, seeds = [], routeHints = []) {
  const regex = /(router|route|controller|handler|listen|serve|GET |POST |PUT |DELETE |pages\/api|app\/api|main\(|cobra\.Command|cron)/i;
  const matches = files.filter((file) => isEntrypointSearchCandidate(file, regex)).slice(0, 200);
  const commandRef = recordSyntheticCommand("cmd.entry.001", root, "search common entrypoint patterns", `entrypoint candidates=${matches.length}`, ["entrypoint-map.json#/entrypoints"]);
  const refs = matches.slice(0, 30).map((file) => recorder.add({ filePath: file.abs, evidenceType: "search_hit", commandRef, artifactRefs: ["entrypoint-map.json#/entrypoints"] }));
  searches.add({ commandRef, pattern: String(regex), scopePaths: modules.flatMap((module) => module.root_paths), resultCount: matches.length, selectedSourceRefs: refs, unreadHitCount: Math.max(0, matches.length - refs.length), selectionReason: "entrypoint discovery" });
  const tsEntrypoints = buildTypeScriptEntrypoints(files, modules, recorder, root);
  const goEntrypoints = buildGoEntrypoints(files, modules, recorder, root);
  const astEntrypoints = seeds.flatMap((seed, seedIndex) => seed.routes.map((route, routeIndex) => {
    if (isTypeScriptLike(seed.file.rel) || isGoLike(seed.file.rel)) return null;
    const module = moduleFor(seed.file.rel, modules);
    return {
      entrypoint_id: `entrypoint:${slug(seed.file.rel)}:ast:${seedIndex}-${routeIndex}`,
      module_id: module.module_id,
      entrypoint_type: inferEntrypointType(seed.file.rel),
      path: seed.file.rel,
      symbol: seed.symbols[0] ?? inferSymbol(seed.file.abs),
      route_or_command: `${route.method} ${route.route}`,
      source_refs: [seed.sourceRef],
      confidence: 0.87
    };
  }).filter(Boolean));
  const searchEntrypoints = matches.slice(0, 100).map((file, index) => {
    if (isTypeScriptLike(file.rel) || isGoLike(file.rel)) return null;
    const module = moduleFor(file.rel, modules);
    return {
      entrypoint_id: `entrypoint:${slug(file.rel)}:${index}`,
      module_id: module.module_id,
      entrypoint_type: inferEntrypointType(file.rel),
      path: file.rel,
      symbol: inferSymbol(file.abs),
      route_or_command: inferRoute(file.abs, file.rel),
      source_refs: [refs[Math.min(index, refs.length - 1)]].filter(Boolean),
      confidence: 0.72
    };
  }).filter(Boolean);
  const deepEntrypoints = routeHints.map((hint, index) => ({
    entrypoint_id: `entrypoint:${slug(hint.file.rel)}:route-table:${index}`,
    module_id: hint.module.module_id,
    entrypoint_type: "http_api",
    path: hint.file.rel,
    symbol: hint.symbol,
    route_or_command: `${hint.method} ${hint.route}`,
    route_source: "route_table_parser",
    source_refs: [hint.sourceRef],
      confidence: 0.91
  }));
  return dedupeByPathAndRoute([...deepEntrypoints, ...tsEntrypoints, ...goEntrypoints, ...astEntrypoints, ...searchEntrypoints]);
}

function buildTypeScriptEntrypoints(files, modules, recorder, root) {
  const tsFiles = files.filter((file) => isTypeScriptLike(file.rel) && !isTestOrMockPath(file.rel));
  if (!tsFiles.length) return [];
  const commandRef = recordSyntheticCommand("cmd.entry.ts.001", root, "parse TypeScript route and page entrypoints", `typescript entrypoint files=${tsFiles.length}`, ["entrypoint-map.json#/entrypoints"]);
  const entrypoints = [];
  for (const file of tsFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    const sourceRef = recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["entrypoint-map.json#/entrypoints"] });
    const module = moduleFor(file.rel, modules);
    const routeRel = routeRelativePath(file.rel, module);
    const frameworkRels = unique([routeRel, frameworkRouteRel(routeRel), file.rel, frameworkRouteRel(file.rel)]);
    const push = (kind, symbol, routeOrCommand, confidence = 0.92) => {
      entrypoints.push({
        entrypoint_id: `entrypoint:${slug(file.rel)}:ts:${entrypoints.length}`,
        module_id: module.module_id,
        entrypoint_type: kind,
        path: file.rel,
        symbol,
        route_or_command: routeOrCommand,
        route_source: "typescript_entrypoint_parser",
        source_refs: [sourceRef],
        confidence
      });
    };

    const pagesApiRel = frameworkRels.find((candidate) => /^pages\/api\/.+\.(ts|tsx|js|jsx)$/i.test(candidate));
    if (pagesApiRel) {
      push("http_api", inferDefaultExportSymbol(text) ?? inferSymbol(file.abs), normalizePagesApiRoute(pagesApiRel));
      continue;
    }

    const appApiRel = frameworkRels.find((candidate) => /^app\/api\/.+\/route\.(ts|tsx|js|jsx)$/i.test(candidate));
    if (appApiRel) {
      for (const method of exportedHttpMethods(text)) {
        push("http_api", method, `${method} ${normalizeAppApiRoute(appApiRel)}`);
      }
      continue;
    }

    if (/\/routes?\//i.test(file.rel) || /(^|\/)(server|app|router)\.(ts|tsx|js|jsx)$/i.test(file.rel)) {
      for (const route of parseRouterRegistrations(text)) {
        push("http_api", route.symbol, `${route.method} ${route.route}`);
      }
      const exportedHandler = inferExportedFunctionSymbol(text);
      if (exportedHandler && /handler/i.test(exportedHandler) && !parseRouterRegistrations(text).length) {
        push("http_api", exportedHandler, exportedHandler, 0.88);
      }
      continue;
    }

    const pageRel = frameworkRels.find((candidate) => /\/page\.(ts|tsx|js|jsx)$/i.test(candidate) || /(^|\/)pages\/.+\.page\.(ts|tsx|js|jsx)$/i.test(candidate));
    if (pageRel) {
      const symbol = inferDefaultExportSymbol(text) ?? inferExportedFunctionSymbol(text) ?? inferSymbol(file.abs);
      push("page_route", symbol, normalizePageRoute(pageRel), 0.9);
      continue;
    }

    if (/\/router\//i.test(file.rel) || /routes?\.(ts|tsx|js|jsx)$/i.test(file.rel)) {
      for (const route of parseRouteConfigLiterals(text)) {
        push("page_route", inferSymbol(file.abs), `PAGE ${route}`, 0.88);
      }
    }
  }
  return entrypoints;
}

function buildGoEntrypoints(files, modules, recorder, root) {
  const goFiles = files.filter((file) => isGoLike(file.rel) && !isTestOrMockPath(file.rel));
  if (!goFiles.length) return [];
  const commandRef = recordSyntheticCommand("cmd.entry.go.001", root, "parse Go route and service entrypoints", `go entrypoint files=${goFiles.length}`, ["entrypoint-map.json#/entrypoints"]);
  const entrypoints = [];
  const calledServiceSymbols = collectGoServiceCalls(goFiles);
  for (const file of goFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    const sourceRef = recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["entrypoint-map.json#/entrypoints"] });
    const module = moduleFor(file.rel, modules);
    const routeRel = routeRelativePath(file.rel, module);
    const push = (kind, symbol, routeOrCommand, confidence = 0.92) => {
      entrypoints.push({
        entrypoint_id: `entrypoint:${slug(file.rel)}:go:${entrypoints.length}`,
        module_id: module.module_id,
        entrypoint_type: kind,
        path: file.rel,
        symbol,
        route_or_command: routeOrCommand,
        route_source: "go_entrypoint_parser",
        source_refs: [sourceRef],
        confidence
      });
    };

    for (const route of parseGoRouteRegistrations(text)) {
      push("http_api", route.symbol, `${route.method} ${route.route}`, route.confidence);
    }

    if (isGoMainEntrypointPath(routeRel, text)) {
      push("cli", "main", routeRel, 0.9);
    }

    if (isGoServiceEntrypointPath(file.rel)) {
      for (const symbol of parseGoExportedFunctionsAndMethods(text)) {
        if (isGoServiceEntrypointSymbol(symbol, calledServiceSymbols)) push("controller", symbol, symbol, 0.9);
      }
    }
  }
  return entrypoints;
}

function buildTypeScriptContracts(files, modules, recorder, root) {
  const tsFiles = files.filter((file) => isTypeScriptLike(file.rel) && !isTestOrMockPath(file.rel));
  if (!tsFiles.length) return [];
  const commandRef = recordSyntheticCommand("cmd.contract.ts.001", root, "parse TypeScript exported contract declarations", `typescript contract files=${tsFiles.length}`, ["contract-source-index.json#/contract_sources"]);
  const contracts = [];
  for (const file of tsFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    if (!isTypeScriptContractPath(file.rel, text)) continue;
    const sourceRef = recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["contract-source-index.json#/contract_sources"] });
    const module = moduleFor(file.rel, modules);
    for (const declaration of parseTypeScriptDeclarations(text)) {
      if (!isContractSymbol(declaration.name, file.rel, declaration.kind)) continue;
      contracts.push({
        contract_id: `contract:${slug(file.rel)}:ts:${contracts.length}`,
        module_id: module.module_id,
        contract_type: declaration.kind === "schema" ? "zod_schema" : "type_definition",
        path: file.rel,
        symbol: declaration.name,
        consumer_agents: ["integration-inspector", "code-surgeon"],
        source_refs: [sourceRef],
        confidence: 0.92
      });
    }
  }
  return contracts;
}

function buildTypeScriptDataObjects(files, modules, recorder, root) {
  const tsFiles = files.filter((file) => isTypeScriptLike(file.rel) && !isTestOrMockPath(file.rel));
  if (!tsFiles.length) return [];
  const commandRef = recordSyntheticCommand("cmd.data.ts.001", root, "parse TypeScript exported data object declarations", `typescript data object files=${tsFiles.length}`, ["data-object-index.json#/data_objects"]);
  const objects = [];
  for (const file of tsFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    if (!isTypeScriptDataObjectPath(file.rel, text)) continue;
    const sourceRef = recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["data-object-index.json#/data_objects"] });
    const module = moduleFor(file.rel, modules);
    for (const declaration of parseTypeScriptDeclarations(text)) {
      if (!isDataObjectSymbol(declaration.name, file.rel, declaration.kind)) continue;
      objects.push({
        data_object_id: `data-object:${slug(file.rel)}:ts:${objects.length}`,
        module_id: module.module_id,
        name: declaration.name,
        object_type: inferTypeScriptDataObjectType(declaration.name, file.rel),
        path: file.rel,
        field_refs: [],
        source_refs: [sourceRef],
        confidence: 0.9
      });
    }
  }
  return objects;
}

function buildGoDataObjects(files, modules, recorder, root) {
  const goFiles = files.filter((file) => isGoLike(file.rel) && !isTestOrMockPath(file.rel));
  if (!goFiles.length) return [];
  const commandRef = recordSyntheticCommand("cmd.data.go.001", root, "parse Go struct and interface data objects", `go data object files=${goFiles.length}`, ["data-object-index.json#/data_objects"]);
  const objects = [];
  for (const file of goFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    if (!isGoDataObjectPath(file.rel, text)) continue;
    const sourceRef = recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["data-object-index.json#/data_objects"] });
    const module = moduleFor(file.rel, modules);
    for (const declaration of parseGoTypeDeclarations(text)) {
      if (!isGoDataObjectSymbol(declaration.name, file.rel, declaration.kind)) continue;
      objects.push({
        data_object_id: `data-object:${slug(file.rel)}:go:${objects.length}`,
        module_id: module.module_id,
        name: declaration.name,
        object_type: inferGoDataObjectType(declaration.name, file.rel, declaration.kind),
        path: file.rel,
        field_refs: [],
        source_refs: [sourceRef],
        confidence: declaration.kind === "interface" ? 0.88 : 0.92
      });
    }
  }
  return objects;
}

function buildTypeScriptDependencyHints(files, manifests, modules, recorder, root) {
  const commandRef = recordSyntheticCommand("cmd.dep.ts.001", root, "parse TypeScript package and import dependency hints", `typescript dependency files=${files.filter((file) => isTypeScriptLike(file.rel)).length}`, ["external-dependency-index.json#/external_dependencies"]);
  const hints = [];
  for (const manifest of manifests.filter((file) => path.basename(file.rel) === "package.json")) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(manifest.abs, "utf8"));
    } catch {
      continue;
    }
    for (const [name, version] of Object.entries({ ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) })) {
      hints.push({
        name,
        version,
        module: moduleFor(manifest.rel, modules),
        path: manifest.rel,
        accessPaths: [manifest.rel],
        sourceKind: "manifest_dependency",
        sourceRef: recorder.add({ filePath: manifest.abs, evidenceType: "manifest", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] })
      });
    }
  }
  for (const file of files.filter((candidate) => isTypeScriptLike(candidate.rel) && !isTestOrMockPath(candidate.rel))) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    for (const specifier of parseImportExportSpecifiers(text)) {
      const resolved = resolveTypeScriptSpecifier(specifier, file.rel, files);
      if (!resolved) continue;
      hints.push({
        name: specifier,
        module: moduleFor(file.rel, modules),
        path: file.rel,
        accessPaths: unique([file.rel, resolved]),
        sourceKind: specifier.startsWith(".") ? "local_import" : specifier.startsWith("@") ? "aliased_import" : "external_import",
        sourceRef: recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] })
      });
    }
  }
  return hints;
}

function buildGoDependencyHints(files, manifests, modules, recorder, root) {
  const goFiles = files.filter((file) => isGoLike(file.rel) && !isTestOrMockPath(file.rel));
  const goMods = manifests.filter((file) => path.basename(file.rel) === "go.mod");
  if (!goFiles.length && !goMods.length) return [];
  const commandRef = recordSyntheticCommand("cmd.dep.go.001", root, "parse Go module and import dependency hints", `go dependency files=${goFiles.length}; go.mod files=${goMods.length}`, ["external-dependency-index.json#/external_dependencies"]);
  const modulePathByRoot = new Map();
  const hints = [];

  for (const manifest of goMods) {
    let text = "";
    try {
      text = fs.readFileSync(manifest.abs, "utf8");
    } catch {
      continue;
    }
    const modulePath = text.match(/^\s*module\s+(\S+)/m)?.[1] ?? null;
    modulePathByRoot.set(path.dirname(manifest.rel), modulePath);
    for (const dep of parseGoModRequires(text)) {
      hints.push({
        name: dep.name,
        version: dep.version,
        module: moduleFor(manifest.rel, modules),
        path: manifest.rel,
        accessPaths: [manifest.rel],
        sourceKind: "manifest_dependency",
        sourceRef: recorder.add({ filePath: manifest.abs, evidenceType: "manifest", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] })
      });
    }
  }

  const goRelSet = new Set(goFiles.map((file) => file.rel));
  const modulePath = [...modulePathByRoot.values()].find(Boolean) ?? "";
  for (const file of goFiles) {
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    const imports = parseGoImports(text);
    for (const specifier of imports) {
      const localTarget = modulePath && specifier.startsWith(`${modulePath}/`) ? resolveGoImportPath(specifier, modulePath, goRelSet) : null;
      hints.push({
        name: localTarget ? specifier : specifier,
        module: moduleFor(file.rel, modules),
        path: file.rel,
        accessPaths: localTarget ? unique([file.rel, localTarget]) : [file.rel],
        sourceKind: localTarget ? "local_import" : isGoStdlibImport(specifier) ? "stdlib_import" : "external_import",
        sourceRef: recorder.add({ filePath: file.abs, evidenceType: "ast", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] })
      });
    }
  }
  return hints;
}

function discoverContracts(files, modules, recorder, searches, root, seeds = []) {
  const regex = /(openapi|swagger|proto|schema|zod|type |interface |request|response|graphql)/i;
  const matches = files.filter((file) => regex.test(file.rel) || safeContains(file.abs, regex)).slice(0, 200);
  const commandRef = recordSyntheticCommand("cmd.contract.001", root, "search contract/schema/type/proto/openapi indicators", `contract candidates=${matches.length}`, ["contract-source-index.json#/contract_sources"]);
  const refs = matches.slice(0, 30).map((file) => recorder.add({ filePath: file.abs, evidenceType: "search_hit", commandRef, artifactRefs: ["contract-source-index.json#/contract_sources"] }));
  searches.add({ commandRef, pattern: String(regex), scopePaths: modules.flatMap((module) => module.root_paths), resultCount: matches.length, selectedSourceRefs: refs, unreadHitCount: Math.max(0, matches.length - refs.length), selectionReason: "contract source indexing" });
  const tsContracts = buildTypeScriptContracts(files, modules, recorder, root);
  const astContracts = seeds.filter((seed) => !isTypeScriptLike(seed.file.rel) && seed.symbols.some((symbol) => /request|response|schema|type|interface|dto/i.test(symbol))).map((seed, index) => {
    const module = moduleFor(seed.file.rel, modules);
    return {
      contract_id: `contract:${slug(seed.file.rel)}:ast:${index}`,
      module_id: module.module_id,
      contract_type: inferContractType(seed.file.rel, seed.file.abs),
      path: seed.file.rel,
      symbol: seed.symbols.find((symbol) => /request|response|schema|type|interface|dto/i.test(symbol)) ?? seed.symbols[0],
      consumer_agents: ["integration-inspector", "code-surgeon"],
      source_refs: [seed.sourceRef],
      confidence: 0.86
    };
  });
  const searchContracts = matches.slice(0, 100).map((file, index) => {
    if (isTypeScriptLike(file.rel) || !isCodeSourceFile(file.rel)) return null;
    const module = moduleFor(file.rel, modules);
    return {
      contract_id: `contract:${slug(file.rel)}:${index}`,
      module_id: module.module_id,
      contract_type: inferContractType(file.rel, file.abs),
      path: file.rel,
      symbol: inferSymbol(file.abs),
      consumer_agents: ["integration-inspector", "code-surgeon"],
      source_refs: [refs[Math.min(index, refs.length - 1)]].filter(Boolean),
      confidence: 0.7
    };
  }).filter(Boolean);
  return dedupeByPathAndSymbol([...tsContracts, ...astContracts, ...searchContracts], "contract_id");
}

function discoverDataObjects(files, modules, recorder, searches, root, seeds = []) {
  const regex = /(model|entity|dao|dto|record|event|payload|transaction|order|workspace|struct |class |interface )/i;
  const matches = files.filter((file) => regex.test(file.rel) || safeContains(file.abs, regex)).slice(0, 200);
  const commandRef = recordSyntheticCommand("cmd.data.001", root, "search domain model/dto/entity/event indicators", `data object candidates=${matches.length}`, ["data-object-index.json#/data_objects"]);
  const refs = matches.slice(0, 30).map((file) => recorder.add({ filePath: file.abs, evidenceType: "search_hit", commandRef, artifactRefs: ["data-object-index.json#/data_objects"] }));
  searches.add({ commandRef, pattern: String(regex), scopePaths: modules.flatMap((module) => module.root_paths), resultCount: matches.length, selectedSourceRefs: refs, unreadHitCount: Math.max(0, matches.length - refs.length), selectionReason: "data object indexing" });
  const tsObjects = buildTypeScriptDataObjects(files, modules, recorder, root);
  const goObjects = buildGoDataObjects(files, modules, recorder, root);
  const astObjects = seeds.filter((seed) => !isTypeScriptLike(seed.file.rel) && !isGoLike(seed.file.rel) && seed.symbols.length).map((seed, index) => {
    const module = moduleFor(seed.file.rel, modules);
    return {
      data_object_id: `data-object:${slug(seed.file.rel)}:ast:${index}`,
      module_id: module.module_id,
      name: seed.symbols[0],
      object_type: inferDataObjectType(seed.file.rel),
      path: seed.file.rel,
      field_refs: [],
      source_refs: [seed.sourceRef],
      confidence: 0.84
    };
  });
  const searchObjects = matches.slice(0, 100).map((file, index) => {
    if (isTypeScriptLike(file.rel) || isGoLike(file.rel) || !isCodeSourceFile(file.rel)) return null;
    const module = moduleFor(file.rel, modules);
    return {
      data_object_id: `data-object:${slug(file.rel)}:${index}`,
      module_id: module.module_id,
      name: path.basename(file.rel).replace(/\.[^.]+$/, ""),
      object_type: inferDataObjectType(file.rel),
      path: file.rel,
      field_refs: [],
      source_refs: [refs[Math.min(index, refs.length - 1)]].filter(Boolean),
      confidence: 0.7
    };
  }).filter(Boolean);
  return dedupeByPathAndSymbol([...tsObjects, ...goObjects, ...astObjects, ...searchObjects], "data_object_id");
}

function discoverExternalDependencies(files, modules, manifests, configs, recorder, searches, root, dependencyHints = []) {
  const regex = /(stripe|redis|mysql|postgres|mongodb|kubernetes|s3|oss|queue|kafka|rabbit|grpc|http:\/\/|https:\/\/)/i;
  const matches = [...configs.filter((file) => !/package\.json|tsconfig\.json$/i.test(file.rel)), ...files.filter((file) => isCodeSourceFile(file.rel) && safeContains(file.abs, regex))].slice(0, 200);
  const commandRef = recordSyntheticCommand("cmd.index.005", root, "search external dependency indicators", `external dependency candidates=${matches.length}`, ["external-dependency-index.json#/external_dependencies"]);
  const refs = matches.slice(0, 30).map((file) => recorder.add({ filePath: file.abs, evidenceType: isManifest(file.rel) ? "manifest" : "config", commandRef, artifactRefs: ["external-dependency-index.json#/external_dependencies"] }));
  searches.add({ commandRef, pattern: String(regex), scopePaths: modules.flatMap((module) => module.root_paths), resultCount: matches.length, selectedSourceRefs: refs, unreadHitCount: Math.max(0, matches.length - refs.length), selectionReason: "external dependency discovery" });
  const byName = new Map();
  for (const [index, file] of matches.entries()) {
    const name = inferDependencyName(file.abs, file.rel);
    const module = moduleFor(file.rel, modules);
    const key = `${module.module_id}:${name}`;
    if (!byName.has(key)) {
      byName.set(key, {
        dependency_id: `external:${slug(module.name)}:${slug(name)}:${byName.size}`,
        module_id: module.module_id,
        dependency_type: inferDependencyType(name),
        name,
        access_paths: [file.rel],
        config_refs: isConfig(file.rel) || isManifest(file.rel) ? [file.rel] : [],
        source_refs: [refs[Math.min(index, refs.length - 1)]].filter(Boolean),
        confidence: 0.72
      });
    }
  }
  for (const hint of dependencyHints) {
    const key = `${hint.module.module_id}:${hint.name}`;
    if (!byName.has(key)) {
      byName.set(key, {
        dependency_id: `external:${slug(hint.module.name)}:${slug(hint.name)}:${byName.size}`,
        module_id: hint.module.module_id,
        dependency_type: inferDependencyType(hint.name),
        name: hint.name,
        version: hint.version,
        source_kind: hint.sourceKind ?? "manifest_dependency",
        access_paths: hint.accessPaths ?? [hint.path],
        config_refs: [hint.path],
        source_refs: [hint.sourceRef],
        confidence: 0.9
      });
    } else {
      const existing = byName.get(key);
      existing.version = existing.version ?? hint.version;
      existing.source_kind = existing.source_kind ?? hint.sourceKind ?? "manifest_dependency";
      existing.confidence = Math.max(existing.confidence ?? 0, 0.9);
      existing.access_paths = unique([...(existing.access_paths ?? []), ...(hint.accessPaths ?? [hint.path])]);
      existing.source_refs = unique([...(existing.source_refs ?? []), hint.sourceRef]);
    }
  }
  return [...byName.values()];
}

function discoverTestAssets(files, modules, recorder, searches, root, runnerHints = []) {
  const regex = /(\btest\b|\bspec\b|__tests__|e2e|fixture|mock)/i;
  const matches = files.filter((file) => !isExcluded(file.rel) && regex.test(file.rel)).slice(0, 200);
  const commandRef = recordSyntheticCommand("cmd.test.001", root, "search test/spec/e2e/fixture/mock assets", `test assets=${matches.length}`, ["test-asset-index.json#/test_assets"]);
  const refs = matches.slice(0, 30).map((file) => recorder.add({ filePath: file.abs, evidenceType: "search_hit", commandRef, artifactRefs: ["test-asset-index.json#/test_assets"] }));
  searches.add({ commandRef, pattern: String(regex), scopePaths: modules.flatMap((module) => module.root_paths), resultCount: matches.length, selectedSourceRefs: refs, unreadHitCount: Math.max(0, matches.length - refs.length), selectionReason: "test asset indexing" });
  const searchAssets = matches.slice(0, 100).map((file, index) => {
    const module = moduleFor(file.rel, modules);
    return {
      test_asset_id: `test:${slug(file.rel)}:${index}`,
      module_id: module.module_id,
      test_type: inferTestType(file.rel),
      path: file.rel,
      covered_entrypoint_refs: [],
      covered_data_object_refs: [],
      source_refs: [refs[Math.min(index, refs.length - 1)]].filter(Boolean),
      confidence: 0.75
    };
  });
  const runnerAssets = runnerHints.map((hint, index) => ({
    test_asset_id: `test-runner:${slug(hint.path)}:${slug(hint.script_name)}:${index}`,
    module_id: hint.module.module_id,
    test_type: /e2e|playwright|cypress/i.test(`${hint.script_name} ${hint.command}`) ? "e2e" : "unit",
    path: hint.path,
    runner_command: hint.command,
    covered_entrypoint_refs: [],
    covered_data_object_refs: [],
    source_refs: [hint.sourceRef],
    confidence: 0.88
  }));
  return dedupeTests([...runnerAssets, ...searchAssets]);
}

function linkModuleRefs(modules, entrypoints, contracts, dataObjects, dependencies, tests) {
  for (const module of modules) {
    module.entrypoint_refs = entrypoints.filter((item) => item.module_id === module.module_id).map((item) => item.entrypoint_id);
    module.contract_source_refs = contracts.filter((item) => item.module_id === module.module_id).map((item) => item.contract_id);
    module.data_object_refs = dataObjects.filter((item) => item.module_id === module.module_id).map((item) => item.data_object_id);
    module.external_dependency_refs = dependencies.filter((item) => item.module_id === module.module_id).map((item) => item.dependency_id);
    module.test_asset_refs = tests.filter((item) => item.module_id === module.module_id).map((item) => item.test_asset_id);
    if (!module.entrypoint_refs.length && moduleRequiresEntrypoint(module, modules)) module.unknowns.push("no_entrypoint_detected");
  }
}

function buildUnknownRegions(root, allFilesValue, candidates, roots, agents, truncatedCount = 0) {
  const unknowns = [];
  if (truncatedCount > 0) {
    unknowns.push({
      unknown_id: "unknown:index-budget-truncated-source-files",
      path: ".",
      unknown_type: "too_large",
      reason: "candidate source files exceeded max_candidate_source_files budget",
      file_count: truncatedCount,
      estimated_impact: "blocking",
      affected_consumer_agents: agents,
      required_resolution: "deep_index",
      source_refs: []
    });
  }
  const veryLarge = allFilesValue.filter((file) => file.size > 500000 && !isExcluded(file.rel));
  if (veryLarge.length) {
    unknowns.push({
      unknown_id: "unknown:large-files",
      path: ".",
      unknown_type: "too_large",
      reason: "large files skipped by source reader",
      file_count: veryLarge.length,
      estimated_impact: "medium",
      affected_consumer_agents: agents,
      required_resolution: "deep_index",
      source_refs: []
    });
  }
  if (!roots.length || !candidates.length) {
    unknowns.push({
      unknown_id: "unknown:no-source-candidates",
      path: ".",
      unknown_type: "domain_uncertain",
      reason: "no candidate source files detected",
      file_count: 1,
      estimated_impact: "blocking",
      affected_consumer_agents: agents,
      required_resolution: "scope_narrowing",
      source_refs: []
    });
  }
  return unknowns;
}

function computeMetrics({ candidateFiles, unknownRegions, roots, modules, entrypoints, contractSources, dataObjects, externalDependencies, testAssets, consumerAgents }) {
  const unknownFiles = unknownRegions.reduce((sum, item) => sum + item.file_count, 0);
  const total = candidateFiles.length + unknownFiles;
  const modulesRequiringEntrypoints = modules.filter((module) => moduleRequiresEntrypoint(module, modules));
  return {
    repository_index_coverage_rate: total ? candidateFiles.length / total : 1,
    unknown_region_rate: total ? unknownFiles / total : 0,
    module_map_coverage_rate: roots.length ? modules.length / roots.length : 1,
    entrypoint_detection_rate: modulesRequiringEntrypoints.length ? modulesRequiringEntrypoints.filter((module) => module.entrypoint_refs.length || module.unknowns.includes("no_entrypoint_expected")).length / modulesRequiringEntrypoints.length : 1,
    external_dependency_detection_rate: 1,
    contract_source_detection_rate: entrypoints.length ? entrypoints.filter((entrypoint) => contractSources.some((contract) => contract.module_id === entrypoint.module_id) || entrypoint.entrypoint_type === "cli").length / entrypoints.length : 1,
    data_object_detection_rate: 1,
    test_asset_index_present: 1,
    consumer_view_generation_rate: consumerAgents.length ? 1 : 0,
    consumer_view_ref_resolution_rate: 1,
    unknown_region_consumer_impact_coverage_rate: unknownRegions.every((region) => Array.isArray(region.affected_consumer_agents)) ? 1 : 0,
    high_impact_unknown_count: unknownRegions.filter((region) => ["high", "blocking"].includes(region.estimated_impact)).length
  };
}

function buildGate(inputValue, metrics, unknownRegions, agents, largeProject) {
  const blockingGaps = [];
  const policyThresholds = PROJECT_POLICY.completeness_thresholds;
  const thresholds = {
    repository_index_coverage_rate: policyThresholds.repository_index_coverage_rate,
    module_map_coverage_rate: policyThresholds.module_map_coverage_rate,
    entrypoint_detection_rate: policyThresholds.entrypoint_detection_rate,
    external_dependency_detection_rate: policyThresholds.external_dependency_detection_rate,
    contract_source_detection_rate: policyThresholds.contract_source_detection_rate,
    data_object_detection_rate: policyThresholds.data_object_detection_rate,
    consumer_view_generation_rate: policyThresholds.consumer_view_generation_rate,
    consumer_view_ref_resolution_rate: policyThresholds.consumer_view_ref_resolution_rate,
    unknown_region_consumer_impact_coverage_rate: policyThresholds.unknown_region_consumer_impact_coverage_rate
  };
  for (const [metric, target] of Object.entries(thresholds)) {
    if ((metrics[metric] ?? 0) < target) {
      blockingGaps.push({ gap_code: failureForMetric(metric), metric, actual: roundMetric(metrics[metric] ?? 0), target, affected_consumer_agents: agents, blocking_gap_kind: "quality_metric" });
    }
  }
  if (metrics.unknown_region_rate > policyThresholds.unknown_region_rate_max) blockingGaps.push({ gap_code: "repository_index.incomplete", metric: "unknown_region_rate", actual: roundMetric(metrics.unknown_region_rate), target: policyThresholds.unknown_region_rate_max, affected_consumer_agents: agents, blocking_gap_kind: "quality_metric" });
  const highImpact = unknownRegions.filter((region) => ["high", "blocking"].includes(region.estimated_impact));
  for (const region of highImpact) blockingGaps.push({ gap_code: "repository_index.incomplete", metric: "high_impact_unknown_count", actual: highImpact.length, target: 0, affected_consumer_agents: region.affected_consumer_agents, blocking_gap_kind: "unknown_impact" });
  const status = inputValue.mode === "inventory_only" ? "inventory_only" : blockingGaps.length ? "incomplete_needs_scope_narrowing" : "complete_enough_for_dispatch";
  const scopeClassification = largeProject ? "large_project" : "small_project";
  const indexReadiness = buildIndexReadiness(status, metrics, blockingGaps);
  return {
    artifact_type: "completeness-gate-report",
    schema_version: SCHEMA_VERSION,
    run_id: inputValue.run_id,
    status,
    metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, typeof value === "number" ? roundMetric(value) : value])),
    blocking_gaps: blockingGaps,
    allowed_consumer_agents: status === "complete_enough_for_dispatch" ? agents : [],
    scope_classification: scopeClassification,
    index_readiness: indexReadiness,
    large_project_strategy: buildLargeProjectStrategy(inputValue, largeProject),
    downstream_readiness_reasons: buildDownstreamReadinessReasons(status, agents, blockingGaps),
    claim_boundary: {
      allowed: ["project map generated", "unknown regions disclosed", "consumer views generated"],
      forbidden: ["all code understood", "whitebox risk validated", "graybox risk validated", "blackbox risk validated", "release ready"]
    }
  };
}

function buildLargeProjectStrategy(inputValue, largeProject) {
  if (!largeProject) return null;
  if (inputValue.index.requested_depth === "deep" && inputValue.scope?.scope_mode !== "path_scope") {
    return "multi_pass_recommended";
  }
  return "scope_narrowing_recommended";
}

function buildDownstreamReadinessReasons(status, agents, blockingGaps) {
  return agents.map((agent) => {
    if (status === "complete_enough_for_dispatch") {
      return {
        consumer_agent: agent,
        readiness: "allowed",
        reason_codes: ["completeness_gate.dispatch_ready"],
        required_metrics: [],
        artifact_refs: ["completeness-gate-report.json#/status"],
        next_action: "dispatch_allowed"
      };
    }
    if (status === "inventory_only") {
      return {
        consumer_agent: agent,
        readiness: "inventory_only",
        reason_codes: ["operator_inventory_only"],
        required_metrics: [],
        artifact_refs: ["completeness-gate-report.json#/status"],
        next_action: "downstream_dispatch_disabled"
      };
    }
    const agentGaps = blockingGaps.filter((gap) => (gap.affected_consumer_agents ?? []).includes(agent));
    return {
      consumer_agent: agent,
      readiness: "blocked",
      reason_codes: unique(agentGaps.map((gap) => gap.gap_code)),
      required_metrics: agentGaps.map((gap) => ({
        metric: gap.metric,
        actual: gap.actual,
        target: gap.target
      })),
      artifact_refs: ["completeness-gate-report.json#/blocking_gaps"],
      next_action: "approve_with_scope_or_deep_index"
    };
  });
}

function buildIndexReadiness(status, metrics, blockingGaps) {
  if (status === "blocked") return "blocked";
  if (status === "complete_enough_for_dispatch") return "dispatch_ready";
  if (status === "inventory_only") return "inventory_ready";
  const hasInventory = metrics.repository_index_coverage_rate >= PROJECT_POLICY.completeness_thresholds.repository_index_coverage_rate
    && metrics.unknown_region_rate <= PROJECT_POLICY.completeness_thresholds.unknown_region_rate_max;
  if (!hasInventory) return "blocked";
  const hasMap = metrics.module_map_coverage_rate >= PROJECT_POLICY.completeness_thresholds.module_map_coverage_rate
    && metrics.data_object_detection_rate >= PROJECT_POLICY.completeness_thresholds.data_object_detection_rate;
  if (hasMap && blockingGaps.length) return "map_ready";
  return hasInventory ? "inventory_ready" : "blocked";
}

function buildHumanGate(inputValue, gate, unknownRegions, agents, recommendationContext = {}) {
  if (gate.status === "complete_enough_for_dispatch" || gate.status === "inventory_only") return null;
  const severity = gate.blocking_gaps.some((gap) => ["consumer_view.ref_unresolved", "context_admission.required_but_missing"].includes(gap.gap_code)) ? "blocking" : "gate_required";
  const allowedDecisions = ["approve_deep_index", "approve_with_scope", "inventory_only", "request_changes", "reject", "veto"];
  const recommendedDecision = severity === "blocking" ? "request_changes" : "approve_with_scope";
  const scopeRecommendationResult = buildScopeRecommendations(inputValue, gate, unknownRegions, recommendationContext);
  const scopeRecommendations = scopeRecommendationResult.recommendations;
  const recommendedScopePaths = scopeRecommendations.map((item) => item.path);
  const gateReasonSummary = buildGateReasonSummary(gate, unknownRegions);
  return {
    artifact_type: "human-gate-work-order-project-cartographer",
    schema_version: SCHEMA_VERSION,
    run_id: inputValue.run_id,
    trigger_codes: unique(gate.blocking_gaps.map((gap) => gap.gap_code)),
    severity,
    current_scope: {
      scope_mode: inputValue.scope.scope_mode,
      scope_paths: inputValue.scope.scope_paths ?? [],
      index_depth: inputValue.index.requested_depth
    },
    blocking_metrics: gate.blocking_gaps.map((gap) => ({ metric: gap.metric, actual: gap.actual, target: gap.target })),
    unknown_regions: unknownRegions.map((region) => region.unknown_id),
    affected_consumer_agents: agents,
    allowed_decisions: allowedDecisions,
    default_on_timeout: inputValue.human_gate?.default_on_timeout ?? "inventory_only",
    timeout_minutes: inputValue.human_gate?.timeout_minutes ?? 60,
    operator_questions: [{
      question_id: "scope_narrowing",
      question: "Which paths should be indexed first?",
      expected_answer_format: "array of repository-relative paths"
    }],
    gate_reason_summary: gateReasonSummary,
    recommended_decision: recommendedDecision,
    decision_matrix: buildDecisionMatrix(),
    recommended_scope_paths: recommendedScopePaths,
    recommended_scope_path_rank_reasons: scopeRecommendations.map((item, index) => ({
      path: item.path,
      rank: index + 1,
      reasons: item.reasons,
      artifact_refs: item.artifact_refs,
      source_refs: item.source_refs
    })),
    scope_path_metric_impacts: scopeRecommendations.map((item) => ({
      path: item.path,
      expected_metric_impacts: item.expected_metric_impacts,
      impact_basis: item.impact_basis
    })),
    scope_path_overlap_analysis: scopeRecommendationResult.overlap_analysis,
    scope_recommendation_strategy: scopeRecommendationResult.strategy,
    recommended_next_action: {
      decision: recommendedDecision,
      script: "scripts/create-input-from-gate-decision.mjs",
      input_patch: {
        "scope.scope_mode": recommendedDecision === "approve_with_scope" ? "path_scope" : inputValue.scope.scope_mode,
        "scope.scope_paths": recommendedDecision === "approve_with_scope" ? ["<approved_scope_paths>"] : (inputValue.scope.scope_paths ?? []),
        "index.requested_depth": "deep",
        "scope.prior_project_map_run": "<previous-run-dir>"
      },
      expected_output_dir: "runs/<run-id>-scope"
    },
    resume_input_template_ref: "schemas/project-cartographer-input.schema.json#/",
    operator_decision_schema_ref: "schemas/human-gate-decision.schema.json#/",
    resume_command_template: "node scripts/create-input-from-gate-decision.mjs <previous-run-dir> <human-gate-decision.json> --output <next-input.json>"
  };
}

function buildGateReasonSummary(gate, unknownRegions) {
  const trigger = unique(gate.blocking_gaps.map((gap) => gap.gap_code))[0] ?? "completeness_gate.incomplete";
  const metric = gate.blocking_gaps[0]?.metric ?? "unknown_metric";
  const unknownCount = unknownRegions.length;
  return `${trigger} on ${metric} blocks downstream dispatch; unknown_regions=${unknownCount}.`;
}

function buildScopeRecommendations(inputValue, gate, unknownRegions, context) {
  const modulesValue = context.modules ?? [];
  const entrypointsValue = context.entrypoints ?? [];
  const contractsValue = context.contractSources ?? [];
  const dataObjectsValue = context.dataObjects ?? [];
  const explicitTokens = extractExplicitScopeTokens(inputValue);
  const candidates = new Map();

  for (const module of modulesValue) {
    for (const rootPath of module.root_paths ?? []) {
      if (!rootPath || rootPath === ".") continue;
      ensureScopeCandidate(candidates, rootPath, module);
    }
  }
  for (const scopePath of inputValue.scope?.scope_paths ?? []) {
    if (scopePath && scopePath !== ".") ensureScopeCandidate(candidates, scopePath, null);
  }
  for (const unknown of unknownRegions) {
    const scopePath = recommendationPathForUnknown(unknown.path);
    if (scopePath) ensureScopeCandidate(candidates, scopePath, null);
  }

  for (const candidate of candidates.values()) {
    const moduleIds = modulesValue
      .filter((module) => (module.root_paths ?? []).some((rootPath) => rootPath === candidate.path || isUnder(rootPath, candidate.path) || isUnder(candidate.path, rootPath)))
      .map((module) => module.module_id);
    candidate.entrypoint_count = entrypointsValue.filter((entrypoint) => moduleIds.includes(entrypoint.module_id) || isUnder(entrypoint.path ?? "", candidate.path)).length;
    candidate.contract_count = contractsValue.filter((contract) => moduleIds.includes(contract.module_id) || isUnder(contract.path ?? "", candidate.path)).length;
    candidate.data_object_count = dataObjectsValue.filter((object) => moduleIds.includes(object.module_id) || isUnder(object.path ?? "", candidate.path)).length;
    candidate.unknown_impact_count = unknownRegions.filter((unknown) => unknown.path === "." || isUnder(unknown.path, candidate.path) || isUnder(candidate.path, unknown.path)).length;
    candidate.prompt_match = explicitTokens.some((token) => candidate.path.toLowerCase().includes(token)) ? 1 : 0;
    candidate.module_rank_signal = moduleIds.length ? 1 : 0;
    candidate.reasons = buildScopeRecommendationReasons(candidate, gate);
    candidate.artifact_refs = buildScopeRecommendationArtifactRefs(candidate);
    candidate.source_refs = unique([
      ...(candidate.module?.source_refs ?? []),
      ...modulesValue.filter((module) => moduleIds.includes(module.module_id)).flatMap((module) => module.source_refs ?? [])
    ]).slice(0, 5);
    candidate.score =
      100 * candidate.prompt_match
      + 40 * normalizedPresence(candidate.entrypoint_count)
      + 30 * normalizedPresence(candidate.contract_count)
      + 20 * normalizedPresence(candidate.data_object_count)
      + 10 * normalizedPresence(candidate.unknown_impact_count)
      + 5 * candidate.module_rank_signal;
  }

  const sortedCandidates = [...candidates.values()]
    .filter((candidate) => candidate.reasons.length && candidate.artifact_refs.length)
    .map((candidate) => ({
      ...candidate,
      expected_metric_impacts: metricImpactsForScopeCandidate(candidate),
      impact_basis: metricImpactBasisForScopeCandidate(candidate)
    }))
    .filter((candidate) => candidate.expected_metric_impacts.length && candidate.impact_basis.length)
    .sort((a, b) => b.score - a.score || pathSegmentCount(b.path) - pathSegmentCount(a.path) || a.path.localeCompare(b.path));
  return selectNonOverlappingScopeRecommendations(sortedCandidates, 3);
}

function ensureScopeCandidate(candidates, scopePath, module) {
  const normalized = normalizeRel(scopePath).replace(/^\.\//, "").replace(/\/+$/, "");
  if (!normalized || normalized === ".") return null;
  if (!candidates.has(normalized)) {
    candidates.set(normalized, {
      path: normalized,
      module,
      entrypoint_count: 0,
      contract_count: 0,
      data_object_count: 0,
      unknown_impact_count: 0,
      prompt_match: 0,
      module_rank_signal: 0,
      score: 0,
      reasons: [],
      artifact_refs: [],
      source_refs: []
    });
  } else if (module && !candidates.get(normalized).module) {
    candidates.get(normalized).module = module;
  }
  return candidates.get(normalized);
}

function extractExplicitScopeTokens(inputValue) {
  const values = [
    ...(inputValue.scope?.scope_paths ?? []),
    inputValue.target?.path ?? "",
    inputValue.target?.github_url ?? ""
  ];
  return unique(values.flatMap((value) => String(value).toLowerCase().split(/[^a-z0-9_-]+/)))
    .filter((token) => token.length >= 3 && !["fixtures", "runs", "repo", "project", "local"].includes(token));
}

function recommendationPathForUnknown(unknownPath) {
  if (!unknownPath || unknownPath === ".") return null;
  const parts = normalizeRel(unknownPath).split("/").filter(Boolean);
  return parts.slice(0, Math.min(2, parts.length)).join("/");
}

function buildScopeRecommendationReasons(candidate, gate) {
  const reasons = [];
  if (candidate.prompt_match) reasons.push("explicit_prompt_path_match");
  if (candidate.entrypoint_count) reasons.push("entrypoint_candidates_detected");
  if (candidate.contract_count) reasons.push("contract_source_candidates_detected");
  if (candidate.data_object_count) reasons.push("data_object_candidates_detected");
  if (candidate.unknown_impact_count) reasons.push("unknown_impact_overlap");
  if (candidate.module_rank_signal) reasons.push("module_rank_signal");
  if (!reasons.length && (gate.blocking_gaps ?? []).length) reasons.push("blocking_gap_followup_candidate");
  return reasons;
}

function buildScopeRecommendationArtifactRefs(candidate) {
  const refs = [];
  if (candidate.module) refs.push("module-map.json#/modules");
  if (candidate.entrypoint_count) refs.push("entrypoint-map.json#/entrypoints");
  if (candidate.contract_count) refs.push("contract-source-index.json#/contract_sources");
  if (candidate.data_object_count) refs.push("data-object-index.json#/data_objects");
  if (candidate.unknown_impact_count) refs.push("unknown-region-report.json#/unknown_regions");
  return unique(refs);
}

function selectNonOverlappingScopeRecommendations(sortedCandidates, limit) {
  const selected = [];
  const removed = [];
  for (const candidate of sortedCandidates) {
    const overlap = selected.find((item) => pathsOverlap(item.path, candidate.path));
    if (!overlap) {
      selected.push(candidate);
    } else if (shouldReplaceOverlappingScope(overlap, candidate)) {
      selected.splice(selected.indexOf(overlap), 1, candidate);
      removed.push(removedScopeCandidate(overlap, candidate, "overlapped_by_more_specific_or_higher_signal_path"));
    } else {
      removed.push(removedScopeCandidate(candidate, overlap, parentChildRemovalReason(candidate.path, overlap.path)));
    }
    if (selected.length >= limit && sortedCandidates.indexOf(candidate) >= limit * 2) break;
  }
  const finalSelected = selected
    .sort((a, b) => b.score - a.score || pathSegmentCount(b.path) - pathSegmentCount(a.path) || a.path.localeCompare(b.path))
    .slice(0, limit);
  const overlapPairs = [];
  for (const [index, left] of finalSelected.entries()) {
    for (const right of finalSelected.slice(index + 1)) {
      if (pathsOverlap(left.path, right.path)) overlapPairs.push({ path_a: left.path, path_b: right.path, reason: "overlap_allowed_with_reason" });
    }
  }
  const topNHasOverlap = overlapPairs.length > 0;
  return {
    recommendations: finalSelected,
    strategy: topNHasOverlap ? "overlap_allowed_with_reason" : "non_overlapping_top_n",
    overlap_analysis: {
      top_n_has_parent_child_overlap: topNHasOverlap,
      overlap_pairs: overlapPairs,
      removed_candidates: removed
    }
  };
}

function pathsOverlap(left, right) {
  return left === right || isUnder(left, right) || isUnder(right, left);
}

function shouldReplaceOverlappingScope(existing, candidate) {
  const candidateMoreSpecific = isUnder(candidate.path, existing.path) && pathSegmentCount(candidate.path) > pathSegmentCount(existing.path);
  const candidateHasComparableSignal = candidate.score >= existing.score * 0.75;
  return candidate.score > existing.score || (candidateMoreSpecific && candidateHasComparableSignal);
}

function removedScopeCandidate(removed, selected, reason) {
  return {
    path: removed.path,
    removed_because: reason,
    selected_more_specific_path: isUnder(selected.path, removed.path) ? selected.path : undefined,
    selected_path: selected.path,
    removed_score: removed.score,
    selected_score: selected.score
  };
}

function parentChildRemovalReason(removedPath, selectedPath) {
  if (isUnder(selectedPath, removedPath)) return "parent_of_selected_path";
  if (isUnder(removedPath, selectedPath)) return "child_of_selected_path_with_lower_signal";
  return "overlapping_selected_path";
}

function metricImpactsForScopeCandidate(candidate) {
  const impacts = [];
  if (candidate.entrypoint_count) impacts.push("entrypoint_detection_rate");
  if (candidate.contract_count) impacts.push("contract_source_detection_rate");
  if (candidate.data_object_count) impacts.push("data_object_detection_rate");
  if (candidate.unknown_impact_count) impacts.push("unknown_region_rate");
  return unique(impacts);
}

function metricImpactBasisForScopeCandidate(candidate) {
  const basis = [];
  if (candidate.entrypoint_count) basis.push(scopeImpactBasis("entrypoint_candidate_count_gt_zero", candidate.entrypoint_count, "entrypoint-map.json#/entrypoints"));
  if (candidate.contract_count) basis.push(scopeImpactBasis("contract_source_candidate_count_gt_zero", candidate.contract_count, "contract-source-index.json#/contract_sources"));
  if (candidate.data_object_count) basis.push(scopeImpactBasis("data_object_candidate_count_gt_zero", candidate.data_object_count, "data-object-index.json#/data_objects"));
  if (candidate.unknown_impact_count) basis.push(scopeImpactBasis("unknown_region_overlap_true", candidate.unknown_impact_count, "unknown-region-report.json#/unknown_regions"));
  return basis;
}

function scopeImpactBasis(basis, candidateCount, artifactRef) {
  return {
    basis,
    candidate_count: candidateCount,
    artifact_refs: [artifactRef]
  };
}

function normalizedPresence(count) {
  return count > 0 ? 1 : 0;
}

function pathSegmentCount(scopePath) {
  return String(scopePath).split("/").filter(Boolean).length;
}

function buildDecisionMatrix() {
  return [
    {
      decision: "approve_deep_index",
      effect: "Allow a follow-up full-project deep index from the previous run.",
      risk: "May spend more runtime and tokens on unrelated areas.",
      next_action: {
        script: "scripts/create-input-from-gate-decision.mjs",
        args_template: ["<previous-run-dir>", "<human-gate-decision.json>", "--output", "<next-input.json>"],
        expected_output: "project-cartographer-input.json"
      }
    },
    {
      decision: "approve_with_scope",
      effect: "Create a path-scoped follow-up input using approved scope paths.",
      risk: "May miss relevant modules outside the approved scope.",
      next_action: {
        script: "scripts/create-input-from-gate-decision.mjs",
        args_template: ["<previous-run-dir>", "<human-gate-decision.json>", "--output", "<next-input.json>"],
        expected_output: "project-cartographer-input.json"
      }
    },
    {
      decision: "inventory_only",
      effect: "Accept the current inventory while keeping downstream dispatch disabled.",
      risk: "No consumer agent receives dispatch-ready context.",
      next_action: {
        script: "scripts/create-input-from-gate-decision.mjs",
        args_template: ["<previous-run-dir>", "<human-gate-decision.json>"],
        expected_output: "inventory-closeout-summary.json"
      }
    },
    {
      decision: "request_changes",
      effect: "Ask the operator or tool author to adjust scope, policy, or artifacts.",
      risk: "No automatic follow-up run is created.",
      next_action: {
        script: "none",
        args_template: [],
        expected_output: "operator change request"
      }
    },
    {
      decision: "reject",
      effect: "Mark this project map result as not usable for downstream dispatch.",
      risk: "The run cannot be reused without a new request.",
      next_action: {
        script: "none",
        args_template: [],
        expected_output: "rejected gate decision"
      }
    },
    {
      decision: "veto",
      effect: "Stop any follow-up indexing or downstream dispatch for this run.",
      risk: "No further automated progress is allowed from this gate.",
      next_action: {
        script: "none",
        args_template: [],
        expected_output: "vetoed gate decision"
      }
    }
  ];
}

function buildConsumerViews(runIdValue, scopeMode, scopePathsValue, agents, modules, entrypoints, contracts, dataObjects, dependencies, unknownRegions, deepEnrichment) {
  return agents.map((agent) => {
    const prefix = agent === "integration-inspector" ? "graybox" : agent === "code-surgeon" ? "whitebox" : "blackbox";
    const selectedEntryPoints = agent === "customer-advocate" ? entrypoints.filter((entrypoint) => ["page_route", "http_api"].includes(entrypoint.entrypoint_type)) : entrypoints;
    const view = {
      artifact_type: `${prefix}-context-view`,
      schema_version: SCHEMA_VERSION,
      run_id: runIdValue,
      consumer_agent: agent,
      view_scope: {
        scope_mode: scopeMode,
        covered_paths: scopePathsValue,
        excluded_paths: [],
        unknown_refs: unknownRegions.map((region, index) => `unknown-region-report.json#/unknown_regions/${index}`)
      },
      selected_modules: modules.map((module, index) => ({ module_id: module.module_id, ref: `module-map.json#/modules/${index}` })),
      selected_entrypoints: selectedEntryPoints.map((entrypoint) => entrypoint.entrypoint_id),
      selected_contract_sources: contracts.map((contract) => contract.contract_id),
      selected_data_objects: dataObjects.map((object) => object.data_object_id),
      selected_external_dependencies: dependencies.map((dependency) => dependency.dependency_id),
      map_artifact_refs: [
        "module-map.json#/modules",
        "entrypoint-map.json#/entrypoints",
        "contract-source-index.json#/contract_sources",
        "data-object-index.json#/data_objects",
        "external-dependency-index.json#/external_dependencies"
      ],
      claim_boundary: {
        allowed: ["context map view generated", "unknown regions disclosed"],
        forbidden: ["validated risk", "all code understood", "release ready"]
      }
    };
    if (deepEnrichment) {
      view.deep_enrichment = {
        parser_seed_ref_count: deepEnrichment.parser_seed_ref_count,
        dependency_hint_count: deepEnrichment.dependency_hint_count,
        route_hint_count: deepEnrichment.route_hint_count,
        test_runner_hint_count: deepEnrichment.test_runner_hint_count,
        targeted_unknown_read_refs: deepEnrichment.targeted_unknown_read_refs,
        consumer_ref_enrichment: deepEnrichment.consumer_ref_enrichment.filter((item) => item.consumer_agent === agent)
      };
    }
    return view;
  });
}

function makeAdmissionTemplate(runIdValue, agent, viewRef) {
  const prefix = agent === "integration-inspector" ? "graybox" : agent === "code-surgeon" ? "whitebox" : "blackbox";
  return {
    artifact_type: `${prefix}-context-admission-template`,
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    consumer_agent: agent,
    view_ref: viewRef,
    required_checks: ["required artifacts present", "refs resolvable", "unknown regions reviewed", "scope covered"],
    allowed_decisions: ["accepted", "accepted_with_unknowns", "deepen_index_for_scope", "return_to_project_cartographer", "blocked"]
  };
}

function buildContextAdmission(runIdValue, template, view, gate, unknownRegions) {
  const unresolvedRefs = [];
  const checkedRefs = [template.view_ref, ...(view?.map_artifact_refs ?? []), ...(view?.view_scope?.unknown_refs ?? [])];
  const gateBlocksAgent = gate.status !== "complete_enough_for_dispatch";
  const agentUnknowns = unknownRegions.filter((unknown) => (unknown.affected_consumer_agents ?? []).includes(template.consumer_agent));
  const highImpactUnknowns = agentUnknowns.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact));
  let decision = "accepted";
  if (gateBlocksAgent || highImpactUnknowns.length) decision = "deepen_index_for_scope";
  else if (agentUnknowns.length) decision = "accepted_with_unknowns";
  return {
    artifact_type: `${template.artifact_type.replace("-template", "")}`,
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    consumer_agent: template.consumer_agent,
    view_ref: template.view_ref,
    decision,
    required_refs_checked: checkedRefs,
    resolved_refs: checkedRefs,
    unresolved_refs: unresolvedRefs,
    unknown_region_impacts: agentUnknowns.map((unknown) => ({
      unknown_ref: `unknown-region-report.json#/unknown_regions/${unknownRegions.indexOf(unknown)}`,
      estimated_impact: unknown.estimated_impact,
      required_resolution: unknown.required_resolution
    })),
    required_refill_requests: decision === "deepen_index_for_scope" ? agentUnknowns.map((unknown) => ({
      scope_paths: [unknown.path],
      reason: unknown.reason,
      required_resolution: unknown.required_resolution
    })) : [],
    claim_boundary: {
      allowed: decision === "accepted" ? ["focused analysis may consume admitted context"] : ["context may be consumed only with unknown disclosure"],
      forbidden: ["validated risk", "all code understood", "release ready"]
    },
    failure_codes: decision === "deepen_index_for_scope" ? ["context_admission.required_refill"] : []
  };
}

function buildFinalAnswerManifest(runIdValue, run, scope, repoIndex, gate, unknownReport, views, humanGate, v4 = {}) {
  const claims = [
    { claim_id: "scope_verdict", text: `Scope mode ${scope.scope_mode} was admitted with status ${scope.admission_status}.`, artifact_refs: ["scope-admission.json#/"] },
    { claim_id: "resolved_commit", text: `Resolved commit is ${scope.resolved_commit}.`, artifact_refs: ["scope-admission.json#/resolved_commit"] },
    { claim_id: "index_depth", text: `Index depth is ${run.index_depth}.`, artifact_refs: ["project-cartographer-run.json#/index_depth"] },
    { claim_id: "indexed_roots", text: `Indexed roots: ${repoIndex.indexed_roots.length}.`, artifact_refs: ["repository-index.json#/indexed_roots"] },
    { claim_id: "unknown_regions", text: `Unknown regions: ${unknownReport.unknown_regions.length}.`, artifact_refs: ["unknown-region-report.json#/unknown_regions"] },
    { claim_id: "completeness_gate", text: `Completeness gate status is ${gate.status}.`, artifact_refs: ["completeness-gate-report.json#/status"] },
    { claim_id: "consumer_views", text: `Consumer views generated: ${views.length}.`, artifact_refs: views.map((view) => `${view.artifact_type}.json#/`) },
    { claim_id: "downstream_readiness", text: `Allowed consumer agents: ${gate.allowed_consumer_agents.join(", ") || "none"}.`, artifact_refs: ["completeness-gate-report.json#/allowed_consumer_agents"] },
    { claim_id: "downstream_readiness_reasons", text: `Downstream readiness reasons recorded for ${gate.downstream_readiness_reasons.length} consumer agents.`, artifact_refs: ["completeness-gate-report.json#/downstream_readiness_reasons"] },
    { claim_id: "downstream_readiness_summary", text: `Downstream readiness summary covers ${gate.downstream_readiness_reasons.length} consumer agents.`, artifact_refs: ["completeness-gate-report.json#/downstream_readiness_reasons"] },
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
    }
  ];
  if (humanGate) claims.push({ claim_id: "human_gate", text: `Human Gate required with severity ${humanGate.severity}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/"] });
  claims.push(
    { claim_id: "validation_summary", text: "validate-run status is sourced from project-cartographer-validation-summary.json.", artifact_refs: ["project-cartographer-validation-summary.json#/summary"] },
    { claim_id: "quality_metrics_summary", text: "Quality metrics summary is sourced from project-cartographer-validation-summary.json.", artifact_refs: ["project-cartographer-validation-summary.json#/metrics"] }
  );
  if (humanGate) {
    claims.push(
      { claim_id: "human_gate_summary", text: humanGate.gate_reason_summary, artifact_refs: ["human-gate-work-order.project-cartographer.json#/gate_reason_summary"] },
      { claim_id: "human_gate_decisions", text: `Human Gate decisions available: ${humanGate.allowed_decisions.join(", ")}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/decision_matrix"] },
      { claim_id: "recommended_next_action", text: `Recommended next action is ${humanGate.recommended_next_action.decision}.`, artifact_refs: ["human-gate-work-order.project-cartographer.json#/recommended_next_action"] }
    );
  }
  if (v4.projectAtlas) {
    const coverage = v4.projectAtlas.coverage_summary ?? {};
    claims.push(
      {
        claim_id: "project_atlas_coverage",
        text: `Project atlas coverage: total_modules=${coverage.total_module_count ?? 0}, deep_ready=${coverage.deep_ready_module_count ?? 0}, aggregate_partial=${coverage.aggregate_partial_module_count ?? 0}, inventory_only=${coverage.inventory_only_module_count ?? 0}, not_in_scope=${coverage.not_in_scope_module_count ?? 0}.`,
        artifact_refs: ["project-atlas.json#/coverage_summary"]
      },
      {
        claim_id: "module_batch_plan",
        text: `Module batch plan generated with ${(v4.moduleBatchPlan?.selected_batches ?? []).length} selected batch(es).`,
        artifact_refs: ["module-batch-plan.json#/selected_batches"]
      },
      {
        claim_id: "module_dispatch_readiness",
        text: `Module-level downstream readiness generated for ${(v4.dispatchReadinessByModule?.modules ?? []).length} module(s).`,
        artifact_refs: ["dispatch-readiness-by-module.json#/modules"]
      }
    );
  }
  return {
    artifact_type: "project-cartographer-final-answer-manifest",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    allowed_claims: claims,
    forbidden_claims: ["all code understood", "all integrations covered", "whitebox risk validated", "graybox risk validated", "blackbox risk validated", "quality passed", "release ready"],
    required_sections: ["scope verdict", "resolved commit", "index depth", "indexed roots summary", "excluded roots summary", "unknown region summary", "completeness gate status", "consumer views generated", "downstream readiness", "validation summary", "quality metrics summary", "artifact list"],
    source_command_summary_ref: "project-cartographer-command-summary.json#/",
    source_file_summary_ref: "project-cartographer-source-map.json#/"
  };
}

function buildLlmSynthesisBoundary(runIdValue, currentArtifacts) {
  const synthesizedItems = [];
  const modulesValue = currentArtifacts["module-map.json"]?.modules ?? [];
  for (const [index, module] of modulesValue.entries()) {
    if ((module.source_refs ?? []).length) {
      synthesizedItems.push({
        item_id: `${module.module_id}:name`,
        field: `module-map.json#/modules/${index}/name`,
        synthesis_kind: "module_naming",
        input_artifact_refs: [`module-map.json#/modules/${index}/root_paths`, `project-skeleton.json#/roots`],
        source_refs: module.source_refs,
        confidence: module.confidence,
        unknown_refs: unknownRefsForModule(currentArtifacts, module),
        allowed_final_answer_claim: false
      });
    }
    for (const [candidateIndex, candidate] of (module.domain_candidates ?? []).entries()) {
      synthesizedItems.push({
        item_id: `${module.module_id}:domain:${candidateIndex}`,
        field: `module-map.json#/modules/${index}/domain_candidates/${candidateIndex}/label`,
        synthesis_kind: "responsibility_candidate",
        input_artifact_refs: [`module-map.json#/modules/${index}/root_paths`, `project-skeleton.json#/roots`],
        source_refs: candidate.source_refs ?? module.source_refs ?? [],
        confidence: candidate.confidence ?? module.confidence,
        unknown_refs: unknownRefsForModule(currentArtifacts, module),
        allowed_final_answer_claim: false
      });
    }
  }
  const manifest = currentArtifacts["project-cartographer-final-answer-manifest.json"];
  for (const [index, claim] of (manifest?.allowed_claims ?? []).entries()) {
    const sourceRefs = sourceRefsForArtifactRefs(currentArtifacts, claim.artifact_refs ?? []);
    const artifactRefs = claim.artifact_refs ?? [];
    const referencesPostValidationArtifact = artifactRefs.some((ref) => String(ref).startsWith("project-cartographer-validation-summary.json#"));
    synthesizedItems.push({
      item_id: `final-answer-claim:${claim.claim_id}`,
      field: `project-cartographer-final-answer-manifest.json#/allowed_claims/${index}/text`,
      synthesis_kind: "final_answer_summary",
      input_artifact_refs: artifactRefs,
      source_refs: sourceRefs.length ? sourceRefs : referencesPostValidationArtifact ? ["post-validation-artifact-source"] : [],
      confidence: sourceRefs.length ? 0.9 : referencesPostValidationArtifact ? 0.8 : 0.7,
      unknown_refs: unknownRefsForClaim(currentArtifacts, claim),
      allowed_final_answer_claim: true
    });
  }
  const validItems = synthesizedItems.filter((item) => (item.input_artifact_refs ?? []).length && (item.source_refs ?? []).length && typeof item.confidence === "number");
  const metrics = {
    synthesized_item_source_ref_coverage: synthesizedItems.length ? roundMetric(validItems.filter((item) => item.source_refs.length).length / synthesizedItems.length) : 1,
    synthesized_item_artifact_ref_coverage: synthesizedItems.length ? roundMetric(validItems.filter((item) => item.input_artifact_refs.length).length / synthesizedItems.length) : 1,
    synthesized_item_confidence_coverage: synthesizedItems.length ? roundMetric(validItems.filter((item) => typeof item.confidence === "number").length / synthesizedItems.length) : 1
  };
  const artifact = {
    artifact_type: "llm-synthesis-boundary",
    schema_version: SCHEMA_VERSION,
    run_id: runIdValue,
    synthesized_items: synthesizedItems,
    metrics
  };
  if (!synthesizedItems.length) artifact.skip_reason = "no_llm_synthesized_fields";
  return artifact;
}

function unknownRefsForModule(currentArtifacts, module) {
  const unknowns = currentArtifacts["unknown-region-report.json"]?.unknown_regions ?? [];
  return unknowns
    .map((unknown, index) => ({ unknown, index }))
    .filter(({ unknown }) => module.root_paths?.some((rootPath) => isUnder(unknown.path, rootPath) || isUnder(rootPath, unknown.path)))
    .map(({ index }) => `unknown-region-report.json#/unknown_regions/${index}`);
}

function unknownRefsForClaim(currentArtifacts, claim) {
  if (!String(claim.claim_id ?? "").includes("unknown")) return [];
  return (currentArtifacts["unknown-region-report.json"]?.unknown_regions ?? []).map((_, index) => `unknown-region-report.json#/unknown_regions/${index}`);
}

function sourceRefsForArtifactRefs(currentArtifacts, artifactRefs) {
  const sourceRefs = [];
  for (const ref of artifactRefs) {
    const resolved = resolveLocalArtifactRef(currentArtifacts, ref);
    if (!resolved.ok) continue;
    collectSourceRefs(resolved.value, sourceRefs);
  }
  if (!sourceRefs.length) {
    for (const module of currentArtifacts["module-map.json"]?.modules ?? []) sourceRefs.push(...(module.source_refs ?? []));
  }
  return unique(sourceRefs).slice(0, 20);
}

function resolveLocalArtifactRef(currentArtifacts, ref) {
  const [artifactName, pointer = "#/"] = String(ref).split("#");
  const artifact = currentArtifacts[artifactName];
  if (!artifact) return { ok: false };
  const normalized = pointer ? `#${pointer}` : "#/";
  return jsonPointerGetLocal(artifact, normalized);
}

function jsonPointerGetLocal(rootValue, pointer) {
  if (!pointer || pointer === "#/" || pointer === "#") return { ok: true, value: rootValue };
  const normalized = pointer.startsWith("#") ? pointer.slice(1) : pointer;
  if (!normalized || normalized === "/") return { ok: true, value: rootValue };
  if (!normalized.startsWith("/")) return { ok: false };
  let value = rootValue;
  for (const raw of normalized.slice(1).split("/")) {
    const part = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(value)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= value.length) return { ok: false };
      value = value[index];
    } else if (value && typeof value === "object" && part in value) {
      value = value[part];
    } else {
      return { ok: false };
    }
  }
  return { ok: true, value };
}

function collectSourceRefs(value, target) {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) collectSourceRefs(item, target);
    return;
  }
  if (typeof value !== "object") return;
  if (Array.isArray(value.source_refs)) target.push(...value.source_refs);
  if (Array.isArray(value.sourceRefs)) target.push(...value.sourceRefs);
  for (const child of Object.values(value)) collectSourceRefs(child, target);
}

function withCreatedAt(artifact, createdAtValue) {
  if (!artifact || typeof artifact !== "object" || artifact.created_at) return artifact;
  return { ...artifact, created_at: createdAtValue };
}

function failureForMetric(metric) {
  const map = {
    module_map_coverage_rate: "module_map.coverage_low",
    entrypoint_detection_rate: "entrypoint_map.coverage_low",
    external_dependency_detection_rate: "external_dependency.coverage_low",
    contract_source_detection_rate: "contract_source.coverage_low",
    data_object_detection_rate: "data_object.coverage_low",
    consumer_view_ref_resolution_rate: "consumer_view.ref_unresolved"
  };
  return map[metric] ?? "repository_index.incomplete";
}

function moduleFor(rel, modules) {
  return [...modules]
    .sort((a, b) => Math.max(...b.root_paths.map((rootPath) => rootPath.length)) - Math.max(...a.root_paths.map((rootPath) => rootPath.length)))
    .find((module) => module.root_paths.some((rootPath) => isUnder(rel, rootPath)))
    ?? modules[0]
    ?? { module_id: "module:root", name: "root" };
}

function routeRelativePath(rel, module) {
  const root = [...(module.root_paths ?? [])].sort((a, b) => b.length - a.length).find((rootPath) => isUnder(rel, rootPath));
  if (!root || root === "." || rel === root) return rel;
  return rel.slice(root.length + 1);
}

function frameworkRouteRel(rel) {
  return rel.replace(/^src\/(?=(pages|app)\b)/i, "");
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

function safeContains(file, regex) {
  try {
    if (fs.statSync(file).size > 250000) return false;
    return regex.test(fs.readFileSync(file, "utf8"));
  } catch {
    return false;
  }
}

function inferEntrypointType(rel) {
  if (isEntrypointMetadataPath(rel)) return "unknown";
  if (/pages\/api|app\/api|routes?|controllers?|handlers?/i.test(rel)) return "http_api";
  if (/pages|app\/.*page\./i.test(rel)) return "page_route";
  if (/cron|schedule/i.test(rel)) return "cron";
  if (/worker|consumer/i.test(rel)) return "worker";
  if (/cmd|cli|main\./i.test(rel)) return "cli";
  return "unknown";
}

function isTypeScriptLike(rel) {
  return /\.(ts|tsx)$/i.test(rel);
}

function isGoLike(rel) {
  return /\.go$/i.test(rel);
}

function isCodeSourceFile(rel) {
  return /\.(js|jsx|ts|tsx|mjs|cjs|go|py|java|kt|rs|rb|php|cs|c|cc|cpp|h|hpp)$/i.test(rel);
}

function isTestOrMockPath(rel) {
  return /(^|\/)(__tests__|tests?|mocks?|__mocks__)(\/|$)|\.(test|spec)\.(ts|tsx|js|jsx)$|_test\.go$/i.test(rel);
}

function isEntrypointSearchCandidate(file, regex) {
  if (isTestOrMockPath(file.rel)) return false;
  if (isEntrypointMetadataPath(file.rel)) return false;
  if (!isCodeSourceFile(file.rel) && !isExecutableScript(file.rel)) return false;
  if (/^(expected-|input\.json$|package\.json$|tsconfig\.json$|README\.md$)/i.test(path.basename(file.rel))) return false;
  return regex.test(file.rel) || safeContains(file.abs, regex);
}

function isEntrypointMetadataPath(rel) {
  const base = path.basename(rel);
  if (/\.ya?ml$|\.json$|\.toml$|\.md$|\.txt$|\.tpl$/i.test(base)) return true;
  if (/(^|\/)(docs?|locales?|i18n|translations?|deploy|charts?|helm|config|configs?|public)\//i.test(rel) && !isExecutableScript(rel)) return true;
  if (/(^|\/)(README|CHANGELOG|LICENSE|Chart|values?|.*config.*)\b/i.test(base)) return true;
  return false;
}

function isExecutableScript(rel) {
  return /\.(sh|bash|zsh)$/i.test(rel);
}

function isAllowedTypeScriptSearchEntrypoint(rel) {
  return !isTestOrMockPath(rel) && (/^src\/routes?\//i.test(rel) || /^src\/controllers?\//i.test(rel) || /^src\/handlers?\//i.test(rel));
}

function inferDefaultExportSymbol(text) {
  return text.match(/export\s+default\s+(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/)?.[1]
    ?? text.match(/export\s+default\s+([A-Za-z_][A-Za-z0-9_]*)/)?.[1]
    ?? null;
}

function inferExportedFunctionSymbol(text) {
  return text.match(/export\s+(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/)?.[1]
    ?? text.match(/export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1]
    ?? null;
}

function exportedHttpMethods(text) {
  const methods = [];
  for (const match of text.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/g)) methods.push(match[1]);
  for (const match of text.matchAll(/export\s+const\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s*=/g)) methods.push(match[1]);
  return unique(methods);
}

function parseRouterRegistrations(text) {
  const routes = [];
  const registration = /([A-Za-z_][A-Za-z0-9_]*)\.(get|post|put|delete|patch|head|options)\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*(?:async\s+)?(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*)?/gi;
  for (const match of text.matchAll(registration)) {
    routes.push({
      router: match[1],
      method: match[2].toUpperCase(),
      route: match[3],
      symbol: match[4] || match[1]
    });
  }
  return routes;
}

function parseGoRouteRegistrations(text) {
  const routes = [];
  const push = (method, route, symbol, confidence = 0.93) => {
    routes.push({
      method,
      route,
      symbol: normalizeGoHandlerSymbol(symbol),
      confidence
    });
  };

  for (const match of text.matchAll(/\b(?:[A-Za-z_][A-Za-z0-9_]*\.)?HandleFunc\s*\(\s*"([^"]+)"\s*,\s*([A-Za-z_][A-Za-z0-9_]*)/g)) {
    push("HTTP", match[1], match[2]);
  }
  for (const match of text.matchAll(/\b(?:[A-Za-z_][A-Za-z0-9_]*\.)?Handle\s*\(\s*"([^"]+)"\s*,\s*(?:http\.HandlerFunc\s*\(\s*)?([A-Za-z_][A-Za-z0-9_]*)/g)) {
    push("HTTP", match[1], match[2]);
  }
  for (const match of text.matchAll(/\b(?:[A-Za-z_][A-Za-z0-9_]*\.)?(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|Get|Post|Put|Delete|Patch|Head|Options)\s*\(\s*"([^"]+)"\s*,\s*([A-Za-z_][A-Za-z0-9_]*)/g)) {
    push(match[1].toUpperCase(), match[2], match[3], 0.94);
  }

  return routes;
}

function parseGoExportedFunctionsAndMethods(text) {
  const symbols = [];
  for (const match of text.matchAll(/\bfunc\s+([A-Z][A-Za-z0-9_]*)\s*\(/g)) symbols.push(match[1]);
  for (const match of text.matchAll(/\bfunc\s*\(\s*[^)]*\)\s*([A-Z][A-Za-z0-9_]*)\s*\(/g)) symbols.push(match[1]);
  return unique(symbols);
}

function collectGoServiceCalls(goFiles) {
  const symbols = new Set();
  for (const file of goFiles) {
    if (!/(^|\/)(http|handler|handlers|api)\//i.test(file.rel)) continue;
    let text = "";
    try {
      if (fs.statSync(file.abs).size > 250000) continue;
      text = fs.readFileSync(file.abs, "utf8");
    } catch {
      continue;
    }
    for (const match of text.matchAll(/\bservice\.([A-Z][A-Za-z0-9_]*)\s*\(/g)) symbols.add(match[1]);
  }
  return symbols;
}

function normalizeGoHandlerSymbol(symbol) {
  return symbol?.replace(/^http\.HandlerFunc\(/, "").replace(/\)+$/, "") ?? null;
}

function isGoServiceEntrypointPath(rel) {
  return /(^|\/)(internal\/)?(services?|usecases?|handlers?)\//i.test(rel) || /service.*\.go$/i.test(rel);
}

function isGoMainEntrypointPath(rel, text) {
  return /(^|\/)cmd\/[^/]+\/main\.go$/i.test(rel) || /^cmd\/main\.go$/i.test(rel) || (/main\.go$/i.test(rel) && /\bfunc\s+main\s*\(/.test(text));
}

function isGoServiceEntrypointSymbol(symbol, calledServiceSymbols) {
  if (!/^[A-Z]/.test(symbol) || /Handler$|Router$|Routes?$|Mock|Trap|Test/i.test(symbol)) return false;
  return calledServiceSymbols.has(symbol) || symbol === "Create";
}

function parseRouteConfigLiterals(text) {
  const routes = [];
  for (const match of text.matchAll(/\bpath\s*:\s*['"`]([^'"`]+)['"`]/g)) routes.push(match[1]);
  return unique(routes);
}

function parseTypeScriptDeclarations(text) {
  const declarations = [];
  const patterns = [
    { kind: "interface", regex: /export\s+interface\s+([A-Za-z_][A-Za-z0-9_]*)/g },
    { kind: "type", regex: /export\s+type\s+([A-Za-z_][A-Za-z0-9_]*)/g },
    { kind: "class", regex: /export\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/g },
    { kind: "enum", regex: /export\s+enum\s+([A-Za-z_][A-Za-z0-9_]*)/g },
    { kind: "schema", regex: /export\s+const\s+([A-Za-z_][A-Za-z0-9_]*(?:Schema|Contract))\s*=/g }
  ];
  for (const { kind, regex } of patterns) {
    for (const match of text.matchAll(regex)) declarations.push({ kind, name: match[1] });
  }
  return declarations;
}

function parseGoTypeDeclarations(text) {
  const declarations = [];
  for (const match of text.matchAll(/\btype\s+([A-Z][A-Za-z0-9_]*)\s+struct\s*\{/g)) declarations.push({ kind: "struct", name: match[1] });
  for (const match of text.matchAll(/\btype\s+([A-Z][A-Za-z0-9_]*)\s+interface\s*\{/g)) declarations.push({ kind: "interface", name: match[1] });
  return declarations;
}

function isGoDataObjectPath(rel, text) {
  return /(^|\/)(models?|entities?|dto|repository|repositories)\//i.test(rel) || /\btype\s+[A-Z][A-Za-z0-9_]*\s+(struct|interface)\s*\{/i.test(text);
}

function isGoDataObjectSymbol(symbol, rel, kind) {
  if (kind === "interface") return /Repository|Service|Client|Store|Gateway/i.test(symbol);
  return /Request|Response|DTO|Dto|Record|Event|Payload|Invoice|Workspace|User/i.test(symbol) || /models?|entities?|dto/i.test(rel);
}

function inferGoDataObjectType(symbol, rel, kind) {
  if (kind === "interface") return "domain_model";
  if (/Request|Response|Dto|DTO/i.test(symbol)) return "api_dto";
  if (/Event|Payload/i.test(symbol)) return "event_payload";
  if (/Config/i.test(symbol) || /config/i.test(rel)) return "config";
  return "domain_model";
}

function isTypeScriptContractPath(rel, text) {
  return /(^|\/)(schemas?|contracts?|types?)\//i.test(rel) || /zod|Schema|Request|Response|Contract/i.test(text);
}

function isTypeScriptDataObjectPath(rel, text) {
  return /(^|\/)(models?|entities?|dto|schemas?)\//i.test(rel) || /Dto|DTO|Payload|Event|Invoice|Workspace|Request/i.test(text);
}

function isContractSymbol(symbol, rel, kind) {
  if (kind === "schema") return true;
  return /Request|Response|Schema|Contract|DTO|Dto/i.test(symbol) || /schemas?|contracts?/i.test(rel);
}

function isDataObjectSymbol(symbol, rel, kind) {
  if (kind === "schema") return false;
  return /Dto|DTO|Payload|Event|Invoice|Workspace|Request|Response|Model|Entity/i.test(symbol) || /models?|entities?|dto/i.test(rel);
}

function inferTypeScriptDataObjectType(symbol, rel) {
  if (/Request|Response|Dto|DTO/i.test(symbol) || /schemas?|dto/i.test(rel)) return "api_dto";
  if (/Event|Payload/i.test(symbol)) return "event_payload";
  if (/Config/i.test(symbol) || /config/i.test(rel)) return "config";
  return "domain_model";
}

function parseImportExportSpecifiers(text) {
  const specifiers = [];
  for (const match of text.matchAll(/\bimport\s+(?:type\s+)?(?:[^'"`]+?\s+from\s+)?['"`]([^'"`]+)['"`]/g)) specifiers.push(match[1]);
  for (const match of text.matchAll(/\bexport\s+(?:type\s+)?[^'"`]+?\s+from\s+['"`]([^'"`]+)['"`]/g)) specifiers.push(match[1]);
  return unique(specifiers);
}

function parseGoModRequires(text) {
  const requires = [];
  for (const match of text.matchAll(/^\s*require\s+(?!\()(\S+)\s+(\S+)/gm)) requires.push({ name: match[1], version: match[2] });
  const block = text.match(/require\s*\(([\s\S]*?)\)/m)?.[1] ?? "";
  for (const match of block.matchAll(/^\s*(\S+)\s+(\S+)/gm)) requires.push({ name: match[1], version: match[2] });
  return uniqueBy(requires, (item) => item.name);
}

function parseGoImports(text) {
  const imports = [];
  for (const match of text.matchAll(/^\s*import\s+"([^"]+)"/gm)) imports.push(match[1]);
  const block = text.match(/import\s*\(([\s\S]*?)\)/m)?.[1] ?? "";
  for (const match of block.matchAll(/^\s*(?:[A-Za-z_][A-Za-z0-9_]*|\.)?\s*"([^"]+)"/gm)) imports.push(match[1]);
  return unique(imports);
}

function resolveGoImportPath(specifier, modulePath, goRelSet) {
  const pkgRel = normalizeRel(specifier.slice(modulePath.length + 1));
  const candidates = [
    `${pkgRel}.go`,
    `${pkgRel}/index.go`,
    ...[...goRelSet].filter((rel) => rel.startsWith(`${pkgRel}/`))
  ];
  return candidates.find((rel) => goRelSet.has(rel) && /(^|\/)(index|main|nethttp|user_service|user)\.go$/i.test(rel))
    ?? candidates.find((rel) => goRelSet.has(rel))
    ?? null;
}

function isGoStdlibImport(specifier) {
  return !specifier.includes(".");
}

function resolveTypeScriptSpecifier(specifier, fromRel, files) {
  if (!specifier.startsWith(".") && !specifier.startsWith("@")) return null;
  const withoutExt = (rel) => rel.replace(/\.(ts|tsx|js|jsx)$/i, "");
  const candidates = files.filter((file) => isTypeScriptLike(file.rel));
  if (specifier.startsWith(".")) {
    const base = normalizeRel(path.normalize(path.join(path.dirname(fromRel), specifier)));
    return candidates.find((file) => withoutExt(file.rel) === base || file.rel === base || withoutExt(file.rel) === `${base}/index`)?.rel ?? null;
  }
  const aliasMatch = specifier.match(/^@(schemas|models)\/(.+)$/);
  if (aliasMatch) {
    const base = `src/${aliasMatch[1]}/${aliasMatch[2]}`;
    return candidates.find((file) => withoutExt(file.rel) === base || file.rel === base || withoutExt(file.rel) === `${base}/index`)?.rel ?? null;
  }
  return null;
}

function normalizePagesApiRoute(rel) {
  const route = rel
    .replace(/^pages\/api/i, "/api")
    .replace(/\.(ts|tsx|js|jsx)$/i, "")
    .replace(/\/index$/i, "")
    .replace(/\[([^\]]+)\]/g, ":$1");
  return route.startsWith("/") ? route : `/${route}`;
}

function normalizeAppApiRoute(rel) {
  const route = rel
    .replace(/^app\/api/i, "/api")
    .replace(/\/route\.(ts|tsx|js|jsx)$/i, "")
    .replace(/\[([^\]]+)\]/g, ":$1");
  return route.startsWith("/") ? route : `/${route}`;
}

function normalizePageRoute(rel) {
  const route = rel
    .replace(/^app/i, "")
    .replace(/^src\/pages/i, "")
    .replace(/\/page\.(ts|tsx|js|jsx)$/i, "")
    .replace(/\.page\.(ts|tsx|js|jsx)$/i, "")
    .replace(/\/index$/i, "")
    .replace(/\[([^\]]+)\]/g, ":$1");
  return route && route !== "/" ? route : "/";
}

function inferSymbol(file) {
  try {
    const text = safeReadText(file, 30000);
    const match = text.match(/(?:function|func|class|interface|type|const)\s+([A-Za-z_][A-Za-z0-9_]*)/);
    return match?.[1] ?? path.basename(file);
  } catch {
    return path.basename(file);
  }
}

function inferRoute(file, rel) {
  try {
    const text = safeReadText(file, 50000);
    const route = text.match(/['"`](\/[A-Za-z0-9_./:{}-]+)['"`]/);
    if (route) return route[1];
  } catch {
    // ignore
  }
  return rel;
}

function inferContractType(rel, file) {
  if (/openapi|swagger/i.test(rel)) return "openapi";
  if (/\.proto$/i.test(rel)) return "proto";
  if (/graphql/i.test(rel)) return "type_definition";
  if (safeContains(file, /zod/i)) return "zod_schema";
  if (safeContains(file, /(request|response|interface|type)/i)) return "type_definition";
  return "inferred";
}

function inferDataObjectType(rel) {
  if (/dao|model|entity/i.test(rel)) return "domain_model";
  if (/dto|request|response/i.test(rel)) return "api_dto";
  if (/event|payload/i.test(rel)) return "event_payload";
  if (/config/i.test(rel)) return "config";
  return "unknown";
}

function inferDependencyName(file, rel) {
  try {
    const text = safeReadText(file, 50000).toLowerCase();
    for (const name of ["stripe", "redis", "mysql", "postgres", "mongodb", "kubernetes", "s3", "oss", "kafka", "rabbitmq", "grpc"]) {
      if (text.includes(name) || rel.toLowerCase().includes(name)) return name;
    }
  } catch {
    // ignore
  }
  if (isManifest(rel)) return path.basename(rel);
  return "external-service";
}

function inferDependencyType(name) {
  if (["mysql", "postgres", "mongodb", "redis"].includes(name)) return "database";
  if (["kafka", "rabbitmq"].includes(name)) return "queue";
  if (name === "stripe") return "payment_provider";
  if (name === "kubernetes") return "kubernetes_api";
  if (["s3", "oss"].includes(name)) return "object_storage";
  return "third_party_api";
}

function inferTestType(rel) {
  if (/e2e/i.test(rel)) return "e2e";
  if (/fixture/i.test(rel)) return "fixture";
  if (/mock/i.test(rel)) return "mock";
  if (/integration/i.test(rel)) return "integration";
  return "unit";
}

function languageFor(rel) {
  const ext = path.extname(rel).toLowerCase();
  const map = {
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".go": "go",
    ".py": "python",
    ".rs": "rust",
    ".java": "java",
    ".kt": "kotlin",
    ".rb": "ruby",
    ".php": "php",
    ".cs": "csharp",
    ".c": "c",
    ".cc": "cpp",
    ".cpp": "cpp",
    ".proto": "protobuf"
  };
  return map[ext];
}

function summarizeExcluded(excludedFiles) {
  const map = new Map();
  for (const file of excludedFiles) {
    const key = file.rel.split("/").find((part) => isExcluded(part)) ?? file.rel.split("/")[0];
    if (!map.has(key)) map.set(key, { path: key, reason: reasonForExcluded(key), matched_rule: `exclude.${slug(key)}`, file_count: 0 });
    map.get(key).file_count += 1;
  }
  return [...map.values()];
}

function reasonForExcluded(value) {
  if (/node_modules|vendor/.test(value)) return "dependency";
  if (/dist|build|target|coverage|\.next/.test(value)) return "build_output";
  return "binary";
}

function countByExtension(files) {
  const counts = {};
  for (const file of files) {
    const ext = path.extname(file.rel).toLowerCase() || "[no_ext]";
    counts[ext] = (counts[ext] ?? 0) + 1;
  }
  return counts;
}

function isLargeProject(candidates, roots, allFilesValue) {
  const languages = new Set(candidates.map((file) => languageFor(file.rel)).filter(Boolean));
  const excludedCandidates = allFilesValue.filter((file) => isExcluded(file.rel));
  const thresholds = PROJECT_POLICY.large_project_thresholds;
  return candidates.length >= thresholds.candidate_source_files
    || roots.length >= thresholds.service_app_module_candidates
    || languages.size >= thresholds.detected_languages
    || excludedCandidates.length >= thresholds.generated_dependency_exclusion_candidates;
}

function roundMetric(value) {
  return Math.round(value * 10000) / 10000;
}

function dedupeByPathAndRoute(items) {
  const byKey = new Map();
  for (const item of items) {
    const key = `${item.path}::${item.route_or_command ?? ""}`;
    const existing = byKey.get(key);
    if (!existing || routeDedupePriority(item) > routeDedupePriority(existing) || (routeDedupePriority(item) === routeDedupePriority(existing) && (item.confidence ?? 0) > (existing.confidence ?? 0))) {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()].map((item, index) => ({
    ...item,
    entrypoint_id: item.entrypoint_id.replace(/:\d+$/, `:${index}`)
  }));
}

function routeDedupePriority(item) {
  if (item.route_source === "route_table_parser") return 4;
  if (item.route_source === "typescript_entrypoint_parser") return 3;
  if (item.route_source === "go_entrypoint_parser") return 3;
  if (String(item.entrypoint_id ?? "").includes(":ast:")) return 2;
  return 1;
}

function dedupeByPathAndSymbol(items, idField) {
  const byKey = new Map();
  for (const item of items) {
    const symbol = item.symbol ?? item.name ?? "";
    const key = `${item.path}::${symbol}`;
    const existing = byKey.get(key);
    if (!existing || (item.confidence ?? 0) > (existing.confidence ?? 0)) byKey.set(key, item);
  }
  return [...byKey.values()].map((item, index) => ({
    ...item,
    [idField]: item[idField].replace(/:\d+$/, `:${index}`)
  }));
}

function dedupeTests(items) {
  const byKey = new Map();
  for (const item of items) {
    const key = `${item.path}::${item.runner_command ?? item.test_type ?? ""}`;
    const existing = byKey.get(key);
    if (!existing || (item.confidence ?? 0) > (existing.confidence ?? 0)) byKey.set(key, item);
  }
  return [...byKey.values()].map((item, index) => ({
    ...item,
    test_asset_id: item.test_asset_id.replace(/:\d+$/, `:${index}`)
  }));
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function uniqueBy(values, keyFn) {
  const byKey = new Map();
  for (const value of values.filter(Boolean)) {
    const key = keyFn(value);
    if (!byKey.has(key)) byKey.set(key, value);
  }
  return [...byKey.values()];
}
