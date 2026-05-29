import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/large-project-v2-large-low-entrypoint");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/large-project/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const gate = readJson(path.join(baseRunDir, "completeness-gate-report.json"));
assert(gate.scope_classification === "large_project", "large fixture did not classify as large_project");
assert(gate.large_project_strategy === "scope_narrowing_recommended", "large fixture missing large_project_strategy");
assert(!gate.blocking_gaps.some((gap) => gap.metric === "scope_is_large_project"), "large fixture blocked by size only");
assert(gate.blocking_gaps.some((gap) => gap.blocking_gap_kind === "quality_metric"), "large low-entrypoint fixture lacks quality_metric gap");
console.log("PASS large-project-gate-v2 large-low-entrypoint");

const sizeOnlyRunDir = cloneRun("size-only-blocked");
const gateFile = path.join(sizeOnlyRunDir, "completeness-gate-report.json");
const sizeOnlyGate = readJson(gateFile);
sizeOnlyGate.blocking_gaps = [{
  gap_code: "repository_index.incomplete",
  metric: "scope_is_large_project",
  actual: 1,
  target: 0,
  affected_consumer_agents: ["integration-inspector"]
}];
sizeOnlyGate.status = "incomplete_needs_scope_narrowing";
writeJson(gateFile, sizeOnlyGate);
expectFailure("node", ["scripts/validate-run.mjs", sizeOnlyRunDir], "large_project.blocked_by_size_only");
console.log("PASS large-project-gate-v2 size-only-blocked negative");

const qualityOkRunDir = cloneRun("large-but-quality-ok");
const qualityOkGateFile = path.join(qualityOkRunDir, "completeness-gate-report.json");
const qualityOkGate = readJson(qualityOkGateFile);
qualityOkGate.blocking_gaps = [];
qualityOkGate.status = "complete_enough_for_dispatch";
qualityOkGate.index_readiness = "dispatch_ready";
qualityOkGate.allowed_consumer_agents = ["code-surgeon", "integration-inspector", "customer-advocate"];
qualityOkGate.downstream_readiness_reasons = qualityOkGate.allowed_consumer_agents.map((agent) => ({
  consumer_agent: agent,
  readiness: "allowed",
  reason_codes: ["completeness_gate.dispatch_ready"],
  required_metrics: [],
  artifact_refs: ["completeness-gate-report.json#/status"],
  next_action: "dispatch_allowed"
}));
writeJson(qualityOkGateFile, qualityOkGate);
fs.rmSync(path.join(qualityOkRunDir, "human-gate-work-order.project-cartographer.json"), { force: true });
const qualityOkManifestFile = path.join(qualityOkRunDir, "project-cartographer-final-answer-manifest.json");
const qualityOkManifest = readJson(qualityOkManifestFile);
const humanGateClaimIds = new Set(["human_gate", "human_gate_summary", "human_gate_decisions", "recommended_next_action"]);
qualityOkManifest.allowed_claims = qualityOkManifest.allowed_claims.filter((claim) => !humanGateClaimIds.has(claim.claim_id));
writeJson(qualityOkManifestFile, qualityOkManifest);
const qualityOkBoundaryFile = path.join(qualityOkRunDir, "llm-synthesis-boundary.json");
const qualityOkBoundary = readJson(qualityOkBoundaryFile);
qualityOkBoundary.synthesized_items = qualityOkBoundary.synthesized_items.filter((item) => !humanGateClaimIds.has(String(item.item_id ?? "").replace(/^final-answer-claim:/, "")));
writeJson(qualityOkBoundaryFile, qualityOkBoundary);
execFileSync("node", ["scripts/validate-run.mjs", qualityOkRunDir], { cwd: root, stdio: "inherit" });
console.log("PASS large-project-gate-v2 large-but-quality-ok");

function cloneRun(name) {
  const runDir = path.join(root, "runs", `large-project-v2-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  return runDir;
}

function expectFailure(command, args, expected) {
  try {
    execFileSync(command, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message ?? ""}`;
    if (!combined.includes(expected)) {
      console.error(combined);
      throw new Error(`expected failure ${expected}`);
    }
    return;
  }
  throw new Error(`command should have failed with ${expected}`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
