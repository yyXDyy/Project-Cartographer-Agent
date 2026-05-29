import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/scope-recommendation-path-resolves");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/large-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const workOrder = readJson(path.join(baseRunDir, "human-gate-work-order.project-cartographer.json"));
assert(workOrder.recommended_scope_paths.length >= 3, "expected at least three recommended scope paths");
assert(workOrder.recommended_scope_path_rank_reasons.length === workOrder.recommended_scope_paths.length, "rank reason count mismatch");
for (const [index, scopePath] of workOrder.recommended_scope_paths.entries()) {
  const reason = workOrder.recommended_scope_path_rank_reasons.find((item) => item.path === scopePath);
  assert(reason, `missing rank reason for ${scopePath}`);
  assert(reason.rank === index + 1, `rank mismatch for ${scopePath}`);
  assert(reason.reasons?.length, `missing reasons for ${scopePath}`);
  assert(reason.artifact_refs?.length, `missing artifact refs for ${scopePath}`);
}
console.log("PASS scope-recommendation path-resolves");

const stableRunDir = path.join(root, "runs/scope-recommendation-stable-tie-break");
fs.rmSync(stableRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/large-project/input.json", stableRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", stableRunDir], { cwd: root, stdio: "inherit" });
const stableWorkOrder = readJson(path.join(stableRunDir, "human-gate-work-order.project-cartographer.json"));
assert(JSON.stringify(stableWorkOrder.recommended_scope_paths.slice(0, 3)) === JSON.stringify(workOrder.recommended_scope_paths.slice(0, 3)), "top 3 recommendation order is not stable");
console.log("PASS scope-recommendation stable-tie-break");

runRunNegative("path-missing", "scope_recommendation.unresolved_path", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.recommended_scope_paths = ["not/a/real/path", ...value.recommended_scope_paths];
  value.recommended_scope_path_rank_reasons = [
    {
      path: "not/a/real/path",
      rank: 1,
      reasons: ["mutation_unresolved_path"],
      artifact_refs: ["module-map.json#/modules"],
      source_refs: []
    },
    ...value.recommended_scope_path_rank_reasons.map((item) => ({ ...item, rank: item.rank + 1 }))
  ];
  writeJson(file, value);
});

runRunNegative("rank-reason-missing", "scope_recommendation.rank_reason_missing", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.recommended_scope_path_rank_reasons = value.recommended_scope_path_rank_reasons.slice(1);
  writeJson(file, value);
});

function runRunNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS scope-recommendation ${name} negative`);
}

function cloneRun(name) {
  const runDir = path.join(root, "runs", `scope-recommendation-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  return runDir;
}

function expectFailure(command, args, expected) {
  try {
    execFileSync(command, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message ?? ""}`;
    if (!combined.includes(expected)) {
      console.error(combined);
      throw new Error(`expected failure ${expected}`);
    }
    return;
  }
  throw new Error(`command should have failed with ${expected}`);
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
