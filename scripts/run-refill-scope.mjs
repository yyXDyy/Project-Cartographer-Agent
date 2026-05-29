import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { SCHEMA_VERSION, nowIso, readJson, writeJson } from "./common.mjs";
import { buildProjectMapDiff } from "./map-diff-lib.mjs";

const [, , priorRunArg, requestArg, outDirArg] = process.argv;
if (!priorRunArg || !requestArg || !outDirArg) {
  console.error("Usage: node scripts/run-refill-scope.mjs <prior-run-dir> <refill-request.json> <out-dir>");
  process.exit(1);
}
const priorRun = path.resolve(priorRunArg);
const request = readJson(path.resolve(requestArg));
const outDir = path.resolve(outDirArg);
const createdAt = nowIso();
fs.mkdirSync(outDir, { recursive: true });

const priorInput = readJson(path.join(priorRun, "project-cartographer-input.json"));
const refillInput = {
  ...priorInput,
  run_id: request.run_id ?? `${priorInput.run_id}-refill`,
  mode: "path_bootstrap",
  scope: {
    ...(priorInput.scope ?? {}),
    scope_mode: "path_scope",
    scope_paths: request.scope_paths ?? [],
    prior_project_map_run: priorRun
  },
  output: {
    ...(priorInput.output ?? {}),
    run_dir: outDir,
    final_answer_from_manifest_only: true
  }
};
const inputFile = path.join(outDir, "project-cartographer-refill-input.json");
writeJson(inputFile, refillInput);
execFileSync("node", [path.join(path.dirname(new URL(import.meta.url).pathname), "run-project-cartographer.mjs"), inputFile, outDir], {
  stdio: "inherit"
});

const diffResult = buildProjectMapDiff(priorRun, outDir, {
  requiredOutputs: request.required_outputs ?? [],
  reason: "item changed by scoped refill"
});
const diff = {
  artifact_type: "project-cartographer-refill-diff",
  schema_version: SCHEMA_VERSION,
  run_id: request.run_id ?? path.basename(outDir),
  created_at: createdAt,
  request_id: request.request_id,
  prior_run_ref: priorRun,
  current_run_ref: outDir,
  prior_run_dir: priorRun,
  current_run_dir: outDir,
  changed_artifacts: diffResult.changedArtifacts,
  item_diffs: diffResult.itemDiffs,
  claim_boundary: {
    allowed: ["Refill changed only the listed artifacts and item ids."],
    forbidden: ["Refill proves downstream risk.", "Refill rewrote prior run truth."]
  }
};
writeJson(path.join(outDir, "project-cartographer-refill-diff.json"), diff);

const response = {
  artifact_type: "project-cartographer-refill-response",
  schema_version: SCHEMA_VERSION,
  run_id: request.run_id ?? path.basename(outDir),
  created_at: createdAt,
  request_id: request.request_id,
  status: "refilled",
  updated_artifacts: request.required_outputs ?? [],
  new_unknown_regions: [],
  resolved_unknown_regions: [],
  still_blocking: false,
  consumer_views_updated: (request.required_outputs ?? []).filter((item) => item.includes("context-view")),
  next_required_action: "resume_consumer",
  diff_ref: "project-cartographer-refill-diff.json#/",
  failure_codes: []
};
writeJson(path.join(outDir, "project-cartographer-refill-response.json"), response);
console.log(`Refill response written: ${outDir}`);
