import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const policy = JSON.parse(fs.readFileSync(path.join(root, "policies/project-cartographer-policy.json"), "utf8"));
prepareGeneratedGitRepo();
prepareGeneratedLargeProject();
const tests = [
  {
    name: "local-project",
    input: "fixtures/local-project/input.json",
    runDir: "runs/local-project",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir, "--print-metrics"], { cwd: root, stdio: "inherit" });
      const summary = path.join(root, runDir, "final-answer-summary.md");
      const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
      fs.writeFileSync(summary, rendered);
      execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summary], { cwd: root, stdio: "inherit" });
      const sourceMap = JSON.parse(fs.readFileSync(path.join(root, runDir, "project-cartographer-source-map.json"), "utf8"));
      const entrypoints = JSON.parse(fs.readFileSync(path.join(root, runDir, "entrypoint-map.json"), "utf8"));
      if (!sourceMap.source_refs.some((source) => source.evidence_type === "ast")) throw new Error("parser seed did not produce ast source refs");
      if (!entrypoints.entrypoints.some((entrypoint) => entrypoint.confidence >= 0.85)) throw new Error("parser seed did not enrich entrypoint confidence");
      if (sourceMap.source_refs.some((source) => source.path.startsWith("runs/"))) throw new Error("generated run artifacts leaked into source map");
      for (const name of ["whitebox-context-admission.json", "graybox-context-admission.json", "blackbox-context-admission.json"]) {
        const admission = JSON.parse(fs.readFileSync(path.join(root, runDir, name), "utf8"));
        if (admission.decision !== "accepted") throw new Error(`${name} did not accept complete local context`);
      }
    }
  },
  {
    name: "path-scope",
    input: "fixtures/path-scope/input.json",
    runDir: "runs/path-scope",
    shouldPass: true,
    extra: (runDir) => execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" })
  },
  {
    name: "deep-project",
    input: "fixtures/deep-project/input.json",
    runDir: "runs/deep-project",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
      const commands = JSON.parse(fs.readFileSync(path.join(root, runDir, "project-cartographer-command-summary.json"), "utf8"));
      const steps = new Set(commands.commands.map((command) => command.logical_step));
      for (const step of ["cmd.deep.001", "cmd.deep.002", "cmd.deep.003", "cmd.deep.004", "cmd.deep.005", "cmd.deep.006"]) {
        if (!steps.has(step)) throw new Error(`deep fixture missing ${step}`);
      }
      const entrypoints = JSON.parse(fs.readFileSync(path.join(root, runDir, "entrypoint-map.json"), "utf8"));
      const dependencies = JSON.parse(fs.readFileSync(path.join(root, runDir, "external-dependency-index.json"), "utf8"));
      const tests = JSON.parse(fs.readFileSync(path.join(root, runDir, "test-asset-index.json"), "utf8"));
      if (!entrypoints.entrypoints.some((entrypoint) => entrypoint.route_source === "route_table_parser")) throw new Error("deep fixture did not enrich route table entrypoints");
      if (!dependencies.external_dependencies.some((dependency) => dependency.source_kind === "manifest_dependency" && dependency.version)) throw new Error("deep fixture did not enrich dependency graph");
      if (!tests.test_assets.some((test) => test.runner_command)) throw new Error("deep fixture did not enrich test runner commands");
      const graybox = JSON.parse(fs.readFileSync(path.join(root, runDir, "graybox-context-view.json"), "utf8"));
      if (!graybox.deep_enrichment || !graybox.deep_enrichment.consumer_ref_enrichment.length) throw new Error("deep fixture did not enrich graybox consumer view");
    }
  },
  {
    name: "deep-unknown-project",
    input: "fixtures/deep-unknown-project/input.json",
    runDir: "runs/deep-unknown-project",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
      const unknownReport = JSON.parse(fs.readFileSync(path.join(root, runDir, "unknown-region-report.json"), "utf8"));
      const targeted = unknownReport.unknown_regions.filter((unknown) => ["high", "blocking"].includes(unknown.estimated_impact));
      if (!targeted.length) throw new Error("deep unknown fixture did not produce high-impact unknown");
      if (!targeted.every((unknown) => unknown.deep_resolution_status === "targeted_read_completed" && unknown.source_refs.length)) throw new Error("deep unknown fixture did not targeted-read high-impact unknowns");
      const graybox = JSON.parse(fs.readFileSync(path.join(root, runDir, "graybox-context-view.json"), "utf8"));
      if (!graybox.deep_enrichment?.targeted_unknown_read_refs?.length) throw new Error("deep unknown fixture did not expose targeted unknown refs in consumer view");
    }
  },
  {
    name: "inventory-only",
    input: "fixtures/inventory-only/input.json",
    runDir: "runs/inventory-only",
    shouldPass: true,
    extra: (runDir) => execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" })
  },
  {
    name: "github-scope",
    input: "fixtures/github-scope/input.json",
    runDir: "runs/github-scope",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
      const audit = JSON.parse(fs.readFileSync(path.join(root, runDir, "github-mutation-audit.json"), "utf8"));
      if (audit.status !== "passed") throw new Error("github mutation audit did not pass");
      const cache = JSON.parse(fs.readFileSync(path.join(root, runDir, "repository-cache-manifest.json"), "utf8"));
      if (!cache.cache_key?.startsWith("github:")) throw new Error("github cache manifest missing stable cache key");
      if (!cache.scope_hash?.startsWith("sha256:")) throw new Error("github cache manifest missing scope hash");
      if (!cache.resolved_commit || cache.resolved_commit === "unknown") throw new Error("github cache manifest missing resolved commit");
      if (cache.read_only !== true) throw new Error("github cache manifest must be read-only");
    }
  },
  {
    name: "human-gate",
    input: "fixtures/human-gate/input.json",
    runDir: "runs/human-gate",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
      const gate = JSON.parse(fs.readFileSync(path.join(root, runDir, "human-gate-work-order.project-cartographer.json"), "utf8"));
      if (gate.severity !== "gate_required") throw new Error("human-gate fixture did not produce gate_required work order");
      const admission = JSON.parse(fs.readFileSync(path.join(root, runDir, "graybox-context-admission.json"), "utf8"));
      if (admission.decision !== "deepen_index_for_scope") throw new Error("human-gate fixture did not require context refill");
    }
  },
  {
    name: "large-project",
    input: "fixtures/large-project/input.json",
    runDir: "runs/large-project",
    shouldPass: true,
    extra: (runDir) => {
      execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
      const gate = JSON.parse(fs.readFileSync(path.join(root, runDir, "completeness-gate-report.json"), "utf8"));
      if (gate.status !== "incomplete_needs_scope_narrowing") throw new Error("large-project fixture did not require scope narrowing");
      if (gate.scope_classification !== "large_project") throw new Error("large-project fixture did not classify as large_project");
      if (!gate.large_project_strategy) throw new Error("large-project fixture did not expose large_project_strategy");
      if (gate.blocking_gaps.some((gap) => gap.metric === "scope_is_large_project")) throw new Error("large-project fixture still blocks by size only");
      if (gate.allowed_consumer_agents.length) throw new Error("large-project fixture allowed downstream dispatch");
      const workOrder = JSON.parse(fs.readFileSync(path.join(root, runDir, "human-gate-work-order.project-cartographer.json"), "utf8"));
      if (workOrder.blocking_metrics.some((metric) => metric.metric === "scope_is_large_project")) throw new Error("large-project Human Gate still exposes scope_is_large_project");
      const summary = path.join(root, runDir, "final-answer-summary.md");
      const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
      fs.writeFileSync(summary, rendered);
      execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summary], { cwd: root, stdio: "inherit" });
    }
  },
  {
    name: "deterministic-audit",
    input: null,
    runDir: "runs/local-project-audit",
    shouldPass: true,
    setupOnly: true,
    extra: () => {
      execFileSync("node", ["scripts/deterministic-audit.mjs", "runs/local-project", "runs/local-project-audit"], { cwd: root, stdio: "inherit" });
      const report = JSON.parse(fs.readFileSync(path.join(root, "runs/local-project-audit/deterministic-audit-report.json"), "utf8"));
      if (report.status !== "passed") throw new Error("deterministic audit did not pass");
    }
  },
  {
    name: "refill",
    input: null,
    runDir: "runs/refill",
    shouldPass: true,
    setupOnly: true,
    extra: () => {
      execFileSync("node", ["scripts/run-refill-scope.mjs", "runs/local-project", "fixtures/refill/request.json", "runs/refill"], { cwd: root, stdio: "inherit" });
      const response = JSON.parse(fs.readFileSync(path.join(root, "runs/refill/project-cartographer-refill-response.json"), "utf8"));
      if (response.status !== "refilled") throw new Error("refill did not produce refilled status");
      const diff = JSON.parse(fs.readFileSync(path.join(root, "runs/refill/project-cartographer-refill-diff.json"), "utf8"));
      if (!Array.isArray(diff.changed_artifacts)) throw new Error("refill did not produce changed_artifacts diff");
      if (!diff.item_diffs?.modules || !diff.item_diffs?.entrypoints || !diff.item_diffs?.contract_sources) throw new Error("refill did not produce semantic item_diffs");
      const itemChangeCount = Object.values(diff.item_diffs).reduce((sum, bucket) => sum + bucket.added.length + bucket.removed.length + bucket.changed.length, 0);
      if (itemChangeCount === 0) throw new Error("refill semantic item_diffs did not record any item-level changes");
      execFileSync("node", ["scripts/validate-run.mjs", "runs/refill"], { cwd: root, stdio: "inherit" });
    }
  },
  {
    name: "cross-run-map-diff",
    input: null,
    runDir: "runs/local-to-refill-map-diff.json",
    shouldPass: true,
    setupOnly: true,
    extra: () => {
      execFileSync("node", ["scripts/diff-project-map.mjs", "runs/local-project", "runs/refill", "runs/local-to-refill-map-diff.json"], { cwd: root, stdio: "inherit" });
      const schema = JSON.parse(fs.readFileSync(path.join(root, "schemas/project-map-diff.schema.json"), "utf8"));
      const diff = JSON.parse(fs.readFileSync(path.join(root, "runs/local-to-refill-map-diff.json"), "utf8"));
      if (diff.artifact_type !== "project-cartographer-map-diff") throw new Error("cross-run map diff artifact type mismatch");
      if (!diff.summary || diff.summary.item_change_count <= 0) throw new Error("cross-run map diff did not record item-level changes");
      if (!diff.item_diffs?.modules || !diff.item_diffs?.contract_sources) throw new Error("cross-run map diff missing semantic buckets");
      if (!schema.required.every((field) => field in diff)) throw new Error("cross-run map diff does not satisfy required schema fields");
    }
  },
  {
    name: "missing-target",
    input: "fixtures/missing-target/input.json",
    runDir: "runs/missing-target",
    shouldPass: false,
    expected: "scope_admission.scope_missing"
  },
  {
    name: "diff-without-prior-map",
    input: "fixtures/diff-without-prior-map/input.json",
    runDir: "runs/diff-without-prior-map",
    shouldPass: false,
    expected: "scope_admission.diff_without_prior_map"
  },
  {
    name: "manifest-disabled",
    input: "fixtures/manifest-disabled/input.json",
    runDir: "runs/manifest-disabled",
    shouldPass: false,
    expected: "final_answer.manifest_required"
  }
];

