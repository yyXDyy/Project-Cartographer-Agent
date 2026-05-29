import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { artifactRefCount, assert, prepareV49Run, root, sectionText } from "./v49-test-utils.mjs";

const target = path.join(root, "fixtures/parser-quality/sealos-shaped-project");
const { summary } = prepareV49Run("sealos-answer-snapshot-v49", { target });
const firstScreen = summary.split(/\r?\n/).slice(0, 18).join("\n");
for (const literal of [
  "## Compact Handoff Verdict",
  "handoff_status=common_handoff_interface_ready",
  "handoff_packet=project-handoff-packet.json",
  "automated_dispatch=allowed_with_policy",
  "context_admission_required=true",
  "project-handoff-packet.json 是灰盒、白盒、黑盒的通用交接入口。",
  "## Agent Handoff Routes",
  "integration-inspector -> context_admission_then_graybox_plan",
  "code-surgeon -> context_admission_then_whitebox_analysis",
  "customer-advocate -> context_admission_then_user_flow_inventory"
]) {
  assert(firstScreen.includes(literal), `snapshot first-screen missing ${literal}`);
}
assert(artifactRefCount(firstScreen) <= 4, "snapshot first-screen artifact density should be <=4");
assert(summary.indexOf("## Agent Handoff Routes") < summary.indexOf("## Full Artifact Index"), "snapshot routes must precede full artifact index");
const optional = sectionText(summary, "## Optional Continuation", "## Key Handoff Artifacts");
assert(optional.includes("optional_continuation="), "snapshot optional continuation missing");
assert(optional.includes("does_not_block_current_handoff=true"), "snapshot optional non-blocking missing");
assert(summary.includes("## Full Artifact Index"), "snapshot full artifact index missing");
const codexAnswerPath = path.join(root, "runs/sealos-answer-snapshot-v49/codex-handoff-answer.md");
const codexAnswer = execFileSync("node", ["scripts/render-codex-handoff-answer.mjs", path.join(root, "runs/sealos-answer-snapshot-v49")], { cwd: root, encoding: "utf8" });
fs.writeFileSync(codexAnswerPath, codexAnswer);
execFileSync("node", ["scripts/validate-codex-handoff-answer.mjs", codexAnswerPath], { cwd: root, stdio: "inherit" });

console.log("PASS sealos-answer-snapshot-v49");
