import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixtureRoot = path.join(root, "fixtures/scope-overlap-project");
const inputPath = path.join(fixtureRoot, "input.json");
const baseRunDir = path.join(root, "runs/scope-recommendation-v3");

prepareOverlapFixture();
fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", inputPath, baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });

const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" });
fs.writeFileSync(summaryPath, rendered);
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const workOrder = readJson(path.join(baseRunDir, "human-gate-work-order.project-cartographer.json"));
assert(workOrder.scope_recommendation_strategy === "non_overlapping_top_n", "expected non_overlapping_top_n strategy");
assert(workOrder.scope_path_overlap_analysis?.top_n_has_parent_child_overlap === false, "top n should not overlap");
assert(workOrder.recommended_scope_paths.includes("frontend/desktop"), "expected specific child path recommendation");
assert(!workOrder.recommended_scope_paths.includes("frontend"), "parent path should be removed from top recommendations");
assert(workOrder.scope_path_overlap_analysis.removed_candidates.some((item) => item.path === "frontend" && item.selected_path === "frontend/desktop"), "expected removed parent candidate");
for (const scopePath of workOrder.recommended_scope_paths) {
  const impact = workOrder.scope_path_metric_impacts.find((item) => item.path === scopePath);
  assert(impact?.expected_metric_impacts?.length, `missing metric impact for ${scopePath}`);
  assert(impact?.impact_basis?.length, `missing impact basis for ${scopePath}`);
}
console.log("PASS scope-recommendation-v3 positive");

runRunNegative("missing-metric-impact", "scope_recommendation.metric_impact_missing", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.scope_path_metric_impacts = value.scope_path_metric_impacts.slice(1);
  writeJson(file, value);
});

runRunNegative("invalid-impact-basis", "scope_recommendation.metric_impact_basis_invalid", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.scope_path_metric_impacts[0].impact_basis[0].basis = "file_count_only";
  writeJson(file, value);
});

runRunNegative("unjustified-overlap", "scope_recommendation.unjustified_overlap", (runDir) => {
  const file = path.join(runDir, "human-gate-work-order.project-cartographer.json");
  const value = readJson(file);
  value.recommended_scope_paths = ["frontend/desktop", "frontend"];
  value.recommended_scope_path_rank_reasons = [
    value.recommended_scope_path_rank_reasons.find((item) => item.path === "frontend/desktop"),
    {
      path: "frontend",
      rank: 2,
      reasons: ["entrypoint_candidates_detected"],
      artifact_refs: ["entrypoint-map.json#/entrypoints"],
      source_refs: []
    }
  ];
  value.scope_path_metric_impacts = [
    value.scope_path_metric_impacts.find((item) => item.path === "frontend/desktop"),
    {
      path: "frontend",
      expected_metric_impacts: ["entrypoint_detection_rate"],
      impact_basis: [{
        basis: "entrypoint_candidate_count_gt_zero",
        candidate_count: 1,
        artifact_refs: ["entrypoint-map.json#/entrypoints"]
      }]
    }
  ];
  value.scope_recommendation_strategy = "non_overlapping_top_n";
  value.scope_path_overlap_analysis = {
    top_n_has_parent_child_overlap: true,
    overlap_pairs: [],
    removed_candidates: []
  };
  writeJson(file, value);
});

function prepareOverlapFixture() {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
  writeText("README.md", "# Scope overlap fixture\n");
  writeText("package.json", JSON.stringify({ scripts: { test: "true" }, dependencies: { express: "^4.0.0" } }, null, 2));
  writeText("frontend/package.json", JSON.stringify({ dependencies: { next: "^14.0.0" } }, null, 2));
  writeText("frontend/desktop/package.json", JSON.stringify({ dependencies: { next: "^14.0.0" } }, null, 2));
  writeText("frontend/desktop/src/pages/api/apply.ts", "export default function handler(req, res) { res.json({ ok: true }); }\n");
  writeText("frontend/desktop/src/types.ts", "export interface DesktopApplyRequest { workspace: string; appName: string }\n");
  writeText("controllers/apply.ts", "export function applyController(req, res) { return res.json({ status: 'queued' }); }\n");
  writeText("controllers/contracts.ts", "export interface ApplyContract { name: string; image: string }\n");
  writeText("service/account/server.ts", "import express from 'express'; const app = express(); app.post('/account/pay', (req, res) => res.json({ ok: true })); app.listen(3000);\n");
  writeJson(inputPath, {
    artifact_type: "project-cartographer-input",
    schema_version: "project-cartographer-v1",
    run_id: "fixture-scope-overlap",
    mode: "project_bootstrap",
    target: {
      target_type: "local_repo",
      path: "fixtures/scope-overlap-project",
      github_url: null,
      ref: null
    },
    scope: {
      scope_mode: "project_scope",
      scope_paths: [],
      base_ref: null,
      head_ref: null,
      prior_project_map_run: null
    },
    index: {
      requested_depth: "standard",
      allow_deep_index: true,
      max_candidate_source_files: 2,
      max_wall_clock_minutes: 60
    },
    consumer_agents: ["code-surgeon", "integration-inspector", "customer-advocate"],
    human_gate: {
      required_on_deep_index: true,
      required_on_scope_narrowing: true,
      timeout_minutes: 60,
      default_on_timeout: "inventory_only"
    },
    output: {
      run_dir: "runs/scope-recommendation-v3",
      final_answer_from_manifest_only: true
    }
  });
}

function runRunNegative(name, expected, mutate) {
  const runDir = path.join(root, "runs", `scope-recommendation-v3-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  mutate(runDir);
  expectFailure("node", ["scripts/validate-run.mjs", runDir], expected);
  console.log(`PASS scope-recommendation-v3 ${name} negative`);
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

function writeText(rel, text) {
  const file = path.join(fixtureRoot, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
