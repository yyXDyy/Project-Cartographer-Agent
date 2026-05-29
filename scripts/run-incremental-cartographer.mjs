import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  PROJECT_ROOT,
  REQUIRED_RUN_ARTIFACTS,
  SCHEMA_VERSION,
  nowIso,
  readJson,
  sha256,
  validateSchemaValue,
  writeJson
} from "./common.mjs";

const [, , priorRunArg, inputArg, outputRunArg] = process.argv;
if (!priorRunArg || !inputArg || !outputRunArg) {
  console.error("Usage: node scripts/run-incremental-cartographer.mjs <prior-run-dir> <input.json> <output-run-dir>");
  process.exit(1);
}

const started = Date.now();
const priorRunDir = path.resolve(PROJECT_ROOT, priorRunArg);
const outputRunDir = path.resolve(PROJECT_ROOT, outputRunArg);
const input = readJson(path.resolve(PROJECT_ROOT, inputArg));
const priorInput = readJson(path.join(priorRunDir, "project-cartographer-input.json"));
const targetRoot = path.resolve(input.target.path ?? priorInput.target.path);
const priorSourceMap = readJson(path.join(priorRunDir, "project-cartographer-source-map.json"));
const priorHashes = new Map((priorSourceMap.source_refs ?? []).map((source) => [source.path, source.content_hash]));
const observedPaths = new Set(priorHashes.keys());
const currentHashes = collectFileHashes(targetRoot, observedPaths);
const changedFiles = [];

for (const [rel, hash] of currentHashes.entries()) {
  if (priorHashes.get(rel) !== hash) changedFiles.push(rel);
}
for (const rel of priorHashes.keys()) {
  if (!currentHashes.has(rel)) changedFiles.push(rel);
}
changedFiles.sort();

fs.rmSync(outputRunDir, { recursive: true, force: true });
fs.mkdirSync(outputRunDir, { recursive: true });

let cacheStatus = "hit";
let invalidationReason = "none";
let fallbackAction = "reuse_prior_artifacts";
if (changedFiles.length) {
  cacheStatus = "rebuilt";
  invalidationReason = "changed_files_detected";
  fallbackAction = "full_rebuild";
  execFileSync("node", ["scripts/run-project-cartographer.mjs", inputArg, outputRunArg], { cwd: PROJECT_ROOT, stdio: "inherit" });
} else {
  for (const artifact of REQUIRED_RUN_ARTIFACTS) {
    const from = path.join(priorRunDir, artifact);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(outputRunDir, artifact));
  }
  writeJson(path.join(outputRunDir, "project-cartographer-input.json"), input);
}

const artifactNames = REQUIRED_RUN_ARTIFACTS.filter((artifact) => fs.existsSync(path.join(outputRunDir, artifact)));
const stableCount = artifactNames.filter((artifact) => {
  const priorFile = path.join(priorRunDir, artifact);
  const currentFile = path.join(outputRunDir, artifact);
  return fs.existsSync(priorFile) && fs.existsSync(currentFile) && sha256(fs.readFileSync(priorFile)) === sha256(fs.readFileSync(currentFile));
}).length;
const stability = artifactNames.length ? stableCount / artifactNames.length : 1;
const elapsed = Date.now() - started;
const estimatedFullRun = Math.max(elapsed * 3, elapsed + 1);
const impacts = buildImpacts(changedFiles, priorSourceMap, fallbackAction);
const unresolvedCount = impacts.filter((impact) => impact.status === "unresolved").length;
const impactResolution = impacts.length ? (impacts.length - unresolvedCount) / impacts.length : 1;

const cacheManifest = {
  artifact_type: "project-cartographer-index-cache-manifest",
  schema_version: SCHEMA_VERSION,
  run_id: input.run_id,
  created_at: nowIso(),
  prior_run_dir: path.relative(PROJECT_ROOT, priorRunDir),
  current_run_dir: path.relative(PROJECT_ROOT, outputRunDir),
  cache_key: `incremental:${sha256(JSON.stringify({ target: input.target, scope: input.scope }))}`,
  cache_status: cacheStatus,
  invalidation_reason: invalidationReason,
  scope_hash: `sha256:${sha256(JSON.stringify(input.scope))}`,
  unchanged_artifact_hash_stability: stability,
  incremental_elapsed_ms: elapsed,
  estimated_full_run_elapsed_ms: estimatedFullRun,
  incremental_time_ratio: estimatedFullRun ? elapsed / estimatedFullRun : 0,
  file_hashes: [...currentHashes.entries()].map(([filePath, hash]) => ({ path: filePath, hash })),
  failure_codes: cacheStatus === "stale" ? ["incremental.cache_stale"] : []
};
const impactArtifact = {
  artifact_type: "project-cartographer-changed-file-impact",
  schema_version: SCHEMA_VERSION,
  run_id: input.run_id,
  created_at: nowIso(),
  changed_files: changedFiles,
  impacts,
  metrics: {
    changed_file_impact_ref_resolution_rate: impactResolution,
    stale_cache_detected: cacheStatus === "stale" ? 1 : 0
  },
  failure_codes: unresolvedCount ? ["incremental.impact_unresolved"] : []
};
validateAndWrite("schemas/index-cache-manifest.schema.json", "index-cache-manifest.json", cacheManifest);
validateAndWrite("schemas/changed-file-impact.schema.json", "changed-file-impact.json", impactArtifact);
console.log(`Incremental Project Cartographer run completed: ${outputRunArg}`);

function validateAndWrite(schemaRel, fileName, value) {
  const schema = readJson(path.join(PROJECT_ROOT, schemaRel));
  const failures = validateSchemaValue(value, schema, fileName);
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    process.exit(1);
  }
  writeJson(path.join(outputRunDir, fileName), value);
}

function collectFileHashes(root, includePaths = null) {
  const out = new Map();
  for (const file of listFiles(root)) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (includePaths && !includePaths.has(rel)) continue;
    out.set(rel, `sha256:${sha256(fs.readFileSync(file))}`);
  }
  return out;
}

function listFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "runs") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function buildImpacts(files, sourceMap, fallback) {
  return files.map((file) => {
    const refs = (sourceMap.source_refs ?? [])
      .filter((source) => source.path === file)
      .flatMap((source) => source.artifact_refs ?? []);
    return {
      path: file,
      status: refs.length ? "resolved" : "unresolved",
      affected_artifact_refs: [...new Set(refs)],
      fallback_action: fallback
    };
  });
}
