import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/large-project-v4-explicit");
const inputFile = path.join(root, "runs/large-project-v4-explicit-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "large-project-v4-explicit", "--output", "runs/large-project-v4-explicit-input.json"], {
  cwd: root,
  input: `请只为 ${target} 的 app 建立 deep map。\n指定路径：app`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const summaryPath = path.join(runDir, "final-answer-summary.md");
fs.writeFileSync(summaryPath, execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" }));
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });

const input = readJson(inputFile);
const atlas = readJson(path.join(runDir, "project-atlas.json"));
assert(input.scope.scope_mode === "explicit_path_scope", "explicit fixture should use explicit_path_scope");
assert(JSON.stringify(input.scope.scope_paths) === JSON.stringify(["app"]), "explicit scope should preserve app path");
assert(atlas.atlas_scope.whole_project_inventory === false, "explicit atlas should not claim whole-project inventory");
assert(atlas.modules.every((module) => ["deep_ready", "not_in_scope"].includes(module.status)), "explicit atlas should only mark deep_ready/not_in_scope");

console.log("PASS large-project-v4");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
