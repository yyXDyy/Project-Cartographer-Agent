import fs from "node:fs";
import path from "node:path";
import { createInputFromPrompt } from "./create-input-from-request.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "fixtures/sample-repo");

const defaultResult = createInputFromPrompt(`请用 Project Cartographer Agent 为 ${target} 建立项目地图。`, { cwd: root, runId: "adapter-v4-default" });
assert(defaultResult.ok, "default prompt should parse");
assert(defaultResult.input.scope.scope_mode === "auto_batched_project_scope", "default prompt should use auto_batched_project_scope");
assert(defaultResult.input.batch_policy?.auto_run_first_batch === true, "default prompt should auto-run first batch");
assert(defaultResult.input.batch_policy?.first_batch_size === 3, "default first batch size should be 3");

const explicitResult = createInputFromPrompt(`请只为 ${target} 的 app 建立 deep map。\n指定路径：app`, { cwd: root, runId: "adapter-v4-explicit" });
assert(explicitResult.ok, "explicit prompt should parse");
assert(explicitResult.input.scope.scope_mode === "explicit_path_scope", "explicit prompt should use explicit_path_scope");
assert(JSON.stringify(explicitResult.input.scope.scope_paths) === JSON.stringify(["app"]), "explicit scope paths should be preserved");
assert(explicitResult.input.batch_policy?.selection_strategy === "user_specified_paths", "explicit scope should use user specified strategy");
assert(explicitResult.input.atlas_policy?.enabled === true, "explicit scope should enable scoped atlas");

const sizedResult = createInputFromPrompt(`请用 Project Cartographer Agent 为 ${target} 建立项目地图，第一批 2 个模块。`, { cwd: root, runId: "adapter-v4-sized" });
assert(sizedResult.ok, "sized prompt should parse");
assert(sizedResult.input.batch_policy?.first_batch_size === 2, "user batch size should be parsed");

console.log("PASS auto-batched-adapter-v4");

function assert(condition, message) {
  if (!condition) {
    fs.writeFileSync(path.join(root, "runs/adapter-v4-last-failure.txt"), message);
    throw new Error(message);
  }
}
