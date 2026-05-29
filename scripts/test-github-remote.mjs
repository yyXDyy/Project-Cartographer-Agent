import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const runDir = "runs/github-remote";
fs.rmSync(path.join(root, runDir), { recursive: true, force: true });

try {
  execFileSync("node", ["scripts/run-project-cartographer.mjs", "fixtures/github-remote/input.json", runDir], {
    cwd: root,
    stdio: "inherit"
  });
  execFileSync("node", ["scripts/validate-run.mjs", runDir, "--print-metrics"], {
    cwd: root,
    stdio: "inherit"
  });
  const mutationAudit = JSON.parse(fs.readFileSync(path.join(root, runDir, "github-mutation-audit.json"), "utf8"));
  const cache = JSON.parse(fs.readFileSync(path.join(root, runDir, "repository-cache-manifest.json"), "utf8"));
  const commandSummary = JSON.parse(fs.readFileSync(path.join(root, runDir, "project-cartographer-command-summary.json"), "utf8"));
  const requiredSteps = new Set(["cmd.github.001", "cmd.github.002", "cmd.github.003"]);
  const steps = new Set(commandSummary.commands.map((command) => command.logical_step));
  for (const step of requiredSteps) {
    if (!steps.has(step)) throw new Error(`github remote profile missing ${step}`);
  }
  if (mutationAudit.status !== "passed") throw new Error("github remote mutation audit did not pass");
  if (mutationAudit.attempted_mutations.length) throw new Error("github remote profile attempted mutations");
  if (cache.read_only !== true) throw new Error("github remote cache manifest is not read_only");
  if (!cache.cache_key.startsWith("github:")) throw new Error("github remote cache key is not stable");
  if (!cache.scope_hash.startsWith("sha256:")) throw new Error("github remote scope hash is missing");
  if (!cache.resolved_commit || cache.resolved_commit === "unknown") throw new Error("github remote resolved commit missing");
  console.log("PASS github-remote");
} catch (error) {
  console.error(error.message ?? error);
  process.exit(1);
}
