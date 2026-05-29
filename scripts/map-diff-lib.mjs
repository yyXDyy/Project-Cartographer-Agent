import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./common.mjs";

export const MAP_DIFF_ARTIFACTS = [
  "repository-index.json",
  "project-skeleton.json",
  "module-map.json",
  "entrypoint-map.json",
  "contract-source-index.json",
  "data-object-index.json",
  "external-dependency-index.json",
  "test-asset-index.json",
  "unknown-region-report.json",
  "graybox-context-view.json",
  "whitebox-context-view.json",
  "blackbox-context-view.json"
];

export const SEMANTIC_COLLECTIONS = {
  "module-map.json": { key: "modules", pointer: "modules", idField: "module_id" },
  "entrypoint-map.json": { key: "entrypoints", pointer: "entrypoints", idField: "entrypoint_id" },
  "contract-source-index.json": { key: "contract_sources", pointer: "contract_sources", idField: "contract_id" },
  "data-object-index.json": { key: "data_objects", pointer: "data_objects", idField: "data_object_id" },
  "external-dependency-index.json": { key: "external_dependencies", pointer: "external_dependencies", idField: "dependency_id" },
  "test-asset-index.json": { key: "test_assets", pointer: "test_assets", idField: "test_asset_id" },
  "unknown-region-report.json": { key: "unknown_regions", pointer: "unknown_regions", idField: "unknown_id" }
};

export function buildProjectMapDiff(priorDir, currentDir, options = {}) {
  const requiredOutputs = options.requiredOutputs ?? [];
  const changedArtifacts = [];
  const itemDiffs = emptyItemDiffs();
  for (const name of options.artifactNames ?? MAP_DIFF_ARTIFACTS) {
    const before = readIfExists(path.join(priorDir, name));
    const after = readIfExists(path.join(currentDir, name));
    const beforeHash = before ? sha256(comparableArtifactText(name, before)) : null;
    const afterHash = after ? sha256(comparableArtifactText(name, after)) : null;
    const requestedByRefill = requiredOutputs.some((item) => name.startsWith(item) || name.includes(item));
    if (beforeHash !== afterHash || requestedByRefill) {
      changedArtifacts.push({
        artifact: name,
        prior_hash: beforeHash,
        current_hash: afterHash,
        requested_by_refill: requestedByRefill
      });
    }
    addSemanticDiff(itemDiffs, name, before, after, priorDir, currentDir, options.reason ?? "item changed by map diff");
  }
  return { changedArtifacts, itemDiffs };
}

export function emptyItemDiffs() {
  return {
    modules: { id_field: "module_id", added: [], removed: [], changed: [] },
    entrypoints: { id_field: "entrypoint_id", added: [], removed: [], changed: [] },
    contract_sources: { id_field: "contract_id", added: [], removed: [], changed: [] },
    data_objects: { id_field: "data_object_id", added: [], removed: [], changed: [] },
    external_dependencies: { id_field: "dependency_id", added: [], removed: [], changed: [] },
    test_assets: { id_field: "test_asset_id", added: [], removed: [], changed: [] },
    unknown_regions: { id_field: "unknown_id", added: [], removed: [], changed: [] }
  };
}

export function countItemDiffs(itemDiffs) {
  return Object.values(itemDiffs).reduce((sum, bucket) => sum + bucket.added.length + bucket.removed.length + bucket.changed.length, 0);
}

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function comparableArtifactText(artifactName, text) {
  const artifact = JSON.parse(text);
  const spec = SEMANTIC_COLLECTIONS[artifactName];
  if (spec) return JSON.stringify(artifact[spec.pointer] ?? []);
  const clone = { ...artifact };
  delete clone.run_id;
  delete clone.created_at;
  delete clone.claim_boundary;
  return JSON.stringify(clone);
}

function addSemanticDiff(itemDiffs, artifactName, beforeText, afterText, priorDir, currentDir, reason) {
  const spec = SEMANTIC_COLLECTIONS[artifactName];
  if (!spec) return;
  const beforeArtifact = beforeText ? JSON.parse(beforeText) : null;
  const afterArtifact = afterText ? JSON.parse(afterText) : null;
  const beforeItems = beforeArtifact?.[spec.pointer] ?? [];
  const afterItems = afterArtifact?.[spec.pointer] ?? [];
  const beforeById = new Map(beforeItems.map((item, index) => [item[spec.idField], { item, index }]).filter(([id]) => id));
  const afterById = new Map(afterItems.map((item, index) => [item[spec.idField], { item, index }]).filter(([id]) => id));
  const bucket = itemDiffs[spec.key];
  for (const [id, after] of afterById.entries()) {
    const before = beforeById.get(id);
    if (!before) {
      bucket.added.push({
        id,
        current_ref: `${currentDir}/${artifactName}#/${spec.pointer}/${after.index}`,
        reason: reason.replace("changed", "added")
      });
      continue;
    }
    const changedFields = changedTopLevelFields(before.item, after.item);
    if (changedFields.length) {
      bucket.changed.push({
        id,
        changed_fields: changedFields,
        prior_ref: `${priorDir}/${artifactName}#/${spec.pointer}/${before.index}`,
        current_ref: `${currentDir}/${artifactName}#/${spec.pointer}/${after.index}`,
        reason
      });
    }
  }
  for (const [id, before] of beforeById.entries()) {
    if (!afterById.has(id)) {
      bucket.removed.push({
        id,
        prior_ref: `${priorDir}/${artifactName}#/${spec.pointer}/${before.index}`,
        reason: reason.replace("changed", "removed")
      });
    }
  }
}

function changedTopLevelFields(before, after) {
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...fields].filter((field) => JSON.stringify(before?.[field]) !== JSON.stringify(after?.[field])).sort();
}
