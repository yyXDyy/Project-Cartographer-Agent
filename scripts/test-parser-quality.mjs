import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/parser-quality";
const failureRunDir = "runs/parser-failure-project";
const hiddenFailureDir = "runs/parser-quality-hidden-failure";
const elapsedMissingDir = "runs/parser-quality-elapsed-missing";
const malformedRunDir = "runs/malformed-expected-project";
const tsRunDir = "runs/ts-router-project";
const goRunDir = "runs/go-service-project";
const sealosRunDir = "runs/sealos-shaped-project";

for (const dir of [runDir, failureRunDir, hiddenFailureDir, elapsedMissingDir, malformedRunDir, tsRunDir, goRunDir, sealosRunDir]) {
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

const report = readReport(runDir);
if (!report.language_reports.length) throw new Error("parser quality report must include language reports");
if (!report.language_reports.every((item) => typeof item.elapsed_ms === "number")) throw new Error("parser elapsed_ms must be recorded");
if (report.metrics.hidden_parser_failure_count !== 0) throw new Error("hidden parser failure count must be 0");
if (report.metrics.parser_elapsed_recorded !== 1) throw new Error("parser elapsed coverage must be 1");
for (const artifact of ["entrypoints", "contracts", "data_objects"]) {
  const fixtureReport = report.fixture_reports.find((item) => item.artifact === artifact);
  if (!fixtureReport) throw new Error(`missing fixture report for ${artifact}`);
  if (!Array.isArray(fixtureReport.true_positives)) throw new Error(`${artifact} fixture report missing true positives`);
  if (!Array.isArray(fixtureReport.false_positives)) throw new Error(`${artifact} fixture report missing false positives`);
  if (!Array.isArray(fixtureReport.false_negatives)) throw new Error(`${artifact} fixture report missing false negatives`);
  if (typeof fixtureReport.precision !== "number" || typeof fixtureReport.recall !== "number") throw new Error(`${artifact} fixture report missing precision/recall`);
}
const entrypointReport = report.fixture_reports.find((item) => item.artifact === "entrypoints");
if (!entrypointReport.true_positives.some((item) => item.expected_id === "expected:post-users")) {
  throw new Error("entrypoint fixture report did not match expected POST /api/users");
}

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/parser-quality/ts-router-project/input.json", tsRunDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", tsRunDir], {
  cwd: root,
  stdio: "inherit"
});
assertTypeScriptFixtureBaseline(tsRunDir);

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/parser-quality/go-service-project/input.json", goRunDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", goRunDir], {
  cwd: root,
  stdio: "inherit"
});
assertGoFixtureBaseline(goRunDir);

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/parser-quality/sealos-shaped-project/input.json", sealosRunDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", sealosRunDir], {
  cwd: root,
  stdio: "inherit"
});
assertSealosShapedFixtureBaseline(sealosRunDir);

execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/parser-quality/parser-failure-project/input.json", failureRunDir], {
  cwd: root,
  stdio: "inherit"
});
execFileSync("node", ["scripts/validate-run.mjs", failureRunDir], {
  cwd: root,
  stdio: "inherit"
});
const failureReport = readReport(failureRunDir);
const unknownReport = JSON.parse(fs.readFileSync(path.join(root, failureRunDir, "unknown-region-report.json"), "utf8"));
const expected = JSON.parse(fs.readFileSync(path.join(root, "fixtures/parser-quality/parser-failure-project/expected-unknown-regions.json"), "utf8"));
for (const expectedUnknown of expected.expected_unknown_regions) {
  const found = unknownReport.unknown_regions.find((unknown) => unknown.path === expectedUnknown.path && unknown.unknown_type === expectedUnknown.unknown_type && unknown.reason === expectedUnknown.reason);
  if (!found) throw new Error(`expected parser failure unknown not found: ${expectedUnknown.path}`);
}
if (!failureReport.parser_failures.some((item) => item.path === "src/broken.ts" && item.reason === "parser_failed")) {
  throw new Error("parser failure report missing src/broken.ts");
}

makeNegative(hiddenFailureDir, (badReport) => {
  badReport.language_reports[0].metrics.hidden_parser_failure_count = 1;
  badReport.metrics.hidden_parser_failure_count = 1;
}, "parser_quality.hidden_failure");

makeNegative(elapsedMissingDir, (badReport) => {
  delete badReport.language_reports[0].elapsed_ms;
  badReport.metrics.parser_elapsed_recorded = 0;
}, "parser_quality.elapsed_missing");

