import fs from "node:fs";
import path from "node:path";
import { nowIso, readJson, validateSchemaValue, writeJson } from "./common.mjs";

const [, , previousRunDirArg, decisionPathArg, ...args] = process.argv;
if (!previousRunDirArg || !decisionPathArg) {
  console.error("Usage: node scripts/create-input-from-gate-decision.mjs <previous-run-dir> <human-gate-decision.json> [--output <next-input.json>]");
  process.exit(1);
}

const projectRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const previousRunDir = path.resolve(previousRunDirArg);
const decisionPath = path.resolve(decisionPathArg);
const outputPath = outputPathFromArgs(args);
const decision = readJson(decisionPath);
const workOrder = readJson(path.join(previousRunDir, "human-gate-work-order.project-cartographer.json"));
const previousInput = readJson(path.join(previousRunDir, "project-cartographer-input.json"));
const decisionSchema = readJson(path.join(projectRoot, "schemas/human-gate-decision.schema.json"));
const schemaFailures = validateSchemaValue(decision, decisionSchema, "human-gate-decision.project-cartographer.json");
failIf(schemaFailures.length, schemaFailures.join("\n"));

failIf(decision.run_id !== workOrder.run_id, `gate_resume.prior_run_ref_missing: decision run_id ${decision.run_id} does not match work order ${workOrder.run_id}`);
failIf(!decision.work_order_ref.includes("human-gate-work-order.project-cartographer.json"), "gate_resume.prior_run_ref_missing: work_order_ref must point to Human Gate work order");
failIf(!decision.work_order_ref.includes(normalizeProjectRel(previousRunDir)), "gate_resume.prior_run_ref_missing: work_order_ref must point to previous run dir");
failIf(!workOrder.allowed_decisions?.includes(decision.decision), `gate_resume.invalid_decision: ${decision.decision}`);

if (decision.decision === "approve_with_scope") {
  failIf(!(decision.approved_scope_paths ?? []).length, "gate_resume.invalid_decision: approve_with_scope requires approved_scope_paths");
  for (const scopePath of decision.approved_scope_paths) {
    failIf(scopePath.startsWith("/") || scopePath.includes(".."), `gate_resume.invalid_decision: invalid scope path ${scopePath}`);
  }
}
if (decision.decision === "approve_deep_index") {
  failIf(decision.approved_index_depth !== "deep", "gate_resume.invalid_decision: approve_deep_index requires approved_index_depth=deep");
}

if (decision.decision === "inventory_only") {
  const closeout = buildInventoryCloseout(decision, workOrder, previousRunDir);
  const closeoutPath = path.join(previousRunDir, "inventory-closeout-summary.json");
  writeJson(closeoutPath, closeout);
  console.log(`Inventory closeout written: ${closeoutPath}`);
  process.exit(0);
}

if (["request_changes", "reject", "veto"].includes(decision.decision)) {
  console.error(`gate_resume.invalid_decision: ${decision.decision} does not generate runnable input`);
  process.exit(1);
}

failIf(!outputPath, "gate_resume.prior_run_ref_missing: --output is required for runnable decisions");

const nextInput = buildNextInput(previousInput, decision, previousRunDir);
const inputSchema = readJson(path.join(projectRoot, "schemas/project-cartographer-input.schema.json"));
const inputFailures = validateSchemaValue(nextInput, inputSchema, "project-cartographer-input.json");
failIf(inputFailures.length, inputFailures.join("\n"));
writeJson(outputPath, nextInput);
console.log(`Next Project Cartographer input written: ${outputPath}`);

function buildNextInput(previousInputValue, decisionValue, previousRunDirValue) {
  const suffix = decisionValue.decision === "approve_deep_index" ? "deep" : "scope";
  const runId = `${previousInputValue.run_id}-${suffix}`;
  const next = {
    ...previousInputValue,
    run_id: runId,
    mode: decisionValue.decision === "approve_with_scope" ? "path_bootstrap" : previousInputValue.mode,
    scope: {
      ...(previousInputValue.scope ?? {}),
      scope_mode: decisionValue.decision === "approve_with_scope" ? "path_scope" : previousInputValue.scope?.scope_mode,
      scope_paths: decisionValue.decision === "approve_with_scope" ? decisionValue.approved_scope_paths : (previousInputValue.scope?.scope_paths ?? []),
      prior_project_map_run: normalizeProjectRel(previousRunDirValue)
    },
    index: {
      ...(previousInputValue.index ?? {}),
      requested_depth: "deep"
    },
    output: {
      ...(previousInputValue.output ?? {}),
      run_dir: `runs/${runId}`,
      final_answer_from_manifest_only: previousInputValue.output?.final_answer_from_manifest_only !== false
    }
  };
  delete next.created_at;
  return next;
}

function buildInventoryCloseout(decisionValue, workOrderValue, previousRunDirValue) {
  return {
    artifact_type: "inventory-closeout-summary",
    schema_version: "project-cartographer-v1",
    run_id: workOrderValue.run_id,
    decision_ref: normalizeProjectRel(decisionPath),
    work_order_ref: "human-gate-work-order.project-cartographer.json#/",
    allowed_consumer_agents: [],
    closeout_reason: "operator_selected_inventory_only",
    retained_artifacts: [
      "repository-index.json",
      "project-skeleton.json",
      "module-map.json"
    ].filter((artifact) => fs.existsSync(path.join(previousRunDirValue, artifact))),
    claim_boundary: {
      allowed: ["project map generated", "inventory accepted by operator", "downstream dispatch disabled"],
      forbidden: ["all code understood", "consumer agents allowed", "risk validated"]
    },
    created_at: nowIso()
  };
}

function outputPathFromArgs(values) {
  const index = values.indexOf("--output");
  if (index === -1) return null;
  return path.resolve(values[index + 1]);
}

function normalizeProjectRel(value) {
  return path.relative(projectRoot, path.resolve(value)).split(path.sep).join("/");
}

function failIf(condition, message) {
  if (!condition) return;
  console.error(message);
  process.exit(1);
}
