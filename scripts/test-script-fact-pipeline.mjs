import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/script-fact-pipeline";
const missingStageDir = "runs/script-fact-pipeline-missing-stage";
const missingReasonDir = "runs/script-fact-pipeline-missing-reason";
const missingSecurityDir = "runs/script-fact-pipeline-missing-security";

for (const dir of [runDir, missingStageDir, missingReasonDir, missingSecurityDir]) {
  fs.rmSync(path.join(root, dir), { recursive: true, force: true });
}

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", runDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", runDir], {
  cwd: root,
  stdio: "inherit"
});

const reportPath = path.join(root, runDir, "script-fact-pipeline-report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
for (const stage of ["scope", "search", "collect", "process", "security", "metrics", "output", "validate"]) {
  const item = report.stages.find((candidate) => candidate.stage === stage);
  if (!item) throw new Error(`pipeline report missing ${stage}`);
  if (item.status !== "completed") throw new Error(`pipeline stage ${stage} not completed`);
}
for (const [metric, expected] of Object.entries({
  required_pipeline_stage_coverage: 1,
  skipped_reason_coverage: 1,
  pipeline_command_ref_resolution_rate: 1,
  mutation_guard_recorded: 1,
  sensitive_path_scan_recorded: 1
})) {
  if (report.metrics[metric] !== expected) throw new Error(`${metric} expected ${expected}`);
}
const security = report.stages.find((stage) => stage.stage === "security");
if (!security.enabled_checks.includes("mutation_guard")) throw new Error("security stage missing mutation_guard");
if (!security.enabled_checks.includes("sensitive_path_scan")) throw new Error("security stage missing sensitive_path_scan");
if (!security.sensitive_path_scan.patterns.includes(".env")) throw new Error("security stage missing sensitive path patterns");

makeNegative(missingStageDir, (badReport) => {
  badReport.stages = badReport.stages.filter((stage) => stage.stage !== "security");
  badReport.metrics.required_pipeline_stage_coverage = 0.875;
}, "script_trigger.required_stage_missing");

makeNegative(missingReasonDir, (badReport) => {
  const collect = badReport.stages.find((stage) => stage.stage === "collect");
  collect.skipped_items = [{ path: "node_modules", source: "policy" }];
  badReport.metrics.skipped_reason_coverage = 0;
}, "script_fact.skipped_reason_missing");

makeNegative(missingSecurityDir, (badReport) => {
  const securityStage = badReport.stages.find((stage) => stage.stage === "security");
  securityStage.enabled_checks = ["mutation_guard"];
  securityStage.checks = ["mutation_guard"];
  delete securityStage.sensitive_path_scan;
  badReport.metrics.sensitive_path_scan_recorded = 0;
}, "security.sensitive_path_scan_missing");

console.log("Script fact pipeline tests passed");

function makeNegative(targetDir, mutate, expectedFailure) {
  fs.cpSync(path.join(root, runDir), path.join(root, targetDir), { recursive: true });
  const badPath = path.join(root, targetDir, "script-fact-pipeline-report.json");
  const badReport = JSON.parse(fs.readFileSync(badPath, "utf8"));
  mutate(badReport);
  fs.writeFileSync(badPath, `${JSON.stringify(badReport, null, 2)}\n`);
  const result = spawnSync("node", ["scripts/validate-run.mjs", targetDir], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status === 0) {
    throw new Error(`${targetDir} unexpectedly passed`);
  }
  const combined = `${result.stdout}\n${result.stderr}`;
  if (!combined.includes(expectedFailure)) {
    throw new Error(`${targetDir} did not fail with ${expectedFailure}:\n${combined}`);
  }
}