const malformed = spawnSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/parser-quality/malformed-expected-project/input.json", malformedRunDir], {
  cwd: root,
  encoding: "utf8"
});
if (malformed.status === 0) throw new Error("malformed expected fixture unexpectedly passed");
if (!`${malformed.stdout}\n${malformed.stderr}`.includes("parser_quality.fixture_malformed")) {
  throw new Error(`malformed expected fixture did not fail with parser_quality.fixture_malformed:\n${malformed.stdout}\n${malformed.stderr}`);
}

console.log("Parser quality tests passed");

function readReport(dir) {
  return JSON.parse(fs.readFileSync(path.join(root, dir, "parser-quality-report.json"), "utf8"));
}

function assertTypeScriptFixtureBaseline(dir) {
  const fixtureRoot = path.join(root, "fixtures/parser-quality/ts-router-project");
  const tsReport = readReport(dir);
  const expectedEntrypoints = readFixtureJson(fixtureRoot, "expected-entrypoints.json");
  const expectedContracts = readFixtureJson(fixtureRoot, "expected-contracts.json");
  const expectedDataObjects = readFixtureJson(fixtureRoot, "expected-data-objects.json");
  const expectedDependencies = readFixtureJson(fixtureRoot, "expected-dependencies.json");

  assertMinCount(expectedEntrypoints.entrypoints.filter((item) => item.fixture_role === "api_route" || item.fixture_role === "api_handler"), 8, "TS API route / handler entrypoints");
  assertMinCount(expectedEntrypoints.entrypoints.filter((item) => item.fixture_role === "ui_route"), 4, "TS UI route / page entrypoints");
  assertMinCount(expectedContracts.contracts, 4, "TS schema / contract objects");
  assertMinCount(expectedDataObjects.data_objects, 4, "TS data object candidates");
  assertMinCount(expectedDependencies.dependencies, 4, "TS import/export relationships");
  assertMinCount(expectedEntrypoints.false_positive_traps ?? [], 2, "TS false-positive traps");
  assertMinCount(expectedEntrypoints.false_negative_traps ?? [], 2, "TS false-negative traps");

  for (const artifact of ["entrypoints", "contracts", "data_objects", "dependencies"]) {
    const fixtureReport = tsReport.fixture_reports.find((item) => item.artifact === artifact && item.language === "typescript");
    if (!fixtureReport) throw new Error(`TS fixture baseline missing ${artifact} report`);
    if (!Array.isArray(fixtureReport.true_positives)) throw new Error(`TS ${artifact} report missing true positives`);
    if (!Array.isArray(fixtureReport.false_positives)) throw new Error(`TS ${artifact} report missing false positives`);
    if (!Array.isArray(fixtureReport.false_negatives)) throw new Error(`TS ${artifact} report missing false negatives`);
    if (typeof fixtureReport.precision !== "number" || typeof fixtureReport.recall !== "number") {
      throw new Error(`TS ${artifact} report missing precision/recall`);
    }
  }

  const tsLanguage = tsReport.language_reports.find((item) => item.language === "typescript");
  if (!tsLanguage) throw new Error("TS fixture baseline missing typescript language report");
  if (typeof tsLanguage.metrics.entrypoint_precision !== "number" || typeof tsLanguage.metrics.entrypoint_recall !== "number") {
    throw new Error("TS fixture baseline missing baseline entrypoint precision/recall");
  }
  const entrypointReport = tsReport.fixture_reports.find((item) => item.artifact === "entrypoints" && item.language === "typescript");
  if (entrypointReport.precision < 0.9) throw new Error(`TS entrypoint precision ${entrypointReport.precision} below 0.90`);
  if (entrypointReport.recall < 0.85) throw new Error(`TS entrypoint recall ${entrypointReport.recall} below 0.85`);
  for (const trap of expectedEntrypoints.false_positive_traps ?? []) {
    if (entrypointReport.false_positives.some((item) => item.path === trap.path)) {
      throw new Error(`TS false-positive trap was emitted as entrypoint: ${trap.id}`);
    }
  }
  for (const trap of expectedEntrypoints.false_negative_traps ?? []) {
    if (!entrypointReport.true_positives.some((item) => item.expected_id === trap.id)) {
      throw new Error(`TS false-negative trap was not detected: ${trap.id}`);
    }
  }
  const contractReport = tsReport.fixture_reports.find((item) => item.artifact === "contracts" && item.language === "typescript");
  const dataObjectReport = tsReport.fixture_reports.find((item) => item.artifact === "data_objects" && item.language === "typescript");
  const dependencyReport = tsReport.fixture_reports.find((item) => item.artifact === "dependencies" && item.language === "typescript");
  if (contractReport.recall < 0.85) throw new Error(`TS contract recall ${contractReport.recall} below 0.85`);
  if (dataObjectReport.recall < 0.85) throw new Error(`TS data object recall ${dataObjectReport.recall} below 0.85`);
  if (dependencyReport.recall < 0.85) throw new Error(`TS dependency hint recall ${dependencyReport.recall} below 0.85`);
  for (const [label, fixtureReport] of [["contract", contractReport], ["data object", dataObjectReport], ["dependency", dependencyReport]]) {
    if (fixtureReport.false_positives.length) {
      throw new Error(`TS ${label} false-positive traps not suppressed: ${fixtureReport.false_positives.map((item) => item.detected_id).join(", ")}`);
    }
  }
}

