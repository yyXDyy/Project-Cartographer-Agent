import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

export const SCHEMA_VERSION = "project-cartographer-v1";
export const SUPPORTED_MODES = new Set([
  "inventory_only",
  "project_bootstrap",
  "path_bootstrap",
  "github_bootstrap",
  "refill_scope",
  "deterministic_audit"
]);
export const CONSUMER_AGENTS = ["code-surgeon", "integration-inspector", "customer-advocate"];
export const PROJECT_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const PROJECT_POLICY = readJson(path.join(PROJECT_ROOT, "policies/project-cartographer-policy.json"));
export const BATCH_POLICY = readJson(path.join(PROJECT_ROOT, "policies/batch-policy.json"));
export const AUTOPILOT_POLICY = readJson(path.join(PROJECT_ROOT, "policies/autopilot-policy.json"));
export const REQUIRED_RUN_ARTIFACTS = [
  "project-cartographer-input.json",
  "project-cartographer-run.json",
  "script-trigger-audit.json",
  "script-fact-pipeline-report.json",
  "stage-ownership-manifest.json",
  "map-budget-report.json",
  "llm-synthesis-boundary.json",
  "parser-quality-report.json",
  "scope-admission.json",
  "project-cartographer-command-summary.json",
  "project-cartographer-source-map.json",
  "project-cartographer-search-trace.json",
  "repository-index.json",
  "project-skeleton.json",
  "module-map.json",
  "entrypoint-map.json",
  "contract-source-index.json",
  "data-object-index.json",
  "external-dependency-index.json",
  "test-asset-index.json",
  "unknown-region-report.json",
  "whitebox-context-view.json",
  "graybox-context-view.json",
  "blackbox-context-view.json",
  "whitebox-context-admission.template.json",
  "graybox-context-admission.template.json",
  "blackbox-context-admission.template.json",
  "whitebox-context-admission.json",
  "graybox-context-admission.json",
  "blackbox-context-admission.json",
  "completeness-gate-report.json",
  "project-handoff-packet.json",
  "project-cartographer-final-answer-manifest.json"
];
export const FORBIDDEN_FINAL_ANSWER_PHRASES = PROJECT_POLICY.forbidden_final_answer_phrases;

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function nowIso() {
  return new Date().toISOString();
}

export function sha256(text) {
  return crypto.createHash("sha256").update(String(text)).digest("hex");
}

export function normalizeRel(filePath) {
  return filePath.split(path.sep).join("/");
}

export function slug(value) {
  return String(value)
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/[^a-zA-Z0-9/_-]+/g, "-")
    .replace(/\/+/g, "/")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function runCommand(cwd, command, args = []) {
  try {
    const stdout = execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { exitCode: 0, stdout: stdout.trim(), stderr: "" };
  } catch (error) {
    return {
      exitCode: Number.isInteger(error.status) ? error.status : 1,
      stdout: String(error.stdout ?? "").trim(),
      stderr: String(error.stderr ?? error.message ?? "").trim()
    };
  }
}

export function safeReadText(file, maxBytes = 250000) {
  const stat = fs.statSync(file);
  if (stat.size > maxBytes) {
    return fs.readFileSync(file, "utf8").slice(0, maxBytes);
  }
  return fs.readFileSync(file, "utf8");
}

export function jsonPointerGet(root, pointer) {
  if (!pointer || pointer === "#/" || pointer === "#") return { ok: true, value: root };
  const normalized = pointer.startsWith("#") ? pointer.slice(1) : pointer;
  if (!normalized || normalized === "/") return { ok: true, value: root };
  if (!normalized.startsWith("/")) return { ok: false, reason: `invalid pointer ${pointer}` };
  let value = root;
  for (const raw of normalized.slice(1).split("/")) {
    const part = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(value)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= value.length) {
        return { ok: false, reason: `array index not found ${part}` };
      }
      value = value[index];
    } else if (value && typeof value === "object" && part in value) {
      value = value[part];
    } else {
      return { ok: false, reason: `object key not found ${part}` };
    }
  }
  return { ok: true, value };
}

export function validateSchemaValue(value, schema, label, pointer = "$") {
  const failures = [];
  visit(value, schema, pointer);
  return failures;

  function visit(current, currentSchema, currentPointer) {
    if (!currentSchema || typeof currentSchema !== "object") return;
    if (currentSchema.$ref) {
      const resolved = jsonPointerGet(schema, currentSchema.$ref.replace(/^#/, "#"));
      if (!resolved.ok) {
        failures.push(`${label} ${currentPointer} unresolved schema ref ${currentSchema.$ref}: ${resolved.reason}`);
        return;
      }
      visit(current, resolved.value, currentPointer);
      return;
    }
    if (currentSchema.const !== undefined && current !== currentSchema.const) {
      failures.push(`${label} ${currentPointer} must equal ${JSON.stringify(currentSchema.const)}`);
    }
    if (currentSchema.enum && !currentSchema.enum.includes(current)) {
      failures.push(`${label} ${currentPointer} must be one of ${currentSchema.enum.join(", ")}`);
    }
    if (currentSchema.type) {
      const types = Array.isArray(currentSchema.type) ? currentSchema.type : [currentSchema.type];
      const ok = types.some((type) => {
        if (type === "array") return Array.isArray(current);
        if (type === "integer") return Number.isInteger(current);
        if (type === "number") return typeof current === "number" && Number.isFinite(current);
        if (type === "object") return current !== null && typeof current === "object" && !Array.isArray(current);
        if (type === "null") return current === null;
        return typeof current === type;
      });
      if (!ok) {
        failures.push(`${label} ${currentPointer} must be type ${types.join("|")}`);
        return;
      }
    }
    if (typeof current === "string") {
      if (currentSchema.minLength !== undefined && current.length < currentSchema.minLength) {
        failures.push(`${label} ${currentPointer} must have length >= ${currentSchema.minLength}`);
      }
    }
    if (typeof current === "number") {
      if (currentSchema.minimum !== undefined && current < currentSchema.minimum) failures.push(`${label} ${currentPointer} below minimum ${currentSchema.minimum}`);
      if (currentSchema.maximum !== undefined && current > currentSchema.maximum) failures.push(`${label} ${currentPointer} above maximum ${currentSchema.maximum}`);
    }
    if (Array.isArray(current)) {
      if (currentSchema.minItems !== undefined && current.length < currentSchema.minItems) failures.push(`${label} ${currentPointer} must have at least ${currentSchema.minItems} items`);
      if (currentSchema.items) current.forEach((item, index) => visit(item, currentSchema.items, `${currentPointer}/${index}`));
    }
    if (current && typeof current === "object" && !Array.isArray(current)) {
      for (const requiredField of currentSchema.required ?? []) {
        if (!(requiredField in current)) failures.push(`${label} ${currentPointer} missing required field ${requiredField}`);
      }
      for (const [key, childSchema] of Object.entries(currentSchema.properties ?? {})) {
        if (key in current) visit(current[key], childSchema, `${currentPointer}/${key}`);
      }
    }
  }
}
