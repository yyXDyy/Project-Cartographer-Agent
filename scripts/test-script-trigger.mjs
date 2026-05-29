import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/script-trigger";
const badRunDir = "runs/script-trigger-missing-command";

fs.rmSync(path.join(root, runDir), { recursive: true, force: true });
fs.rmSync(path.join(root, badRunDir), { recursive: true, force: true });

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", runDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", runDir], {
  cwd: root,
  stdio: "inherit"
});

const auditPath = path.join(root, runDir, "script-trigger-audit.json");
const audit = JSON.parse(fs.readFileSync(auditPath, "utf8"));
const requiredStages = new Set([
  "scope_admission",
  "repository_indexing",
  "skeleton_build",
  "unknown_gate",
  "consumer_view_generation",
  "final_answer_manifest"
]);
for (const stage of requiredStages) {
  const trigger = audit.required_triggers.find((item) => item.stage === stage);
  if (!trigger) throw new Error(`script trigger audit missing stage ${stage}`);
  if (!trigger.executed) throw new Error(`script trigger audit did not execute ${stage}`);
  if (!trigger.command_refs.length) throw new Error(`script trigger audit missing command refs for ${stage}`);
  if (!trigger.artifact_refs.length) throw new Error(`script trigger audit missing artifact refs for ${stage}`);
}
if (audit.metrics.required_trigger_coverage !== 1) throw new Error("required_trigger_coverage must equal 1");
if (audit.metrics.trigger_command_ref_resolution_rate !== 1) throw new Error("trigger_command_ref_resolution_rate must equal 1");

fs.cpSync(path.join(root, runDir), path.join(root, badRunDir), { recursive: true });
const badAuditPath = path.join(root, badRunDir, "script-trigger-audit.json");
const badAudit = JSON.parse(fs.readFileSync(badAuditPath, "utf8"));
badAudit.required_triggers[0].command_refs = ["cmd-does-not-exist"];
badAudit.metrics.trigger_command_ref_resolution_rate = 0;
fs.writeFileSync(badAuditPath, `${JSON.stringify(badAudit, null, 2)}\n`);
const negative = spawnSync("node", ["scripts/validate-run.mjs", badRunDir], {
  cwd: root,
  encoding: "utf8"
});
if (negative.status === 0) {
  throw new Error("negative script trigger fixture unexpectedly passed");
}
const combined = `${negative.stdout}\n${negative.stderr}`;
if (!combined.includes("command_ref.unresolved")) {
  throw new Error(`negative script trigger fixture did not fail with command_ref.unresolved:\n${combined}`);
}

console.log("Script trigger tests passed");
