import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/map-budget";
const missingSourceDir = "runs/map-budget-missing-source-ref";
const missingReasonDir = "runs/map-budget-missing-rank-reason";
const overflowDir = "runs/map-budget-overflow";

for (const dir of [runDir, missingSourceDir, missingReasonDir, overflowDir]) {
  fs.rmSync(path.join(root, dir), { recursive: true, force: true });
}

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/local-project/input.json", runDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", runDir], {
  cwd: root,
  stdio: "inherit"
});

const reportPath = path.join(root, runDir, "map-budget-report.json");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const expectedChars = JSON.stringify(report.ranked_items).length;
const expectedTokens = Math.ceil(expectedChars / 4);
if (report.budget.estimator !== "ceil_chars_div_4") throw new Error("map budget estimator must be ceil_chars_div_4");
if (report.budget.rendered_payload_chars !== expectedChars) throw new Error("rendered_payload_chars must equal ranked item JSON chars");
if (report.budget.actual_tokens !== expectedTokens) throw new Error("actual_tokens must equal ceil(chars / 4)");
if (report.budget.fit_error > report.budget.tolerance) throw new Error("map budget fit error exceeds tolerance");
if (!report.important_root_files.some((item) => item.path === "README.md" && item.kind === "readme")) throw new Error("important root files missing README.md");
if (!report.important_root_files.some((item) => item.path === "package.json" && item.kind === "package_manifest")) throw new Error("important root files missing package.json");
if (!report.important_root_files.some((item) => item.path === "config/deploy.yaml" && item.kind === "deploy_config")) throw new Error("important root files missing deploy config");
if (!report.ranked_items.length) throw new Error("map budget report must include ranked items");
if (!report.ranked_items.every((item, index) => item.rank === index + 1)) throw new Error("ranked item ranks must be sequential");
if (!report.ranked_items.every((item) => item.rank_reasons.length)) throw new Error("ranked items must include rank reasons");
if (!report.ranked_items.every((item) => item.source_refs.length)) throw new Error("ranked items must include source refs");
if (report.metrics.ranked_item_source_ref_resolution_rate !== 1) throw new Error("ranked source ref resolution must equal 1");
if (report.metrics.rank_reason_coverage !== 1) throw new Error("rank reason coverage must equal 1");

makeNegative(missingSourceDir, (badReport) => {
  badReport.ranked_items[0].source_refs = ["src-does-not-exist"];
  badReport.metrics.ranked_item_source_ref_resolution_rate = 0;
}, "map_rank.source_ref_missing");

makeNegative(missingReasonDir, (badReport) => {
  badReport.ranked_items[0].rank_reasons = [];
  badReport.metrics.rank_reason_coverage = 0;
}, "map_rank.rank_reason_missing");

makeNegative(overflowDir, (badReport) => {
  badReport.budget.target_tokens = 1;
  badReport.budget.fit_error = badReport.budget.actual_tokens - 1;
  badReport.metrics.map_budget_fit_error = badReport.budget.fit_error;
}, "map_budget.fit_error_exceeded");

console.log("Map budget tests passed");

function makeNegative(targetDir, mutate, expectedFailure) {
  fs.cpSync(path.join(root, runDir), path.join(root, targetDir), { recursive: true });
  const badPath = path.join(root, targetDir, "map-budget-report.json");
  const badReport = JSON.parse(fs.readFileSync(badPath, "utf8"));
  mutate(badReport);
  fs.writeFileSync(badPath, `${JSON.stringify(badReport, null, 2)}\n`);
  const result = spawnSync("node", ["scripts/validate-run.mjs", targetDir], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status === 0) {
    throw new Error(`${targetDir} unexpectedly passed`);
  }
  const combined = `${result.stdout}\n${result.stderr}`;
  if (!combined.includes(expectedFailure)) {
    throw new Error(`${targetDir} did not fail with ${expectedFailure}:\n${combined}`);
  }
}
