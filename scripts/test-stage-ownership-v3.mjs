import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/stage-ownership-v3-base");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const manifest = readJson(path.join(baseRunDir, "stage-ownership-manifest.json"));
if (manifest.required_stage_coverage !== 1) throw new Error("stage coverage did not reach 1.0");
if (manifest.artifact_owner_coverage !== 1) throw new Error("artifact owner coverage did not reach 1.0");
if (manifest.metric_owner_coverage !== 1) throw new Error("metric owner coverage did not reach 1.0");
if (!manifest.stage_owners.every((owner) => owner.migration_status === "stage_module")) throw new Error("PR-15b should migrate required stages to stage_module");
if (!manifest.stage_owners.every((owner) => owner.owner_script.startsWith("scripts/stages/"))) throw new Error("PR-15b owner script should point to scripts/stages");
if (manifest.metrics.stage_module_contract_coverage !== 1) throw new Error("stage module contract coverage did not reach 1.0");
if (manifest.metrics.centralized_required_stage_count !== 0) throw new Error("centralized required stage count should be 0");

runMutationNegative("required-stage-missing", "stage_ownership.required_stage_missing", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners = value.stage_owners.filter((owner) => owner.stage !== "repository_indexing");
  writeJson(file, value);
});

runMutationNegative("artifact-owner-missing", "stage_ownership.artifact_owner_missing", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners = value.stage_owners.filter((owner) => owner.stage !== "skeleton_build");
  writeJson(file, value);
});

runMutationNegative("metric-owner-missing", "stage_ownership.metric_owner_missing", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners = value.stage_owners.filter((owner) => owner.stage !== "entrypoint_discovery");
  writeJson(file, value);
});

runMutationNegative("unresolved-command-ref", "command_ref.unresolved", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners[0].command_refs = ["cmd-does-not-exist"];
  writeJson(file, value);
});

runMutationNegative("invalid-migration-status", "stage_ownership.invalid_migration_status", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners[0].migration_status = "floating";
  writeJson(file, value);
});

runMutationNegative("centralized-stage-remaining", "stage_ownership.centralized_stage_remaining", (runDir) => {
  const file = path.join(runDir, "stage-ownership-manifest.json");
  const value = readJson(file);
  value.stage_owners[0].migration_status = "centralized";
  value.stage_owners[0].owner_script = "scripts/run-project-cartographer.mjs";
  value.metrics.centralized_required_stage_count = 1;
  value.metrics.stage_module_contract_coverage = Math.round(((value.stage_owners.length - 1) / value.stage_owners.length) * 10000) / 10000;
  writeJson(file, value);
});

console.log("PASS stage-ownership-v3");

function runMutationNegative(name, expected, mutate) {
  const runDir = path.join(root, "runs", `stage-ownership-v3-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS stage-ownership-v3 ${name} negative`);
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
