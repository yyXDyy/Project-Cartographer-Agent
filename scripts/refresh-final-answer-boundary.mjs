import path from "node:path";
import { buildFinalAnswerManifestFromArtifacts, buildLlmSynthesisBoundaryFromArtifacts } from "./final-answer-boundary-lib.mjs";
import { readRunArtifacts, writeHandoffPacket } from "./handoff-lib.mjs";
import { nowIso, writeJson } from "./common.mjs";

const [, , runDirArg] = process.argv;
if (!runDirArg) {
  console.error("Usage: node scripts/refresh-final-answer-boundary.mjs <run-dir>");
  process.exit(1);
}

const runDir = path.resolve(runDirArg);
const createdAt = nowIso();
writeHandoffPacket(runDir, { createdAt });
let artifacts = readRunArtifacts(runDir);
const manifest = buildFinalAnswerManifestFromArtifacts(artifacts);
writeJson(path.join(runDir, "project-cartographer-final-answer-manifest.json"), { ...manifest, created_at: createdAt });
artifacts = readRunArtifacts(runDir);
const synthesisBoundary = buildLlmSynthesisBoundaryFromArtifacts(artifacts);
writeJson(path.join(runDir, "llm-synthesis-boundary.json"), { ...synthesisBoundary, created_at: createdAt });
console.log(`Final answer boundary refreshed: ${runDir}`);
