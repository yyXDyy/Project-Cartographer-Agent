# Project Cartographer Optimization Plan v1

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 从 `review_grade` 走向 v1 的工程实施计划。它不是外部代码地图工具选型清单，也不是“把某个开源项目接进来”的方案。

v1 的核心路线是：

```text
Project Cartographer = LLM 编排与归纳 + 脚本事实采集与校验 + Skill 约束脚本触发时机。
```

参考证据来自 [project-cartographer-reference-research-v1.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/project-cartographer-reference-research-v1.md)，覆盖本地 7 个参考项目：

```text
aider, repomix, Serena, OpenHands, ts-morph, tree-sitter, go-callvis
```

本文档要求每条技术路线都必须有对应的效果目标。工程师应按本文档拆 PR、写 schema、补 fixtures、更新 validation，并在每个 milestone 结束时跑完对应验证命令。

冲突时按以下优先级处理：

| 优先级 | 来源 | 用途 |
| ---: | --- | --- |
| 1 | `docs/project-cartographer-agent-spec.md` | 长期不变量、产物边界、Agent 职责 |
| 2 | `policies/*.json`、`schemas/*.schema.json` | 机器可校验规则 |
| 3 | `skills/*/SKILL.md` | Codex runtime 执行约束 |
| 4 | 本文档 | v1 工程实施计划 |
| 5 | README、聊天记录、临时报告 | 面向人解释 |

## 1. v1 范围

### 1.1 v1 Required

v1 required 只包含能直接提升“项目地图可信度、可审计性、可被下游 Agent 消费”的能力。

| Route | 状态 | 工程目标 | 效果目标 |
| --- | --- | --- | --- |
| Skill-governed script trigger | v1 required | 用 skill 和 runner audit 约束什么时候必须运行脚本 | Codex 不再依赖长 prompt 记住流程；required trigger coverage = `1.0` |
| Script fact pipeline | v1 required | 把事实采集拆成 search / collect / process / security / metrics / output 阶段 | skipped/excluded/unknown 都有 reason；pipeline stage coverage = `1.0` |
| Map ranking and budget | v1 required | 给 repo map 增加 important files、rank reason、token budget | 大项目输出可控且有证据排序；map budget fit error `<= 0.15` |
| LLM synthesis boundary | v1 required | 所有 LLM 归纳字段记录输入 artifact refs、source refs、confidence、unknowns | LLM 不再成为 source of truth；synthesis ref coverage = `1.0` |
| TS / Go parser quality lift | v1 required | 提升 TS/Go entrypoint、contract、data object 的确定性识别质量 | TS/Go entrypoint precision `>= 0.90`，recall `>= 0.85` |
| Short request entry | v1 required | 让 Codex 可从短请求生成 canonical input 并运行 runner | 用户不需要写长流程 prompt；local path extraction accuracy `>= 0.95` |
| Failure-code and validation closure | v1 required | 新增 failure codes、schemas、fixtures、negative tests | 所有新增规则都有机器校验；negative fixture pass rate = `1.0` |

### 1.1.1 v1 Release Checkpoints

v1 required 可以分阶段验收，但只有最后一个 checkpoint 通过才允许宣称 `v1 complete`。

| Checkpoint | PR Range | User-visible Capability | May Claim | Must Not Claim |
| --- | --- | --- | --- | --- |
| `v1-foundation` | `PR-0` through `PR-2b` | script trigger、pipeline、security minimum 可审计 | runner 基础事实管线存在 | 项目地图质量已达标 |
| `v1-map-quality` | `PR-3` through `PR-5c2b` | map ranking、LLM boundary、TS/Go parser quality 可量化 | 标准 run 产物可复算 | 短请求可用 |
| `v1-core-closure` | `PR-6a` through `PR-6b` | v1 closure 报告和 enforcement 通过 | PR-0 到 PR-6b 无验证债 | 用户不需要长 prompt |
| `v1-short-entry` | `PR-7a` through `PR-7b` | 短请求 -> canonical input -> runner -> validate-run 的 E2E 可用 | `v1 complete` | all code understood |

Rules:

- `PR-6b` 通过后只能称为 `v1-core-closure`，不能称为完整 v1。
- `PR-7b` 是 v1 completion gate，因为 v1 required 明确包含 short request entry。
- README 的短请求用法只能在 `PR-7b` 更新；`PR-7a` 只实现 adapter 和 fixtures。
- 在 `PR-7b` 之前，用户仍应通过 canonical input 或明确长 prompt 使用 runner。

### 1.2 v1.1

v1.1 做增量刷新。它很重要，但不阻塞 v1 required 验收。

| Route | 状态 | 工程目标 | 效果目标 |
| --- | --- | --- | --- |
| Incremental refresh | v1.1 | 基于 file hash 和 artifact refs 只刷新受影响地图片段 | unchanged artifact hash stability `>= 0.95`；incremental time `<= 0.50 * full run` |

### 1.3 Optional / Experimental

以下能力默认关闭。只有用户指定 deep/refill，或 downstream admission 明确要求时才触发。

| Route | 状态 | 工程目标 | 效果目标 |
| --- | --- | --- | --- |
| LSP references/calltree | optional | 为 deep/refill 提供 read-only symbol query | LSP failure becomes unknown/gate = `1.0` |
| Go callgraph | optional | 为 Go deep/refill 输出 supplemental callgraph artifact | algorithm recorded = `1.0`；scope filters recorded = `1.0` |
| Graph query / MCP | optional | 查询已生成 artifact，不做写入 | read-only hint coverage = `1.0` |

## 2. 参考证据到技术路线的映射

v1 吸收的是模式，不照搬工具栈。

| 技术路线 | 参考证据 | 吸收点 | 不照搬 |
| --- | --- | --- | --- |
| Skill-governed script trigger | repomix skill、OpenHands skills | trigger / do-not-trigger / required-script sections；skill source and merge order | 不自动安装 repo-local hook，不允许项目 skill 覆盖根规范红线 |
| Script fact pipeline | repomix pack pipeline、Serena ignore spec | search、collect、process、security、metrics、output 可审计；ignored path source recorded | 不把 full content pack 当 source of truth |
| Map ranking and budget | aider RepoMap、tree-sitter tags | important root files、def/ref hints、rank reason、token budget | 不把 PageRank 当模块事实 |
| LLM synthesis boundary | Serena shortened result、OpenHands skill context | LLM 合成字段必须带 artifact refs、source refs、confidence、unknowns | 不把自然语言 summary 当唯一证据 |
| TS parser quality | ts-morph | tsconfig/workspace detection、import resolution、referenced source files | 不用 ts-morph 做写入/重构 |
| Multi-language parser discipline | tree-sitter | node ranges、parse timing、parse failure unknown、mixed-language unknown | 不把 parser success 等同语义正确 |
| Go deep/refill | go-callvis | algorithm、roots、scope filters、supplemental output | 不默认全量 Go callgraph |

## 3. v1 工程路线总表

每条路线都必须产出 artifact、schema、validator、fixtures 和效果指标。

| Route | PR 建议 | 主要改动文件 | 新增/强化 artifact | 效果目标 | 验收命令 |
| --- | --- | --- | --- | --- | --- |
| Failure-code registry baseline | PR-0 | `policies/failure-codes.json`, `scripts/validate-project.mjs` | registry delta | failure code registry internal consistency = `1.0` | `npm run validate` |
| Skill-governed script trigger | PR-1 | `skills/*/SKILL.md`, `scripts/run-project-cartographer.mjs`, `scripts/validate-run.mjs`, `schemas/script-trigger-audit.schema.json` | `script-trigger-audit.json` | required trigger coverage = `1.0` | `npm run test:script-trigger` |
| Script fact pipeline skeleton | PR-2a | `scripts/run-project-cartographer.mjs`, `scripts/validate-run.mjs`, `schemas/script-fact-pipeline-report.schema.json` | `script-fact-pipeline-report.json` | pipeline stage coverage = `1.0` | `npm run test:script-fact-pipeline` |
| Reason coverage and security minimum | PR-2b | `scripts/run-project-cartographer.mjs`, `scripts/validate-run.mjs`, pipeline fixtures | skipped reasons and security stage | reason coverage = `1.0`; security stage recorded = `1.0` | `npm run test:script-fact-pipeline` |
| Map ranking and budget | PR-3 | `scripts/run-project-cartographer.mjs`, `schemas/map-budget-report.schema.json`, repository / module / entrypoint schemas | `map-budget-report.json`; `important_root_files`; `rank_reasons` | map budget fit error `<= 0.15`; ranked ref resolution = `1.0` | `npm run test:map-budget` |
| LLM synthesis boundary artifact | PR-4a | `scripts/run-project-cartographer.mjs`, `schemas/llm-synthesis-boundary.schema.json` | `llm-synthesis-boundary.json` | synthesized item source/artifact ref coverage = `1.0` | `npm run test:llm-synthesis-boundary` |
| Final answer synthesis integration | PR-4b | `scripts/render-final-answer-summary.mjs`, `scripts/validate-final-answer-summary.mjs` | final-answer synthesis checks | manifest and synthesis boundary claim validation passes | `npm run validate:final` |
| Parser quality report shell | PR-5a1 | parser report helpers, `schemas/parser-quality-report.schema.json`, parser failure fixtures | `parser-quality-report.json` shell | hidden parser failure = `0`; elapsed recorded = `1.0` | `npm run test:parser-quality` |
| Parser fixture matching engine | PR-5a2 | parser fixture evaluator, expected result fixtures | precision/recall fixture report | true-positive matching engine = passing | `npm run test:parser-quality` |
| TypeScript parser fixture baseline | PR-5b1 | TS parser fixtures, fixture evaluator inputs | TS expected entrypoints/contracts/data objects/import hints | TS fixture sample coverage `1.0`; baseline report generated; thresholds not enforced yet | `npm run test:parser-quality` |
| TypeScript parser entrypoint quality lift | PR-5b2a | TS route/API parser helpers | TS entrypoint precision/recall metrics | TS entrypoint precision `>= 0.90`; recall `>= 0.85`; hidden parser failure `0` | `npm run test:parser-quality` |
| TypeScript contract/data quality lift | PR-5b2b | TS contract/data parser helpers | TS contract/data object fixture metrics | TS contract recall `>= 0.85`; data object recall `>= 0.85`; false-positive trap count `>= 2` | `npm run test:parser-quality` |
| Go parser fixture baseline | PR-5c1 | Go parser fixtures, fixture evaluator inputs | Go expected entrypoints/data objects/dependency hints | Go fixture sample coverage `1.0`; baseline report generated; thresholds not enforced yet | `npm run test:parser-quality` |
| Go parser entrypoint quality lift | PR-5c2a | Go handler parser helpers | Go entrypoint precision/recall metrics | Go entrypoint precision `>= 0.90`; recall `>= 0.85`; hidden parser failure `0` | `npm run test:parser-quality` |
| Go data/dependency quality lift | PR-5c2b | Go struct/interface/import parser helpers | Go data object and dependency fixture metrics | Go data object recall `>= 0.85`; interface candidate recall `>= 0.85`; package hint recall `>= 0.85` | `npm run test:parser-quality` |
| Global validation closure report | PR-6a | `schemas/v1-validation-closure-report.schema.json`, closure audit helpers | `v1-validation-closure-report.json` | closure metrics computed from artifacts and fixtures; report schema validation passes | `npm run validate` |
| Global validation closure enforcement | PR-6b | `scripts/validate-project.mjs`, `scripts/test-project-cartographer.mjs`, docs index, coverage audit | closure enforcement checks | every schema/failure code/fixture is wired and tested; no open seed exceptions | `npm run test:v1-closure`; `npm run verify:cartographer` |
| Short request adapter parser | PR-7a | `scripts/create-input-from-request.mjs`, adapter parser fixtures | canonical input from prompt | local/GitHub target extraction `>= 0.95`; invalid target rejection = `1.0` | `npm run test:prompt-adapter` |
| Short request E2E and docs | PR-7b | README, prompt E2E fixtures, package script wiring | adapter -> runner -> validate-run flow | E2E local-path and path-scope fixtures pass; adapter writes `0` target-repo files | `npm run test:prompt-adapter` |

### 3.0.1 Engineer Execution Matrix

工程师执行时按这张表判断“当前 PR 到底要交付什么”。如果某项不属于当前 PR，默认不得顺手实现。

