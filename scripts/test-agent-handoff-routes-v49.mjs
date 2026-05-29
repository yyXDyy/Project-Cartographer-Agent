import { assert, prepareV49Run, sectionText } from "./v49-test-utils.mjs";

const { packet, summary, manifest } = prepareV49Run("agent-handoff-routes-v49");
const routes = packet.agent_handoff_routes ?? [];
const expected = new Map([
  ["integration-inspector", "context_admission_then_graybox_plan"],
  ["code-surgeon", "context_admission_then_whitebox_analysis"],
  ["customer-advocate", "context_admission_then_user_flow_inventory"]
]);
assert(routes.length === expected.size, "must generate one route per consumer agent");
for (const [agent, action] of expected) {
  const route = routes.find((item) => item.consumer_agent === agent);
  assert(route, `missing route ${agent}`);
  assert(route.next_action === action, `route action mismatch ${agent}`);
  assert(route.primary_input_ref === "project-handoff-packet.json#/", `primary input mismatch ${agent}`);
  assert(route.admission_required === true, `admission required missing ${agent}`);
  assert(route.allowed_modes.includes("readonly/context-admission"), `allowed mode missing ${agent}`);
  assert(route.blocked_modes.includes("write_runner_dispatch"), `write runner blocked mode missing ${agent}`);
  assert(route.blocked_modes.includes("fault_injection_dispatch"), `fault injection blocked mode missing ${agent}`);
  assert(route.handoff_prompt_seed.includes("project-handoff-packet.json"), `handoff prompt seed missing packet ${agent}`);
}
const routeBlock = sectionText(summary, "## Agent Handoff Routes", "## Coverage Snapshot");
for (const [agent, action] of expected) {
  assert(routeBlock.includes(`${agent} -> ${action}`), `summary route missing ${agent}`);
  assert(routeBlock.includes("input_artifact=project-handoff-packet.json"), "summary route input missing");
  assert(routeBlock.includes("admission=required"), "summary route admission missing");
  assert(routeBlock.includes("allowed_mode=readonly/context-admission"), "summary route allowed mode missing");
}
assert(manifest.allowed_claims.some((claim) => claim.claim_id === "agent_handoff_routes"), "manifest must allow route claim");

console.log("PASS agent-handoff-routes-v49");
