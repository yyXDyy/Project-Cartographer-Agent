import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const blockedRunDir = path.join(root, "runs/downstream-readiness-all-blocked");

fs.rmSync(blockedRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", blockedRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", blockedRunDir], { cwd: root, stdio: "inherit" });
const blockedGate = readJson(path.join(blockedRunDir, "completeness-gate-report.json"));
assert(blockedGate.downstream_readiness_reasons.every((reason) => reason.readiness === "blocked"), "blocked fixture has non-blocked reason");
assert(blockedGate.downstream_readiness_reasons.length === 3, "blocked fixture missing consumer reasons");
console.log("PASS downstream-readiness all-blocked");

const allowedRunDir = path.join(root, "runs/downstream-readiness-scope-allowed");
fs.rmSync(allowedRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", allowedRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", allowedRunDir], { cwd: root, stdio: "inherit" });
const allowedGate = readJson(path.join(allowedRunDir, "completeness-gate-report.json"));
assert(allowedGate.allowed_consumer_agents.length === 3, "allowed fixture missing allowed consumers");
assert(allowedGate.downstream_readiness_reasons.every((reason) => reason.readiness === "allowed"), "allowed fixture has non-allowed reason");
console.log("PASS downstream-readiness scope-allowed");

const inventoryRunDir = path.join(root, "runs/downstream-readiness-inventory-only");
fs.rmSync(inventoryRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/inventory-only/input.json", inventoryRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", inventoryRunDir], { cwd: root, stdio: "inherit" });
const inventoryGate = readJson(path.join(inventoryRunDir, "completeness-gate-report.json"));
assert(inventoryGate.allowed_consumer_agents.length === 0, "inventory fixture allowed consumers");
assert(inventoryGate.downstream_readiness_reasons.every((reason) => reason.readiness === "inventory_only"), "inventory fixture has non-inventory reason");
console.log("PASS downstream-readiness inventory-only");

runRunNegative("reason-mismatch", "downstream_readiness.reason_mismatch", (runDir) => {
  const gateFile = path.join(runDir, "completeness-gate-report.json");
  const gate = readJson(gateFile);
  gate.allowed_consumer_agents = ["integration-inspector"];
  gate.downstream_readiness_reasons.find((reason) => reason.consumer_agent === "integration-inspector").readiness = "blocked";
  writeJson(gateFile, gate);
});

runRunNegative("ref-missing", "downstream_readiness.reason_mismatch", (runDir) => {
  const gateFile = path.join(runDir, "completeness-gate-report.json");
  const gate = readJson(gateFile);
  gate.downstream_readiness_reasons[0].artifact_refs = ["missing-artifact.json#/"];
  writeJson(gateFile, gate);
});

function runRunNegative(name, expected, mutate) {
  const runDir = path.join(root, "runs", `downstream-readiness-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(blockedRunDir, runDir, { recursive: true });
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS downstream-readiness ${name} negative`);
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
