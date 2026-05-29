import path from "node:path";
import { auditRun, recomputeMetrics } from "./audit-run.mjs";
import { SCHEMA_VERSION, nowIso, writeJson } from "./common.mjs";

const [, , runDirArg, outDirArg] = process.argv;
if (!runDirArg) {
  console.error("Usage: node scripts/deterministic-audit.mjs <run-dir> [out-dir]");
  process.exit(1);
}

const runDir = path.resolve(runDirArg);
const outDir = path.resolve(outDirArg ?? path.join(runDir, "deterministic-audit"));
const { failures, artifacts } = auditRun(runDir);
const recomputed_metrics = recomputeMetrics(artifacts);
const report = {
  artifact_type: "deterministic-audit-report",
  schema_version: SCHEMA_VERSION,
  run_id: path.basename(runDir),
  created_at: nowIso(),
  audited_run_dir: runDir,
  status: failures.length ? "failed" : "passed",
  failures,
  recomputed_metrics,
  audited_artifact_count: Object.keys(artifacts).length
};
writeJson(path.join(outDir, "deterministic-audit-report.json"), report);
if (failures.length) {
  console.error(`Deterministic audit failed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log(`Deterministic audit passed: ${runDir}`);
