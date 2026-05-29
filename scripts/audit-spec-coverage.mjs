import fs from "node:fs";
import path from "node:path";
import { readStageRegistry, stageRegistryFailures } from "./stage-registry-lib.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const coveragePath = path.join(root, "docs/spec-implementation-coverage.md");
const statusPath = path.join(root, "docs/mvp-status.md");
const failures = [];

const coverageText = readText(coveragePath);
const statusText = readText(statusPath);
const rows = parseCoverageRows(coverageText);
const status = parseImplementationStatus(statusText);

const allowedTiers = new Set(["MVP-required", "Full-required", "Optional"]);
const allowedStatuses = new Set(["implemented", "partial", "missing", "deferred"]);
const requiredSpecRefs = [
  "0-completion-rule",
  "4.2-status",
  "6-invariants",
  "9-skill-tree",
  "10-canonical-input",
  "10-run-modes",
  "11-scope-admission",
  "12-standard-command-protocol",
  "12-deep-command-protocol",
  "12-deep-enrichment",
  "12-large-project-gate",
  "13-artifact-base",
  "13-required-artifacts",
  "13-trace-source-search",
  "13-core-map-artifacts",
  "13-consumer-views",
  "14-confidence",
  "15-completeness-metrics",
  "16-context-admission",
  "17-human-gate",
  "18-final-answer-manifest",
  "19-refill-response",
  "19-refill-semantic-diff",
  "20-failure-codes",
  "21-full-completion-gate",
  "21-spec-coverage-audit",
  "23-package-scripts",
  "24-verification",
  "github-read-only",
  "runtime-artifact-exclusion",
  "policy-machine-readable",
  "repository-cache",
  "cross-run-map-diff",
  "schema-strictness"
];

if (!status) failures.push("coverage.status_missing: docs/mvp-status.md");
if (status && !["spec_only", "partial_mvp", "runnable_mvp", "review_grade", "deprecated"].includes(status)) {
  failures.push(`coverage.status_invalid: ${status}`);
}
if (!rows.length) failures.push("coverage.requirement_unmapped: no coverage rows parsed");

const byRef = new Map(rows.map((row) => [row.spec_ref, row]));
for (const ref of requiredSpecRefs) {
  if (!byRef.has(ref)) failures.push(`coverage.requirement_unmapped: ${ref}`);
}

for (const row of rows) {
  if (!row.spec_ref) failures.push("coverage.requirement_unmapped: row missing spec_ref");
  if (!allowedTiers.has(row.tier)) failures.push(`coverage.tier_invalid: ${row.spec_ref} ${row.tier}`);
  if (!allowedStatuses.has(row.status)) failures.push(`coverage.status_invalid: ${row.spec_ref} ${row.status}`);
  if (row.status === "implemented") {
    if (!hasSubstantiveEvidence(row.positive_evidence)) failures.push(`coverage.positive_evidence_missing: ${row.spec_ref}`);
    if (!hasSubstantiveEvidence(row.negative_evidence) && !hasAcceptedNotApplicable(row.negative_evidence)) {
      failures.push(`coverage.negative_evidence_missing: ${row.spec_ref}`);
    }
    if (row.remaining_gap.trim()) failures.push(`coverage.remaining_gap_present: ${row.spec_ref}`);
  }
  if (row.status === "partial" && !row.remaining_gap.trim()) failures.push(`coverage.remaining_gap_missing: ${row.spec_ref}`);
  if (row.tier === "Full-required" && row.status === "implemented" && !hasFixtureOrMutationEvidence(row)) {
    failures.push(`coverage.fixture_missing: ${row.spec_ref}`);
  }
  for (const evidence of splitEvidence(`${row.positive_evidence}; ${row.negative_evidence}`)) {
    checkEvidenceToken(row.spec_ref, evidence);
  }
}

if (status === "review_grade") {
  const incomplete = rows.filter((row) => row.tier === "Full-required" && row.status !== "implemented");
  if (incomplete.length) failures.push(`coverage.audit_missing: review_grade has incomplete Full-required rows: ${incomplete.map((row) => row.spec_ref).join(", ")}`);
}

