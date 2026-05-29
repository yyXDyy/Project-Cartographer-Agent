import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/common-handoff-interface-v48");
const inputFile = path.join(root, "runs/common-handoff-interface-v48-input.json");
const target = path.join(root, "fixtures/sample-repo");

prepareRun("common-handoff-interface-v48", runDir, inputFile, target);

const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
assert(packet.common_handoff_interface.status === "ready", "common handoff interface should be ready");
assert(packet.map_build_status === "common_handoff_interface_ready", "map build status should reflect common interface readiness");
assert(packet.common_handoff_interface.ready_for.includes("integration-inspector"), "graybox agent should be ready");
assert(packet.common_handoff_interface.ready_for.includes("code-surgeon"), "whitebox agent should be ready");
for (const ref of Object.values(packet.common_handoff_interface.primary_artifact_refs ?? {})) {
  assert(fs.existsSync(path.join(runDir, String(ref).split("#")[0])), `primary ref missing: ${ref}`);
}
assert(packet.metrics.common_handoff_interface_ready_rate === 1, "common interface metric should pass");
assert(packet.metrics.graybox_common_interface_ref_rate === 1, "graybox ref metric should pass");
assert(packet.metrics.whitebox_common_interface_ref_rate === 1, "whitebox ref metric should pass");

console.log("PASS common-handoff-interface-v48");

function prepareRun(runId, runDirValue, inputFileValue, targetValue) {
  fs.rmSync(runDirValue, { recursive: true, force: true });
  execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", runId, "--output", path.relative(root, inputFileValue)], {
    cwd: root,
    input: `请用 Project Cartographer Agent 为 ${targetValue} 建立项目地图。`,
    stdio: ["pipe", "inherit", "inherit"]
  });
  execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFileValue, runDirValue], { cwd: root, stdio: "inherit" });
  execFileSync("node", ["scripts/validate-run.mjs", runDirValue], { cwd: root, stdio: "inherit" });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
