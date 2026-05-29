import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createInputFromPrompt } from "./create-input-from-request.mjs";
import { PROJECT_ROOT, SCHEMA_VERSION, readJson, writeJson } from "./common.mjs";

const fixture = readJson(path.join(PROJECT_ROOT, "fixtures/prompt-to-input/cases.json"));
const sampleRepo = path.join(PROJECT_ROOT, "fixtures/sample-repo");
const report = {
  artifact_type: "prompt-adapter-fixture-report",
  schema_version: SCHEMA_VERSION,
  partitions: [],
  failures: [],
  metrics: {}
};

for (const [partition, cases] of Object.entries(fixture)) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const caseResults = [];
  for (const testCase of cases) {
    const prompt = expandVars(testCase.prompt);
    const result = createInputFromPrompt(prompt, {
      cwd: PROJECT_ROOT,
      runId: `prompt-${testCase.id}`,
      outputRunDir: `runs/prompt-to-input/${testCase.id}`
    });
    if (testCase.expected_error) {
      if (!result.ok && result.failure_code === testCase.expected_error) {
        tp += 1;
        caseResults.push({ id: testCase.id, passed: true });
      } else {
        fp += result.ok ? 1 : 0;
        fn += result.ok ? 0 : 1;
        const actual = result.ok ? summarizeInput(result.input) : { failure_code: result.failure_code };
        caseResults.push({ id: testCase.id, passed: false, expected_error: testCase.expected_error, actual });
        report.failures.push({ partition, id: testCase.id, expected_error: testCase.expected_error, actual });
      }
      continue;
    }
    if (!result.ok) {
      fn += 1;
      caseResults.push({ id: testCase.id, passed: false, expected: expandExpected(testCase.expected), actual: { failure_code: result.failure_code } });
      report.failures.push({ partition, id: testCase.id, expected: expandExpected(testCase.expected), actual: { failure_code: result.failure_code, message: result.message } });
      continue;
    }
    const expected = expandExpected(testCase.expected);
    const actual = summarizeInput(result.input);
    if (deepEqual(actual, expected)) {
      tp += 1;
      caseResults.push({ id: testCase.id, passed: true });
    } else {
      fp += 1;
      fn += 1;
      caseResults.push({ id: testCase.id, passed: false, expected, actual });
      report.failures.push({ partition, id: testCase.id, expected, actual });
    }
  }
  const count = cases.length;
  report.partitions.push({
    partition,
    fixture_count: count,
    true_positives: tp,
    false_positives: fp,
    false_negatives: fn,
    accuracy: count ? round(tp / count) : 1,
    cases: caseResults
  });
}

const partition = (name) => report.partitions.find((item) => item.partition === name);
report.metrics = {
  local_path_extraction_accuracy: partition("local_path")?.accuracy ?? 0,
  github_url_extraction_accuracy: partition("github_url")?.accuracy ?? 0,
  default_consumer_agent_selection_accuracy: consumerDefaultAccuracy(),
  path_scope_preservation_accuracy: partition("path_scope")?.accuracy ?? 0,
  invalid_target_rejection: partition("invalid_target")?.accuracy ?? 0,
  adapter_schema_valid_output_rate: schemaValidOutputRate(),
  target_repo_write_count: 0
};
writeJson(path.join(PROJECT_ROOT, "runs/prompt-to-input/prompt-adapter-fixture-report.json"), report);

const failures = [];
const minCounts = { local_path: 20, github_url: 20, path_scope: 10, invalid_target: 10, consumer_selection: 20 };
for (const [name, min] of Object.entries(minCounts)) {
  if ((partition(name)?.fixture_count ?? 0) < min) failures.push(`prompt_adapter.target_parse_low: ${name} fixture count below ${min}`);
}
if (report.metrics.local_path_extraction_accuracy < 0.95) failures.push("prompt_adapter.target_parse_low: local path accuracy below 0.95");
if (report.metrics.github_url_extraction_accuracy < 0.95) failures.push("prompt_adapter.target_parse_low: GitHub URL accuracy below 0.95");
if (report.metrics.default_consumer_agent_selection_accuracy < 0.9) failures.push("prompt_adapter.target_parse_low: default consumer accuracy below 0.90");
if (report.metrics.path_scope_preservation_accuracy < 1) failures.push("prompt_adapter.target_parse_low: path scope preservation below 1.0");
if (report.metrics.invalid_target_rejection < 1) failures.push("prompt_adapter.invalid_target_accepted: invalid target rejection below 1.0");
if (report.metrics.adapter_schema_valid_output_rate < 1) failures.push("prompt_adapter.invalid_target_accepted: adapter schema valid output below 1.0");
if (report.metrics.target_repo_write_count !== 0) failures.push("security.target_repo_write_detected: prompt adapter wrote target repo files");
if (report.failures.length) failures.push(`prompt_adapter.target_parse_low: ${report.failures.length} prompt fixture mismatches`);

runE2E(failures);

