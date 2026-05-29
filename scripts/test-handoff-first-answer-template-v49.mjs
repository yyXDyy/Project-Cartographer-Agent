import { artifactRefCount, assert, prepareV49Run } from "./v49-test-utils.mjs";

const { summary } = prepareV49Run("handoff-first-answer-template-v49");
const order = [
  "## Compact Handoff Verdict",
  "## Agent Handoff Routes",
  "## Coverage Snapshot",
  "## Limits",
  "## Optional Continuation",
  "## Key Handoff Artifacts",
  "## Common Handoff Verdict",
  "## Full Artifact Index"
];
for (const heading of order) assert(summary.includes(heading), `missing heading ${heading}`);
for (let i = 1; i < order.length; i += 1) {
  assert(summary.indexOf(order[i - 1]) < summary.indexOf(order[i]), `heading order invalid: ${order[i - 1]} before ${order[i]}`);
}
const firstScreen = summary.split(/\r?\n/).slice(0, 18).join("\n");
assert(firstScreen.includes("## Compact Handoff Verdict"), "compact verdict must be first-screen");
assert(firstScreen.includes("## Agent Handoff Routes"), "routes must be first-screen");
assert(artifactRefCount(firstScreen) <= 4, "first-screen artifact refs must be <=4");
assert(summary.indexOf("## Agent Handoff Routes") < summary.indexOf("## Full Artifact Index"), "routes must precede full artifact index");

console.log("PASS handoff-first-answer-template-v49");
