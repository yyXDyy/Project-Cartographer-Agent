import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/continuation-ranking-hygiene-v47");
const inputFile = path.join(root, "runs/continuation-ranking-hygiene-v47-input.json");
const target = path.join(root, "fixtures/generated-large-project");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "continuation-ranking-hygiene-v47", "--output", "runs/continuation-ranking-hygiene-v47-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
const input = readJson(inputFile);
input.batch_policy.first_batch_size = 1;
input.autopilot_policy.batch_size = 3;
input.autopilot_policy.max_batches = 1;
writeJson(inputFile, input);
execFileSync("node", ["scripts/run-project-cartographer-autopilot.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });

const atlas = readJson(path.join(runDir, "project-atlas.json"));
const nextPaths = atlas.next_batch_recommendations?.[0]?.paths ?? [];
assert(nextPaths.length > 0, "expected next batch recommendation");
assert(nextPaths.every((scopePath) => !isMetadata(scopePath)), `metadata root appeared in early next batch: ${nextPaths.join(",")}`);
assert(nextPaths.some((scopePath) => /services\/service-/i.test(scopePath)), `expected service module in next batch: ${nextPaths.join(",")}`);

console.log("PASS continuation-ranking-hygiene-v47");

function isMetadata(scopePath) {
  return /(^|\/)(\.github|\.devcontainer|\.chglog|docs|proposal|CHANGELOG)(\/|$)/i.test(scopePath);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
