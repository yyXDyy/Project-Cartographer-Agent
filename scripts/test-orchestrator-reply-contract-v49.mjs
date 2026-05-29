import fs from "node:fs";
import path from "node:path";
import { assert, root } from "./v49-test-utils.mjs";

const skillPath = path.join(root, "skills/orchestrator/SKILL.md");
const text = fs.readFileSync(skillPath, "utf8");

for (const literal of [
  "codex-handoff-answer.md",
  "Codex reply discipline",
  "compact handoff verdict first",
  "Agent Handoff Routes",
  "integration-inspector -> context_admission_then_graybox_plan",
  "code-surgeon -> context_admission_then_whitebox_analysis",
  "customer-advocate -> context_admission_then_user_flow_inventory",
  "must not start with a long artifact list",
  "First-screen artifact refs must stay at four or fewer"
]) {
  assert(text.includes(literal), `orchestrator reply contract missing ${literal}`);
}

console.log("PASS orchestrator-reply-contract-v49");
