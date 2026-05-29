import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AUTOPILOT_POLICY, BATCH_POLICY, CONSUMER_AGENTS, PROJECT_ROOT, SCHEMA_VERSION, validateSchemaValue, readJson, writeJson, slug } from "./common.mjs";

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseArgs(process.argv.slice(2));
  const prompt = readPrompt(options);
  const result = createInputFromPrompt(prompt, options);

  if (!result.ok) {
    console.error(`${result.failure_code}: ${result.message}`);
    process.exit(1);
  }

  if (options.output) {
    writeJson(path.resolve(PROJECT_ROOT, options.output), result.input);
  } else {
    process.stdout.write(`${JSON.stringify(result.input, null, 2)}\n`);
  }
}

export function createInputFromPrompt(promptText, opts = {}) {
  const cwd = path.resolve(opts.cwd ?? process.cwd());
  const prompt = String(promptText ?? "");
  const targetSection = extractTargetSection(prompt);
  const targetText = targetSection ?? prompt;
  const github = extractGithubTarget(targetText);
  const rawLocalPath = extractLocalTarget(targetText, cwd);
  const localPath = github && rawLocalPath && !fs.existsSync(rawLocalPath.path) ? null : rawLocalPath;

  if (github && localPath && !targetSection) {
    return fail("prompt_adapter.invalid_target_accepted", "Prompt contains both a local path and a GitHub URL without an explicit target section.");
  }
  if (!github && !localPath) {
    return fail("prompt_adapter.invalid_target_accepted", "No runnable local path or GitHub URL target found.");
  }

  const explicitScopes = extractExplicitScopes(prompt);
  const treeScope = github?.scopePath ? [github.scopePath] : [];
  const scopePaths = normalizeScopePaths([...treeScope, ...explicitScopes], localPath?.path);
  const target = github
    ? { target_type: "github_repo", path: null, github_url: github.repositoryUrl, ref: github.ref ?? null }
    : { target_type: "local_repo", path: localPath.path, github_url: null, ref: null };

  if (localPath && !fs.existsSync(localPath.path)) {
    return fail("prompt_adapter.invalid_target_accepted", `Local target does not exist: ${localPath.path}`);
  }
  if (localPath) {
    for (const scopePath of scopePaths) {
      const absoluteScope = path.resolve(localPath.path, scopePath);
      if (!isSubpath(absoluteScope, localPath.path)) {
        return fail("prompt_adapter.invalid_target_accepted", `Scope path escapes target root: ${scopePath}`);
      }
    }
  }

  const consumerAgents = extractConsumerAgents(prompt);
  const requestedDepth = extractDepth(prompt);
  const explicitPathScope = scopePaths.length > 0;
  const autoBatchedProjectScope = !explicitPathScope && target.target_type === "local_repo" && requestedDepth !== "inventory_only";
  const mode = target.target_type === "github_repo"
    ? "github_bootstrap"
    : requestedDepth === "inventory_only"
      ? "inventory_only"
      : scopePaths.length
        ? "path_bootstrap"
        : "project_bootstrap";
  const runId = opts.runId ?? `short-${slug(target.github_url ?? target.path).replace(/\//g, "-") || "request"}`;
  const input = {
    artifact_type: "project-cartographer-input",
    schema_version: SCHEMA_VERSION,
    run_id: runId,
    mode,
    target,
    scope: {
      scope_mode: explicitPathScope ? "explicit_path_scope" : target.target_type === "github_repo" ? "github_repo_scope" : autoBatchedProjectScope ? "auto_batched_project_scope" : "project_scope",
      scope_paths: scopePaths,
      base_ref: null,
      head_ref: null,
      prior_project_map_run: null
    },
    index: {
      requested_depth: requestedDepth,
      allow_deep_index: true,
      max_candidate_source_files: 10000,
      max_wall_clock_minutes: 60
    },
    consumer_agents: consumerAgents,
    autopilot_policy: autoBatchedProjectScope
      ? {
          enabled: AUTOPILOT_POLICY.default_enabled,
          max_batches: AUTOPILOT_POLICY.default_max_batches,
          batch_size: extractBatchSize(prompt) ?? AUTOPILOT_POLICY.default_batch_size,
          default_completion_target: "common_handoff_interface_ready",
          merge_back_to_root_atlas: AUTOPILOT_POLICY.merge_back_to_root_atlas,
          stop_on_human_gate: AUTOPILOT_POLICY.stop_on_human_gate,
          policy_ref: "policies/autopilot-policy.json#/"
        }
      : explicitPathScope || requestedDepth === "inventory_only"
        ? {
            enabled: false,
            disabled_reason: explicitPathScope ? "explicit_path_scope" : "inventory_only_requested",
            policy_ref: "policies/autopilot-policy.json#/"
          }
        : undefined,
    human_gate: {
      required_on_deep_index: true,
      required_on_scope_narrowing: true,
      timeout_minutes: 60,
      default_on_timeout: "inventory_only"
    },
    batch_policy: autoBatchedProjectScope
      ? {
          first_batch_size: extractBatchSize(prompt) ?? BATCH_POLICY.default_first_batch_size,
          min_batch_size: BATCH_POLICY.min_first_batch_size,
          max_batch_size: BATCH_POLICY.max_first_batch_size,
          selection_strategy: BATCH_POLICY.selection_strategy,
          auto_run_first_batch: true
        }
      : explicitPathScope
        ? {
            auto_run_first_batch: false,
            selection_strategy: "user_specified_paths"
          }
        : undefined,
    atlas_policy: explicitPathScope
      ? {
          enabled: true,
          whole_project_inventory_required: false,
          unscanned_module_status: "not_in_scope"
        }
      : autoBatchedProjectScope
        ? {
            enabled: true,
            whole_project_inventory_required: true,
            unscanned_module_status: "inventory_only"
          }
        : undefined,
    output: {
      run_dir: opts.outputRunDir ?? `runs/${runId}`,
      final_answer_from_manifest_only: true
    }
  };
  if (input.autopilot_policy === undefined) delete input.autopilot_policy;
  if (input.batch_policy === undefined) delete input.batch_policy;
  if (input.atlas_policy === undefined) delete input.atlas_policy;

  const schema = readJson(path.join(PROJECT_ROOT, "schemas/project-cartographer-input.schema.json"));
  const schemaFailures = validateSchemaValue(input, schema, "project-cartographer-input");
  if (schemaFailures.length) {
    return fail("prompt_adapter.invalid_target_accepted", schemaFailures.join("; "));
  }
  return { ok: true, input };
}