| PR | One-line Deliverable | Primary Artifact / Fixture | Primary Gate | Exit Criteria |
| --- | --- | --- | --- | --- |
| `PR-0` | 注册 v1 failure codes | `policies/failure-codes.json` | `npm run validate` | registry 无重复、无非法 severity/category |
| `PR-1` | 证明 required skill stages 被执行 | `script-trigger-audit.json` | `npm run test:script-trigger` | trigger coverage 和 command ref resolution 都为 `1.0` |
| `PR-2a` | 证明事实采集 pipeline 阶段完整 | `script-fact-pipeline-report.json` | `npm run test:script-fact-pipeline` | required pipeline stage coverage 为 `1.0` |
| `PR-2b` | 证明 skipped reason 与 security minimum 完整 | pipeline security stage fixtures | `npm run test:script-fact-pipeline` | reason/security metrics 都为 `1.0` |
| `PR-3` | 证明 map ranking 和 token budget 可复算 | `map-budget-report.json` | `npm run test:map-budget` | budget/ref/rank reason gate 全过 |
| `PR-4a` | 证明 LLM 合成字段有边界 | `llm-synthesis-boundary.json` | `npm run test:llm-synthesis-boundary` | source/artifact/confidence coverage 都为 `1.0` |
| `PR-4b` | 证明 final answer 不能越过 manifest/boundary | final answer negative fixtures | `npm run validate:final` | 三类 overclaim fixture 都失败在预期 code |
| `PR-5a1` | 证明 parser 失败会进入 unknown | `parser-quality-report.json` | `npm run test:parser-quality` | hidden parser failure 为 `0`，elapsed 记录为 `1.0` |
| `PR-5a2` | 证明 fixture matching engine 可复算 | parser fixture report | `npm run test:parser-quality` | malformed expected fixture 被拒绝 |
| `PR-5b1` | 建立 TS fixture baseline | `fixtures/parser-quality/ts-router-project` | `npm run test:parser-quality` | TS baseline report 生成，trap 数达标 |
| `PR-5b2a` | 提升 TS entrypoint 识别 | TS entrypoint metrics | `npm run test:parser-quality` | precision `>=0.90`，recall `>=0.85` |
| `PR-5b2b` | 提升 TS contract/data/dependency 识别 | TS contract/data/dependency metrics | `npm run test:parser-quality` | recall thresholds 全达标且 entrypoint 阈值未回退 |
| `PR-5c1` | 建立 Go fixture baseline | `fixtures/parser-quality/go-service-project` | `npm run test:parser-quality` | Go baseline report 生成，trap 数达标 |
| `PR-5c2a` | 提升 Go entrypoint 识别 | Go entrypoint metrics | `npm run test:parser-quality` | precision `>=0.90`，recall `>=0.85` |
| `PR-5c2b` | 提升 Go data/interface/dependency 识别 | Go data/interface/dependency metrics | `npm run test:parser-quality` | recall thresholds 全达标且 entrypoint 阈值未回退 |
| `PR-6a` | 生成 closure report 但不阻断 | `v1-validation-closure-report.json` | `npm run validate` | report schema 通过，open exceptions 有 owner/close condition |
| `PR-6b` | 启用 closure enforcement | closure negative fixtures | `npm run test:v1-closure`; `npm run verify:cartographer` | open exceptions 为 `0`，release samples 和 artifact rollout 全达标 |
| `PR-7a` | 从短请求生成 canonical input | prompt adapter fixture report | `npm run test:prompt-adapter` | target extraction、scope preservation、invalid rejection 达标 |
| `PR-7b` | 短请求 E2E 和 README 用法落地 | adapter E2E fixtures | `npm run verify:cartographer` | adapter -> runner -> validate-run 通过，README 示例来自 fixtures |

All PRs must also pass:

```bash
npm run validate
npm run verify:cartographer
```

Artifact rollout rule:

- After a v1 required artifact lands in its owning PR, every successful standard run must emit that artifact.
- If a PR needs a temporary `fixture_opt_in` exception to avoid rewriting all existing fixtures at once, the exception must be documented in that milestone and removed by PR-6b.
- PR-6b must fail if any v1 required artifact remains opt-in for standard runs.
- Optional, v1.1, deep, or refill artifacts are not required for standard runs unless their feature is explicitly enabled.

Authoritative v1 standard-run artifact list:

```text
script-trigger-audit.json
script-fact-pipeline-report.json
map-budget-report.json
llm-synthesis-boundary.json
parser-quality-report.json
```

`v1-validation-closure-report.json` is introduced by PR-6a and enforced by PR-6b, but it is not emitted by every standard run.

Standard-run artifact rule:

- The list above is the required v1 delta artifact list. It does not replace baseline map artifacts such as `project-skeleton.json`, `repository-index.json`, `module-map.json`, `entrypoint-map.json`, `unknown-region-report.json`, context views, source map, command summary, and final-answer manifest.
- A standard run is successful only when both baseline required artifacts and every landed v1 delta artifact validate.
- PR-6b checks that landed v1 delta artifacts are no longer `fixture_opt_in`; it must not weaken baseline artifact validation.

### 3.1 Required PR Dependency DAG

v1 required work must follow this dependency graph. A PR may start in parallel only when every upstream node on its path is merged or locally available in the implementation branch.

```text
PR-0
  -> PR-1
    -> PR-2a
      -> PR-2b
        -> PR-3 ------------------------------+
        -> PR-4a -> PR-4b --------------------+
        -> PR-5a1 -> PR-5a2                  |
                    -> PR-5b1 -> PR-5b2a -> PR-5b2b
                    -> PR-5c1 -> PR-5c2a -> PR-5c2b

Join condition for PR-6a:
  PR-3 + PR-4b + PR-5b2b + PR-5c2b
    -> PR-6a -> PR-6b -> PR-7a -> PR-7b
```

Parallelization rules:

- `PR-3`, `PR-4a`, and `PR-5a1` may run in parallel after `PR-2b`.
- `PR-4b` must wait for `PR-4a`; it must not silently bypass `llm-synthesis-boundary.json`.
- `PR-5b1` and `PR-5c1` may run in parallel after `PR-5a2`.
- `PR-5b2a` must wait for `PR-5b1`; `PR-5b2b` must wait for `PR-5b2a` so contract/data extraction does not hide route/API recall debt.
- `PR-5c2a` must wait for `PR-5c1`; `PR-5c2b` must wait for `PR-5c2a` so Go data/dependency extraction does not hide handler recall debt.
- `PR-6a` waits for `PR-3`, `PR-4b`, `PR-5b2b`, and `PR-5c2b`.
- `PR-6b` waits for `PR-6a`; enforcement must not start until the closure report exists and can explain every failure.
- `PR-7a` waits for `PR-6b`; short-request UX must not hide unresolved validation debt.
- `PR-7b` waits for `PR-7a`; E2E documentation must use the same adapter behavior tested by fixtures.

Readiness rule:

- A PR is `ready_to_start` only when every upstream PR in the DAG has passed its own validation command plus `npm run validate` and `npm run verify:cartographer` in the current implementation branch.
- Fixture authoring may start early when it does not change runtime behavior, but the PR must not merge before its dependency condition is met.
- `PR-7a` parser fixture design may start after `project-cartographer-input.schema.json` is stable, but the adapter PR remains merge-blocked by `PR-6b`.
- A downstream PR must not compensate for an upstream metric failure by weakening thresholds, skipping fixtures, or changing failure-code severity.

### 3.1.1 PR-6 And PR-7 Boundary

`PR-6a` / `PR-6b` close validation debt for the map pipeline. `PR-7a` / `PR-7b` add the user-facing short request entry. These two concerns must not blur.

| Boundary | Owned By | Allowed Work | Forbidden Work |
| --- | --- | --- | --- |
| Closure report schema and metric collection | `PR-6a` | compute closure metrics, list open exceptions, validate report schema | fail build on below-target closure metrics |
| Closure enforcement | `PR-6b` | fail on open exceptions, missing fixtures, low samples, missing artifact rollout, stale ledger | implement prompt adapter parsing |
| Prompt adapter parser | `PR-7a` | parse prompt to canonical input, evaluate fixture partitions | run cartographer, update README usage |
| Short request E2E and docs | `PR-7b` | adapter -> runner -> validate-run fixtures, README examples copied from passing fixtures | introduce new map facts outside runner |

Hard sequencing:

- `PR-6b` must not require `test:prompt-adapter`; that command does not exist until `PR-7a`.
- `PR-7a` must not start from unclosed PR-6b exceptions. If closure still reports open exceptions, fix closure first.
- `PR-7b` must not rewrite adapter behavior to make README examples pass; examples must be derived from already passing fixtures.

### 3.2 PR Size And Merge Contract

Each v1 required PR must stay small enough to review by artifact and failure mode.

Per-PR limits:

- A PR may introduce at most one new standard-run artifact, except PR-6a which introduces only the closure report.
- A PR may introduce at most one new package test command.
- A PR must include positive fixture coverage for every new schema it introduces.
- A PR must include at least one negative fixture for every new blocking validation rule it activates.
- A PR must not introduce optional, v1.1, deep, refill, LSP, callgraph, MCP, or repo-local hook behavior unless the milestone explicitly lists it.
- A PR must not change final answer wording unless its milestone owns final answer behavior.

Reviewable completion checklist for every PR:

```text
schema added or updated
runner emits or preserves the owned artifact
validate-run or validate-project checks the owned metrics
positive fixture passes
negative fixture fails with expected failure code
package.json exposes the milestone test command
npm run validate passes
npm run verify:cartographer passes
```

If a PR cannot satisfy this checklist without touching unrelated areas, split it before implementation.

Engineer start checklist for each PR:

1. Confirm every upstream PR in section 3.1 has `status` of `verified` or `merged` in [project-cartographer-v1-execution-ledger.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/project-cartographer-v1-execution-ledger.md).
2. Run the upstream milestone command and `npm run verify:cartographer` before editing runtime behavior.
3. Identify exactly one owned artifact or one owned fixture family for the PR.
4. Add or update the positive fixture first, then the producer, then validator, then negative fixture.
5. Update the execution ledger only after the milestone command and `npm run verify:cartographer` pass in the same worktree.

### 3.3 PR Execution Ledger

工程执行时必须维护一个机器可读或 Markdown 表格账本，避免“看起来做过”但无法判断能否继续下游 PR。

Recommended location:

```text
docs/project-cartographer-v1-execution-ledger.md
```

Required columns:

| Column | Required Values |
| --- | --- |
| `pr_id` | `PR-0` through `PR-7b` |
| `status` | `not_started`, `in_progress`, `blocked`, `implemented`, `verified`, `merged` |
| `upstream_verified` | `true` or `false` |
| `owned_artifacts` | artifact filenames introduced or changed by this PR |
| `owned_metrics` | metric names introduced or enforced by this PR |
| `positive_fixtures` | fixture paths |
| `negative_fixtures` | fixture paths and expected failure codes |
| `validation_commands` | commands run for this PR |
| `open_exceptions` | empty list or exception ids with close PR |

Rules:

- `verified` requires the milestone command, `npm run validate`, and `npm run verify:cartographer` to pass in the same worktree.
- `merged` requires `verified = true` and no open exception owned by that PR unless the exception is explicitly allowed to close in PR-6b.
- `PR-6a` must read this ledger as one closure input. Missing ledger entries count as `open_exceptions[]`, not as success.
- `implemented` means code or docs exist but full validation has not passed; downstream PRs must treat it as not ready.
- `PR-6b` may temporarily be `implemented` while it is enforcing its own ledger row. Before `PR-7a` starts, the `PR-6b` row itself must be updated to `verified` or `merged`.

## 4. Implementation Rules

本节钉住 v1 required 的实现口径。后续 schema、runner、validator、fixtures 必须按这些规则实现，避免同一个指标被不同 PR 用不同口径计算。

### 4.1 Required Trigger Source

`required_triggers` 的权威来源在 v1 不从 Markdown 动态解析。

Implementation rule:

- The authoritative source is a deterministic trigger registry in code or policy, preferably `policies/project-cartographer-policy.json` if this grows beyond a small constant.
- `skills/*/SKILL.md` must document the same stage ids, but Markdown skill text is not the source used for metric calculation.
- `validate-project.mjs` must check that skill docs mention every required stage id from the registry.
- `script-trigger-audit.json` must record both the registry stage id and the skill that documents it.

Required v1 trigger stages:

```text
scope_admission, repository_indexing, skeleton_build, unknown_gate,
consumer_view_generation, final_answer_manifest
```

Stage ownership map:

| Stage | Owning Skill | Required Artifact Evidence |
| --- | --- | --- |
| `scope_admission` | `orchestrator` or `intake-and-scope` | `scope-admission.json#` |
| `repository_indexing` | `repository-indexing` | `repository-index.json#` |
| `skeleton_build` | `repository-indexing` | `project-skeleton.json#` |
| `unknown_gate` | `orchestrator` | `unknown-region-report.json#`, `completeness-gate-report.json#` |
| `consumer_view_generation` | `view-generation` | `whitebox-context-view.json#`, `graybox-context-view.json#`, or `blackbox-context-view.json#` for requested consumers |
| `final_answer_manifest` | `orchestrator` | `project-cartographer-final-answer-manifest.json#` |

