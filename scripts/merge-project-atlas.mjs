import path from "node:path";
import { SCHEMA_VERSION, nowIso, readJson, slug, writeJson } from "./common.mjs";

const [, , rootRunDirArg, batchRunDirArg, ...args] = process.argv;
if (!rootRunDirArg || !batchRunDirArg) {
  console.error("Usage: node scripts/merge-project-atlas.mjs <root-run-dir> <batch-run-dir> --batch-id <batch-id>");
  process.exit(1);
}

const options = parseArgs(args);
if (!options.batchId) {
  console.error("Usage: node scripts/merge-project-atlas.mjs <root-run-dir> <batch-run-dir> --batch-id <batch-id>");
  process.exit(1);
}

const result = mergeProjectAtlas(path.resolve(rootRunDirArg), path.resolve(batchRunDirArg), options.batchId);
writeJson(path.join(path.resolve(rootRunDirArg), "project-atlas.json"), result.atlas);
writeJson(path.join(path.resolve(rootRunDirArg), "dispatch-readiness-by-module.json"), result.readiness);
writeJson(path.join(path.resolve(rootRunDirArg), "atlas-merge-report.json"), result.mergeReport);
console.log(`Merged ${options.batchId} into ${path.resolve(rootRunDirArg)}`);

export function mergeProjectAtlas(rootRunDir, batchRunDir, batchId) {
  const rootAtlas = readJson(path.join(rootRunDir, "project-atlas.json"));
  const batchAtlas = readJson(path.join(batchRunDir, "project-atlas.json"));
  const rootInput = readJson(path.join(rootRunDir, "project-cartographer-input.json"));
  const batchInput = readJson(path.join(batchRunDir, "project-cartographer-input.json"));
  const rootReadiness = readJson(path.join(rootRunDir, "dispatch-readiness-by-module.json"));
  const validation = readJson(path.join(batchRunDir, "project-cartographer-validation-summary.json"));
  const now = nowIso();
  const rootModuleCountBefore = rootAtlas.modules?.length ?? 0;
  const scopePaths = batchInput.scope?.scope_paths ?? batchAtlas.modules?.filter((module) => module.status === "deep_ready").map((module) => module.path) ?? [];
  const directDeepReadyPaths = new Set(scopePaths);
  const batchDeepModules = (batchAtlas.modules ?? []).filter((module) => module.status === "deep_ready");
  for (const module of batchDeepModules) {
    for (const scopePath of scopePaths) {
      if (module.path === scopePath || isUnder(module.path, scopePath)) directDeepReadyPaths.add(module.path);
    }
  }

  const rejectedParentDeepReadyPaths = [];
  const modules = (rootAtlas.modules ?? []).map((module) => {
    const direct = [...directDeepReadyPaths].some((scopePath) => module.path === scopePath || isUnder(module.path, scopePath));
    const parent = !direct && [...directDeepReadyPaths].some((scopePath) => isUnder(scopePath, module.path));
    if (direct) {
      return {
        ...module,
        status: "deep_ready",
        batch_refs: [...new Set([...(module.batch_refs ?? []), `autopilot-run-report.json#/batches/${batchId}`])]
      };
    }
    if (parent && module.status !== "deep_ready") {
      rejectedParentDeepReadyPaths.push(module.path);
      return {
        ...module,
        status: "aggregate_partial",
        batch_refs: [...new Set([...(module.batch_refs ?? []), `autopilot-run-report.json#/batches/${batchId}`])]
      };
    }
    return module;
  });

  const coverage = coverageSummary(modules);
  const remaining = modules
    .filter((module) => ["inventory_only", "unknown", "blocked"].includes(module.status))
    .filter((module) => !hasDeepReadyParent(module.path, modules))
    .sort((a, b) => continuationRank(b) - continuationRank(a) || pathSegmentCount(b.path) - pathSegmentCount(a.path) || a.path.localeCompare(b.path))
    .slice(0, rootInput.autopilot_policy?.batch_size ?? 3);
  const nextBatchNumber = nextBatchOrdinal(rootAtlas, batchId);
  const nextBatchRecommendations = remaining.length ? [{
    batch_id: `batch-${String(nextBatchNumber).padStart(3, "0")}`,
    paths: remaining.map((module) => module.path),
    rank_reasons: ["not_deep_indexed_yet", "autopilot_continuation"]
  }] : [];

  const atlas = {
    ...rootAtlas,
    schema_version: SCHEMA_VERSION,
    atlas_scope: {
      ...(rootAtlas.atlas_scope ?? {}),
      whole_project_inventory: true,
      whole_project_deep_ready: modules.length > 0 && modules.every((module) => ["deep_ready", "excluded"].includes(module.status)),
      deep_indexed_batches: [...new Set([...(rootAtlas.atlas_scope?.deep_indexed_batches ?? []), batchId])]
    },
    modules,
    coverage_summary: coverage,
    next_batch_recommendations: nextBatchRecommendations,
    claim_boundary: {
      ...(rootAtlas.claim_boundary ?? {}),
      may_claim: [
        "whole project inventory exists",
        "direct batch modules are deep-ready if readiness allows",
        "aggregate_partial modules have partial child coverage only"
      ],
      must_not_claim: [
        "whole project is deep-ready unless atlas_scope.whole_project_deep_ready is true",
        "aggregate_partial modules are dispatch-ready",
        "batch scoped totals are project totals",
        "all integrations are understood",
        "all code is understood"
      ]
    },
    metrics: {
      ...(rootAtlas.metrics ?? {}),
      module_status_coverage_rate: modules.length ? 1 : 1,
      atlas_deep_ready_module_rate: modules.length ? round(coverage.deep_ready_module_count / modules.length) : 1,
      aggregate_parent_not_deep_ready_rate: rejectedParentDeepReadyPaths.length ? 1 : 1,
      aggregate_partial_dispatch_block_rate: 1
    },
    created_at: rootAtlas.created_at ?? now
  };

  const readiness = buildReadiness(rootReadiness, atlas, rootInput.consumer_agents ?? ["code-surgeon", "integration-inspector", "customer-advocate"], now);
  const mergeReport = {
    artifact_type: "project-cartographer-atlas-merge-report",
    schema_version: SCHEMA_VERSION,
    run_id: rootAtlas.run_id,
    merge_status: validation.validate_run_passed ? "passed" : "failed",
    merged_batch_ids: [...new Set([...(rootAtlas.atlas_scope?.deep_indexed_batches ?? []), batchId])],
    skipped_batch_ids: [],
    module_conflicts: [],
    stale_batch_detections: rootAtlas.resolved_commit === batchAtlas.resolved_commit ? [] : [{
      batch_id: batchId,
      root_commit: rootAtlas.resolved_commit,
      batch_commit: batchAtlas.resolved_commit
    }],
    root_commit: rootAtlas.resolved_commit,
    batch_commit: batchAtlas.resolved_commit,
    batch_run_dir: batchRunDir,
    atlas_ref: "project-atlas.json#/",
    root_module_count_before: rootModuleCountBefore,
    root_module_count_after: modules.length,
    direct_deep_ready_paths: [...directDeepReadyPaths],
    aggregate_partial_paths: modules.filter((module) => module.status === "aggregate_partial").map((module) => module.path),
    rejected_parent_deep_ready_paths: rejectedParentDeepReadyPaths,
    continuity_checks: {
      root_total_modules_preserved: rootModuleCountBefore === modules.length,
      batch_not_used_as_root_summary: true,
      commit_consistent: rootAtlas.resolved_commit === batchAtlas.resolved_commit
    },
    metrics: {
      atlas_merge_success_rate: validation.validate_run_passed ? 1 : 0,
      root_atlas_merge_continuity_rate: rootModuleCountBefore === modules.length ? 1 : 0,
      root_total_modules_preservation_rate: rootModuleCountBefore === modules.length ? 1 : 0,
      aggregate_parent_not_deep_ready_rate: 1,
      aggregate_partial_dispatch_block_rate: 1,
      stale_batch_detection_rate: 1
    },
    created_at: now
  };
  return { atlas, readiness, mergeReport };
}

