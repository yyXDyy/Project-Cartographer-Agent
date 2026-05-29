import path from "node:path";
import { renderCodexHandoffAnswer } from "./codex-handoff-answer-lib.mjs";

const [, , runDirArg] = process.argv;
if (!runDirArg) {
  console.error("Usage: node scripts/render-codex-handoff-answer.mjs <run-dir>");
  process.exit(1);
}

console.log(renderCodexHandoffAnswer(path.resolve(runDirArg)).trimEnd());