Rules:

- `script-trigger-audit.json.required_triggers[].stage` must use a stage from the table above.
- `script-trigger-audit.json.required_triggers[].skill` must equal the owning skill unless the table explicitly allows an alternative.
- `script-trigger-audit.json.required_triggers[].artifact_refs` must include at least one required artifact evidence ref for that stage.
- Consumer view generation is complete only for the consumer agents requested by canonical input.
- For stages with alternative owning skills, `skill_required_stage_doc_coverage` passes when at least one allowed skill documents the stage.
- Alternative owning skills may both document the same stage, but they must not define conflicting required artifacts.
- `skill_required_stage_doc_coverage` must be recorded in `v1-validation-closure-report.json` during PR-6a closure reporting and enforced in PR-6b.

Effect target:

```text
required_trigger_coverage = 1.0
skill_required_stage_doc_coverage = 1.0
```

### 4.2 Security Stage Minimum Behavior

The `security` pipeline stage is required in v1, but v1 does not require a full secret scanner.

Minimum `security` stage fields:

```json
{
  "stage": "security",
  "status": "completed",
  "enabled": true,
  "checks": ["mutation_guard", "sensitive_path_scan"],
  "command_refs": ["cmd-006"],
  "findings": []
}
```

Allowed checks:

```text
mutation_guard, sensitive_path_scan, suspicious_file_scan, secret_scan
```

Rules:

- `mutation_guard` is required for all runs and must confirm no target-repo write command was executed by Project Cartographer.
- `sensitive_path_scan` is required for all runs and must at least classify obvious sensitive paths such as `.env`, secret files, private keys, credentials, kubeconfig, and cloud provider credentials as `security_sensitive` when skipped or excluded.
- `secret_scan` is optional in v1. If omitted, the security stage must record `enabled_checks` and `omitted_checks`.
- If the security stage is skipped, it must include `skipped_reason`; otherwise `script_trigger.required_stage_missing` or `script_fact.skipped_reason_missing` applies.

Measurable minimum:

- `mutation_guard_recorded = 1.0` only when every target-repo command entry has `mutation_class` and no standard cartography run command has `mutation_class` in `["write", "remote_write"]`.
- Allowed `mutation_class` values are `read`, `metadata_read`, `local_artifact_write`, `write`, and `remote_write`.
- `local_artifact_write` is allowed only for writes inside the Project Cartographer tool repo output directory, not inside the target repo.
- `sensitive_path_scan_recorded = 1.0` only when the security stage records scanned patterns, matched sensitive candidates, and the classification for each candidate.
- The v1 sensitive path pattern set must include at least `.env`, `.env.*`, `*secret*`, `*credential*`, `*private-key*`, `id_rsa`, `kubeconfig`, `.kube/config`, `*.pem`, and `*.key`.

### 4.3 Token Count Rule

v1 must use a deterministic token estimator. It must not depend on an external tokenizer service.

Default estimator:

```text
estimated_tokens = ceil(rendered_map_payload_char_count / 4)
```

Scope:

- `actual_tokens` counts only the rendered map payload represented by `map-budget-report.ranked_items`.
- It must not count full source files, complete run artifacts, logs, or final answer text.
- The estimator name and input character count must be recorded in `map-budget-report.budget`.

Minimum budget fields:

```json
{
  "target_tokens": 4096,
  "actual_tokens": 3920,
  "rendered_payload_chars": 15680,
  "estimator": "ceil_chars_div_4",
  "fit_error": 0.043,
  "tolerance": 0.15
}
```

### 4.4 Important Root File Kinds

`important_root_files[].kind` must use a fixed enum.

Allowed kinds:

```text
readme, doc_index, package_manifest, workspace_manifest, language_manifest,
ci_config, container_config, deploy_config, api_schema, security_policy,
test_config, build_config, lint_config, license
```

Recall calculation:

- `important_root_file_recall` is computed only on fixtures with `expected-important-files.json`.
- The denominator is the expected file list in the fixture.
- Real user repos may record important files without computing recall.
- Monorepo package manifests are counted only when they appear in the fixture ground truth or are inside the requested scope.

### 4.5 Rank Score Rule

v1 does not require PageRank. It requires deterministic ranking.

Minimum weighted score:

| Rank Reason | Weight |
| --- | ---: |
| `consumer_target` | `0.40` |
| `route_pattern` | `0.25` |
| `manifest` | `0.20` |
| `exported_symbol` | `0.15` |
| `definition_reference` | `0.15` |
| `import_fan_in` | `0.15` |
| `test_reference` | `0.10` |
| `config_entry` | `0.10` |
| `changed_path` | `0.10` |
| `readme` | `0.05` |

Rules:

- `score = min(1, sum(weights for unique rank_reasons))`.
- `rank` sorts by `score desc`, then `path asc`, then `item_id asc`.
- Rank is a navigation signal, not a truth claim about module importance.
- Final answers may cite `rank_reasons`; they must not claim `rank = true importance`.

### 4.6 LLM Synthesis Empty-Run Rule

v1 does not require the deterministic runner to call an LLM.

Rules:

- If no LLM-generated field exists in a run, the runner must still emit `llm-synthesis-boundary.json`.
- Empty runs must use `synthesized_items: []`.
- Empty runs must set coverage metrics to `1.0`, because no synthesized item violated the boundary.
- Empty runs must record `skip_reason: "no_llm_synthesized_fields"`.
- If a field is generated by a prompt adapter, renderer, or Codex-adjacent workflow and is persisted into run artifacts, it must be recorded as a synthesized item.

Minimum empty artifact:

```json
{
  "artifact_type": "llm-synthesis-boundary",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "synthesized_items": [],
  "skip_reason": "no_llm_synthesized_fields",
  "metrics": {
    "synthesized_item_source_ref_coverage": 1,
    "synthesized_item_artifact_ref_coverage": 1,
    "synthesized_item_confidence_coverage": 1
  }
}
```

### 4.7 Parser True Positive Matching Rule

Parser precision/recall must use deterministic fixture matching.

Entrypoint true positive:

- `path` must match.
- In addition, one of the following must match:
  - `method + route` for HTTP/API entrypoints.
  - `exported_symbol` for function/controller entrypoints.
  - `command_name` for CLI entrypoints.
  - `worker_topic` or `queue_name` for worker/event entrypoints.
- Line number mismatch does not fail a match when path and semantic id match.

Contract and data object true positive:

- `path` must match.
- `symbol_name` or `schema_name` must match.
- Object kind must match when fixture provides it.

All matching must produce a fixture report that includes:

```text
true_positives, false_positives, false_negatives, precision, recall
```

### 4.8 Prompt Adapter Fixture Minimums

Prompt adapter accuracy is only meaningful when fixture counts are large enough.

Minimum fixture counts:

| Fixture Type | Minimum Count |
| --- | ---: |
| local path prompts | `20` |
| GitHub URL prompts | `20` |
| path-scope prompts | `10` |
| invalid target prompts | `10` |
| consumer agent selection prompts | `20` |

Rules:

- Expected outputs come from `expected-input.json` or `expected-error.json`.
- Accuracy is computed as exact match on normalized target, scope, consumer agents, mode, and requested depth.
- Path normalization must resolve `~`, relative paths, repeated slashes, and trailing slashes before comparison.
- PR-7a must be implemented after PR-6b passes, because PR-6b verifies PR-1 through PR-5c2b are wired into schemas, fixtures, failure-code registry, and validation.
- The adapter must only create canonical input; it must not create map facts.

### 4.9 Package Script Rule

Every validation command introduced by a milestone must be added to `package.json` in the same PR.

Examples:

```text
npm run test:script-trigger
npm run test:script-fact-pipeline
npm run test:map-budget
npm run test:llm-synthesis-boundary
npm run test:parser-quality
npm run test:prompt-adapter
```

## 5. Required Artifact Sketches

本节不是最终 JSON Schema，但工程实现必须至少覆盖这些必填字段。正式实现时应为每个 artifact 增加对应 `schemas/*.schema.json`。

### 5.1 `script-trigger-audit.json`

效果目标：证明每个 skill-required script stage 都执行过，且 command refs 可解析。

```json
{
  "artifact_type": "script-trigger-audit",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "required_triggers": [
    {
      "trigger_id": "repository-indexing.required",
      "skill": "repository-indexing",
      "stage": "repository_indexing",
      "required": true,
      "executed": true,
      "command_refs": ["cmd-003"],
      "artifact_refs": ["repository-index.json#"],
      "blocking_failure_code": "script_trigger.required_command_missing"
    }
  ],
  "metrics": {
    "required_trigger_coverage": 1,
    "trigger_command_ref_resolution_rate": 1
  }
}
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `required_trigger_coverage` | `executed_required_triggers / required_triggers` | `1.0` | `script_trigger.required_command_missing` |
| `trigger_command_ref_resolution_rate` | `resolved_command_refs / command_refs` | `1.0` | `command_ref.unresolved` |

### 5.2 `script-fact-pipeline-report.json`

效果目标：让事实采集阶段可复盘，所有 skipped / excluded / unknown 都有原因。

```json
{
  "artifact_type": "script-fact-pipeline-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "stages": [
    {
      "stage": "search",
      "status": "completed",
      "command_refs": ["cmd-004"],
      "input_refs": ["project-cartographer-input.json#"],
      "output_refs": ["project-cartographer-search-trace.json#"],
      "elapsed_ms": 128
    },
    {
      "stage": "collect",
      "status": "completed",
      "command_refs": ["cmd-005"],
      "output_refs": ["repository-index.json#"],
      "skipped_items": [
        {
          "path": "node_modules",
          "reason": "dependency_root",
          "source": "policy"
        }
      ]
    }
  ],
  "metrics": {
    "required_pipeline_stage_coverage": 1,
    "skipped_reason_coverage": 1,
    "pipeline_command_ref_resolution_rate": 1
  }
}
```

Required stages for v1:

```text
scope, search, collect, process, security, metrics, output, validate
```

Allowed skipped / excluded / unknown reasons:

```text
dependency_root, generated_root, vendor_root, binary_file, file_too_large,
policy_excluded, gitignored, parser_unsupported, parser_failed,
scope_excluded, security_sensitive, unknown
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `required_pipeline_stage_coverage` | `recorded_required_stages / required_stages` | `1.0` | `script_trigger.required_stage_missing` |
| `skipped_reason_coverage` | `skipped_items_with_reason / skipped_items` | `1.0` | `script_fact.skipped_reason_missing` |
| `pipeline_command_ref_resolution_rate` | `resolved_command_refs / command_refs` | `1.0` | `command_ref.unresolved` |

### 5.3 `map-budget-report.json`

效果目标：让 repo map 在大项目中有预算、有排序依据、有 source refs，不靠 LLM 主观判断。

```json
{
  "artifact_type": "map-budget-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "budget": {
    "target_tokens": 4096,
    "actual_tokens": 3920,
    "rendered_payload_chars": 15680,
    "estimator": "ceil_chars_div_4",
    "fit_error": 0.043,
    "tolerance": 0.15
  },
  "important_root_files": [
    {
      "path": "README.md",
      "kind": "readme",
      "source_ref": "project-cartographer-source-map.json#/sources/0"
    }
  ],
  "ranked_items": [
    {
      "item_id": "entrypoint:api:apply-app",
      "artifact_ref": "entrypoint-map.json#/entrypoints/0",
      "rank": 1,
      "score": 0.92,
      "rank_reasons": ["manifest", "route_pattern", "consumer_target"],
      "source_refs": ["project-cartographer-source-map.json#/sources/3"]
    }
  ],
  "metrics": {
    "important_root_file_recall": 0.96,
    "ranked_item_source_ref_resolution_rate": 1,
    "rank_reason_coverage": 1
  }
}
```

Allowed `rank_reasons`:

