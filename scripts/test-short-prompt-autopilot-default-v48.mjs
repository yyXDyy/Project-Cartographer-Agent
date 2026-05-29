import path from "node:path";
import { createInputFromPrompt } from "./create-input-from-request.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "fixtures/sample-repo");

const result = createInputFromPrompt(`请用 Project Cartographer Agent 为 ${target} 建立项目地图。`, { cwd: root, runId: "short-prompt-autopilot-default-v48" });
assert(result.ok, "short prompt should parse");
assert(result.input.scope.scope_mode === "auto_batched_project_scope", "short prompt should default to auto_batched_project_scope");
assert(result.input.autopilot_policy?.enabled === true, "autopilot should be enabled by default");
assert(result.input.autopilot_policy?.default_completion_target === "common_handoff_interface_ready", "default completion target should be common handoff interface");
assert(result.input.batch_policy?.auto_run_first_batch === true, "first batch should auto-run");

console.log("PASS short-prompt-autopilot-default-v48");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
