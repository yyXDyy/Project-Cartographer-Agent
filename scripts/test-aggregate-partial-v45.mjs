import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/aggregate-partial-v45");
const inputFile = path.join(root, "runs/aggregate-partial-v45-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "aggregate-partial-v45", "--output", "runs/aggregate-partial-v45-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const atlas = readJson(path.join(runDir, "project-atlas.json"));
const readiness = readJson(path.join(runDir, "dispatch-readiness-by-module.json"));
const partial = atlas.modules.filter((module) => module.status === "aggregate_partial");
assert(partial.length > 0, "expected aggregate_partial parent modules");
for (const module of partial) {
  const item = readiness.modules.find((candidate) => candidate.module_id === module.module_id);
  assert(item, `missing readiness for ${module.module_id}`);
  assert(item.readiness.every((entry) => entry.status !== "allowed"), `aggregate_partial must not be allowed: ${module.module_id}`);
}

console.log("PASS aggregate-partial-v45");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
