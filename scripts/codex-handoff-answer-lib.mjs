import fs from "node:fs";
import path from "node:path";
import { readJson } from "./common.mjs";

const ROUTE_ORDER = ["integration-inspector", "code-surgeon", "customer-advocate"];

export function renderCodexHandoffAnswer(runDir) {
  const packet = readJson(path.join(runDir, "project-handoff-packet.json"));
  const atlasPath = path.join(runDir, "project-atlas.json");
  const autopilotPath = path.join(runDir, "autopilot-run-report.json");
  const atlas = fs.existsSync(atlasPath) ? readJson(atlasPath) : null;
  const autopilot = fs.existsSync(autopilotPath) ? readJson(autopilotPath) : null;
  const verdict = packet.compact_answer_verdict ?? {};
  const continuation = packet.optional_continuation ?? {};
  const routes = orderedRoutes(packet.agent_handoff_routes ?? []);
  const lines = [];

  lines.push(`已完成到 ${verdict.handoff_status ?? packet.map_build_status}。`);
  lines.push("");
  lines.push("**Compact Handoff Verdict**");
  lines.push(`- handoff_status=${verdict.handoff_status ?? packet.map_build_status}`);
  lines.push("- handoff_packet=project-handoff-packet.json");
  lines.push(`- automated_dispatch=${verdict.automated_dispatch ?? packet.dispatch_policy?.automated_dispatch?.status}`);
  lines.push(`- context_admission_required=${verdict.context_admission_required ?? packet.context_admission?.required}`);
  lines.push(`- whole_project_deep_ready=${verdict.whole_project_deep_ready ?? packet.atlas_summary?.whole_project_deep_ready}`);
  lines.push(`- global_full_depth_dispatch=${verdict.global_full_depth_dispatch ?? packet.dispatch_policy?.modes?.global_full_depth_dispatch?.status}`);
  lines.push(`- fault_injection_dispatch=${verdict.fault_injection_dispatch ?? packet.dispatch_policy?.modes?.fault_injection_dispatch?.status}`);
  lines.push("");
  lines.push("project-handoff-packet.json 是灰盒、白盒、黑盒的通用交接入口。");
  lines.push("");
  lines.push("**Agent Handoff Routes**");
  for (const route of routes) {
    lines.push(`- ${route.consumer_agent} -> ${route.next_action}`);
    lines.push(`  input_artifact=${artifactName(route.primary_input_ref)} admission=${route.admission_required ? "required" : "not_required"} allowed_mode=${(route.allowed_modes ?? []).join(",") || "none"} blocked_modes=${(route.blocked_modes ?? []).join(",") || "none"}`);
  }
  lines.push("");
  lines.push("**Coverage Snapshot**");
  lines.push(`- total_modules=${packet.module_state_summary?.total_modules ?? atlas?.coverage_summary?.total_module_count ?? 0}`);
  lines.push(`- deep_ready=${packet.module_state_summary?.deep_ready ?? atlas?.coverage_summary?.deep_ready_module_count ?? 0}`);
  lines.push(`- aggregate_partial=${packet.module_state_summary?.aggregate_partial ?? atlas?.coverage_summary?.aggregate_partial_module_count ?? 0}`);
  lines.push(`- inventory_only=${packet.module_state_summary?.inventory_only ?? atlas?.coverage_summary?.inventory_only_module_count ?? 0}`);
  lines.push(`- unknown=${packet.module_state_summary?.unknown ?? atlas?.coverage_summary?.unknown_module_count ?? 0}`);
  if (autopilot) {
    lines.push(`- autopilot_status=${autopilot.status}`);
    lines.push(`- autopilot_stop_reason=${autopilot.stop_reason}`);
  }
  lines.push("");
  lines.push("**Limits**");
  lines.push(`- write_runner_dispatch=${packet.dispatch_policy?.modes?.write_runner_dispatch?.status}`);
  lines.push(`- fault_injection_dispatch=${packet.dispatch_policy?.modes?.fault_injection_dispatch?.status}`);
  lines.push("- downstream agents must run context admission before making task-specific claims.");
  lines.push("");
  lines.push("**Optional Continuation**");
  lines.push(`- optional_continuation=${continuation.optional_continuation === true}`);
  lines.push(`- does_not_block_current_handoff=${continuation.does_not_block_current_handoff === true}`);
  lines.push(`- next_batch_paths=${(continuation.next_batch_paths ?? []).join(",") || "none"}`);
  lines.push("");
  lines.push("**Key Artifacts**");
  lines.push(`- final-answer-summary.md`);
  lines.push(`- project-handoff-packet.json`);
  lines.push(`- project-atlas.json`);
  lines.push(`- codex-handoff-answer.md`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function validateCodexHandoffAnswer(text) {
  const failures = [];
  const firstScreen = text.split(/\r?\n/).slice(0, 24).join("\n");
  const requiredFirstScreen = [
    "handoff_status=common_handoff_interface_ready",
    "handoff_packet=project-handoff-packet.json",
    "automated_dispatch=allowed_with_policy",
    "context_admission_required=true",
    "whole_project_deep_ready=false",
    "global_full_depth_dispatch=blocked",
    "fault_injection_dispatch=blocked",
    "project-handoff-packet.json 是灰盒、白盒、黑盒的通用交接入口。",
    "**Agent Handoff Routes**"
  ];
  for (const literal of requiredFirstScreen) {
    if (!firstScreen.includes(literal)) failures.push(`codex_answer.first_screen_missing: ${literal}`);
  }
  for (const route of [
    "integration-inspector -> context_admission_then_graybox_plan",
    "code-surgeon -> context_admission_then_whitebox_analysis",
    "customer-advocate -> context_admission_then_user_flow_inventory"
  ]) {
    if (!text.includes(route)) failures.push(`codex_answer.route_missing: ${route}`);
  }
  for (const literal of [
    "input_artifact=project-handoff-packet.json",
    "admission=required",
    "allowed_mode=readonly/context-admission",
    "write_runner_dispatch",
    "fault_injection_dispatch",
    "optional_continuation=",
    "does_not_block_current_handoff=true"
  ]) {
    if (!text.includes(literal)) failures.push(`codex_answer.detail_missing: ${literal}`);
  }
  const routeIndex = text.indexOf("**Agent Handoff Routes**");
  const artifactIndex = text.indexOf("**Key Artifacts**");
  if (routeIndex === -1 || artifactIndex === -1 || artifactIndex < routeIndex) failures.push("codex_answer.artifacts_before_routes");
  if (artifactRefCount(firstScreen) > 4) failures.push(`codex_answer.first_screen_artifact_density:${artifactRefCount(firstScreen)}`);
  if (/^\s*(\[?运行目录|运行目录|产物集中在|关键产物|最终摘要|交接包|项目地图 Atlas)/m.test(firstScreen)) {
    failures.push("codex_answer.artifact_list_first_wording");
  }
  return failures;
}

function orderedRoutes(routes) {
  const byAgent = new Map(routes.map((route) => [route.consumer_agent, route]));
  return [
    ...ROUTE_ORDER.map((agent) => byAgent.get(agent)).filter(Boolean),
    ...routes.filter((route) => !ROUTE_ORDER.includes(route.consumer_agent))
  ];
}

function artifactName(ref) {
  return String(ref ?? "").split("#")[0] || "none";
}

function artifactRefCount(text) {
  const matches = text.match(/\b[\w.-]+\.(?:json|md)#?\/?/g) ?? [];
  return new Set(matches).size;
}
