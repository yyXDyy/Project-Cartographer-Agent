import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v48-validation-closure-report.json");
const requiredCommands = [
  "npm run test:common-handoff-interface-v48",
  "npm run test:map-build-status-v48",
  "npm run test:common-interface-manifest-claims-v48",
  "npm run test:final-answer-handoff-first-v48",
  "npm run test:audit-only-human-gate-demotion-v48",
  "npm run test:downstream-next-actions-v48",
  "npm run test:short-prompt-autopilot-default-v48",
  "npm run test:sealos-shaped-v48",
  "npm run test:v48-final-answer-snapshot"
];
const requiredArtifacts = [
  "docs/project-cartographer-optimization-plan-v4.8.md",
  "schemas/project-handoff-packet.schema.json",
  "scripts/handoff-lib.mjs",
  "scripts/final-answer-boundary-lib.mjs",
  "scripts/render-final-answer-summary.mjs",
  "scripts/validate-final-answer-summary.mjs"
];
const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({ artifact, exists: fs.existsSync(path.join(root, artifact)) }));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4.8 artifact is missing" }))
];
const report = {
  artifact_type: "project-cartographer-v48-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v48-closure",
  pr_status: {
    "PR-53": passed("npm run test:common-handoff-interface-v48") ? "verified" : "incomplete",
    "PR-54": passed("npm run test:map-build-status-v48") ? "verified" : "incomplete",
    "PR-55": passed("npm run test:final-answer-handoff-first-v48") ? "verified" : "incomplete",
    "PR-56": passed("npm run test:audit-only-human-gate-demotion-v48") ? "verified" : "incomplete",
    "PR-57": passed("npm run test:downstream-next-actions-v48") ? "verified" : "incomplete",
    "PR-58": passed("npm run test:common-interface-manifest-claims-v48") ? "verified" : "incomplete",
    "PR-59": passed("npm run test:short-prompt-autopilot-default-v48") ? "verified" : "incomplete",
    "PR-60": passed("npm run test:sealos-shaped-v48") && passed("npm run test:v48-final-answer-snapshot") ? "verified" : "incomplete"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    common_handoff_interface_ready_rate: passed("npm run test:common-handoff-interface-v48") ? 1 : 0,
    default_map_completion_not_deep_ready_dependent_rate: passed("npm run test:map-build-status-v48") ? 1 : 0,
    manifest_summary_handoff_match_rate: passed("npm run test:common-interface-manifest-claims-v48") ? 1 : 0,
    handoff_packet_artifact_headline_rate: passed("npm run test:final-answer-handoff-first-v48") ? 1 : 0,
    audit_only_manual_blocking_wording_rate: passed("npm run test:audit-only-human-gate-demotion-v48") ? 0 : 1,
    next_agent_action_present_rate: passed("npm run test:downstream-next-actions-v48") ? 1 : 0,
    default_short_prompt_completion_rate: passed("npm run test:short-prompt-autopilot-default-v48") ? 1 : 0,
    sealos_v48_smoke_pass_rate: passed("npm run test:sealos-shaped-v48") ? 1 : 0,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};
writeJson(reportPath, report);
console.log(`v4.8 validation closure report written: ${reportPath}`);
if (enforce && report.open_exception_count) {
  for (const item of report.open_exceptions) console.error(`${item.kind}: ${item.id} ${item.detail}`);
  process.exit(1);
}

function runNpmCommand(command) {
  try {
    execFileSync("npm", ["run", command.replace(/^npm run /, "")], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { command, passed: true, error_summary: "" };
  } catch (error) {
    return { command, passed: false, error_summary: String(error.stderr ?? error.stdout ?? error.message ?? "").split("\n").slice(0, 10).join(" ") };
  }
}

function passed(command) {
  return commandResults.find((item) => item.command === command)?.passed === true;
}
