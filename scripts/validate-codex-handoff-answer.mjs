import fs from "node:fs";
import path from "node:path";
import { validateCodexHandoffAnswer } from "./codex-handoff-answer-lib.mjs";

const [, , answerArg] = process.argv;
if (!answerArg) {
  console.error("Usage: node scripts/validate-codex-handoff-answer.mjs <codex-handoff-answer.md>");
  process.exit(1);
}

const answerPath = path.resolve(answerArg);
const failures = validateCodexHandoffAnswer(fs.readFileSync(answerPath, "utf8"));
if (failures.length) {
  console.error(`Codex handoff answer validation failed: ${answerPath}`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Codex handoff answer validation passed: ${answerPath}`);
