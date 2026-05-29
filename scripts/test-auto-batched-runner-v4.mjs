import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = path.join(root, "runs/auto-batched-runner-v4");
const inputFile = path.join(root, "runs/auto-batched-runner-v4-input.json");
const target = path.join(root, "fixtures/sample-repo");

fs.rmSync(runDir, { recursive: true, force: true });
execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", "auto-batched-runner-v4", "--output", "runs/auto-batched-runner-v4-input.json"], {
  cwd: root,
  input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
  stdio: ["pipe", "inherit", "inherit"]
});
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });

const ledger = readJson(path.join(runDir, "batch-run-ledger.json"));
const events = ledger.events.map((event) => event.event_type);
assert(events.indexOf("project_inventory_completed") !== -1, "missing project inventory event");
assert(events.indexOf("batch_deep_index_completed") !== -1, "missing batch deep index event");
assert(events.indexOf("project_inventory_completed") < events.indexOf("batch_deep_index_completed"), "inventory must precede deep batch");
assert(ledger.first_batch_auto_run === true, "first batch should be auto-run");
assert(ledger.metrics.full_inventory_before_deep_rate === 1, "full inventory metric should be 1");
assert(ledger.metrics.auto_first_batch_execution_rate === 1, "auto first batch execution metric should be 1");

console.log("PASS auto-batched-runner-v4");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
