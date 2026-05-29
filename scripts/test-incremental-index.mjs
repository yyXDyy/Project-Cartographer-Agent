import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PROJECT_ROOT, readJson } from "./common.mjs";

const baselineRun = "runs/incremental-baseline";
const unchangedRun = "runs/incremental-unchanged";
const changedRoot = path.join(PROJECT_ROOT, "fixtures/generated-incremental-project");
const changedInput = path.join(PROJECT_ROOT, "fixtures/generated-incremental-project/input.json");
const changedRun = "runs/incremental-changed";

fs.rmSync(path.join(PROJECT_ROOT, baselineRun), { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", baselineRun], { cwd: PROJECT_ROOT, stdio: "inherit" });

fs.rmSync(path.join(PROJECT_ROOT, unchangedRun), { recursive: true, force: true });
execFileSync("node", ["scripts/run-incremental-cartographer.mjs", baselineRun, "fixtures/local-project/input.json", unchangedRun], { cwd: PROJECT_ROOT, stdio: "inherit" });
const unchangedCache = readJson(path.join(PROJECT_ROOT, unchangedRun, "index-cache-manifest.json"));
const unchangedImpact = readJson(path.join(PROJECT_ROOT, unchangedRun, "changed-file-impact.json"));
if (unchangedCache.cache_status !== "hit") throw new Error("incremental unchanged run did not use cache hit");
if (unchangedCache.unchanged_artifact_hash_stability < 0.95) throw new Error("incremental unchanged artifact hash stability below 0.95");
if (unchangedCache.incremental_time_ratio > 0.5) throw new Error("incremental unchanged run time ratio above 0.50");
if (unchangedImpact.metrics.changed_file_impact_ref_resolution_rate !== 1) throw new Error("incremental unchanged impact resolution must be 1");

prepareChangedFixture();
fs.rmSync(path.join(PROJECT_ROOT, changedRun), { recursive: true, force: true });
execFileSync("node", ["scripts/run-incremental-cartographer.mjs", baselineRun, path.relative(PROJECT_ROOT, changedInput), changedRun], { cwd: PROJECT_ROOT, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", changedRun], { cwd: PROJECT_ROOT, stdio: "inherit" });
const changedCache = readJson(path.join(PROJECT_ROOT, changedRun, "index-cache-manifest.json"));
const changedImpact = readJson(path.join(PROJECT_ROOT, changedRun, "changed-file-impact.json"));
if (changedCache.cache_status !== "rebuilt") throw new Error("incremental changed run did not rebuild on changed file");
if (changedCache.invalidation_reason !== "changed_files_detected") throw new Error("incremental changed run did not record invalidation reason");
if (!changedImpact.changed_files.includes("app/server.ts")) throw new Error("incremental changed run did not record changed app/server.ts");
const serverImpact = changedImpact.impacts.find((impact) => impact.path === "app/server.ts");
if (!serverImpact || serverImpact.status !== "resolved" || !serverImpact.affected_artifact_refs.length) {
  throw new Error("incremental changed file impact did not resolve artifact refs");
}
if (changedImpact.metrics.stale_cache_detected !== 0) throw new Error("incremental run should not report stale cache when it rebuilt");
console.log("Incremental index tests passed");

function prepareChangedFixture() {
  fs.rmSync(changedRoot, { recursive: true, force: true });
  copyDir(path.join(PROJECT_ROOT, "fixtures/sample-repo"), changedRoot);
  fs.appendFileSync(path.join(changedRoot, "app/server.ts"), "\nexport const incrementalProbe = true;\n");
  const input = readJson(path.join(PROJECT_ROOT, "fixtures/local-project/input.json"));
  input.run_id = "fixture-incremental-changed";
  input.target.path = path.relative(PROJECT_ROOT, changedRoot);
  input.output.run_dir = changedRun;
  fs.writeFileSync(changedInput, `${JSON.stringify(input, null, 2)}\n`);
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else fs.copyFileSync(source, target);
  }
}