```text
manifest, readme, route_pattern, exported_symbol, definition_reference,
import_fan_in, test_reference, consumer_target, config_entry, changed_path
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `map_budget_fit_error` | `abs(actual_tokens - target_tokens) / target_tokens` | `<= 0.15` | `map_budget.fit_error_exceeded` |
| `important_root_file_recall` | `detected_expected_important_files / expected_important_files` | `>= 0.95` | `map_budget.important_file_missing` |
| `ranked_item_source_ref_resolution_rate` | `resolved_ranked_item_refs / ranked_item_refs` | `1.0` | `map_rank.source_ref_missing` |
| `rank_reason_coverage` | `ranked_items_with_rank_reason / ranked_items` | `1.0` | `map_rank.rank_reason_missing` |

### 5.4 `llm-synthesis-boundary.json`

效果目标：承认 LLM 会做模块命名和解释，但所有 LLM 合成字段都必须被 artifact refs 和 source refs 约束。

```json
{
  "artifact_type": "llm-synthesis-boundary",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "synthesized_items": [
    {
      "item_id": "module:account-service:responsibility",
      "field": "responsibility_summary",
      "synthesis_kind": "module_naming",
      "input_artifact_refs": ["project-skeleton.json#/roots/0"],
      "source_refs": ["project-cartographer-source-map.json#/sources/2"],
      "confidence": 0.76,
      "unknown_refs": ["unknown-region-report.json#/unknown_regions/0"],
      "allowed_final_answer_claim": true
    }
  ],
  "metrics": {
    "synthesized_item_source_ref_coverage": 1,
    "synthesized_item_artifact_ref_coverage": 1,
    "synthesized_item_confidence_coverage": 1
  }
}
```

Allowed `synthesis_kind`:

```text
module_naming, responsibility_candidate, consumer_view_explanation,
scope_summary, unknown_impact_explanation, final_answer_summary
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `synthesized_item_source_ref_coverage` | `items_with_source_refs / synthesized_items` | `1.0` | `llm_synthesis.source_ref_missing` |
| `synthesized_item_artifact_ref_coverage` | `items_with_input_artifact_refs / synthesized_items` | `1.0` | `llm_synthesis.artifact_ref_missing` |
| `synthesized_item_confidence_coverage` | `items_with_confidence / synthesized_items` | `1.0` | `llm_synthesis.confidence_missing` |

### 5.5 `parser-quality-report.json`

效果目标：把 parser 成功、失败、unknown、precision/recall 都显式记录，防止把解析失败伪装成已理解。

