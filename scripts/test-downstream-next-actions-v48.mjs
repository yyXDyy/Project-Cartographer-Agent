import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/downstream-next-actions-v48");
const inputFile = path.join(root, "runs/downstream-next-actions-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "downstream-next-actions-v48", "--output", "runs/downstream-next-actions-v48-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
const expected = {
  "integration-inspector": "context_admission_then_graybox_plan",
  "code-surgeon": "context_admission_then_whitebox_analysis",
  "customer-advocate": "context_admission_then_user_flow_inventory"
};
for (const [agent, action] of Object.entries(expected)) {
  assert(packet.next_agent_actions?.[agent]?.next_action === action, `${agent} next action mismatch`);
  assert(packet.next_agent_actions[agent].required_admission_checks.length >= 5, `${agent} required checks missing`);
  assert(packet.next_agent_actions[agent].blocked_actions.includes("write_runner_dispatch"), `${agent} blocked actions missing`);
}

console.log("PASS downstream-next-actions-v48");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
