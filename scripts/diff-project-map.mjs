import fs from "node:fs";
import path from "node:path";
import { SCHEMA_VERSION, nowIso, readJson, writeJson } from "./common.mjs";
import { buildProjectMapDiff, countItemDiffs } from "./map-diff-lib.mjs";

const [, , priorRunArg, currentRunArg, outFileArg] = process.argv;
if (!priorRunArg || !currentRunArg || !outFileArg) {
  console.error("Usage: node scripts/diff-project-map.mjs <prior-run-dir> <current-run-dir> <out-file>");
  process.exit(1);
}

const priorRun = path.resolve(priorRunArg);
const currentRun = path.resolve(currentRunArg);
const outFile = path.resolve(outFileArg);
const priorRunArtifact = readJson(path.join(priorRun, "project-cartographer-run.json"));
const currentRunArtifact = readJson(path.join(currentRun, "project-cartographer-run.json"));
const diffResult = buildProjectMapDiff(priorRun, currentRun, {
  reason: "item changed by cross-run project map diff"
});

const artifact = {
  artifact_type: "project-cartographer-map-diff",
  schema_version: SCHEMA_VERSION,
  run_id: `${priorRunArtifact.run_id}..${currentRunArtifact.run_id}`,
  created_at: nowIso(),
  prior_run_ref: priorRun,
  current_run_ref: currentRun,
  prior_run_id: priorRunArtifact.run_id,
  current_run_id: currentRunArtifact.run_id,
  changed_artifacts: diffResult.changedArtifacts,
  item_diffs: diffResult.itemDiffs,
  summary: {
    changed_artifact_count: diffResult.changedArtifacts.length,
    item_change_count: countItemDiffs(diffResult.itemDiffs)
  },
  claim_boundary: {
    allowed: ["This artifact compares Project Cartographer map artifacts between two runs."],
    forbidden: ["Cross-run map diff proves downstream risk.", "Cross-run map diff proves release readiness."]
  }
};

writeJson(outFile, artifact);
console.log(`Project map diff written: ${outFile}`);

if (!fs.existsSync(outFile)) process.exit(1);
