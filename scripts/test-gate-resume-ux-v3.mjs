import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/gate-resume-ux-v3");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });
const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
fs.writeFileSync(summaryPath, execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" }));
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const workOrder = readJson(path.join(baseRunDir, "human-gate-work-order.project-cartographer.json"));
const validation = readJson(path.join(baseRunDir, "project-cartographer-validation-summary.json"));
assert(workOrder.resume_command_template.includes("<previous-run-dir>"), "resume template missing previous-run placeholder");
assert(workOrder.resume_command_template.includes("<human-gate-decision.json>"), "resume template missing decision placeholder");
assert(validation.execution_summary.auto_followup_run_performed === false, "auto follow-up should be false");
assert(fs.readFileSync(summaryPath, "utf8").includes("auto_followup_run_performed=false"), "summary missing no-followup statement");
console.log("PASS gate-resume-ux-v3 positive");

runRunNegative("resume-template-missing", "gate_resume.resume_template_missing", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  delete value.resume_command_template;
  writeJson(file, value);
});

runRunNegative("resume-template-unsafe", "gate_resume.resume_template_unsafe", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.resume_command_template = "node scripts/create-input-from-gate-decision.mjs <previous-run-dir> <human-gate-decision.json> > frontend/output.json";
  writeJson(file, value);
});

runSummaryNegative("auto-followup-overclaim", "gate_resume.auto_followup_overclaim", (text) => `${text}\n- scoped follow-up ran automatically\n`);

function runRunNegative(name, expected, mutate) {
  const runDir = cloneRun(name);
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS gate-resume-ux-v3 ${name} negative`);
}

function runSummaryNegative(name, expected, mutateText) {
  const runDir = cloneRun(name);
  const file = path.join(runDir, "final-answer-summary.md");
  fs.writeFileSync(file, mutateText(fs.readFileSync(file, "utf8")));
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, file], expected);
  console.log(`PASS gate-resume-ux-v3 ${name} negative`);
}

function cloneRun(name) {
  const runDir = path.join(root, "runs", `gate-resume-ux-v3-${name}`);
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