function parseArgs(args) {
  const opts = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--prompt-file") opts.promptFile = args[++i];
    else if (arg.startsWith("--prompt-file=")) opts.promptFile = arg.slice("--prompt-file=".length);
    else if (arg === "--cwd") opts.cwd = args[++i];
    else if (arg.startsWith("--cwd=")) opts.cwd = arg.slice("--cwd=".length);
    else if (arg === "--run-id") opts.runId = args[++i];
    else if (arg.startsWith("--run-id=")) opts.runId = arg.slice("--run-id=".length);
    else if (arg === "--output-run-dir") opts.outputRunDir = args[++i];
    else if (arg.startsWith("--output-run-dir=")) opts.outputRunDir = arg.slice("--output-run-dir=".length);
    else if (arg === "--output") opts.output = args[++i];
    else if (arg.startsWith("--output=")) opts.output = arg.slice("--output=".length);
  }
  return opts;
}

function readPrompt(opts) {
  if (opts.promptFile) return fs.readFileSync(path.resolve(opts.promptFile), "utf8");
  if (!process.stdin.isTTY) return fs.readFileSync(0, "utf8");
  return "";
}

function extractTargetSection(prompt) {
  const patterns = [
    /目标项目\s*[:：]\s*([^\n]+)/i,
    /目标仓库\s*[:：]\s*([^\n]+)/i,
    /target\s*(?:project|repo|repository)?\s*[:：]\s*([^\n]+)/i
  ];
  for (const pattern of patterns) {
    const match = prompt.match(pattern);
    if (match) return match[1].trim();
  }
  return null;
}