function assertGoFixtureBaseline(dir) {
  const fixtureRoot = path.join(root, "fixtures/parser-quality/go-service-project");
  const goReport = readReport(dir);
  const expectedEntrypoints = readFixtureJson(fixtureRoot, "expected-entrypoints.json");
  const expectedDataObjects = readFixtureJson(fixtureRoot, "expected-data-objects.json");
  const expectedDependencies = readFixtureJson(fixtureRoot, "expected-dependencies.json");

  assertMinCount(expectedEntrypoints.entrypoints.filter((item) => item.fixture_role === "http_handler"), 8, "Go HTTP handler entrypoints");
  assertMinCount(expectedEntrypoints.entrypoints.filter((item) => item.fixture_role === "service_method"), 4, "Go service method entrypoints");
  assertMinCount(expectedDataObjects.data_objects.filter((item) => item.fixture_role !== "interface_candidate"), 6, "Go data object candidates");
  assertMinCount(expectedDataObjects.data_objects.filter((item) => item.fixture_role === "interface_candidate"), 2, "Go interface candidates");
  assertMinCount(expectedDependencies.dependencies, 4, "Go package dependency hints");
  assertMinCount(expectedEntrypoints.false_positive_traps ?? [], 2, "Go false-positive traps");
  assertMinCount(expectedEntrypoints.false_negative_traps ?? [], 2, "Go false-negative traps");

  for (const artifact of ["entrypoints", "data_objects", "dependencies"]) {
    const fixtureReport = goReport.fixture_reports.find((item) => item.artifact === artifact && item.language === "go");
    if (!fixtureReport) throw new Error(`Go fixture baseline missing ${artifact} report`);
    if (!Array.isArray(fixtureReport.true_positives)) throw new Error(`Go ${artifact} report missing true positives`);
    if (!Array.isArray(fixtureReport.false_positives)) throw new Error(`Go ${artifact} report missing false positives`);
    if (!Array.isArray(fixtureReport.false_negatives)) throw new Error(`Go ${artifact} report missing false negatives`);
    if (typeof fixtureReport.precision !== "number" || typeof fixtureReport.recall !== "number") {
      throw new Error(`Go ${artifact} report missing precision/recall`);
    }
  }

  const goLanguage = goReport.language_reports.find((item) => item.language === "go");
  if (!goLanguage) throw new Error("Go fixture baseline missing go language report");
  if (typeof goLanguage.metrics.entrypoint_precision !== "number" || typeof goLanguage.metrics.entrypoint_recall !== "number") {
    throw new Error("Go fixture baseline missing baseline entrypoint precision/recall");
  }
  const entrypointReport = goReport.fixture_reports.find((item) => item.artifact === "entrypoints" && item.language === "go");
  if (entrypointReport.precision < 0.9) throw new Error(`Go entrypoint precision ${entrypointReport.precision} below 0.90`);
  if (entrypointReport.recall < 0.85) throw new Error(`Go entrypoint recall ${entrypointReport.recall} below 0.85`);
  for (const trap of expectedEntrypoints.false_positive_traps ?? []) {
    if (entrypointReport.false_positives.some((item) => item.path === trap.path)) {
      throw new Error(`Go false-positive trap was emitted as entrypoint: ${trap.id}`);
    }
  }
  for (const trap of expectedEntrypoints.false_negative_traps ?? []) {
    if (!entrypointReport.true_positives.some((item) => item.expected_id === trap.id)) {
      throw new Error(`Go false-negative trap was not detected: ${trap.id}`);
    }
  }
  const dataObjectReport = goReport.fixture_reports.find((item) => item.artifact === "data_objects" && item.language === "go");
  const dependencyReport = goReport.fixture_reports.find((item) => item.artifact === "dependencies" && item.language === "go");
  const interfaceExpectedCount = expectedDataObjects.data_objects.filter((item) => item.fixture_role === "interface_candidate").length;
  const interfaceTruePositiveCount = dataObjectReport.true_positives.filter((item) => String(item.expected_id).startsWith("go:interface:")).length;
  const interfaceRecall = interfaceExpectedCount ? interfaceTruePositiveCount / interfaceExpectedCount : 1;
  if (dataObjectReport.recall < 0.85) throw new Error(`Go data object recall ${dataObjectReport.recall} below 0.85`);
  if (interfaceRecall < 0.85) throw new Error(`Go interface candidate recall ${interfaceRecall} below 0.85`);
  if (dependencyReport.recall < 0.85) throw new Error(`Go dependency hint recall ${dependencyReport.recall} below 0.85`);
  if (dataObjectReport.false_positives.some((item) => /trap|mock|test/i.test(`${item.path} ${item.symbol ?? ""}`))) {
    throw new Error(`Go data false-positive traps not suppressed: ${dataObjectReport.false_positives.map((item) => item.detected_id).join(", ")}`);
  }
  if (dependencyReport.false_positives.some((item) => item.symbol === "(")) {
    throw new Error("Go dependency parser emitted go.mod require block marker as dependency");
  }
}

