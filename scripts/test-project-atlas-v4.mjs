import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/project-atlas-v4");
const inputFile = path.join(root, "runs/project-atlas-v4-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "project-atlas-v4", "--output", "runs/project-atlas-v4-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const atlas = readJson(path.join(runDir, "project-atlas.json"));
const readiness = readJson(path.join(runDir, "dispatch-readiness-by-module.json"));
const merge = readJson(path.join(runDir, "atlas-merge-report.json"));

assert(merge.merge_status === "passed", "atlas merge should pass");
assert(atlas.modules.length === atlas.coverage_summary.total_module_count, "atlas module count mismatch");
assert(atlas.modules.every((module) => module.status), "every module should have status");
assert(atlas.atlas_scope.whole_project_deep_ready === atlas.modules.every((module) => module.status === "deep_ready"), "whole project deep flag mismatch");
assert(readiness.modules.length === atlas.modules.length, "readiness should cover each module");
for (const module of atlas.modules) {
  const item = readiness.modules.find((candidate) => candidate.module_id === module.module_id);
  assert(item, `missing readiness for ${module.module_id}`);
  for (const reason of item.readiness) {
    if (module.status === "deep_ready") assert(reason.status === "allowed", `deep module should be allowed: ${module.module_id}`);
    else assert(reason.status !== "allowed", `non-deep module should not be allowed: ${module.module_id}`);
  }
}

console.log("PASS project-atlas-v4");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
