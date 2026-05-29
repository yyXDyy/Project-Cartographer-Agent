import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

export function prepareV49Run(runId, options = {}) {
  const target = options.target ?? path.join(root, "fixtures/sample-repo");
  const runDir = path.join(root, `runs/${runId}`);
  const inputFile = path.join(root, `runs/${runId}-input.json`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.rmSync(inputFile, { force: true });
  execFileSync("node", ["scripts/create-input-from-request.mjs", "--cwd", root, "--run-id", runId, "--output", path.relative(root, inputFile)], {
    cwd: root,
    input: `请用 Project Cartographer Agent 为 ${target} 建立项目地图。`,
    stdio: ["pipe", "inherit", "inherit"]
  });
  execFileSync("node", ["scripts/run-project-cartographer.mjs", inputFile, runDir], { cwd: root, stdio: "inherit" });
  execFileSync("node", ["scripts/validate-run.mjs", runDir], { cwd: root, stdio: "inherit" });
  const summaryPath = path.join(runDir, "final-answer-summary.md");
  const summary = execFileSync("node", ["scripts/render-final-answer-summary.mjs", runDir], { cwd: root, encoding: "utf8" });
  fs.writeFileSync(summaryPath, summary);
  execFileSync("node", ["scripts/validate-final-answer-summary.mjs", runDir, summaryPath], { cwd: root, stdio: "inherit" });
  return { runDir, inputFile, summaryPath, summary, packet: readJson(path.join(runDir, "project-handoff-packet.json")), manifest: readJson(path.join(runDir, "project-cartographer-final-answer-manifest.json")) };
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function sectionText(text, startHeading, endHeading) {
  const start = text.indexOf(startHeading);
  if (start === -1) return "";
  const end = endHeading ? text.indexOf(endHeading, start + startHeading.length) : -1;
  return end === -1 ? text.slice(start) : text.slice(start, end);
}

export function artifactRefCount(text) {
  const matches = text.match(/\b[\w.-]+\.(?:json|md)#?\/?/g) ?? [];
  return new Set(matches).size;
}