function assertSealosShapedFixtureBaseline(dir) {
  const fixtureRoot = path.join(root, "fixtures/parser-quality/sealos-shaped-project");
  const report = readReport(dir);
  const expectedEntrypoints = readFixtureJson(fixtureRoot, "expected-entrypoints.json");
  assertMinCount(expectedEntrypoints.entrypoints, 6, "Sealos-shaped entrypoints");
  assertMinCount(expectedEntrypoints.false_positive_traps ?? [], 4, "Sealos-shaped false-positive traps");

  const entrypointReport = report.fixture_reports.find((item) => item.artifact === "entrypoints" && item.language === "typescript");
  if (!entrypointReport) throw new Error("Sealos-shaped fixture baseline missing entrypoint report");
  if (entrypointReport.precision < 0.95) throw new Error(`Sealos-shaped entrypoint precision ${entrypointReport.precision} below 0.95`);
  if (entrypointReport.recall < 0.85) throw new Error(`Sealos-shaped entrypoint recall ${entrypointReport.recall} below 0.85`);
  for (const trap of expectedEntrypoints.false_positive_traps ?? []) {
    if (entrypointReport.false_positives.some((item) => item.path === trap.path)) {
      throw new Error(`Sealos-shaped false-positive trap was emitted as entrypoint: ${trap.id}`);
    }
  }

  const modules = JSON.parse(fs.readFileSync(path.join(root, dir, "module-map.json"), "utf8")).modules;
  const gate = JSON.parse(fs.readFileSync(path.join(root, dir, "completeness-gate-report.json"), "utf8"));
  const shared = modules.find((module) => module.root_paths.includes("frontend/packages/shared"));
  const parentPackages = modules.find((module) => module.root_paths.includes("frontend/packages"));
  if (!shared || !["package", "library"].includes(shared.module_type)) throw new Error("Sealos-shaped shared package was not classified as package/library");
  if (shared.unknowns.includes("no_entrypoint_detected")) throw new Error("Sealos-shaped shared package still requires an entrypoint");
  if (parentPackages?.unknowns.includes("no_entrypoint_detected")) throw new Error("Sealos-shaped parent package aggregation still requires an entrypoint");
  if (gate.metrics.entrypoint_detection_rate < 1) throw new Error(`Sealos-shaped entrypoint_detection_rate ${gate.metrics.entrypoint_detection_rate} below 1`);
  if (gate.blocking_gaps.some((gap) => gap.gap_code === "entrypoint_map.coverage_low")) throw new Error("Sealos-shaped gate still blocks on entrypoint coverage");
}

function readFixtureJson(fixtureRoot, file) {
  return JSON.parse(fs.readFileSync(path.join(fixtureRoot, file), "utf8"));
}

function assertMinCount(items, expected, label) {
  if (!Array.isArray(items) || items.length < expected) {
    throw new Error(`${label} sample count ${items?.length ?? 0} below ${expected}`);
  }
}

function makeNegative(targetDir, mutate, expectedFailure) {
  fs.cpSync(path.join(root, runDir), path.join(root, targetDir), { recursive: true });
  const badPath = path.join(root, targetDir, "parser-quality-report.json");
  const badReport = JSON.parse(fs.readFileSync(badPath, "utf8"));
  mutate(badReport);
  fs.writeFileSync(badPath, `${JSON.stringify(badReport, null, 2)}\n`);
  const result = spawnSync("node", ["scripts/validate-run.mjs", targetDir], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status === 0) throw new Error(`${targetDir} unexpectedly passed`);
  const combined = `${result.stdout}\n${result.stderr}`;
  if (!combined.includes(expectedFailure)) {
    throw new Error(`${targetDir} did not fail with ${expectedFailure}:\n${combined}`);
  }
}
