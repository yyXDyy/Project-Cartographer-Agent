import fs from "node:fs";
import path from "node:path";
import { AUTOPILOT_POLICY, SCHEMA_VERSION, readJson, slug, writeJson } from "./common.mjs";

const [, , rootRunDirArg, ...args] = process.argv;
if (!rootRunDirArg) {
  console.error("Usage: node scripts/create-input-from-atlas-next-batch.mjs <root-run-dir> --batch-id <batch-id> --output <batch-input.json>");
  process.exit(1);
}

const options = parseArgs(args);
if (!options.batchId || !options.output) {
  console.error("Usage: node scripts/create-input-from-atlas-next-batch.mjs <root-run-dir> --batch-id <batch-id> --output <batch-input.json>");
  process.exit(1);
}

const rootRunDir = path.resolve(rootRunDirArg);
const input = createInputFromAtlasNextBatch(rootRunDir, options.batchId);
writeJson(path.resolve(options.output), input);
console.log(`Created batch input: ${path.resolve(options.output)}`);

export function createInputFromAtlasNextBatch(rootRunDirValue, batchId) {
  const rootRunDirResolved = path.resolve(rootRunDirValue);
  const rootInput = readJson(path.join(rootRunDirResolved, "project-cartographer-input.json"));
  const atlas = readJson(path.join(rootRunDirResolved, "project-atlas.json"));
  const batchPlan = readJson(path.join(rootRunDirResolved, "module-batch-plan.json"));
  const reportPath = path.join(rootRunDirResolved, "autopilot-run-report.json");
  const report = fs.existsSync(reportPath) ? readJson(reportPath) : null;
  const completed = new Set(report?.batches?.map((batch) => batch.batch_id) ?? []);
  if (completed.has(batchId)) throw new Error(`autopilot.batch_already_completed: ${batchId}`);

  const nextBatches = [
    ...(atlas.next_batch_recommendations ?? []),
    ...(batchPlan.next_batches ?? [])
  ];
  const batch = nextBatches.find((candidate) => candidate.batch_id === batchId)
    ?? nextBatches.find((candidate) => !completed.has(candidate.batch_id));
  if (!batch || !(batch.paths ?? []).length) throw new Error(`autopilot.next_batch_not_found: ${batchId}`);

  const targetProject = atlas.target_project ?? rootInput.target?.path;
  const paths = [...new Set((batch.paths ?? []).map((item) => String(item).replace(/^\.\//, "").replace(/\/+$/g, "")).filter(Boolean))];
  return {
    artifact_type: "project-cartographer-input",
    schema_version: SCHEMA_VERSION,
    run_id: `${rootInput.run_id}-${slug(batch.batch_id)}`,
    mode: "path_bootstrap",
    target: rootInput.target?.target_type === "github_repo"
      ? rootInput.target
      : {
          target_type: "local_repo",
          path: targetProject,
          github_url: null,
          ref: null
        },
    scope: {
      scope_mode: "explicit_path_scope",
      scope_paths: paths,
      base_ref: rootInput.scope?.base_ref ?? null,
      head_ref: rootInput.scope?.head_ref ?? null,
      prior_project_map_run: rootRunDirResolved
    },
    index: {
      ...(rootInput.index ?? {}),
      requested_depth: "deep",
      allow_deep_index: true
    },
    consumer_agents: rootInput.consumer_agents ?? ["code-surgeon", "integration-inspector", "customer-advocate"],
    autopilot_policy: {
      enabled: false,
      disabled_reason: "batch_continuation_input",
      policy_ref: "policies/autopilot-policy.json#/"
    },
    batch_policy: {
      auto_run_first_batch: false,
      selection_strategy: "autopilot_next_batch"
    },
    atlas_policy: {
      enabled: true,
      whole_project_inventory_required: false,
      unscanned_module_status: "not_in_scope"
    },
    human_gate: rootInput.human_gate ?? {
      required_on_deep_index: true,
      required_on_scope_narrowing: true,
      timeout_minutes: 60,
      default_on_timeout: "inventory_only"
    },
    continuation: {
      root_run_dir: rootRunDirResolved,
      batch_id: batch.batch_id,
      merge_back_to_root_atlas: AUTOPILOT_POLICY.merge_back_to_root_atlas,
      source_next_batch_ref: `project-atlas.json#/next_batch_recommendations/${Math.max(0, (atlas.next_batch_recommendations ?? []).findIndex((candidate) => candidate.batch_id === batch.batch_id))}`
    },
    output: {
      run_dir: path.join(rootRunDirResolved, "batches", batch.batch_id),
      final_answer_from_manifest_only: true
    }
  };
}

function parseArgs(values) {
  const options = {};
  for (let i = 0; i < values.length; i += 1) {
    const arg = values[i];
    if (arg === "--batch-id") options.batchId = values[++i];
    else if (arg.startsWith("--batch-id=")) options.batchId = arg.slice("--batch-id=".length);
    else if (arg === "--output") options.output = values[++i];
    else if (arg.startsWith("--output=")) options.output = arg.slice("--output=".length);
  }
  return options;
}
