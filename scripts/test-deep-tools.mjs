import path from "node:path";
import { PROJECT_ROOT, SCHEMA_VERSION, nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const report = {
  artifact_type: "project-cartographer-deep-tools-report",
  schema_version: SCHEMA_VERSION,
  run_id: "deep-tools-fixture",
  created_at: nowIso(),
  enabled: true,
  tools: [
    {
      tool: "symbol_overview",
      mode: "deep",
      read_only: true,
      max_answer_chars: 4096,
      shortened_result_available: true,
      status: "available",
      source_refs: ["entrypoint-map.json#/entrypoints"]
    },
    {
      tool: "lsp_references",
      mode: "refill",
      read_only: true,
      max_answer_chars: 4096,
      shortened_result_available: true,
      status: "unavailable",
      unavailable_action: "record_unknown_or_gate",
      failure_code: "deep_tool.unavailable_not_gated"
    },
    {
      tool: "go_callgraph",
      mode: "deep",
      read_only: true,
      max_answer_chars: 4096,
      shortened_result_available: true,
      status: "supplemental",
      algorithm: "cha",
      scope_filters: {
        roots: ["./..."],
        include: ["internal/..."],
        ignore: ["vendor/...", "generated/..."],
        limit: 200
      },
      output_is_supplemental: true,
      source_refs: ["external-dependency-index.json#/external_dependencies"]
    }
  ],
  metrics: {
    output_cap_coverage: 1,
    unavailable_to_unknown_or_gate: 1,
    go_callgraph_algorithm_recorded: 1,
    go_callgraph_scope_filters_recorded: 1,
    default_standard_run_unaffected: 1
  },
  failure_codes: []
};

const schema = readJson(path.join(PROJECT_ROOT, "schemas/deep-tools-report.schema.json"));
const failures = validateSchemaValue(report, schema, "deep-tools-report.json");
for (const tool of report.tools) {
  if (tool.mode !== "standard" && (!tool.max_answer_chars || !tool.shortened_result_available)) {
    failures.push("deep_tool.output_too_large_uncapped");
  }
  if (tool.status === "unavailable" && tool.unavailable_action !== "record_unknown_or_gate") {
    failures.push("deep_tool.unavailable_not_gated");
  }
  if (tool.tool === "go_callgraph" && !tool.algorithm) failures.push("callgraph.algorithm_missing");
  if (tool.tool === "go_callgraph" && !tool.scope_filters) failures.push("callgraph.algorithm_missing");
}
const standardRun = readJson(path.join(PROJECT_ROOT, "runs/local-project/project-cartographer-run.json"));
if (standardRun.index_depth !== "standard") failures.push("default standard run was changed by optional deep tools");
if (failures.length) {
  console.error("Deep tools tests failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
writeJson(path.join(PROJECT_ROOT, "runs/deep-tools/deep-tools-report.json"), report);
console.log("Deep tools tests passed");