const packageJson = JSON.parse(readText(path.join(root, "package.json")));
if (packageJson.scripts?.["audit:spec-coverage"] !== "node scripts/audit-spec-coverage.mjs") {
  failures.push("coverage.audit_missing: package script audit:spec-coverage");
}
for (const [name, command] of Object.entries(packageJson.scripts ?? {})) {
  const match = String(command).match(/node\s+(scripts\/[^\s]+)/);
  if (match && !fs.existsSync(path.join(root, match[1]))) failures.push(`script.target_missing: ${name} -> ${match[1]}`);
}

try {
  failures.push(...stageRegistryFailures(readStageRegistry(), { root }));
} catch (error) {
  failures.push(`stage_registry.skill_doc_drift: ${error.message}`);
}

if (failures.length) {
  console.error("Spec coverage audit failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Spec coverage audit passed: ${rows.length} rows, implementation_status=${status}`);

function readText(file) {
  return fs.readFileSync(file, "utf8");
}

function parseImplementationStatus(text) {
  return text.match(/implementation_status\s*=\s*([a-z_]+)/)?.[1] ?? null;
}

function parseCoverageRows(text) {
  const section = text.match(/^## Requirement Coverage\s*$(?<body>[\s\S]*?)^## Known Review-Grade Gaps\s*$/m)?.groups?.body ?? "";
  return section.split("\n")
    .filter((line) => line.startsWith("| `") || line.startsWith("|") && line.includes("| `"))
    .map((line) => splitMarkdownRow(line).map(cleanCell))
    .filter((cells) => cells.length >= 7)
    .map(([spec_ref, requirement, tier, status, positive_evidence, negative_evidence, remaining_gap]) => ({
      spec_ref,
      requirement,
      tier,
      status,
      positive_evidence,
      negative_evidence,
      remaining_gap
    }));
}

function splitMarkdownRow(line) {
  const cells = [];
  let current = "";
  let inCode = false;
  for (let index = 1; index < line.length; index += 1) {
    const char = line[index];
    if (char === "`") inCode = !inCode;
    if (char === "|" && !inCode) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) cells.push(current);
  return cells;
}

function cleanCell(value) {
  return value.trim().replace(/^`|`$/g, "");
}

function hasSubstantiveEvidence(value) {
  const trimmed = value.trim();
  return Boolean(trimmed) && !/^not_applicable/i.test(trimmed);
}

function hasAcceptedNotApplicable(value) {
  return /^not_applicable:/i.test(value.trim());
}

function hasFixtureOrMutationEvidence(row) {
  const text = `${row.positive_evidence} ${row.negative_evidence}`.toLowerCase();
  return /fixture|mutation|negative|missing-|overclaim|hidden|drift|validate-run|verify:cartographer|audit/.test(text);
}

function splitEvidence(value) {
  return value.split(/[,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function checkEvidenceToken(specRef, token) {
  if (/^not_applicable:/i.test(token)) return;
  const codeSpans = [...token.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  for (const code of codeSpans) {
    if (isPathLike(code) && !pathExistsForEvidence(code)) failures.push(`coverage.evidence_path_missing: ${specRef} ${code}`);
  }
}

function isPathLike(value) {
  return /^(scripts|schemas|docs|fixtures|policies|skills|runs)\//.test(value) || /^[\w.-]+\.json$/.test(value);
}

function pathExistsForEvidence(value) {
  if (value.startsWith("runs/")) return true;
  if (/^[\w.-]+\.json$/.test(value)) return true;
  if (value.includes("*")) return wildcardExists(value);
  return fs.existsSync(path.join(root, value.replace(/\s.*$/, "")));
}

function wildcardExists(pattern) {
  const regex = new RegExp(`^${pattern.split("*").map(escapeRegex).join(".*")}$`);
  return listFiles(root).some((file) => regex.test(file));
}

function listFiles(dir, prefix = "") {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "runs", ".checkout", "node_modules"].includes(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...listFiles(abs, rel));
    else result.push(rel);
  }
  return result;
}

function escapeRegex(value) {
  return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}
