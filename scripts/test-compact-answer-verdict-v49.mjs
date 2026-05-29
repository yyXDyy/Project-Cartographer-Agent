import { assert, prepareV49Run } from "./v49-test-utils.mjs";

const { packet, summary, manifest } = prepareV49Run("compact-answer-verdict-v49");
const verdict = packet.compact_answer_verdict;
assert(verdict, "compact_answer_verdict missing");
assert(verdict.handoff_status === packet.map_build_status, "handoff_status must match map_build_status");
assert(verdict.handoff_packet_ref === "project-handoff-packet.json#/", "handoff packet ref must point to project-handoff-packet");
assert(verdict.automated_dispatch === packet.dispatch_policy.automated_dispatch.status, "automated_dispatch must match dispatch policy");
assert(verdict.context_admission_required === true, "context admission must be required");
assert(verdict.whole_project_deep_ready === packet.atlas_summary.whole_project_deep_ready, "whole_project_deep_ready must match atlas summary");
assert(verdict.blocked_dispatch_modes.includes("write_runner_dispatch"), "write runner must be blocked");
assert(verdict.blocked_dispatch_modes.includes("fault_injection_dispatch"), "fault injection must be blocked");
const firstScreen = summary.split(/\r?\n/).slice(0, 18).join("\n");
for (const literal of [
  "handoff_status=common_handoff_interface_ready",
  "handoff_packet=project-handoff-packet.json",
  "automated_dispatch=allowed_with_policy",
  "context_admission_required=true",
  "global_full_depth_dispatch=blocked",
  "fault_injection_dispatch=blocked"
]) {
  assert(firstScreen.includes(literal), `first screen missing ${literal}`);
}
assert(manifest.allowed_claims.some((claim) => claim.claim_id === "compact_answer_verdict"), "manifest must allow compact answer verdict claim");

console.log("PASS compact-answer-verdict-v49");
