import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/execution-summary-v3");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });
const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
fs.writeFileSync(summaryPath, execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" }));
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const validation = readJson(path.join(baseRunDir, "project-cartographer-validation-summary.json"));
assert(validation.execution_summary.runner_completed === true, "runner_completed should be true");
assert(validation.execution_summary.validate_run_completed === true, "validate_run_completed should be true");
assert(validation.execution_summary.auto_followup_run_performed === false, "auto follow-up should be false");
const manifest = readJson(path.join(baseRunDir, "project-cartographer-final-answer-manifest.json"));
assert(manifest.allowed_claims.some((claim) => claim.claim_id === "execution_summary"), "manifest missing execution_summary claim");
console.log("PASS execution-summary-v3 positive");

runArtifactNegative("field-false-negative", "execution_summary.field_false_negative", (runDir) => {
  const file = path.join(runDir, "project-cartographer-validation-summary.json");
  const value = readJson(file);
  value.execution_summary.runner_completed = false;
  writeJson(file, value);
});

runArtifactNegative("field-false-positive", "execution_summary.field_false_positive", (runDir) => {
  fs.rmSync(path.join(runDir, "human-gate-work-order.project-cartographer.json"), { force: true });
  const file = path.join(runDir, "project-cartographer-validation-summary.json");
  const value = readJson(file);
  value.execution_summary.human_gate_detected = true;
  writeJson(file, value);
});

runSummaryNegative("non-manifest-execution-claim", "final_answer.execution_claim_not_allowed", (text) => text.replace("runner_completed=true", "runner_completed=true\n- command_completed=secret-extra-command"));

function runArtifactNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, path.join(runDir, "final-answer-summary.md")], expected);
  console.log(`PASS execution-summary-v3 ${name} negative`);
}

function runSummaryNegative(name, expected, mutateText) {
  const runDir = cloneRun(name);
  const file = path.join(runDir, "final-answer-summary.md");
  fs.writeFileSync(file, mutateText(fs.readFileSync(file, "utf8")));
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, file], expected);
  console.log(`PASS execution-summary-v3 ${name} negative`);
}

function cloneRun(name) {
  const runDir = path.join(root, "runs", `execution-summary-v3-${name}`);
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
