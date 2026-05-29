import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/human-gate-v2-complete-work-order");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, rendered);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const workOrder = readJson(path.join(baseRunDir, "human-gate-work-order.project-cartographer.json"));
assert(workOrder.gate_reason_summary, "missing gate_reason_summary");
assert(workOrder.recommended_decision, "missing recommended_decision");
assert(workOrder.recommended_next_action?.decision === workOrder.recommended_decision, "recommended_next_action decision mismatch");
assert(workOrder.decision_matrix?.length === workOrder.allowed_decisions?.length, "decision matrix length mismatch");
for (const decision of workOrder.allowed_decisions ?? []) {
  assert(workOrder.decision_matrix.some((item) => item.decision === decision), `missing decision matrix item ${decision}`);
}
console.log("PASS human-gate-v2 complete-work-order");

runSummaryNegative("link-only-final-answer", "human_gate.summary_missing", (runDir) => {
  fs.writeFileSync(path.join(runDir, "final-answer-summary.md"), [
    "# Link Only",
    "",
    "## Scope Verdict",
    "",
    "- claim=scope_verdict Scope mode project_scope was admitted with status accepted.",
    "",
    "## Completeness Gate",
    "",
    "- claim=human_gate Human Gate required with severity gate_required.",
    "- See human-gate-work-order.project-cartographer.json"
  ].join("\n"));
});

runRunNegative("recommended-decision-missing", "human_gate.recommended_decision_missing", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  delete value.recommended_decision;
  writeJson(file, value);
});

runRunNegative("recommended-decision-not-allowed", "human_gate.decision_not_allowed", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.recommended_decision = "not_allowed";
  writeJson(file, value);
});

runRunNegative("decision-matrix-missing-decision", "human_gate.decision_matrix_incomplete", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.decision_matrix = value.decision_matrix.filter((item) => item.decision !== "veto");
  writeJson(file, value);
});

runRunNegative("decision-matrix-duplicate-decision", "human_gate.decision_matrix_incomplete", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.decision_matrix = [...value.decision_matrix, { ...value.decision_matrix[0] }];
  writeJson(file, value);
});

function runRunNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS human-gate-v2 ${name} negative`);
}

function runSummaryNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, path.join(runDir, "final-answer-summary.md")], expected);
  console.log(`PASS human-gate-v2 ${name} negative`);
}

function cloneRun(name) {
  const runDir = path.join(root, "runs", `human-gate-v2-${name}`);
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