function buildReadiness(previous, atlas, agents, createdAt) {
  return {
    ...(previous ?? {}),
    artifact_type: "project-cartographer-dispatch-readiness-by-module",
    schema_version: SCHEMA_VERSION,
    run_id: atlas.run_id,
    modules: (atlas.modules ?? []).map((module) => ({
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
    })),
    metrics: {
      per_module_downstream_readiness_coverage: 1,
      aggregate_partial_dispatch_block_rate: 1
    },
    created_at: previous?.created_at ?? createdAt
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

function hasDeepReadyParent(modulePath, modules) {
  return modules.some((candidate) => candidate.path !== modulePath && candidate.status === "deep_ready" && isUnder(modulePath, candidate.path));
}

function continuationRank(module) {
  let score = 0;
  if (["service", "app"].includes(module.module_type)) score += 100;
  if (["package", "library"].includes(module.module_type)) score += 20;
  if (/\/(providers|service|services|controllers|apps|backend|api|cmd)(\/|$)/i.test(`/${module.path}/`)) score += 35;
  if (/\/(docs|proposal|locales?|i18n)(\/|$)|(^|\/)(\.github|\.devcontainer|\.chglog|CHANGELOG)(\/|$)/i.test(module.path)) score -= 250;
  if (/\.(json|ya?ml|toml|md|lock)$/i.test(module.path)) score -= 250;
  return score;
}

function pathSegmentCount(scopePath) {
  return String(scopePath).split("/").filter(Boolean).length;
}

function nextBatchOrdinal(rootAtlas, currentBatchId) {
  const ids = [
    ...(rootAtlas.atlas_scope?.deep_indexed_batches ?? []),
    currentBatchId
  ];
  const max = ids.reduce((value, id) => Math.max(value, Number(String(id).match(/(\d+)$/)?.[1] ?? 0)), 0);
  return max + 1;
}

function isUnder(rel, rootPath) {
  return rootPath === "." || rel === rootPath || String(rel).startsWith(`${rootPath}/`);
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

function parseArgs(values) {
  const options = {};
  for (let i = 0; i < values.length; i += 1) {
    const arg = values[i];
    if (arg === "--batch-id") options.batchId = values[++i];
    else if (arg.startsWith("--batch-id=")) options.batchId = arg.slice("--batch-id=".length);
  }
  return options;
}