```json
{
  "artifact_type": "parser-quality-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-example",
  "language_reports": [
    {
      "language": "typescript",
      "strategy": "heuristic_ast",
      "tsconfig_detected": true,
      "parsed_files": 12,
      "failed_files": 0,
      "unknown_files": 1,
      "elapsed_ms": 391,
      "metrics": {
        "entrypoint_precision": 0.92,
        "entrypoint_recall": 0.86,
        "source_ref_resolution_rate": 1,
        "hidden_parser_failure_count": 0
      }
    }
  ],
  "parser_failures": [
    {
      "path": "src/mixed.svelte",
      "reason": "parser_unsupported",
      "unknown_ref": "unknown-region-report.json#/unknown_regions/2"
    }
  ]
}
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `ts_entrypoint_precision` | `true_positive_ts_entrypoints / detected_ts_entrypoints` | `>= 0.90` | `parser_quality.precision_low` |
| `ts_entrypoint_recall` | `true_positive_ts_entrypoints / expected_ts_entrypoints` | `>= 0.85` | `parser_quality.recall_low` |
| `go_entrypoint_precision` | `true_positive_go_entrypoints / detected_go_entrypoints` | `>= 0.90` | `parser_quality.precision_low` |
| `go_entrypoint_recall` | `true_positive_go_entrypoints / expected_go_entrypoints` | `>= 0.85` | `parser_quality.recall_low` |
| `hidden_parser_failure_count` | parser failures emitted as known items | `0` | `parser_quality.hidden_failure` |
| `parser_elapsed_recorded` | `language_reports_with_elapsed / language_reports` | `1.0` | `parser_quality.elapsed_missing` |

### 5.6 `v1-validation-closure-report.json`

效果目标：让 PR-6a/PR-6b 的全局闭环有结构化账本，而不是只依赖测试日志。

```json
{
  "artifact_type": "v1-validation-closure-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "project-cartographer-v1-closure",
  "failure_code_coverage": {
    "referenced_failure_codes": 24,
    "registered_failure_codes": 24,
    "coverage": 1
  },
  "fixture_coverage": {
    "blocking_failure_codes": 18,
    "blocking_failure_codes_with_negative_fixture": 18,
    "negative_fixture_coverage": 1,
    "schemas_with_positive_fixture": 5,
    "schema_positive_fixture_coverage": 1
  },
  "artifact_rollout": {
    "v1_required_artifacts": [
      "script-trigger-audit.json",
      "script-fact-pipeline-report.json",
      "map-budget-report.json",
      "llm-synthesis-boundary.json",
      "parser-quality-report.json"
    ],
    "standard_run_coverage": 1,
    "fixture_opt_in_exceptions": []
  },
  "sample_size_coverage": {
    "minimum_fixture_sample_size_coverage": 1,
    "open_seed_exceptions": []
  },
  "metrics": {
    "skill_required_stage_doc_coverage": 1,
    "referenced_failure_code_registry_coverage": 1,
    "blocking_failure_code_negative_fixture_coverage": 1,
    "schema_positive_fixture_coverage": 1,
    "v1_required_artifact_standard_run_coverage": 1,
    "minimum_fixture_sample_size_coverage": 1
  }
}
```

最小验收：

| Metric | Formula | Target | Failure Code |
| --- | --- | ---: | --- |
| `skill_required_stage_doc_coverage` | `documented_required_stage_ids / required_stage_ids` | `1.0` | `script_trigger.required_stage_missing` |
| `referenced_failure_code_registry_coverage` | `registered_referenced_codes / referenced_codes` | `1.0` | `closure.failure_code_unregistered` |
| `blocking_failure_code_negative_fixture_coverage` | `blocking_codes_with_negative_fixture / blocking_codes` | `1.0` | `closure.failure_code_negative_fixture_missing` |
| `schema_positive_fixture_coverage` | `schemas_with_positive_fixture / new_v1_schemas` | `1.0` | `closure.schema_positive_fixture_missing` |
| `v1_required_artifact_standard_run_coverage` | `standard_runs_with_required_artifacts / successful_standard_runs` | `1.0` | `closure.required_artifact_not_standard` |
| `minimum_fixture_sample_size_coverage` | `fixture_sample_requirements_met / fixture_sample_requirements` | `1.0` | `closure.fixture_sample_size_low` |

## 6. Metric Calculation Table

所有效果目标都必须能从 artifact 复算。

| Metric | Source Artifact | Formula | Target | Failure Code |
| --- | --- | --- | ---: | --- |
| `required_trigger_coverage` | `script-trigger-audit.json` | `executed_required_triggers / required_triggers` | `1.0` | `script_trigger.required_command_missing` |
| `skill_required_stage_doc_coverage` | skill docs, trigger registry | `documented_required_stage_ids / required_stage_ids` | `1.0` | `script_trigger.required_stage_missing` |
| `trigger_command_ref_resolution_rate` | `script-trigger-audit.json`, command summary | `resolved_trigger_command_refs / trigger_command_refs` | `1.0` | `command_ref.unresolved` |
| `required_pipeline_stage_coverage` | `script-fact-pipeline-report.json` | `recorded_required_stages / required_stages` | `1.0` | `script_trigger.required_stage_missing` |
| `skipped_reason_coverage` | `script-fact-pipeline-report.json` | `skipped_items_with_reason / skipped_items` | `1.0` | `script_fact.skipped_reason_missing` |
| `pipeline_command_ref_resolution_rate` | `script-fact-pipeline-report.json`, command summary | `resolved_pipeline_command_refs / pipeline_command_refs` | `1.0` | `command_ref.unresolved` |
| `mutation_guard_recorded` | `script-fact-pipeline-report.json`, command summary | `target_repo_commands_with_mutation_class / target_repo_commands` and no target write classes | `1.0` | `security.mutation_guard_missing` or `security.target_repo_write_detected` |
| `sensitive_path_scan_recorded` | `script-fact-pipeline-report.json` | `classified_sensitive_candidates / matched_sensitive_candidates` | `1.0` | `security.sensitive_path_scan_missing` or `security.sensitive_candidate_unclassified` |
| `map_budget_fit_error` | `map-budget-report.json` | `abs(actual_tokens - target_tokens) / target_tokens` | `<= 0.15` | `map_budget.fit_error_exceeded` |
| `important_root_file_recall` | `map-budget-report.json`, fixture expected files | `detected_expected / expected` | `>= 0.95` | `map_budget.important_file_missing` |
| `ranked_item_source_ref_resolution_rate` | `map-budget-report.json`, source map | `resolved_ranked_refs / ranked_refs` | `1.0` | `map_rank.source_ref_missing` |
| `rank_reason_coverage` | `map-budget-report.json` | `ranked_items_with_reason / ranked_items` | `1.0` | `map_rank.rank_reason_missing` |
| `llm_synthesis_source_ref_coverage` | `llm-synthesis-boundary.json` | `items_with_source_refs / synthesized_items` | `1.0` | `llm_synthesis.source_ref_missing` |
| `llm_synthesis_artifact_ref_coverage` | `llm-synthesis-boundary.json` | `items_with_artifact_refs / synthesized_items` | `1.0` | `llm_synthesis.artifact_ref_missing` |
| `ts_entrypoint_precision` | `parser-quality-report.json`, fixture expected entrypoints | `true_positive / detected` | `>= 0.90` | `parser_quality.precision_low` |
| `ts_entrypoint_recall` | `parser-quality-report.json`, fixture expected entrypoints | `true_positive / expected` | `>= 0.85` | `parser_quality.recall_low` |
| `go_entrypoint_precision` | `parser-quality-report.json`, fixture expected entrypoints | `true_positive / detected` | `>= 0.90` | `parser_quality.precision_low` |
| `go_entrypoint_recall` | `parser-quality-report.json`, fixture expected entrypoints | `true_positive / expected` | `>= 0.85` | `parser_quality.recall_low` |
| `hidden_parser_failure_count` | `parser-quality-report.json`, `unknown-region-report.json` | parser failures emitted as known items | `0` | `parser_quality.hidden_failure` |
| `prompt_local_path_accuracy` | prompt adapter fixture report | `correct_local_path_outputs / local_path_fixtures` | `>= 0.95` | `prompt_adapter.target_parse_low` |
| `prompt_github_url_accuracy` | prompt adapter fixture report | `correct_github_url_outputs / github_url_fixtures` | `>= 0.95` | `prompt_adapter.target_parse_low` |
| `default_consumer_agent_selection_accuracy` | prompt adapter fixture report | `correct_default_consumer_outputs / default_consumer_fixtures` | `>= 0.90` | `prompt_adapter.target_parse_low` |
| `invalid_target_rejection` | prompt adapter fixture report | `rejected_invalid_targets / invalid_target_fixtures` | `1.0` | `prompt_adapter.invalid_target_accepted` |
| `malformed_expected_fixture_rejection` | parser quality fixture report | `rejected_malformed_expected_fixtures / malformed_expected_fixtures` | `1.0` | `parser_quality.fixture_malformed` |
| `referenced_failure_code_registry_coverage` | `v1-validation-closure-report.json` | `registered_referenced_codes / referenced_codes` | `1.0` | `closure.failure_code_unregistered` |
| `blocking_failure_code_negative_fixture_coverage` | `v1-validation-closure-report.json` | `blocking_codes_with_negative_fixture / blocking_codes` | `1.0` | `closure.failure_code_negative_fixture_missing` |
| `schema_positive_fixture_coverage` | `v1-validation-closure-report.json` | `schemas_with_positive_fixture / new_v1_schemas` | `1.0` | `closure.schema_positive_fixture_missing` |
| `v1_required_artifact_standard_run_coverage` | `v1-validation-closure-report.json` | `standard_runs_with_required_artifacts / successful_standard_runs` | `1.0` | `closure.required_artifact_not_standard` |
| `minimum_fixture_sample_size_coverage` | `v1-validation-closure-report.json` | `fixture_sample_requirements_met / fixture_sample_requirements` | `1.0` | `closure.fixture_sample_size_low` |

## 7. Failure Code Registry Delta

v1 implementation must add these codes to [failure-codes.json](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/policies/failure-codes.json) before tests reference them.

| Code | Category | Severity | Trigger |
| --- | --- | --- | --- |
| `script_trigger.required_command_missing` | `script_trigger` | `blocking` | skill-required command or script stage has no command ref |
| `script_trigger.required_stage_missing` | `script_trigger` | `blocking` | required pipeline stage is absent from report |
| `script_fact.skipped_reason_missing` | `script_fact` | `blocking` | skipped/excluded/unknown item lacks reason |
| `map_budget.fit_error_exceeded` | `map_budget` | `blocking` | actual token budget exceeds configured tolerance |
| `map_budget.important_file_missing` | `map_budget` | `gate_required` | fixture-required important root file is not detected |
| `map_rank.source_ref_missing` | `map_rank` | `blocking` | ranked item lacks resolvable source refs |
| `map_rank.rank_reason_missing` | `map_rank` | `blocking` | ranked item lacks rank reason |
| `llm_synthesis.source_ref_missing` | `llm_synthesis` | `blocking` | LLM-synthesized field lacks source refs |
| `llm_synthesis.artifact_ref_missing` | `llm_synthesis` | `blocking` | LLM-synthesized field lacks input artifact refs |
| `llm_synthesis.confidence_missing` | `llm_synthesis` | `blocking` | LLM-synthesized field lacks confidence |
| `final_answer.synthesis_boundary_veto` | `final_answer` | `blocking` | final answer claim is manifest-allowed but vetoed by synthesis boundary |
| `security.mutation_guard_missing` | `security` | `blocking` | security stage lacks mutation guard evidence for target-repo commands |
| `security.target_repo_write_detected` | `security` | `blocking` | standard cartography run executed target-repo write or remote write command |
| `security.sensitive_path_scan_missing` | `security` | `blocking` | security stage lacks required sensitive path scan evidence |
| `security.sensitive_candidate_unclassified` | `security` | `blocking` | matched sensitive path candidate lacks exclusion or security_sensitive classification |
| `parser_quality.precision_low` | `parser_quality` | `gate_required` | parser precision below threshold on fixture |
| `parser_quality.recall_low` | `parser_quality` | `gate_required` | parser recall below threshold on fixture |
| `parser_quality.hidden_failure` | `parser_quality` | `blocking` | parser failure is emitted as known map item |
| `parser_quality.elapsed_missing` | `parser_quality` | `blocking` | parser report lacks elapsed timing |
| `parser_quality.fixture_malformed` | `parser_quality` | `blocking` | parser quality expected fixture is missing required deterministic matching fields |
| `closure.failure_code_unregistered` | `closure` | `blocking` | referenced failure code is absent from registry |
| `closure.failure_code_negative_fixture_missing` | `closure` | `blocking` | blocking v1 failure code lacks negative fixture coverage |
| `closure.schema_positive_fixture_missing` | `closure` | `blocking` | new v1 schema lacks a positive fixture |
| `closure.required_artifact_not_standard` | `closure` | `blocking` | v1 required artifact is not emitted by every successful standard run |
| `closure.fixture_sample_size_low` | `closure` | `blocking` | required v1 fixture sample count remains below threshold |
| `deep_tool.output_too_large_uncapped` | `deep_tool` | `blocking` | deep/refill output lacks max size cap or shortened fallback |
| `deep_tool.unavailable_not_gated` | `deep_tool` | `blocking` | LSP/callgraph unavailable but not recorded as unknown/gate |
| `callgraph.algorithm_missing` | `callgraph` | `blocking` | Go callgraph artifact lacks algorithm |
| `prompt_adapter.target_parse_low` | `prompt_adapter` | `gate_required` | prompt-to-input target extraction below threshold |
| `prompt_adapter.invalid_target_accepted` | `prompt_adapter` | `blocking` | invalid target is accepted as runnable input |
| `incremental.cache_stale` | `incremental` | `blocking` | stale cache reused after invalidation condition |
| `incremental.impact_unresolved` | `incremental` | `gate_required` | changed file cannot map to affected artifact or unknown |

## 8. Fixture And Ground Truth Policy

Precision/recall 指标必须有 fixture ground truth，不能靠人工读输出。

Required fixtures:

| Fixture | Purpose | Required Ground Truth |
| --- | --- | --- |
| `fixtures/script-trigger/*` | 验证 skill trigger audit | `expected-trigger-stages.json` |
| `fixtures/script-fact-pipeline/*` | 验证 pipeline stages and skipped reasons | `expected-pipeline-stages.json`, `expected-skipped-reasons.json` |
| `fixtures/map-budget/*` | 验证 important files、rank reasons、budget | `expected-important-files.json`, `expected-ranked-items.json` |
| `fixtures/llm-synthesis-boundary/*` | 验证 LLM 合成字段 refs | `expected-synthesized-items.json` |
| `fixtures/parser-quality/ts-router-project` | TS route/API/type detection | `expected-entrypoints.json`, `expected-contracts.json`, `expected-data-objects.json` |
| `fixtures/parser-quality/go-service-project` | Go handler/struct/interface detection | `expected-entrypoints.json`, `expected-data-objects.json` |
| `fixtures/parser-quality/parser-failure-project` | parser failure -> unknown | `expected-unknown-regions.json` |
| `fixtures/prompt-to-input/*` | prompt adapter target/scope extraction | `expected-input.json` or `expected-error.json` |

Fixture level meanings:

| Level | Meaning | Can Gate Milestone? | Must Close By |
| --- | --- | --- | --- |
| `seed` | Small fixture used to prove schema, writer, matcher, and validator wiring | Yes, only for the owning PR if explicitly allowed by that milestone | `PR-6b` |
| `threshold` | Fixture set large enough to enforce the milestone's precision/recall or accuracy threshold | Yes | owning quality-lift PR |
| `release` | Full v1 fixture sample count from the tables below | Yes | `PR-6b` |

Rules:

- A seed fixture must still contain stable ids, positive examples, and at least one negative or trap case when the milestone owns a blocking rule.
- A quality-lift PR such as `PR-5b2a`, `PR-5b2b`, `PR-5c2a`, `PR-5c2b`, or `PR-7a` may not claim its threshold target from seed fixtures only.
- PR-6b must fail if any release-level sample count remains unmet.

Ground truth file rules:

- Must be deterministic JSON.
- Must contain stable ids.
- Must not depend on LLM output.
- Must include positive and negative examples.
- Must be validated by `npm run validate`.

Minimum fixture sample sizes:

| Area | Minimum v1 Sample |
| --- | ---: |
| map-budget expected important files | `20` expected files across positive fixtures |
| map-budget repo shapes | `3` repo shapes: single-package, monorepo, service repo |
| important root file kinds | at least `8` kinds from section 4.4 |
| parser TS expected entrypoints | `20` expected TS/TSX entrypoints |
| parser TS expected contracts | `8` expected contract objects |
| parser TS expected data objects | `8` expected data objects |
| parser TS expected dependency hints | `8` expected dependency hints |
| parser Go expected entrypoints | `20` expected Go entrypoints |
| parser Go expected data objects | `8` expected data objects |
| parser Go expected interface candidates | `4` expected interfaces |
| parser Go expected dependency hints | `8` expected dependency hints |
| parser failure cases | `5` unsupported or failed parser files |
| prompt adapter local path prompts | `20` prompts |
| prompt adapter GitHub URL prompts | `20` prompts |
| prompt adapter path-scope prompts | `10` prompts |
| prompt adapter invalid target prompts | `10` prompts |
| prompt adapter consumer-selection prompts | `20` prompts |

Fixture size exceptions:

- A milestone may add a small seed fixture before the full sample count is available.
- Any seed fixture exception must be recorded in that milestone and closed by PR-6b.
- PR-6b must fail if required v1 sample counts are still below the table above.
- PR-7a must meet its own prompt adapter sample counts before merge; those counts must not be deferred to PR-7b.

## 9. v1 Required Milestone Plan

### Milestone 0: Failure-Code Registry Baseline

Required PR:

```text
PR-0
```

Purpose:

```text
Front-load the failure-code registry so PR-1 through PR-5c2b can fail with registered codes instead of carrying validation debt.
```

Tasks:

| Task | Change |
| --- | --- |
| M0-T1 | Add all v1 delta codes from section 7 to `policies/failure-codes.json` |
| M0-T2 | Validate registry schema, duplicate code detection, allowed severity, and allowed category shape |
| M0-T3 | Keep negative fixtures and full referenced-code scanning in the PR that introduces or closes the rule; PR-0 only validates registry existence and registry internal consistency |
| M0-T4 | Add or update package validation command if needed |

Effect target:

```text
failure_code_registry_internal_consistency = 1.0
failure_code_registry_schema_validation = passing
```

Validation:

```bash
npm run validate
```

### Milestone 1: Skill-Governed Script Use

Required PR:

```text
PR-1
```

Depends on:

```text
PR-0
```

Tasks:

| Task | Change |
| --- | --- |
| M1-T1 | Add trigger / do-not-trigger / required-script sections to orchestrator, repository-indexing, module-cartography, view-generation skills |
| M1-T2 | Add `schemas/script-trigger-audit.schema.json` |
| M1-T3 | Make runner emit `script-trigger-audit.json` |
| M1-T4 | Make `validate-run.mjs` validate trigger coverage and command refs |
| M1-T5 | Add positive and negative trigger fixtures for PR-1 failure codes |
| M1-T6 | Add the new `npm run test:script-trigger` command to `package.json` |

Effect target:

```text
required_trigger_coverage = 1.0
trigger_command_ref_resolution_rate = 1.0
```

Validation:

```bash
npm run test:script-trigger
npm run verify:cartographer
```

### Milestone 2a: Script Fact Pipeline Skeleton

Required PR:

```text
PR-2a
```

Depends on:

```text
PR-1
```

Tasks:

| Task | Change |
| --- | --- |
| M2-T1 | Add `schemas/script-fact-pipeline-report.schema.json` |
| M2-T2 | Make runner emit required stages: scope, search, collect, process, security, metrics, output, validate |
| M2-T3 | Record stage status, command refs, input refs, output refs, and elapsed time |
| M2-T4 | Add pipeline stage coverage and command ref validation |
| M2-T5 | Add missing-stage negative fixture |
| M2-T6 | Add the new `npm run test:script-fact-pipeline` command to `package.json` |

Effect target:

```text
required_pipeline_stage_coverage = 1.0
pipeline_command_ref_resolution_rate = 1.0
```

Validation:

```bash
npm run test:script-fact-pipeline
npm run verify:cartographer
```

### Milestone 2b: Reason Coverage And Security Minimum

Required PR:

```text
PR-2b
```

Depends on:

```text
PR-2a
```

Tasks:

| Task | Change |
| --- | --- |
| M2b-T1 | Record skipped/excluded/unknown reasons with source |
| M2b-T2 | Add skipped reason validation and negative fixtures |
| M2b-T3 | Implement the v1 minimum security stage behavior from section 4.2 |
| M2b-T4 | Add mutation guard and sensitive path scan fixtures |
| M2b-T5 | Ensure `security` stage records enabled checks, omitted checks, findings, and skipped reason when skipped |

Effect target:

```text
skipped_reason_coverage = 1.0
mutation_guard_recorded = 1.0
sensitive_path_scan_recorded = 1.0
```

Validation:

```bash
npm run test:script-fact-pipeline
npm run verify:cartographer
```

### Milestone 3: Map Ranking And Budget

Required PR:

```text
PR-3
```

Depends on:

```text
PR-2b
```

Tasks:

| Task | Change |
| --- | --- |
| M3-T1 | Add `schemas/map-budget-report.schema.json` |
| M3-T2 | Detect important root files from README, manifests, CI, Docker, OpenAPI, security, test config |
| M3-T3 | Build `ranked_items` from existing `entrypoint-map.json` and `module-map.json` refs; do not invent a new module detector |
| M3-T4 | Record target/actual token budget and fit error |
| M3-T5 | Add budget overflow, missing source ref, missing rank reason negative fixtures |
| M3-T6 | Use the deterministic token estimator and rank score rules from sections 4.3 and 4.5 |
| M3-T7 | Meet or explicitly seed the map-budget fixture sample counts from section 8 |
| M3-T8 | Add the new `npm run test:map-budget` command to `package.json` |
| M3-T9 | Add `map-budget-report.json` to the standard-run artifact list after the report and validator are green |

Implementation constraints:

```text
important_root_files and rank_reasons must be additive during PR-3. Existing fixtures should continue to pass unless they intentionally opt into map-budget validation.
```

```text
If PR-3 uses a seed fixture exception for the section 8 sample counts, PR-6b must close it before v1 completion.
```

Minimum implementation slice:

| Slice | Must Include | Must Not Include |
| --- | --- | --- |
| M3-S1 schema and writer | schema, empty-safe report writer, standard artifact registration | new parser logic, PageRank |
| M3-S2 important files | fixed enum detection, source refs, expected-important-files fixture | recursive content summarization |
| M3-S3 ranking | deterministic weighted scoring, sorted ranks, artifact/source refs | LLM responsibility scoring |
| M3-S4 budget | `ceil_chars_div_4`, target/actual/fit error/tolerance | external tokenizer service |
| M3-S5 validation | schema validation, ref resolution, negative fixtures | PR-6a/PR-6b closure checks |

Hard acceptance:

- `ranked_items[].artifact_ref` must point to an existing item in `entrypoint-map.json` or `module-map.json`.
- `ranked_items[].source_refs[]` must resolve through `project-cartographer-source-map.json`.
- `important_root_files[].source_ref` must resolve through `project-cartographer-source-map.json`.
- The positive fixture must include at least `README.md`, one package or language manifest, and one config file.
- The budget overflow fixture must fail with `map_budget.fit_error_exceeded`.
- A missing ranked source ref must fail with `map_rank.source_ref_missing`.
- A missing rank reason must fail with `map_rank.rank_reason_missing`.

Effect target:

```text
important_root_file_recall >= 0.95
map_budget_fit_error <= 0.15
ranked_item_source_ref_resolution_rate = 1.0
rank_reason_coverage = 1.0
```

Validation:

```bash
npm run test:map-budget
npm run verify:cartographer
```

### Milestone 4a: LLM Synthesis Boundary Artifact

Required PR:

```text
PR-4a
```

Depends on:

```text
PR-2b
```

Parallelization note:

```text
PR-3 and PR-4a may run in parallel after PR-2b. PR-4a must not depend on map ranking or token budget behavior.
```

Tasks:

| Task | Change |
| --- | --- |
| M4-T1 | Add `schemas/llm-synthesis-boundary.schema.json` |
| M4-T2 | Define the v1 synthesized-field registry for module map, consumer views, prompt adapter output, and final summary |
| M4-T3 | Emit `llm-synthesis-boundary.json` for synthesized fields |
| M4-T4 | Validate source refs, artifact refs, confidence, unknown refs |
| M4-T5 | Emit the empty artifact with `skip_reason` when no LLM-generated fields exist |
| M4-T6 | Add the new `npm run test:llm-synthesis-boundary` command to `package.json` |

v1 synthesized-field registry:

| Artifact | Field Pattern | Required Recording |
| --- | --- | --- |
| `module-map.json` | `modules[].name`, `modules[].domain_candidates[]`, responsibility-like summaries if present | `module_naming` or `responsibility_candidate` |
| `*-context-view.json` | consumer-facing explanation fields if present | `consumer_view_explanation` |
| `project-cartographer-final-answer-manifest.json` | generated claim text if produced by renderer or Codex-adjacent flow | `final_answer_summary` |
| prompt adapter output | prompt-derived target explanation or ambiguity explanation if persisted | `scope_summary` |
| unknown/completeness reports | generated unknown impact explanation if present | `unknown_impact_explanation` |

Hard acceptance:

- The runner must emit `llm-synthesis-boundary.json` even when `synthesized_items` is empty.
- Empty reports must set `skip_reason = "no_llm_synthesized_fields"` and coverage metrics to `1`.
- Non-empty synthesized items must include `input_artifact_refs`, `source_refs`, `confidence`, and `synthesis_kind`.
- `confidence` must be numeric in `[0, 1]`; string confidence labels are invalid.
- Any synthesized item with `allowed_final_answer_claim = true` must be consumable by PR-4b final answer validation.

Effect target:

```text
synthesized_item_source_ref_coverage = 1.0
synthesized_item_artifact_ref_coverage = 1.0
synthesized_item_confidence_coverage = 1.0
```

Validation:

```bash
npm run test:llm-synthesis-boundary
npm run verify:cartographer
```

### Milestone 4b: Final Answer Synthesis Integration

Required PR:

```text
PR-4b
```

Depends on:

```text
PR-4a
```

Tasks:

| Task | Change |
| --- | --- |
| M4b-T1 | Wire `llm-synthesis-boundary.json` into final answer summary rendering |
| M4b-T2 | Block final answer claims not allowed by manifest or synthesis boundary |
| M4b-T3 | Add final answer overclaim fixtures that specifically exercise synthesis-boundary violations |
| M4b-T4 | Keep existing final-answer manifest validation backward-compatible |
| M4b-T5 | Add `npm run validate:final` if it does not already exist, or wire the existing command to these checks |

Claim gate rule:

- If a final answer claim references an LLM-synthesized field, it must be allowed by both `project-cartographer-final-answer-manifest.json` and `llm-synthesis-boundary.json`.
- Either artifact can veto the claim.
- Negative fixtures must cover: manifest allows but synthesis boundary vetoes; synthesis boundary allows but manifest vetoes; claim lacks both manifest and synthesis refs.
- Manifest-allowed but synthesis-boundary-vetoed claims must fail with `final_answer.synthesis_boundary_veto`.

Effect target:

```text
final_answer_manifest_validation = passing
synthesis_boundary_final_answer_claim_validation = passing
final_answer_synthesis_veto_negative_fixtures = passing
```

Validation:

```bash
npm run validate:final
npm run verify:cartographer
```

### Milestone 5a1: Parser Quality Report Shell

Required PR:

```text
PR-5a1
```

Depends on:

```text
PR-2b
```

Tasks:

| Task | Change |
| --- | --- |
| M5a1-T1 | Add `schemas/parser-quality-report.schema.json` |
| M5a1-T2 | Emit parser success/failure/unknown/timing per language |
| M5a1-T3 | Add parser-failure-project fixture |
| M5a1-T4 | Ensure parser failures create unknown regions rather than known items |
| M5a1-T5 | Add the new `npm run test:parser-quality` command to `package.json` |

Effect target:

```text
hidden_parser_failure_count = 0
parser_elapsed_recorded = 1.0
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5a2: Parser Fixture Matching Engine

Required PR:

```text
PR-5a2
```

Depends on:

```text
PR-5a1
```

Tasks:

| Task | Change |
| --- | --- |
| M5a2-T1 | Implement the true-positive matching engine from section 4.7 |
| M5a2-T2 | Add deterministic fixture reports with true positives, false positives, false negatives, precision, and recall |
| M5a2-T3 | Validate fixture expected files for entrypoints, contracts, and data objects |
| M5a2-T4 | Add positive and negative matching fixtures that exercise semantic-id matches and path mismatches |
| M5a2-T5 | Ensure `npm run test:parser-quality` fails when precision/recall is computed from missing or malformed expected files |

Effect target:

```text
true_positive_matching_engine = passing
fixture_report_schema_validation = passing
malformed_expected_fixture_rejection = 1.0
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5b1: TypeScript Parser Fixture Baseline

Required PR:

```text
PR-5b1
```

Depends on:

```text
PR-5a2
```

Tasks:

| Task | Change |
| --- | --- |
| M5b1-T1 | Add `fixtures/parser-quality/ts-router-project/` with routes, API handlers, page routes, schema/type objects, and imports |
| M5b1-T2 | Add `expected-entrypoints.json`, `expected-contracts.json`, `expected-data-objects.json`, and `expected-dependencies.json` for TS fixtures |
| M5b1-T3 | Ensure fixture expected files pass the PR-5a2 deterministic matching schema |
| M5b1-T4 | Add at least two TS false-positive traps and two TS false-negative traps as explicit expected fixture metadata |
| M5b1-T5 | Record baseline TS precision/recall, even if below final target |
| M5b1-T6 | Add parser-quality test assertions that fail when the TS fixture sample counts in this milestone are not met |

Minimum TS fixture scenarios:

| Scenario | Required Count | Examples |
| --- | ---: | --- |
| API route / handler entrypoints | `8` | Next.js API route, Express-style handler, exported handler function |
| UI route / page entrypoints | `4` | TSX page, router config, app route |
| schema / contract objects | `4` | zod schema, TypeScript interface, request/response type |
| data object candidates | `4` | domain model type, DTO, persisted object shape |
| import/export relationships | `4` | local import, barrel export, aliased import, cross-package import |
| false-positive traps | `2` | string route literal that is not a route, test/mock handler not exported |
| false-negative traps | `2` | dynamic route segment, app-router method export |

Hard acceptance:

- Fixture ground truth must contain stable semantic ids, not only line numbers.
- Fixture files must be small and purpose-built; do not use a large real repo as the only TS fixture.
- `npm run test:parser-quality` must produce a TS fixture report with true positives, false positives, false negatives, precision, and recall.
- PR-5b1 is allowed to have TS precision/recall below final thresholds; PR-5b2a and PR-5b2b own quality lift.
- Every expected entrypoint must declare one deterministic semantic key from section 4.7.
- Every expected contract/data object must declare `symbol_name` or `schema_name`; line-only expected items are invalid.
- `expected-dependencies.json` must use `from_path`, `to_path` or `external_package`, and `dependency_kind`.

Effect target:

```text
ts_fixture_expected_files_valid = 1.0
ts_fixture_sample_coverage = 1.0
ts_baseline_report_generated = 1.0
ts_false_positive_trap_count >= 2
ts_false_negative_trap_count >= 2
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5b2a: TypeScript Parser Entrypoint Quality Lift

Required PR:

```text
PR-5b2a
```

Depends on:

```text
PR-5b1
```

Tasks:

| Task | Change |
| --- | --- |
| M5b2a-T1 | Detect Next.js pages API routes from file path and default/exported handler shape |
| M5b2a-T2 | Detect app-router method exports such as `GET`, `POST`, `PUT`, and `DELETE` |
| M5b2a-T3 | Detect Express-style router registrations with method and route literals |
| M5b2a-T4 | Detect TSX page/router config entrypoints without treating every component as an entrypoint |
| M5b2a-T5 | Suppress false-positive traps from strings, comments, tests, mocks, and non-exported helper handlers |
| M5b2a-T6 | Record per-fixture entrypoint precision/recall and fail below threshold |
| M5b2a-T7 | Keep parser failures routed to unknown regions instead of known items |

Implementation boundary:

- Prefer deterministic script parsing and existing local dependencies.
- Do not introduce LSP as a standard-run dependency in PR-5b2a.
- If a TypeScript parser dependency is unavailable, the run must emit unknown/gate evidence rather than silently declaring coverage.
- PR-5b2a must not attempt to solve contract/data-object recall; that belongs to PR-5b2b.

Effect target:

```text
ts_entrypoint_precision >= 0.90
ts_entrypoint_recall >= 0.85
ts_entrypoint_false_positive_traps_suppressed = 1.0
ts_entrypoint_false_negative_traps_detected = 1.0
hidden_parser_failure_count = 0
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5b2b: TypeScript Parser Contract And Data Quality Lift

Required PR:

```text
PR-5b2b
```

Depends on:

```text
PR-5b2a
```

Tasks:

| Task | Change |
| --- | --- |
| M5b2b-T1 | Detect exported TypeScript interfaces, type aliases, enums, classes, and schema-like const objects as contract/data candidates |
| M5b2b-T2 | Distinguish request/response contract objects from domain/data objects when fixture metadata provides `object_type` |
| M5b2b-T3 | Record `tsconfig_detected` and dependency hints from local imports, barrel exports, alias-like imports, and external packages |
| M5b2b-T4 | Add fixture report metrics for contracts, data objects, and dependency hints separately from entrypoints |
| M5b2b-T5 | Suppress contract/data false positives from test-only fixtures, inline anonymous object literals, and non-exported helpers unless referenced by an entrypoint |

Implementation boundary:

- PR-5b2b must preserve the PR-5b2a entrypoint thresholds.
- Dependency hints are navigation facts, not module ownership claims.
- If tsconfig or alias resolution is unavailable, record an unresolved dependency hint or unknown; do not invent a resolved path.

Effect target:

```text
ts_contract_recall >= 0.85
ts_data_object_recall >= 0.85
ts_dependency_hint_recall >= 0.85
ts_contract_data_false_positive_traps_suppressed = 1.0
ts_entrypoint_precision >= 0.90
ts_entrypoint_recall >= 0.85
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5c1: Go Parser Fixture Baseline

Required PR:

```text
PR-5c1
```

Depends on:

```text
PR-5a2
```

Tasks:

| Task | Change |
| --- | --- |
| M5c1-T1 | Add `fixtures/parser-quality/go-service-project/` with handlers, service methods, structs, interfaces, and package deps |
| M5c1-T2 | Add `expected-entrypoints.json`, `expected-data-objects.json`, and `expected-dependencies.json` for Go fixtures |
| M5c1-T3 | Ensure Go fixture expected files pass the PR-5a2 deterministic matching schema |
| M5c1-T4 | Add at least two Go false-positive traps and two Go false-negative traps as explicit expected fixture metadata |
| M5c1-T5 | Record baseline Go precision/recall, even if below final target |
| M5c1-T6 | Add parser-quality test assertions that fail when the Go fixture sample counts in this milestone are not met |

Minimum Go fixture scenarios:

| Scenario | Required Count | Examples |
| --- | ---: | --- |
| HTTP handler entrypoints | `8` | `net/http`, gin-like router, chi-like router |
| service method entrypoints | `4` | exported method used by handler or router |
| data object candidates | `6` | request struct, response struct, domain model, DAO object |
| interface candidates | `2` | service interface, repository interface |
| package dependency hints | `4` | local package import, external dependency import |
| false-positive traps | `2` | route string not registered, test-only handler |
| false-negative traps | `2` | method expression handler, grouped route registration |

Hard acceptance:

- Fixture ground truth must identify handlers by path plus method/route or exported symbol.
- Fixture files must avoid requiring a live database, network, or generated code.
- PR-5c1 is allowed to have Go precision/recall below final thresholds; PR-5c2a and PR-5c2b own quality lift.
- Every expected entrypoint must declare one deterministic semantic key from section 4.7.
- Every expected data object must declare `symbol_name` or `schema_name`; line-only expected items are invalid.
- `expected-dependencies.json` must use `from_path`, `to_path` or `external_package`, and `dependency_kind`.

Effect target:

```text
go_fixture_expected_files_valid = 1.0
go_fixture_sample_coverage = 1.0
go_baseline_report_generated = 1.0
go_false_positive_trap_count >= 2
go_false_negative_trap_count >= 2
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5c2a: Go Parser Entrypoint Quality Lift

Required PR:

```text
PR-5c2a
```

Depends on:

```text
PR-5c1
```

Tasks:

| Task | Change |
| --- | --- |
| M5c2a-T1 | Detect `net/http` handler functions and route registrations from the PR-5c1 fixtures |
| M5c2a-T2 | Detect gin-like and chi-like route registrations without requiring those packages at runtime |
| M5c2a-T3 | Detect exported service method entrypoints when they are registered by handlers or routers |
| M5c2a-T4 | Suppress false-positive traps from route strings, comments, tests, mocks, and unregistered helpers |
| M5c2a-T5 | Record per-fixture entrypoint precision/recall and fail below threshold |
| M5c2a-T6 | Keep parser failures routed to unknown regions instead of known items |

Implementation boundary:

- Do not make Go callgraph or SSA a standard-run requirement.
- PR-5c2a may use lightweight deterministic parsing; Go callgraph remains optional deep/refill work.
- If Go parsing is unavailable, the run must emit unknown/gate evidence rather than silently declaring coverage.
- PR-5c2a must not attempt to solve data/interface/dependency recall; that belongs to PR-5c2b.

Effect target:

```text
go_entrypoint_precision >= 0.90
go_entrypoint_recall >= 0.85
go_entrypoint_false_positive_traps_suppressed = 1.0
go_entrypoint_false_negative_traps_detected = 1.0
hidden_parser_failure_count = 0
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 5c2b: Go Parser Data And Dependency Quality Lift

Required PR:

```text
PR-5c2b
```

Depends on:

```text
PR-5c2a
```

Tasks:

| Task | Change |
| --- | --- |
| M5c2b-T1 | Detect exported and handler-referenced Go structs as data object candidates |
| M5c2b-T2 | Detect interfaces that define service/repository boundaries |
| M5c2b-T3 | Record local and external package dependency hints from imports |
| M5c2b-T4 | Add fixture report metrics for data objects, interfaces, and dependency hints separately from entrypoints |
| M5c2b-T5 | Suppress data/dependency false positives from test-only structs and unused helper types unless referenced by an entrypoint |

Implementation boundary:

- PR-5c2b must preserve the PR-5c2a entrypoint thresholds.
- Do not make Go callgraph, SSA, or `go list` network/module download behavior a standard-run requirement.
- Dependency hints are navigation facts, not callgraph facts.

Effect target:

```text
go_data_object_recall >= 0.85
go_interface_candidate_recall >= 0.85
go_dependency_hint_recall >= 0.85
go_data_dependency_false_positive_traps_suppressed = 1.0
go_entrypoint_precision >= 0.90
go_entrypoint_recall >= 0.85
```

Validation:

```bash
npm run test:parser-quality
npm run verify:cartographer
```

### Milestone 6a: Global Validation Closure Report

Required PR:

```text
PR-6a
```

Depends on:

```text
PR-1 through PR-5c2b
```

Tasks:

| Task | Change |
| --- | --- |
| M6a-T1 | Add `schemas/v1-validation-closure-report.schema.json` |
| M6a-T2 | Add closure audit helpers that collect metrics for failure-code coverage, schema coverage, artifact rollout, fixture sample size, skill doc coverage, package command coverage, and artifact index coverage |
| M6a-T3 | Emit `v1-validation-closure-report.json` from closure validation without making it blocking yet |
| M6a-T4 | Produce a machine-readable `open_exceptions[]` list with `exception_id`, `owner_pr`, `metric`, `current`, `target`, and `required_close_pr` |
| M6a-T5 | Add a positive closure-report fixture and schema validation |
| M6a-T6 | Add the closure report generator to `npm run validate` in report-only mode |

Minimum implementation slices:

| Slice | Must Include | Must Not Include |
| --- | --- | --- |
| M6a-S1 schema and writer | closure report schema, deterministic writer, stable metric order | enforcement that fails below target |
| M6a-S2 source collectors | collectors for failure codes, schemas, artifact rollout, fixtures, skill docs, package scripts, artifact index, execution ledger | new runtime artifact producers |
| M6a-S3 exception accounting | `open_exceptions[]` with owner, metric, current, target, close PR | unowned or free-text exceptions |
| M6a-S4 report-only validation | schema validation and metric-source coverage checks | threshold blocking |

Closure input set:

| Closure Area | Required Inputs |
| --- | --- |
| failure-code coverage | `policies/failure-codes.json`, validators, fixture expected failures |
| schema coverage | `schemas/*.schema.json`, positive artifact fixtures |
| artifact rollout | successful standard-run fixture outputs |
| fixture sample size | section 8 ground truth files |
| skill doc coverage | trigger registry, `skills/*/SKILL.md` |
| package command coverage | `package.json`, milestone scripts |
| artifact index coverage | `docs/artifact-index.md`, standard artifact list |
| execution ledger coverage | `docs/project-cartographer-v1-execution-ledger.md` |

Closure report required top-level sections:

```text
failure_code_coverage
schema_coverage
artifact_rollout
fixture_coverage
sample_size_coverage
skill_doc_coverage
package_command_coverage
artifact_index_coverage
execution_ledger_coverage
open_exceptions
metrics
```

Hard acceptance:

- Closure report generation must be deterministic for the same worktree.
- Every metric in `v1-validation-closure-report.json.metrics` must name its source files or source artifacts.
- `open_exceptions[]` may be non-empty in PR-6a, but every item must have `exception_id`, `owner_pr`, `metric`, `source_refs`, `current`, `target`, `required_close_pr`, and `close_condition`.
- PR-6a must not silently pass missing data as success; missing data is either `0` coverage or an `open_exceptions[]` item.
- PR-6a must not enforce closure targets yet; PR-6b owns enforcement.
- `execution_ledger_coverage` must report every missing `PR-0` through `PR-7b` ledger entry as an open exception.

Effect target:

```text
skill_required_stage_doc_coverage = 1.0
referenced_failure_code_registry_coverage = 1.0
blocking_failure_code_negative_fixture_coverage = 1.0
schema_positive_fixture_coverage = 1.0
v1_required_artifact_standard_run_coverage = 1.0
minimum_fixture_sample_size_coverage = 1.0
closure_report_schema_validation = passing
closure_report_metric_source_coverage = 1.0
execution_ledger_entry_coverage = 1.0
```

Validation:

```bash
npm run validate
npm run verify:cartographer
```

### Milestone 6b: Global Validation Closure Enforcement

Required PR:

```text
PR-6b
```

Depends on:

```text
PR-6a
```

Tasks:

| Task | Change |
| --- | --- |
| M6b-T1 | Make `npm run validate` fail when closure report metrics are below target |
| M6b-T2 | Remove any temporary validation bypasses added during PR-1 through PR-5c2b |
| M6b-T3 | Remove all `fixture_opt_in` and seed fixture exceptions for v1 required artifacts |
| M6b-T4 | Validate the section 8 minimum fixture sample sizes |
| M6b-T5 | Update `docs/artifact-index.md` so every v1 required artifact has schema, producer, validator, fixture, and consumer |
| M6b-T6 | Update spec coverage audit if spec or MUST requirements changed |
| M6b-T7 | Validate that `npm run verify:cartographer` executes every v1 milestone test command |
| M6b-T8 | Add negative closure fixtures for missing failure-code registration, missing positive schema fixture, missing negative blocking-code fixture, missing standard artifact rollout, low sample size, and missing artifact-index entry |
| M6b-T9 | Make closure enforcement fail when execution ledger entries are missing, stale, or not verified |
| M6b-T10 | Add or wire `npm run test:v1-closure` and include every closure negative fixture in that command |
| M6b-T11 | Ensure `npm run verify:cartographer` covers `test:v1-closure` after closure enforcement is enabled |

Enforcement closure input set:

| Closure Area | Required Inputs |
| --- | --- |
| failure-code coverage | `policies/failure-codes.json`, validators, fixture expected failures |
| schema coverage | `schemas/*.schema.json`, positive artifact fixtures |
| artifact rollout | successful standard-run fixture outputs |
| fixture sample size | section 8 ground truth files |
| skill doc coverage | trigger registry, `skills/*/SKILL.md` |
| package command coverage | `package.json`, milestone scripts |
| artifact index coverage | `docs/artifact-index.md`, standard artifact list |
| execution ledger coverage | `docs/project-cartographer-v1-execution-ledger.md` |

Minimum enforcement slices:

| Slice | Must Include | Must Not Include |
| --- | --- | --- |
| M6b-S1 threshold gate | fail below target for every closure metric | prompt adapter implementation |
| M6b-S2 exception closure | fail if `open_exceptions`, `fixture_opt_in_exceptions`, or `open_seed_exceptions` is non-empty | new seed exceptions |
| M6b-S3 fixture/sample closure | release-level counts from section 8, blocking-code negative fixtures, schema positive fixtures | reducing sample requirements |
| M6b-S4 command closure | verify that `verify:cartographer` covers every required milestone command | optional v1.1/deep commands |
| M6b-S5 docs/index closure | artifact index and execution ledger coverage | README usage rewrite |
| M6b-S6 negative closure harness | mutation-style tests for each closure failure area and exact failure-code assertions | prompt adapter fixtures |

Hard acceptance:

- `v1-validation-closure-report.json.artifact_rollout.fixture_opt_in_exceptions` must be `[]`.
- `v1-validation-closure-report.json.sample_size_coverage.open_seed_exceptions` must be `[]`.
- `v1-validation-closure-report.json.open_exceptions` must be `[]`.
- Every v1 required artifact must have a schema, a producer script, at least one validator, at least one positive fixture, and a documented consumer.
- Every blocking v1 failure code must have at least one negative fixture that fails with that exact code.
- `npm run verify:cartographer` must invoke or cover `test:script-trigger`, `test:script-fact-pipeline`, `test:map-budget`, `test:llm-synthesis-boundary`, `validate:final`, and `test:parser-quality`.
- `npm run test:v1-closure` must fail each closure negative fixture with the expected failure code, then restore mutated files before exiting.
- `npm run verify:cartographer` must include `test:v1-closure` after PR-6b. If the command is too expensive, it may call a lightweight closure harness, but the harness must cover the same negative fixture set.
- Every `PR-0` through `PR-6b` ledger row must have `status` in `verified` or `merged` before PR-7a may start.
- `test:prompt-adapter` is introduced by PR-7a and therefore is not required in `verify:cartographer` until PR-7b. PR-6b may reserve the expected command name but must not fail because it does not exist yet.

Effect target:

```text
skill_required_stage_doc_coverage = 1.0
referenced_failure_code_registry_coverage = 1.0
blocking_failure_code_negative_fixture_coverage = 1.0
schema_positive_fixture_coverage = 1.0
v1_required_artifact_standard_run_coverage = 1.0
minimum_fixture_sample_size_coverage = 1.0
open_exception_count = 0
closure_negative_fixture_coverage = 1.0
execution_ledger_verified_coverage = 1.0
```

Validation:

```bash
npm run test:v1-closure
npm run validate
npm run verify:cartographer
npm run audit:spec-coverage
```

### Milestone 7a: Short Request Adapter Parser

Required PR:

```text
PR-7a
```

Depends on:

```text
PR-6b
```

Tasks:

| Task | Change |
| --- | --- |
| M7a-T1 | Add `scripts/create-input-from-request.mjs` |
| M7a-T2 | Add local path, GitHub URL, path-scope, invalid target, and consumer-selection prompt fixtures |
| M7a-T3 | Generate canonical input matching `project-cartographer-input.schema.json` |
| M7a-T4 | Keep adapter as input generator only; runner remains source of truth |
| M7a-T5 | Meet the minimum prompt fixture counts from section 4.8 |
| M7a-T6 | Add `npm run test:prompt-adapter` to `package.json` |
| M7a-T7 | Add fixture report metrics for local path accuracy, GitHub URL accuracy, consumer selection accuracy, path-scope preservation, and invalid target rejection |

Minimum implementation slices:

| Slice | Must Include | Must Not Include |
| --- | --- | --- |
| M7a-S1 parser shell | CLI args, stdin/file prompt input, JSON output, schema validation | runner execution |
| M7a-S2 target extraction | local path and GitHub URL normalization, conflict rejection | module or entrypoint inference |
| M7a-S3 scope and consumer extraction | path-scope preservation, consumer selection, default consumers, depth mapping | risk or test planning |
| M7a-S4 fixture evaluator | partitioned accuracy metrics and exact-match comparison | README changes |
| M7a-S5 safety guard | no target-repo writes, invalid target fails before runner | network clone or repo mutation |

Prompt adapter decision table:

| Input Signal | Canonical Field | Rule |
| --- | --- | --- |
| local absolute path | `target.local_path` | Normalize `~`, repeated slashes, trailing slash, and relative segments; preserve the resolved absolute path |
| relative path | `target.local_path` | Resolve against current working directory passed to the adapter |
| GitHub URL | `target.github.repository_url` | Normalize owner/repo URL and preserve explicit branch, tag, or SHA when present |
| explicit path scope | `scope.paths[]` | Normalize each path relative to target root; reject paths outside target root |
| "给灰盒 / Integration Inspector" | `consumer_agents` | `["integration-inspector"]` |
| "给白盒 / Code Surgeon" | `consumer_agents` | `["code-surgeon"]` |
| "给黑盒 / Customer Advocate" | `consumer_agents` | `["customer-advocate"]` |
| no consumer specified | `consumer_agents` | `["code-surgeon", "integration-inspector", "customer-advocate"]` |
| no depth specified | `index_depth` | `standard` |
| inventory-only requested | `index_depth` | `inventory_only` |
| deep index requested | `index_depth` | `deep` |
| local path and GitHub URL both present | error | Reject unless the prompt explicitly marks one as tool project and one as target project |
| missing target | error | Must fail with `prompt_adapter.invalid_target_accepted` if accepted |
| non-existent local target | error | Must fail with `scope_admission.path_missing` or adapter equivalent before runner execution |

Rules:

- The adapter only creates canonical input; it must not infer map facts, module responsibilities, entrypoints, contracts, or risks.
- The adapter output must be schema-valid before `run-project-cartographer.mjs` receives it.
- Field names in this table must be aligned with `schemas/project-cartographer-input.schema.json` before PR-7a implementation. If the schema uses different names, PR-7a must update this table, prompt fixtures, and expected outputs in the same PR.
- If the prompt contains both tool project and target project, only the target project becomes canonical target; tool project paths are adapter metadata, not map facts.
- GitHub URL prompts in PR-7a validate parsing only; cloning or remote repository indexing belongs to runner scope admission or PR-7b E2E dry-run behavior.
- `path-scope preservation` is exact match after normalization. Dropping an explicit path scope counts as a false negative even if target extraction is correct.

Required prompt fixture partitions:

| Partition | Minimum Count | Must Cover |
| --- | ---: | --- |
| local path prompts | `20` | absolute path, `~`, relative path, trailing slash, repeated slash |
| GitHub URL prompts | `20` | HTTPS URL, branch URL, tree path URL, `.git` suffix, mixed prose |
| path-scope prompts | `10` | one path, multiple paths, nested path, outside-root rejection |
| invalid target prompts | `10` | missing target, conflicting targets, non-existent local path, malformed URL |
| consumer agent selection prompts | `20` | explicit graybox, whitebox, blackbox, multiple consumers, default consumers |

Prompt adapter report minimum fields:

```json
{
  "artifact_type": "prompt-adapter-fixture-report",
  "schema_version": "project-cartographer-v1",
  "partitions": [
    {
      "partition": "local_path",
      "fixture_count": 20,
      "true_positives": 19,
      "false_positives": 0,
      "false_negatives": 1,
      "accuracy": 0.95
    }
  ],
  "metrics": {
    "local_path_extraction_accuracy": 0.95,
    "github_url_extraction_accuracy": 0.95,
    "default_consumer_agent_selection_accuracy": 0.9,
    "path_scope_preservation_accuracy": 1,
    "invalid_target_rejection": 1,
    "adapter_schema_valid_output_rate": 1,
    "target_repo_write_count": 0
  }
}
```

PR-7a acceptance:

- Invalid prompt fixtures must fail before runner execution.
- Adapter fixture report must include `true_positives`, `false_positives`, `false_negatives`, and accuracy per partition.
- Adapter output must validate against `project-cartographer-input.schema.json`.
- The adapter must not write into the target repo.
- PR-7a must not update README usage; PR-7b owns user-facing docs after E2E is proven.

Effect target:

```text
local path extraction accuracy >= 0.95
GitHub URL extraction accuracy >= 0.95
default consumer agent selection accuracy >= 0.90
path scope preservation accuracy = 1.0
invalid target rejection = 1.0
adapter_schema_valid_output_rate = 1.0
target_repo_write_count = 0
```

Validation:

```bash
npm run test:prompt-adapter
npm run verify:cartographer
```

### Milestone 7b: Short Request E2E And Usage Docs

Required PR:

```text
PR-7b
```

Depends on:

```text
PR-7a
```

Tasks:

| Task | Change |
| --- | --- |
| M7b-T1 | Add an end-to-end local-path fixture that runs adapter -> `run-project-cartographer.mjs` -> `validate-run.mjs` |
| M7b-T2 | Add an end-to-end path-scope fixture that proves `scope.paths[]` is preserved into `scope-admission.json` |
| M7b-T3 | Add an end-to-end GitHub URL fixture in dry-run or network-isolated mode if network is unavailable |
| M7b-T4 | Update README with one short local-path example, one GitHub URL example, one path-scope example, and one invalid-target example |
| M7b-T5 | Ensure `npm run verify:cartographer` includes or covers `test:prompt-adapter` |
| M7b-T6 | Document that short requests are a convenience layer over canonical input, not a source of map facts |
| M7b-T7 | Add a final smoke command that renders or validates the standard final answer manifest from adapter-generated input |

Minimum E2E slices:

| Slice | Must Include | Must Not Include |
| --- | --- | --- |
| M7b-S1 local path E2E | prompt -> canonical input -> runner -> validate-run | remote network dependency |
| M7b-S2 path scope E2E | explicit scope preserved into `scope-admission.json` and downstream maps | broad full-repo indexing when scope is explicit |
| M7b-S3 GitHub URL E2E | deterministic local mirror or network-unavailable fixture result | silent skip |
| M7b-S4 docs sync | README examples copied from passing fixtures | examples that are not tested |
| M7b-S5 verify wiring | `verify:cartographer` covers `test:prompt-adapter` after PR-7b | optional deep/refill tests |

End-to-end acceptance:

- At least one local-path prompt fixture must generate canonical input, run `run-project-cartographer.mjs`, and pass `validate-run.mjs`.
- At least one path-scope prompt fixture must prove `scope.paths[]` is preserved into `scope-admission.json`.
- GitHub URL E2E must either run against a deterministic local mirror or record `network_unavailable` as a non-success fixture result; it must not silently skip.
- README usage examples must match real fixture prompts or commands.
- The adapter must not write into the target repo.
- `final-answer manifest` validation from adapter-generated input must pass or be recorded as a blocking E2E failure.

Effect target:

```text
short_request_local_e2e_pass = 1.0
short_request_path_scope_e2e_pass = 1.0
short_request_final_manifest_e2e_pass = 1.0
short_request_readme_example_fixture_match = 1.0
prompt_adapter_in_verify_cartographer = 1.0
target_repo_write_count = 0
```

Validation:

```bash
npm run test:prompt-adapter
npm run verify:cartographer
```

## 10. Post-v1 Milestones

v1 completion requires PR-0 through PR-7b only. PR-8 and PR-9 must not block v1 release, `npm run verify:cartographer`, or the v1 success standard unless they are explicitly promoted into a later required scope.

### Milestone 8: Incremental Refresh

Status:

```text
v1.1, not v1 required
```

Tasks:

| Task | Change |
| --- | --- |
| M8-T1 | Add `index-cache-manifest.json` |
| M8-T2 | Add `changed-file-impact.json` |
| M8-T3 | Add `scripts/run-incremental-cartographer.mjs` |
| M8-T4 | Reuse full run when cache invalidation is uncertain |

Effect target:

```text
unchanged artifact hash stability >= 0.95
changed file impact refs resolve = 1.0
incremental run time <= 0.50 * full run on fixture
stale cache detected = 1.0
```

Validation:

```bash
npm run test:incremental-index
npm run verify:cartographer
```

### Milestone 9: Optional Deep / Refill Tools

Status:

```text
optional, default off
```

Tasks:

| Task | Change |
| --- | --- |
| M9-T1 | Add deep/refill output cap and shortened fallback validation |
| M9-T2 | Add optional LSP unavailable -> unknown/gate behavior |
| M9-T3 | Add optional Go callgraph supplemental artifact with algorithm and filters |
| M9-T4 | Ensure standard run is unchanged when optional tools are off |

Effect target:

```text
deep/refill output cap coverage = 1.0
LSP failure becomes unknown/gate = 1.0
Go callgraph algorithm recorded = 1.0
Go callgraph scope filters recorded = 1.0
default standard run unaffected = passing
```

Validation:

```bash
npm run test:deep-tools
npm run verify:cartographer
```

## 11. Done Definition

每个 v1 required milestone 必须同时满足：

- New or changed artifacts have schemas.
- Schemas are referenced by `npm run validate`.
- New validation commands are added to `package.json`.
- Runner emits each landed v1 required artifact for every successful standard fixture, unless a documented temporary `fixture_opt_in` exception exists before PR-6b.
- `validate-run.mjs` validates schema, refs, metrics, and failure codes.
- Positive fixtures pass.
- Negative fixtures fail with the expected failure code.
- All referenced failure codes exist in [failure-codes.json](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/policies/failure-codes.json).
- PR-6a emits `v1-validation-closure-report.json`; PR-6b enforces no `fixture_opt_in_exceptions`, no `open_seed_exceptions`, and no `open_exceptions`.
- [artifact-index.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/artifact-index.md) is updated when artifacts are added.
- [project-cartographer-agent-spec.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/project-cartographer-agent-spec.md) and coverage audit are updated if new MUST requirements are introduced.
- `npm run verify:cartographer` passes.

## 12. Risks And Rollback

| Risk | Trigger | Rollback |
| --- | --- | --- |
| Skill 约束过重导致小项目变慢 | standard run 被迫执行 deep/LSP/callgraph | standard 只保留 v1 required scripts；deep/refill 默认 off |
| LLM synthesis boundary 难以从 runner 自动生成 | LLM 字段来源不清 | v1 先只覆盖 renderer 和 Codex-adjacent generated fields；无法追溯则标 unknown |
| Parser 引入依赖复杂 | CI 缺少 TS/Go parser 依赖 | 保留 heuristic seed；parser unavailable 进入 unknown/gate |
| Ranking 被误解成事实 | rank 被 final answer 表述为模块真实职责 | final manifest 只允许引用 rank reason，不允许声明 rank = truth |
| Prompt adapter 过度智能 | adapter 生成不可审计 input | adapter 只生成 canonical input；runner 和 validate-run 仍是 source of truth |
| Incremental cache 错误复用 | config/hash/policy 变化未失效 | v1.1 中 cache uncertainty 直接全量重建 |

## 13. v1 成功标准

v1 完成时，Project Cartographer 应达到以下效果：

| Effect | Required Target |
| --- | ---: |
| Codex can start from short repo/path request | local path accuracy `>= 0.95`; invalid target rejection `1.0` |
| Required script stages are auditable | trigger coverage `1.0`; pipeline stage coverage `1.0` |
| Large repo maps are budgeted and ranked with evidence | budget fit error `<= 0.15`; ranked source ref resolution `1.0` |
| LLM synthesis is bounded by artifacts | synthesis source/artifact ref coverage `1.0` |
| TS/Go maps are measurably better | precision `>= 0.90`; recall `>= 0.85` |
| Unknowns are not hidden | hidden parser failure count `0`; high-impact unknown hidden count `0` |
| Validation remains deterministic | `npm run validate` and `npm run verify:cartographer` pass |

最终目标不是“Project Cartographer 看起来更聪明”，而是：

```text
它生成的项目地图更可复算、更可追溯、更能限制 LLM 过度解释，
并且能被灰盒、白盒、黑盒 Agent 稳定消费。
```
