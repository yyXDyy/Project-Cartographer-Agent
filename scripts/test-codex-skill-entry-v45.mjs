import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const skillPath = path.join(root, "skills/orchestrator/SKILL.md");
const text = fs.readFileSync(skillPath, "utf8");

assert(text.includes("run-project-cartographer-autopilot.mjs"), "orchestrator skill should mention autopilot runner");
assert(/short prompt|短提示|default/i.test(text), "orchestrator skill should document short/default entry");

console.log("PASS codex-skill-entry-v45");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