for (const test of tests) {
  fs.rmSync(path.join(root, test.runDir), { recursive: true, force: true });
  try {
    if (test.setupOnly) {
      test.extra?.(test.runDir);
      console.log(`PASS ${test.name}`);
      continue;
    }
    const output = execFileSync("node", ["scripts/run-project-cartographer.mjs", test.input, test.runDir], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    if (!test.shouldPass) throw new Error(`${test.name} should have failed but passed: ${output}`);
    test.extra?.(test.runDir);
    console.log(`PASS ${test.name}`);
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message ?? ""}`;
    if (test.shouldPass) {
      console.error(combined);
      throw error;
    }
    if (!combined.includes(test.expected)) {
      console.error(combined);
      throw new Error(`${test.name} failed without expected code ${test.expected}`);
    }
    console.log(`PASS ${test.name} negative`);
  }
}

runMutationNegative("unresolved-consumer-ref", "consumer_view.ref_unresolved", (runDir) => {
  const file = path.join(runDir, "graybox-context-view.json");
  const view = JSON.parse(fs.readFileSync(file, "utf8"));
  view.map_artifact_refs.push("missing-artifact.json#/");
  fs.writeFileSync(file, `${JSON.stringify(view, null, 2)}\n`);
});

runMutationNegative("confidence-without-source-ref", "confidence.source_ref_missing", (runDir) => {
  const file = path.join(runDir, "module-map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  map.modules[0].source_refs = [];
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("missing-command-ref", "command_ref.unresolved", (runDir) => {
  const file = path.join(runDir, "project-cartographer-source-map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  map.source_refs[0].command_ref = "cmd-does-not-exist";
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("missing-source-ref", "source_ref.unresolved", (runDir) => {
  const file = path.join(runDir, "project-cartographer-search-trace.json");
  const trace = JSON.parse(fs.readFileSync(file, "utf8"));
  trace.searches[0].selected_source_refs.push("src-does-not-exist");
  fs.writeFileSync(file, `${JSON.stringify(trace, null, 2)}\n`);
});

runMutationNegative("search-only-overclaimed-read", "source_ref.overclaimed_read", (runDir) => {
  const sourceFile = path.join(runDir, "project-cartographer-source-map.json");
  const sourceMap = JSON.parse(fs.readFileSync(sourceFile, "utf8"));
  const trace = JSON.parse(fs.readFileSync(path.join(runDir, "project-cartographer-search-trace.json"), "utf8"));
  const selected = trace.searches[0].selected_source_refs[0];
  const source = sourceMap.source_refs.find((item) => item.source_ref_id === selected);
  source.evidence_type = "source_read";
  fs.writeFileSync(sourceFile, `${JSON.stringify(sourceMap, null, 2)}\n`);
});

runMutationNegative("github-mutation-attempt", "github_scope.remote_mutation_attempted", (runDir) => {
  const file = path.join(runDir, "github-mutation-audit.json");
  const audit = JSON.parse(fs.readFileSync(file, "utf8"));
  audit.status = "failed";
  audit.attempted_mutations = ["cmd-999"];
  audit.failure_codes = ["github_scope.remote_mutation_attempted"];
  fs.writeFileSync(file, `${JSON.stringify(audit, null, 2)}\n`);
}, "runs/github-scope");

runMutationNegative("missing-cache-key", "cache.key_missing", (runDir) => {
  const file = path.join(runDir, "repository-cache-manifest.json");
  const cache = JSON.parse(fs.readFileSync(file, "utf8"));
  delete cache.cache_key;
  fs.writeFileSync(file, `${JSON.stringify(cache, null, 2)}\n`);
}, "runs/github-scope");

runMutationNegative("metric-drift", "metric mismatch", (runDir) => {
  const file = path.join(runDir, "completeness-gate-report.json");
  const gate = JSON.parse(fs.readFileSync(file, "utf8"));
  gate.metrics.repository_index_coverage_rate = 0.1234;
  fs.writeFileSync(file, `${JSON.stringify(gate, null, 2)}\n`);
});

runMutationNegative("missing-created-at", "artifact.created_at_missing", (runDir) => {
  const file = path.join(runDir, "module-map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  delete map.created_at;
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("missing-standard-step", "command_protocol.missing_step: cmd.index.001", (runDir) => {
  const file = path.join(runDir, "project-cartographer-command-summary.json");
  const summary = JSON.parse(fs.readFileSync(file, "utf8"));
  summary.commands = summary.commands.filter((command) => command.logical_step !== "cmd.index.001");
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
});

runMutationNegative("missing-required-artifact", "missing artifact: repository-index.json", (runDir) => {
  fs.rmSync(path.join(runDir, "repository-index.json"), { force: true });
});

runMutationNegative("consumer-before-index", "repository_index.incomplete: consumer views emitted before repository index and unknown report", (runDir) => {
  fs.rmSync(path.join(runDir, "repository-index.json"), { force: true });
  fs.rmSync(path.join(runDir, "unknown-region-report.json"), { force: true });
});

runMutationNegative("gate-dispatch-not-stopped", "human_gate.dispatch_not_stopped", (runDir) => {
  const gateFile = path.join(runDir, "completeness-gate-report.json");
  const gate = JSON.parse(fs.readFileSync(gateFile, "utf8"));
  gate.allowed_consumer_agents = ["integration-inspector"];
  fs.writeFileSync(gateFile, `${JSON.stringify(gate, null, 2)}\n`);
  const admissionFile = path.join(runDir, "graybox-context-admission.json");
  const admission = JSON.parse(fs.readFileSync(admissionFile, "utf8"));
  admission.decision = "accepted";
  admission.failure_codes = [];
  fs.writeFileSync(admissionFile, `${JSON.stringify(admission, null, 2)}\n`);
}, "runs/human-gate");

runMutationNegative("missing-context-admission", "missing artifact: graybox-context-admission.json", (runDir) => {
  fs.rmSync(path.join(runDir, "graybox-context-admission.json"), { force: true });
});

runMutationNegative("missing-downstream-handoff", "downstream_handoff.missing_artifact: integration-inspector -> graybox-context-admission.template.json", (runDir) => {
  fs.rmSync(path.join(runDir, "graybox-context-admission.template.json"), { force: true });
});

runMutationNegative("confidence-out-of-range", "confidence.range_invalid", (runDir) => {
  const file = path.join(runDir, "entrypoint-map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  map.entrypoints[0].confidence = 1.5;
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("schema-invalid-module-type", "must be one of service, app, package, library, infra, unknown", (runDir) => {
  const file = path.join(runDir, "module-map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  map.modules[0].module_type = "mystery-box";
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("schema-missing-context-selection", "missing required field selected_modules", (runDir) => {
  const file = path.join(runDir, "graybox-context-view.json");
  const view = JSON.parse(fs.readFileSync(file, "utf8"));
  delete view.selected_modules;
  fs.writeFileSync(file, `${JSON.stringify(view, null, 2)}\n`);
});

runMutationNegative("schema-missing-contract-consumers", "missing required field consumer_agents", (runDir) => {
  const file = path.join(runDir, "contract-source-index.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8"));
  delete map.contract_sources[0].consumer_agents;
  fs.writeFileSync(file, `${JSON.stringify(map, null, 2)}\n`);
});

runMutationNegative("selected-entrypoint-unresolved", "consumer_view.entrypoint_ref_unresolved", (runDir) => {
  const file = path.join(runDir, "graybox-context-view.json");
  const view = JSON.parse(fs.readFileSync(file, "utf8"));
  view.selected_entrypoints.push("entrypoint:does-not-exist");
  fs.writeFileSync(file, `${JSON.stringify(view, null, 2)}\n`);
});

runMutationNegative("map-budget-missing-rank-reason", "map_rank.rank_reason_missing", (runDir) => {
  const file = path.join(runDir, "map-budget-report.json");
  const report = JSON.parse(fs.readFileSync(file, "utf8"));
  report.ranked_items[0].rank_reasons = [];
  report.metrics.rank_reason_coverage = 0;
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
});

runMutationNegative("llm-synthesis-missing-artifact-ref", "llm_synthesis.artifact_ref_missing", (runDir) => {
  const file = path.join(runDir, "llm-synthesis-boundary.json");
  const boundary = JSON.parse(fs.readFileSync(file, "utf8"));
  boundary.synthesized_items[0].input_artifact_refs = [];
  boundary.metrics.synthesized_item_artifact_ref_coverage = 0;
  fs.writeFileSync(file, `${JSON.stringify(boundary, null, 2)}\n`);
});

runMutationNegative("parser-quality-hidden-failure", "parser_quality.hidden_failure", (runDir) => {
  const file = path.join(runDir, "parser-quality-report.json");
  const report = JSON.parse(fs.readFileSync(file, "utf8"));
  report.language_reports[0].metrics.hidden_parser_failure_count = 1;
  report.metrics.hidden_parser_failure_count = 1;
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
});

runMutationNegative("parser-quality-fixture-metric-drift", "metric.drift: parser-quality precision", (runDir) => {
  const file = path.join(runDir, "parser-quality-report.json");
  const report = JSON.parse(fs.readFileSync(file, "utf8"));
  report.fixture_reports[0].precision = 0;
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
});

runMutationNegative("missing-deep-step", "command_protocol.missing_deep_step", (runDir) => {
  const file = path.join(runDir, "project-cartographer-command-summary.json");
  const summary = JSON.parse(fs.readFileSync(file, "utf8"));
  summary.commands = summary.commands.filter((command) => command.logical_step !== "cmd.deep.006");
  fs.writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
}, "runs/deep-project");

runMutationNegative("missing-deep-enrichment", "parser.coverage_low", (runDir) => {
  const file = path.join(runDir, "graybox-context-view.json");
  const view = JSON.parse(fs.readFileSync(file, "utf8"));
  delete view.deep_enrichment;
  fs.writeFileSync(file, `${JSON.stringify(view, null, 2)}\n`);
}, "runs/deep-project");

runMutationNegative("missing-refill-item-diff", "refill.item_diff_missing", (runDir) => {
  const file = path.join(runDir, "project-cartographer-refill-diff.json");
  const diff = JSON.parse(fs.readFileSync(file, "utf8"));
  diff.item_diffs.modules.added = [];
  diff.item_diffs.modules.removed = [];
  diff.item_diffs.modules.changed = [];
  fs.writeFileSync(file, `${JSON.stringify(diff, null, 2)}\n`);
}, "runs/refill");

runMutationNegative("missing-refill-item-ref", "refill.item_ref_missing", (runDir) => {
  const file = path.join(runDir, "project-cartographer-refill-diff.json");
  const diff = JSON.parse(fs.readFileSync(file, "utf8"));
  const bucket = Object.values(diff.item_diffs).find((candidate) => candidate.changed.length || candidate.added.length || candidate.removed.length);
  if (!bucket) throw new Error("missing-refill-item-ref mutation needs at least one semantic diff item");
  if (bucket.changed.length) delete bucket.changed[0].current_ref;
  else if (bucket.added.length) delete bucket.added[0].current_ref;
  else delete bucket.removed[0].prior_ref;
  fs.writeFileSync(file, `${JSON.stringify(diff, null, 2)}\n`);
}, "runs/refill");

const overclaimSummary = path.join(root, "runs/local-project/final-answer-overclaim.md");
const policyForbiddenPhrase = policy.forbidden_final_answer_phrases.find((phrase) => phrase === "release ready") ?? policy.forbidden_final_answer_phrases[0];
fs.writeFileSync(overclaimSummary, `${policyForbiddenPhrase}\n${fs.readFileSync(path.join(root, "runs/local-project/final-answer-summary.md"), "utf8")}\n`);
expectCommandFailure("final-answer-overclaim", "final_answer.project_overclaim", () => {
  execFileSync("node", ["scripts/validate-final-answer-summary.mjs", "runs/local-project", overclaimSummary], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
});

const hiddenUnknownSummary = path.join(root, "runs/human-gate/final-answer-hidden-unknown.md");
const hiddenUnknownIds = JSON.parse(fs.readFileSync(path.join(root, "runs/human-gate/unknown-region-report.json"), "utf8")).unknown_regions.map((unknown) => unknown.unknown_id);
let hiddenUnknownText = execFileSync("node", ["scripts/render-final-answer-summary.mjs", "runs/human-gate"], { cwd: root, encoding: "utf8" })
  .replace(/## Unknown Regions[\s\S]*?## Trace/, "## Unknown Regions\n\n- none\n\n## Trace");
for (const unknownId of hiddenUnknownIds) hiddenUnknownText = hiddenUnknownText.replaceAll(unknownId, "hidden-unknown-id");
fs.writeFileSync(hiddenUnknownSummary, hiddenUnknownText);
expectCommandFailure("hidden-unknown", "unknown_region.hidden", () => {
  execFileSync("node", ["scripts/validate-final-answer-summary.mjs", "runs/human-gate", hiddenUnknownSummary], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
});

runFinalAnswerMutationNegative("final-answer-manifest-allowed-boundary-veto", "final_answer.synthesis_boundary_veto", (runDir) => {
  const boundaryFile = path.join(runDir, "llm-synthesis-boundary.json");
  const boundary = JSON.parse(fs.readFileSync(boundaryFile, "utf8"));
  const item = boundary.synthesized_items.find((candidate) => candidate.item_id === "final-answer-claim:scope_verdict");
  item.allowed_final_answer_claim = false;
  fs.writeFileSync(boundaryFile, `${JSON.stringify(boundary, null, 2)}\n`);
  const manifest = JSON.parse(fs.readFileSync(path.join(runDir, "project-cartographer-final-answer-manifest.json"), "utf8"));
  const claim = manifest.allowed_claims.find((candidate) => candidate.claim_id === "scope_verdict");
  fs.writeFileSync(path.join(runDir, "final-answer-summary.md"), `# mutated\n\n${claim.text}\n`);
});

