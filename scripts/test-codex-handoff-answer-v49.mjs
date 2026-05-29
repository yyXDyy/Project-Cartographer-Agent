import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { assert, prepareV49Run, root } from "./v49-test-utils.mjs";
import { validateCodexHandoffAnswer } from "./codex-handoff-answer-lib.mjs";

const { runDir } = prepareV49Run("codex-handoff-answer-v49");
const answerPath = path.join(runDir, "codex-handoff-answer.md");
const answer = execFileSync("node", ["scripts/render-codex-handoff-answer.mjs", runDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(answerPath, answer);
execFileSync("node", ["scripts/validate-codex-handoff-answer.mjs", answerPath], { cwd: root, stdio: "inherit" });
const firstScreen = answer.split(/\r?\n/).slice(0, 24).join("\n");
for (const literal of [
  "handoff_status=common_handoff_interface_ready",
  "handoff_packet=project-handoff-packet.json",
  "automated_dispatch=allowed_with_policy",
  "context_admission_required=true",
  "integration-inspector -> context_admission_then_graybox_plan",
  "code-surgeon -> context_admission_then_whitebox_analysis",
  "customer-advocate -> context_admission_then_user_flow_inventory"
]) {
  assert(firstScreen.includes(literal), `codex handoff first screen missing ${literal}`);
}

const driftedReply = [
  "已用 Project Cartographer Agent 建立项目地图，产物集中在：",
  "",
  "[运行目录](/tmp/run)",
  "[最终摘要](/tmp/run/final-answer-summary.md)",
  "[交接包](/tmp/run/project-handoff-packet.json)",
  "[项目地图 Atlas](/tmp/run/project-atlas.json)",
  "[canonical input](/tmp/input.json)",
  "",
  "**结果概览**",
  "- common_handoff_interface=ready",
  "- automated_dispatch=allowed_with_policy"
].join("\n");
const failures = validateCodexHandoffAnswer(driftedReply);
assert(failures.some((failure) => failure.includes("artifact_list_first_wording") || failure.includes("artifacts_before_routes")), "validator must reject artifact-list-first Codex reply");

console.log("PASS codex-handoff-answer-v49");
