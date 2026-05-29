import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/gate-resume-base");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/large-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const workOrder = readJson(path.join(baseRunDir, "human-gate-work-order.project-cartographer.json"));
const scopePath = workOrder.recommended_scope_paths[0];
assert(scopePath, "base run missing recommended scope path");

runDecision("approve-deep-index", {
  decision: "approve_deep_index",
  approved_index_depth: "deep"
}, (outputPath) => {
  const input = readJson(outputPath);
  assert(input.index.requested_depth === "deep", "deep decision did not request deep index");
  assert(input.scope.prior_project_map_run === "runs/gate-resume-base", "deep decision missing prior run ref");
  console.log("PASS gate-resume approve-deep-index");
});

runDecision("approve-with-scope", {
  decision: "approve_with_scope",
  approved_scope_paths: [scopePath],
  approved_index_depth: "deep"
}, (outputPath) => {
  const input = readJson(outputPath);
  assert(input.mode === "path_bootstrap", "scope decision did not switch to path_bootstrap");
  assert(input.scope.scope_mode === "path_scope", "scope decision did not switch to path_scope");
  assert(input.scope.scope_paths[0] === scopePath, "scope path not preserved");
  assert(input.scope.prior_project_map_run === "runs/gate-resume-base", "scope decision missing prior run ref");
  console.log("PASS gate-resume approve-with-scope");
});

const inventoryDecisionPath = writeDecision("inventory-only", {
  decision: "inventory_only"
});
execFileSync("node", ["scripts/create-input-from-gate-decision.mjs", baseRunDir, inventoryDecisionPath], { cwd: root, stdio: "inherit" });
const closeout = readJson(path.join(baseRunDir, "inventory-closeout-summary.json"));
assert(closeout.allowed_consumer_agents.length === 0, "inventory closeout allowed consumers");
console.log("PASS gate-resume inventory-only");

const vetoDecisionPath = writeDecision("veto", {
  decision: "veto"
});
expectFailure("node", ["scripts/create-input-from-gate-decision.mjs", baseRunDir, vetoDecisionPath, "--output", "runs/gate-resume-veto-input.json"], "gate_resume.invalid_decision");
console.log("PASS gate-resume veto negative");

const missingPriorDecisionPath = writeDecision("prior-run-ref-missing", {
  decision: "approve_with_scope",
  approved_scope_paths: [scopePath],
  approved_index_depth: "deep",
  work_order_ref: "runs/other/human-gate-work-order.project-cartographer.json#/"
});
expectFailure("node", ["scripts/create-input-from-gate-decision.mjs", baseRunDir, missingPriorDecisionPath, "--output", "runs/gate-resume-missing-prior-input.json"], "gate_resume.prior_run_ref_missing");
console.log("PASS gate-resume prior-run-ref-missing negative");

function runDecision(name, patch, assertOutput) {
  const decisionPath = writeDecision(name, patch);
  const outputPath = path.join(root, "runs", `gate-resume-${name}-input.json`);
  fs.rmSync(outputPath, { force: true });
  execFileSync("node", ["scripts/create-input-from-gate-decision.mjs", baseRunDir, decisionPath, "--output", outputPath], { cwd: root, stdio: "inherit" });
  assert(fs.existsSync(outputPath), `${name} did not create input`);
  assertOutput(outputPath);
}

function writeDecision(name, patch) {
  const file = path.join(root, "runs", `gate-resume-${name}-decision.json`);
  const decision = {
    artifact_type: "human-gate-decision-project-cartographer",
    schema_version: "project-cartographer-v1",
    run_id: workOrder.run_id,
    work_order_ref: patch.work_order_ref ?? "runs/gate-resume-base/human-gate-work-order.project-cartographer.json#/",
    decision: patch.decision,
    approved_scope_paths: patch.approved_scope_paths ?? [],
    approved_index_depth: patch.approved_index_depth ?? "standard",
    operator_label: "human",
    decision_source: "cli",
    decision_reason: `fixture ${name}`,
    operator_note: `fixture ${name}`,
    approved_at: "2026-05-28T00:00:00.000Z",
    created_at: "2026-05-28T00:00:00.000Z"
  };
  writeJson(file, decision);
  return file;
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