runFinalAnswerMutationNegative("final-answer-boundary-allowed-manifest-veto", "final_answer.synthesis_boundary_veto", (runDir) => {
  const boundaryFile = path.join(runDir, "llm-synthesis-boundary.json");
  const boundary = JSON.parse(fs.readFileSync(boundaryFile, "utf8"));
  boundary.synthesized_items.push({
    item_id: "final-answer-claim:not-in-manifest",
    field: "project-cartographer-final-answer-manifest.json#/allowed_claims/999/text",
    synthesis_kind: "final_answer_summary",
    input_artifact_refs: ["scope-admission.json#/"],
    source_refs: boundary.synthesized_items[0].source_refs,
    confidence: 0.8,
    unknown_refs: [],
    allowed_final_answer_claim: true
  });
  fs.writeFileSync(boundaryFile, `${JSON.stringify(boundary, null, 2)}\n`);
  fs.writeFileSync(path.join(runDir, "final-answer-summary.md"), "# mutated\n\n");
});

runFinalAnswerMutationNegative("final-answer-claim-lacks-both-refs", "final_answer.synthesis_boundary_veto", (runDir) => {
  const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
  fs.writeFileSync(path.join(runDir, "final-answer-summary.md"), `${rendered}\n- claim=not-in-manifest Unmanifested final claim.\n`);
});

