import path from "node:path";
import { createInputFromPrompt } from "./create-input-from-request.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "fixtures/sample-repo");

const whole = createInputFromPrompt(`请用 Project Cartographer Agent 为 ${target} 建立项目地图。`, { cwd: root, runId: "autopilot-adapter-v45" });
assert(whole.ok, "whole project prompt should parse");
assert(whole.input.scope.scope_mode === "auto_batched_project_scope", "whole project should use auto_batched_project_scope");
assert(whole.input.autopilot_policy?.enabled === true, "whole project should enable autopilot");
assert(whole.input.autopilot_policy?.policy_ref === "policies/autopilot-policy.json#/", "autopilot policy ref missing");

const scoped = createInputFromPrompt(`请只为 ${target} 的 app 建立 deep map。\n指定路径：app`, { cwd: root, runId: "autopilot-adapter-v45-scope" });
assert(scoped.ok, "scoped prompt should parse");
assert(scoped.input.scope.scope_mode === "explicit_path_scope", "scoped prompt should preserve explicit path scope");
assert(scoped.input.autopilot_policy?.enabled === false, "explicit scope should bypass autopilot");

console.log("PASS autopilot-adapter-v45");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