function extractGithubTarget(text) {
  const urlMatch = text.match(/https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s]+)(?:\/([^\s，。；;]+))?)?/i);
  if (!urlMatch) return null;
  const owner = urlMatch[1];
  const repo = urlMatch[2].replace(/\.git$/i, "");
  return {
    repositoryUrl: `https://github.com/${owner}/${repo}.git`,
    ref: urlMatch[3] ?? null,
    scopePath: urlMatch[4] ? cleanScopePath(urlMatch[4]) : null
  };
}

function extractLocalTarget(text, cwd) {
  const fileUrl = text.match(/file:\/\/[^\s，。；;]+/i)?.[0];
  if (fileUrl) return { path: path.resolve(fileURLToPathSafe(fileUrl)) };
  const absolute = text.match(/(?:^|\s)(~(?:\/[^\s，。；;]+)?|\/(?:Users|tmp|var|opt|home|Volumes)\/[^\s，。；;]+)(?=$|\s|，|。|；|;)/)?.[1];
  if (absolute) return { path: normalizeLocalPath(absolute, cwd) };
  const relativeMatch = text.match(/(?:^|\s)(?:\.{1,2}\/[A-Za-z0-9_./-]+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)(?=$|\s|，|。|；|;)/);
  if (relativeMatch) return { path: normalizeLocalPath(relativeMatch[0].trim(), cwd) };
  return null;
}

function extractExplicitScopes(prompt) {
  const scopes = [];
  for (const pattern of [
    /(?:指定路径|路径范围|scope paths?|path scope|scope)\s*[:：]\s*([^\n]+)/ig,
    /(?:只分析|仅分析|聚焦)\s+([A-Za-z0-9_./-]+(?:\s*,\s*[A-Za-z0-9_./-]+)*)/ig
  ]) {
    for (const match of prompt.matchAll(pattern)) {
      scopes.push(...match[1].split(/[,，]/).map((item) => cleanScopePath(item)).filter(Boolean));
    }
  }
  return scopes;
}

function extractConsumerAgents(prompt) {
  const lower = prompt.toLowerCase();
  const agents = new Set();
  if (/灰盒|integration inspector|integration-inspector|graybox/.test(lower)) agents.add("integration-inspector");
  if (/白盒|code surgeon|code-surgeon|whitebox/.test(lower)) agents.add("code-surgeon");
  if (/黑盒|customer advocate|customer-advocate|blackbox/.test(lower)) agents.add("customer-advocate");
  return agents.size ? CONSUMER_AGENTS.filter((agent) => agents.has(agent)) : [...CONSUMER_AGENTS];
}

function extractDepth(prompt) {
  const lower = prompt.toLowerCase();
  if (/inventory[-_ ]?only|只做清单|仅清单/.test(lower)) return "inventory_only";
  if (/\bdeep\b|深度索引|深入理解|完整索引/.test(lower)) return "deep";
  return "standard";
}

function extractBatchSize(prompt) {
  const match = String(prompt ?? "").match(/(?:第一批|首批|batch(?:_size)?|批次)\D{0,12}([1-9][0-9]*)/i);
  if (!match) return null;
  const requested = Number(match[1]);
  if (!Number.isInteger(requested)) return null;
  if (requested < BATCH_POLICY.min_first_batch_size) return BATCH_POLICY.min_first_batch_size;
  if (requested > BATCH_POLICY.max_first_batch_size && !BATCH_POLICY.user_override_hard_limits) return BATCH_POLICY.max_first_batch_size;
  return requested;
}

function normalizeLocalPath(raw, cwd) {
  let value = raw.trim().replace(/\/+$/g, "");
  if (value === "~") value = process.env.HOME ?? value;
  else if (value.startsWith("~/")) value = path.join(process.env.HOME ?? "", value.slice(2));
  return path.resolve(cwd, value);
}

function normalizeScopePaths(values, targetRoot) {
  const out = [];
  for (const raw of values) {
    const scope = cleanScopePath(raw);
    if (!scope) continue;
    const normalized = targetRoot ? path.relative(targetRoot, path.resolve(targetRoot, scope)) : scope;
    const clean = normalized.split(path.sep).join("/").replace(/^\.\//, "");
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

function cleanScopePath(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/[。；;,，]+$/g, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/g, "");
}

function isSubpath(candidate, root) {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function fileURLToPathSafe(url) {
  return fileURLToPath(url);
}

function fail(failure_code, message) {
  return { ok: false, failure_code, message };
}