runProjectMutationNegative("failure-code-registry-missing-required-code", "failure code registry missing required code: repository_index.incomplete", () => {
  const file = path.join(root, "policies/failure-codes.json");
  const registry = JSON.parse(fs.readFileSync(file, "utf8"));
  registry.failure_codes = registry.failure_codes.filter((entry) => entry.code !== "repository_index.incomplete");
  fs.writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`);
}, () => {
  execFileSync("node", ["scripts/validate-project.mjs"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
});

function prepareGeneratedGitRepo() {
  const repo = path.join(root, "fixtures/generated-git-repo");
  fs.rmSync(repo, { recursive: true, force: true });
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.writeFileSync(path.join(repo, "README.md"), "# Generated Git Repo\n");
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "generated-git-repo" }, null, 2));
  fs.writeFileSync(path.join(repo, "src/server.js"), "export function handler(req, res) { res.end('ok'); }\n");
  execFileSync("git", ["init", "-b", "main"], { cwd: repo, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: repo, stdio: "ignore" });
  execFileSync("git", ["-c", "user.name=Project Cartographer", "-c", "user.email=cartographer@example.invalid", "commit", "-m", "fixture"], { cwd: repo, stdio: "ignore" });
}

function prepareGeneratedLargeProject() {
  const repo = path.join(root, "fixtures/generated-large-project");
  fs.rmSync(repo, { recursive: true, force: true });
  fs.mkdirSync(repo, { recursive: true });
  fs.writeFileSync(path.join(repo, "README.md"), "# Generated Large Project\n");
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "generated-large-project" }, null, 2));
  for (let index = 1; index <= 16; index += 1) {
    const serviceDir = path.join(repo, "services", `service-${String(index).padStart(2, "0")}`);
    fs.mkdirSync(serviceDir, { recursive: true });
    fs.writeFileSync(path.join(serviceDir, "package.json"), JSON.stringify({ name: `service-${index}` }, null, 2));
    fs.writeFileSync(path.join(serviceDir, "server.ts"), `export function handler${index}(req, res) { res.end('service-${index}'); }\n`);
    fs.writeFileSync(path.join(serviceDir, "server.test.ts"), `test('service-${index}', () => expect(true).toBe(true));\n`);
  }
  execFileSync("git", ["init", "-b", "main"], { cwd: repo, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: repo, stdio: "ignore" });
  execFileSync("git", ["-c", "user.name=Project Cartographer", "-c", "user.email=cartographer@example.invalid", "commit", "-m", "large fixture"], { cwd: repo, stdio: "ignore" });
}

function runMutationNegative(name, expected, mutate, sourceRun = "runs/local-project") {
  const runDir = path.join(root, `runs/${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.mkdirSync(runDir, { recursive: true });
  for (const item of fs.readdirSync(path.join(root, sourceRun))) {
    const src = path.join(root, sourceRun, item);
    const dst = path.join(runDir, item);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, dst);
  }
  mutate(runDir);
  expectCommandFailure(name, expected, () => {
    execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  });
}

function runFinalAnswerMutationNegative(name, expected, mutate, sourceRun = "runs/local-project") {
  const runDir = path.join(root, `runs/${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.mkdirSync(runDir, { recursive: true });
  for (const item of fs.readdirSync(path.join(root, sourceRun))) {
    const src = path.join(root, sourceRun, item);
    const dst = path.join(runDir, item);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, dst);
  }
  mutate(runDir);
  expectCommandFailure(name, expected, () => {
    execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, path.join(runDir, "final-answer-summary.md")], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  });
}

function expectCommandFailure(name, expected, fn) {
  try {
    fn();
    throw new Error(`${name} should have failed but passed`);
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}\n${error.message ?? ""}`;
    if (!combined.includes(expected)) {
      console.error(combined);
      throw new Error(`${name} failed without expected code ${expected}`);
    }
    console.log(`PASS ${name} negative`);
  }
}

function runProjectMutationNegative(name, expected, mutate, command) {
  const backups = new Map();
  for (const rel of ["policies/failure-codes.json"]) {
    const file = path.join(root, rel);
    backups.set(file, fs.readFileSync(file, "utf8"));
  }
  try {
    mutate();
    expectCommandFailure(name, expected, command);
  } finally {
    for (const [file, text] of backups.entries()) fs.writeFileSync(file, text);
  }
}
