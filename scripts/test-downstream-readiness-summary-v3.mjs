import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const baseRunDir = path.join(root, "runs/downstream-readiness-summary-v3");

fs.rmSync(baseRunDir, { recursive: true, force: true });
execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/human-gate/input.json", baseRunDir], { cwd: root, stdio: "inherit" });
execFileSync("node", ["scripts/validate-run.mjs", baseRunDir], { cwd: root, stdio: "inherit" });
const summaryPath = path.join(baseRunDir, "final-answer-summary.md");
fs.writeFileSync(summaryPath, execFileSync("node", ["scripts/render-final-answer-summary.mjs", baseRunDir], { cwd: root, encoding: "utf8" }));
execFileSync("node", ["scripts/validate-final-answer-summary.mjs", baseRunDir, summaryPath], { cwd: root, stdio: "inherit" });

const gate = readJson(path.join(baseRunDir, "completeness-gate-report.json"));
const summary = fs.readFileSync(summaryPath, "utf8");
for (const reason of gate.downstream_readiness_reasons) {
  assert(summary.includes(`consumer_agent=${reason.consumer_agent}`), `missing ${reason.consumer_agent}`);
  assert(summary.includes(`status=${reason.readiness}`), `missing readiness ${reason.consumer_agent}`);
  for (const code of reason.reason_codes) assert(summary.includes(code), `missing reason code ${code}`);
}
console.log("PASS downstream-readiness-summary-v3 positive");

runSummaryNegative("missing-agent", "downstream_readiness.summary_missing_agent", (text) => text.replace(/\n- consumer_agent=code-surgeon[^\n]+/, ""));
runSummaryNegative("missing-metric", "downstream_readiness.summary_missing_agent", (text) => text.replace(
  /- consumer_agent=code-surgeon status=blocked[^\n]+/,
  "- consumer_agent=code-surgeon status=blocked reason_codes=repository_index.incomplete,contract_source.coverage_low blocking_metrics=contract_source_detection_rate:actual=0:target=0.7 allowed_scope=none next_action=approve_with_scope_or_deep_index"
));

function runSummaryNegative(name, expected, mutateText) {
  const runDir = path.join(root, "runs", `downstream-readiness-summary-v3-${name}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.cpSync(baseRunDir, runDir, { recursive: true });
  const file = path.join(runDir, "final-answer-summary.md");
  fs.writeFileSync(file, mutateText(fs.readFileSync(file, "utf8")));
  expectFailure("node", ["scripts/validate-final-answer-summary.mjs", runDir, file], expected);
  console.log(`PASS downstream-readiness-summary-v3 ${name} negative`);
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
