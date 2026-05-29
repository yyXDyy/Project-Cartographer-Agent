import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nowIso, writeJson } from "./common.mjs";

const enforce = process.argv.includes("--enforce");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const reportPath = path.join(root, "runs/v49-validation-closure-report.json");
const requiredCommands = [
  "npm run test:compact-answer-verdict-v49",
  "npm run test:agent-handoff-routes-v49",
  "npm run test:handoff-first-answer-template-v49",
  "npm run test:final-answer-density-v49",
  "npm run test:optional-continuation-v49",
  "npm run test:sealos-answer-snapshot-v49",
  "npm run test:codex-handoff-answer-v49",
  "npm run test:orchestrator-reply-contract-v49"
];
const requiredArtifacts = [
  "docs/project-cartographer-optimization-plan-v4.9.md",
  "schemas/project-handoff-packet.schema.json",
  "scripts/handoff-lib.mjs",
  "scripts/final-answer-boundary-lib.mjs",
  "scripts/render-final-answer-summary.mjs",
  "scripts/validate-final-answer-summary.mjs",
  "scripts/test-compact-answer-verdict-v49.mjs",
  "scripts/test-agent-handoff-routes-v49.mjs",
  "scripts/test-handoff-first-answer-template-v49.mjs",
  "scripts/test-final-answer-density-v49.mjs",
  "scripts/test-optional-continuation-v49.mjs",
  "scripts/test-sealos-answer-snapshot-v49.mjs",
  "scripts/render-codex-handoff-answer.mjs",
  "scripts/validate-codex-handoff-answer.mjs",
  "scripts/codex-handoff-answer-lib.mjs",
  "scripts/test-codex-handoff-answer-v49.mjs",
  "scripts/test-orchestrator-reply-contract-v49.mjs",
  "skills/orchestrator/SKILL.md"
];
const commandResults = requiredCommands.map((command) => runNpmCommand(command));
const artifactResults = requiredArtifacts.map((artifact) => ({ artifact, exists: fs.existsSync(path.join(root, artifact)) }));
const openExceptions = [
  ...commandResults.filter((item) => !item.passed).map((item) => ({ kind: "command_failed", id: item.command, detail: item.error_summary })),
  ...artifactResults.filter((item) => !item.exists).map((item) => ({ kind: "artifact_missing", id: item.artifact, detail: "required v4.9 artifact is missing" }))
];
const report = {
  artifact_type: "project-cartographer-v49-validation-closure-report",
  schema_version: "project-cartographer-v1",
  run_id: "v49-closure",
  pr_status: {
    "PR-61": passed("npm run test:compact-answer-verdict-v49") ? "verified" : "incomplete",
    "PR-62": passed("npm run test:agent-handoff-routes-v49") ? "verified" : "incomplete",
    "PR-63": passed("npm run test:handoff-first-answer-template-v49") ? "verified" : "incomplete",
    "PR-64": passed("npm run test:final-answer-density-v49") ? "verified" : "incomplete",
    "PR-65": passed("npm run test:optional-continuation-v49") ? "verified" : "incomplete",
    "PR-66": passed("npm run test:sealos-answer-snapshot-v49") ? "verified" : "incomplete",
    "PR-67": passed("npm run test:codex-handoff-answer-v49") ? "verified" : "incomplete",
    "PR-68": passed("npm run test:orchestrator-reply-contract-v49") ? "verified" : "incomplete"
  },
  required_commands: commandResults,
  required_artifacts: artifactResults,
  metric_results: {
    compact_handoff_verdict_first_screen_rate: passed("npm run test:compact-answer-verdict-v49") ? 1 : 0,
    agent_route_first_screen_rate: passed("npm run test:handoff-first-answer-template-v49") ? 1 : 0,
    agent_route_complete_rate: passed("npm run test:agent-handoff-routes-v49") ? 1 : 0,
    artifact_density_first_screen_count_target_met: passed("npm run test:final-answer-density-v49") ? 1 : 0,
    full_artifact_index_preserved_rate: passed("npm run test:handoff-first-answer-template-v49") ? 1 : 0,
    optional_continuation_disclosure_rate: passed("npm run test:optional-continuation-v49") ? 1 : 0,
    audit_only_manual_blocking_wording_rate: passed("npm run test:optional-continuation-v49") ? 0 : 1,
    manifest_allowed_compact_answer_claims_rate: passed("npm run test:compact-answer-verdict-v49") ? 1 : 0,
    sealos_v49_answer_snapshot_pass_rate: passed("npm run test:sealos-answer-snapshot-v49") ? 1 : 0,
    codex_reply_handoff_first_rate: passed("npm run test:codex-handoff-answer-v49") ? 1 : 0,
    codex_reply_artifact_list_first_rate: passed("npm run test:codex-handoff-answer-v49") ? 0 : 1,
    codex_reply_agent_route_coverage_rate: passed("npm run test:codex-handoff-answer-v49") ? 1 : 0,
    orchestrator_reply_contract_documented_rate: passed("npm run test:orchestrator-reply-contract-v49") ? 1 : 0,
    open_exception_count: openExceptions.length
  },
  open_exceptions: openExceptions,
  open_exception_count: openExceptions.length,
  created_at: nowIso()
};
writeJson(reportPath, report);
console.log(`v4.9 validation closure report written: ${reportPath}`);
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