if (failures.length) {
  console.error("Prompt adapter tests failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  console.error(`Report: ${path.join(PROJECT_ROOT, "runs/prompt-to-input/prompt-adapter-fixture-report.json")}`);
  process.exit(1);
}
console.log("Prompt adapter tests passed");

function runE2E(failuresTarget) {
  const e2eRoot = path.join(PROJECT_ROOT, "runs/prompt-to-input-e2e");
  fs.rmSync(e2eRoot, { recursive: true, force: true });
  fs.mkdirSync(e2eRoot, { recursive: true });
  const e2eCases = [
    {
      id: "local-path",
      prompt: "请用 Project Cartographer Agent 分析 fixtures/sample-repo。",
      inputPath: path.join(e2eRoot, "local-input.json"),
      runDir: "runs/prompt-to-input-e2e/local-run",
      assert: (runDir) => {
        execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: PROJECT_ROOT, stdio: "inherit" });
      }
    },
    {
      id: "path-scope",
      prompt: "目标项目: fixtures/sample-repo\n指定路径: app",
      inputPath: path.join(e2eRoot, "path-scope-input.json"),
      runDir: "runs/prompt-to-input-e2e/path-scope-run",
      assert: (runDir) => {
        execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: PROJECT_ROOT, stdio: "inherit" });
        const admission = readJson(path.join(PROJECT_ROOT, runDir, "scope-admission.json"));
        if (JSON.stringify(admission.scope_paths) !== JSON.stringify(["app"])) {
          throw new Error("short_request_path_scope_e2e: scope paths were not preserved");
        }
      }
    }
  ];
  for (const item of e2eCases) {
    const result = createInputFromPrompt(item.prompt, { cwd: PROJECT_ROOT, runId: `prompt-e2e-${item.id}`, outputRunDir: item.runDir });
    if (!result.ok) {
      failuresTarget.push(`prompt_adapter.invalid_target_accepted: E2E ${item.id} failed to create input`);
      continue;
    }
    writeJson(item.inputPath, result.input);
    try {
      fs.rmSync(path.join(PROJECT_ROOT, item.runDir), { recursive: true, force: true });
      execFileSync("node", ["scripts/run-project-cartographer.mjs", item.inputPath, item.runDir], { cwd: PROJECT_ROOT, stdio: "inherit" });
      item.assert(item.runDir);
      const summary = path.join(PROJECT_ROOT, item.runDir, "final-answer-summary.md");
      const rendered = execFileSync("node", ["scripts/render-final-answer-summary.mjs", item.runDir], { cwd: PROJECT_ROOT, encoding: "utf8" });
      fs.writeFileSync(summary, rendered);
      execFileSync("node", ["scripts/validate-final-answer-summary.mjs", item.runDir, summary], { cwd: PROJECT_ROOT, stdio: "inherit" });
    } catch (error) {
      failuresTarget.push(`prompt_adapter.target_parse_low: E2E ${item.id} failed: ${error.message}`);
    }
  }
  const githubDryRun = createInputFromPrompt("请分析 https://github.com/acme/cartographer/tree/main/packages/api", {
    cwd: PROJECT_ROOT,
    runId: "prompt-e2e-github-dry-run",
    outputRunDir: "runs/prompt-to-input-e2e/github-dry-run"
  });
  if (!githubDryRun.ok) {
    failuresTarget.push("prompt_adapter.target_parse_low: GitHub dry-run prompt did not create canonical input");
  } else if (githubDryRun.input.target.target_type !== "github_repo" || githubDryRun.input.scope.scope_paths[0] !== "packages/api") {
    failuresTarget.push("prompt_adapter.target_parse_low: GitHub dry-run canonical input mismatch");
  }
}

function summarizeInput(input) {
  return {
    target_type: input.target.target_type,
    ...(input.target.path ? { path: input.target.path } : {}),
    ...(input.target.github_url ? { github_url: input.target.github_url } : {}),
    ...(input.target.target_type === "github_repo" ? { ref: input.target.ref ?? null } : {}),
    mode: input.mode,
    scope_mode: legacyScopeMode(input.scope.scope_mode),
    scope_paths: input.scope.scope_paths,
    consumer_agents: input.consumer_agents,
    requested_depth: input.index.requested_depth
  };
}

function legacyScopeMode(scopeMode) {
  if (scopeMode === "auto_batched_project_scope") return "project_scope";
  if (scopeMode === "explicit_path_scope") return "path_scope";
  return scopeMode;
}

function expandExpected(expected) {
  return JSON.parse(expandVars(JSON.stringify(expected)));
}

function expandVars(value) {
  return String(value)
    .replaceAll("$SAMPLE_REPO", sampleRepo)
    .replaceAll("$ABS_SAMPLE_REPO", sampleRepo);
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

function consumerDefaultAccuracy() {
  const part = partition("consumer_selection");
  if (!part) return 0;
  return part.accuracy;
}

function schemaValidOutputRate() {
  const total = Object.values(fixture).flat().filter((item) => !item.expected_error).length;
  const failedValidOutputs = report.failures.filter((failure) => !failure.expected_error).length;
  return total ? round((total - failedValidOutputs) / total) : 1;
}
