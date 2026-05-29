# Project Cartographer Optimization Plan v3

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的 v3 工程优化计划。v3 不是重新设计一个新 Agent，而是在 v2 已完成的 Human Gate、manifest、scope resume 和 downstream readiness 基础上，解决两个真实暴露的问题：

```text
1. 架构层面：当前是 Skill-governed script pipeline，但 Skill 树和脚本实现还没有一一对应。
2. 使用层面：真实 sealos 建图时能正确 Gate，但最终回答和 scope recommendation 还不够可操作。
```

v3 的目标是把当前实现从：

```text
Skill 规定流程 -> run-project-cartographer.mjs 集中实现 -> validate-run.mjs 校验
```

推进到：

```text
Skill 规定流程 -> stage scripts 分层实现 -> artifacts/schemas/metrics 一一对应 -> final summary 可直接指导人决策
```

本文档是工程执行计划。工程师应能按 PR 顺序直接实现、验证、回滚。

## 1. v3 背景与实测问题

### 1.1 当前实现事实

当前 `Project-Cartographer-Agent` 已经具备多 Skill 目录：

```text
skills/
├── orchestrator
├── intake-and-scope
├── repository-indexing
├── module-cartography
├── semantic-indexing
├── view-generation
└── governance
```

但这些 Skill 当前主要承担：

```text
流程约束、产物要求、边界规则、禁止事项
```

实际执行仍主要由脚本完成，尤其是：

```text
scripts/create-input-from-request.mjs
scripts/run-project-cartographer.mjs
scripts/validate-run.mjs
scripts/render-final-answer-summary.mjs
scripts/validate-final-answer-summary.mjs
scripts/create-input-from-gate-decision.mjs
```

因此当前架构的准确描述是：

```text
Skill-governed deterministic script pipeline
```

不是：

```text
fully modular skill-runtime
multi-agent runtime
每个 Skill 独立执行并由 orchestrator 动态编排
```

v3 不要求一步到位实现多 Agent runtime。v3 只要求把脚本阶段拆到足够清晰，使 Skill required stages、stage scripts、artifacts、schemas、metrics 可以一一追踪。

### 1.2 sealos 实测问题

真实命令：

```text
请先用 Project Cartographer Agent 为 /Users/yangxianghao/Desktop/work_space/sealos-works/sealos 建立项目地图。
```

实测结果是正确 Gate：

```text
completeness_gate.status = incomplete_needs_scope_narrowing
recommended_decision = approve_with_scope
allowed_consumer_agents = []
human_gate.severity = gate_required
```

关键阻断指标：

| Metric | Actual | Target | Meaning |
| --- | ---: | ---: | --- |
| `entrypoint_detection_rate` | `0.1132` | `0.8` | 入口识别不足，不能安全交给下游 Agent |
| `contract_source_detection_rate` | `0.3419` | `0.7` | 契约源识别不足，灰盒/白盒可能误判边界 |
| `unknown_regions` | `1` | disclosed and impact-classified | 存在未展开区域；必须披露并标注影响，不得静默放行 |

推荐 scope paths：

```text
frontend/desktop
controllers
frontend
```

实测暴露的问题：

| ID | 问题 | 当前表现 | v3 目标 |
| --- | --- | --- | --- |
| `P6` | Human Gate 摘要仍偏薄 | 最终回答只列 recommended paths 和 manifest claims | 最终回答必须像“可执行工单摘要”，展示停因、指标、决策、下一步 |
| `P7` | Scope 推荐存在父子重叠 | `frontend` 与 `frontend/desktop` 同时进入 Top 3 | Top recommendations 默认互不包含，或明确说明 overlap reason |
| `P8` | 推荐路径缺少可读理由 | 用户看不出为什么推荐这些路径 | 每个 recommended path 必须展示 rank reason、artifact refs 和指标影响 |
| `P9` | 下游 readiness 没有面向人展示 | 只说 `allowed_consumer_agents=none` | 展示每个 consumer agent 为什么 blocked/inventory_only/allowed |
| `P10` | execution summary claim 不够显式 | “Completed commands” 依赖间接 manifest claim | 增加 manifest 中的 `execution_summary`，可安全复述执行步骤 |
| `P11` | Skill 与脚本映射不够清晰 | runner 内部集中实现多个 Skill stage | 新增 stage script 树和 stage ownership manifest |

## 2. v3 总目标

v3 完成后，Project Cartographer 必须满足：

```text
1. Skill required stages 与 stage scripts、artifacts、schemas、metrics 有机器可校验映射。
2. run-project-cartographer 主入口仍可用，但内部通过 stage modules/stage scripts 组织。
3. Human Gate 最终回答必须展示可操作摘要，而不是只展示 artifact 链接或 manifest claims。
4. Scope recommendation Top N 默认去除父子重叠；若保留重叠，必须给出 overlap reason。
5. 每个 recommended scope path 都必须说明为什么被推荐，以及它预计改善哪些 Gate 指标。
6. Downstream readiness reasons 必须进入 final summary 的可读部分。
7. 执行链路结果必须通过 manifest 的 `execution_summary` 合规复述。
8. v2 行为不得回退：Human Gate、scope resume、large-project nonblocking、manifest-only final answer 仍然全部通过。
```

## 3. v3 非目标

| 非目标 | 原因 |
| --- | --- |
| 不实现真正多 Agent runtime | v3 先做 stage script modularization，避免一次性架构跳跃 |
| 不要求每个 Skill 独立作为外部 CLI 运行 | v3 要求可映射、可测试、可回滚，不要求运行时完全拆进程 |
| 不接入 LSP、Tree-sitter、go-callgraph 等新解析后端 | v3 聚焦治理、可操作性和架构拆分，不扩 parser 深度 |
| 不让 Project Cartographer 输出风险结论 | 仍只输出项目地图、上下文视图和 readiness，不输出 validated risk |
| 不自动续跑 recommended scope | Human Gate 推荐 `approve_with_scope` 时必须停，等待用户批准 |
| 不把 Human Gate 变成 unknown 绕过机制 | 人只能批准继续索引、缩小范围、inventory-only 或拒绝 |

## 4. v3 成功判定

v3 只有在以下指标全部达标时，才允许声明完成。

| Metric | Target | Artifact source | Owner script | Enforced by |
| --- | ---: | --- | --- | --- |
| `stage_skill_mapping_coverage` | `1.0` | `stage-ownership-manifest.json` | `validate-run.mjs` | `npm run test:stage-ownership-v3` |
| `stage_artifact_owner_coverage` | `1.0` | `stage-ownership-manifest.json` + artifact index | `validate-run.mjs` | `npm run test:stage-ownership-v3` |
| `stage_script_regression_pass_rate` | `1.0` | v3 closure report | `generate-v3-validation-closure-report.mjs` | `npm run verify:cartographer:v3` |
| `human_gate_readable_summary_coverage` | `1.0` | `final-answer-summary.md` + Human Gate artifact | `validate-final-answer-summary.mjs` | `npm run test:human-gate-summary-v3` |
| `human_gate_metric_actual_target_display_rate` | `1.0` | final summary | `validate-final-answer-summary.mjs` | `npm run test:human-gate-summary-v3` |
| `scope_recommendation_top3_non_overlap_rate` | `>= 0.95` fixture aggregate; `1.0` per deterministic sample unless overlap justified | Human Gate artifact | `validate-run.mjs` | `npm run test:scope-recommendation-v3` |
| `scope_recommendation_overlap_reason_coverage` | `1.0` when overlap exists | Human Gate artifact | `validate-run.mjs` | `npm run test:scope-recommendation-v3` |
| `scope_rank_reason_display_rate` | `1.0` | final summary + Human Gate artifact | `validate-final-answer-summary.mjs` | `npm run test:scope-recommendation-v3` |
| `scope_metric_impact_coverage` | `1.0` | Human Gate artifact | `validate-run.mjs` | `npm run test:scope-recommendation-v3` |
| `downstream_readiness_display_coverage` | `1.0` | final summary + completeness gate report | `validate-final-answer-summary.mjs` | `npm run test:downstream-readiness-summary-v3` |
| `execution_summary_manifest_coverage` | `1.0` | final manifest + validation summary | `validate-final-answer-summary.mjs` | `npm run test:execution-summary-v3` |
| `non_manifest_execution_overclaim_rejection_rate` | `1.0` | negative final summary fixtures | `validate-final-answer-summary.mjs` | `npm run test:execution-summary-v3` |
| `v2_regression_suite_pass_rate` | `1.0` | v3 closure report | `generate-v3-validation-closure-report.mjs` | `npm run verify:cartographer:v3` |

If a metric is not applicable, the owner script must record:

```text
not_applicable:<reason>
```

The validator must fail if a required metric is silently absent.

### 4.1 Metric Formula Registry

所有 v3 指标必须按下表计算。实现时不得用终端输出、聊天总结或人工判断作为指标来源。

| Metric | Numerator | Denominator | Source |
| --- | ---: | ---: | --- |
| `stage_skill_mapping_coverage` | `stage_owners` 中覆盖的 required stage 数 | `policies/stage-registry.json#/required_stages` 中适用于当前 mode 的 required stage 数 | `stage-ownership-manifest.json` + stage registry |
| `stage_artifact_owner_coverage` | 有唯一 primary producer 的 required artifact 数 | 当前 mode 的 required output artifact 数 | `stage-ownership-manifest.json` |
| `stage_metric_owner_coverage` | 有 owner stage 的 required metric 数 | 当前 mode 的 required metric 数 | `stage-ownership-manifest.json` |
| `stage_script_regression_pass_rate` | 通过的 stage regression test 数 | v3 closure 声明的 stage regression test 数 | `v3-validation-closure-report.json` |
| `stage_registry_skill_doc_sync_rate` | Skill docs 中可解析 stage id 且存在于 stage registry 的数量 | Skill docs 中声明的 required stage id 数量 | Skill docs + `policies/stage-registry.json` |
| `stage_registry_reverse_doc_sync_rate` | non-exempt registry stage 中存在于 Skill docs 的数量 | `doc_sync_exempt != true` 的 registry stage 数量 | Skill docs + `policies/stage-registry.json` |
| `stage_module_contract_coverage` | 导出 Stage Module Contract 的 required stage module 数 | PR-15b 后 required stage module 数 | `scripts/stages/*.mjs` + stage registry |
| `centralized_required_stage_count` | `migration_status=centralized` 的 required stage 数 | absolute count, target `0` | `stage-ownership-manifest.json` |
| `stage_output_artifact_schema_pass_rate` | schema validation passed 的 stage-produced artifact 数 | stage-produced artifact 数 | stage ownership manifest + schemas |
| `pre_post_refactor_required_metric_match_rate` | pre/post refactor 一致的 required metric 数 | comparable required metric 数 | PR-15b regression fixtures |
| `human_gate_readable_summary_coverage` | final summary 已展示的 required Human Gate block 数 | Human Gate 触发时应展示的 required block 数 | `final-answer-summary.md` + Human Gate artifact |
| `human_gate_metric_actual_target_display_rate` | final summary 中展示 actual/target 的 blocking metric 数 | `human-gate-work-order.project-cartographer.json#/blocking_metrics.length` | final summary + Human Gate artifact |
| `human_gate_allowed_decision_display_rate` | final summary 展示的 allowed decision 数 | Human Gate artifact allowed decisions 数 | final summary + Human Gate artifact |
| `link_only_human_gate_rejection_rate` | 被正确拒绝的 link-only Human Gate summary fixture 数 | link-only negative fixture 数 | final summary validation fixtures |
| `scope_recommendation_top3_non_overlap_rate` | 无未解释父子重叠的 scope recommendation run 数 | 存在 Top 3 scope recommendation 的 run 数 | Human Gate fixtures |
| `scope_recommendation_overlap_reason_coverage` | 有 explicit overlap reason 的 parent/child overlap pair 数 | Top 3 中出现的 parent/child overlap pair 数 | Human Gate artifact |
| `scope_rank_reason_display_rate` | final summary 展示 rank reason 的 recommended path 数 | `recommended_scope_paths.length` | final summary + Human Gate artifact |
| `scope_metric_impact_coverage` | 有可计算 metric impact 的 recommended path 数 | `recommended_scope_paths.length` | Human Gate artifact |
| `scope_recommendation_stable_order_rate` | repeated runs 中 Top N 顺序一致的样本数 | repeated deterministic scope recommendation samples | scope recommendation fixtures |
| `downstream_readiness_display_coverage` | final summary 展示的 consumer readiness item 数 | `completeness-gate-report.json#/downstream_readiness_reasons.length` | final summary + completeness gate report |
| `downstream_readiness_reason_code_display_rate` | final summary 展示 reason code 的 consumer readiness item 数 | downstream readiness item 数 | final summary + completeness gate report |
| `blocked_consumer_metric_ref_display_rate` | blocked consumer 中展示 blocking metric refs 的数量 | metric-blocked consumer readiness item 数 | final summary + completeness gate report |
| `execution_summary_manifest_coverage` | manifest 允许复述的 execution summary field 数 | validation summary 中存在的 execution summary field 数 | final manifest + validation summary |
| `execution_summary_field_truth_rate` | 与 truth source 一致的 execution summary field 数 | execution summary field 数 | validation summary + artifact truth table |
| `non_manifest_execution_overclaim_rejection_rate` | 被正确拒绝的 execution overclaim fixture 数 | execution overclaim negative fixture 数 | final summary validation fixtures |
| `stdout_only_execution_claim_rejection_rate` | 被正确拒绝的 stdout-only execution claim fixture 数 | stdout-only execution claim negative fixture 数 | final summary validation fixtures |
| `gate_stop_before_followup_rate` | Gate 后未自动续跑的 resumable Gate run 数 | resumable Gate run 数 | execution summary + command summary |
| `resume_command_template_presence_rate` | 存在 resume command template 的 resumable Gate run 数 | resumable Gate run 数 | Human Gate artifact |
| `auto_followup_overclaim_rejection_rate` | 被正确拒绝的 auto-followup overclaim fixture 数 | auto-followup overclaim negative fixture 数 | final summary validation fixtures |
| `v2_regression_suite_pass_rate` | 通过的 v2 regression script 数 | `verify:cartographer:v2` 包含的 regression script 数 | v3 closure report |

Rules:

```text
1. Denominator 为 0 时必须记录 not_applicable:<metric_name>，不得记为 1.0。
2. 每个 metric 必须在 `project-cartographer-validation-summary.json` 或 v3 closure report 中有 artifact source。
3. 如果 artifact 存在但无法计算 metric，必须失败并记录 metric_unavailable:<metric_name>。
```

### 4.2 Execution Summary Truth Table

`execution_summary_field_truth_rate` 必须按下表验证。字段不得只靠渲染文本或 stdout 判断。

| Field | Truth source | True condition |
| --- | --- | --- |
| `adapter_input_generated` | canonical input path | `project-cartographer-input.json` exists and is schema-valid, or adapter output path exists and is schema-valid |
| `runner_completed` | `project-cartographer-run.json` | `status=completed` |
| `validate_run_completed` | `project-cartographer-validation-summary.json` | artifact exists and is schema-valid |
| `validate_run_status` | `project-cartographer-validation-summary.json#/status` | value equals validation summary status |
| `final_summary_rendered` | `final-answer-summary.md` | file exists and non-empty |
| `final_summary_validated` | final summary validation result | validation status is `passed` |
| `human_gate_detected` | Human Gate artifact and completeness gate | Human Gate artifact exists or completeness gate status requires Gate |
| `auto_followup_run_performed` | command summary | command summary contains a scoped follow-up run command after Human Gate |

Rules:

```text
1. A true execution_summary field without its truth source fails `execution_summary.truth_source_missing`.
2. A false execution_summary field with positive truth source fails `execution_summary.field_false_negative`.
3. A true execution_summary field with negative truth source fails `execution_summary.field_false_positive`.
```

## 5. v3 新增和强化产物

### 5.1 `stage-ownership-manifest.json`

新增产物，用于把 Skill、stage、script、artifact、schema、metric 连起来。

Required fields:

| Field | Type | Requirement |
| --- | --- | --- |
| `artifact_type` | string | `project-cartographer-stage-ownership-manifest` |
| `schema_version` | string | 与项目当前 schema version 一致 |
| `run_id` | string | 与当前 run 一致 |
| `stage_owners` | array | 每个 required stage 一项 |
| `required_stage_coverage` | number | 必须为 `1.0` |
| `artifact_owner_coverage` | number | 必须为 `1.0` |
| `metric_owner_coverage` | number | 必须为 `1.0` |

Each `stage_owners[]` item:

```json
{
  "skill": "repository-indexing",
  "stage": "repository_indexing",
  "owner_script": "scripts/stages/repository-indexing.mjs",
  "migration_status": "stage_module",
  "called_by": "scripts/run-project-cartographer.mjs",
  "required": true,
  "input_artifact_refs": ["project-cartographer-input.json#/"],
  "output_artifact_refs": ["repository-index.json#/"],
  "schema_refs": ["schemas/repository-index.schema.json#/"],
  "metric_refs": ["repository_index_coverage_rate"],
  "command_refs": ["project-cartographer-command-summary.json#/commands/cmd-..."]
}
```

Rules:

```text
1. Every required stage in `policies/stage-registry.json` for the current mode must appear in stage_owners.
2. Every required output artifact must have exactly one primary owner stage.
3. One artifact may have validator/audit consumers, but only one producer owner.
4. Every command_ref must resolve.
5. Missing stage owner fails with stage_ownership.required_stage_missing.
6. Missing artifact owner fails with stage_ownership.artifact_owner_missing.
7. Missing metric owner fails with stage_ownership.metric_owner_missing.
8. During PR-15a, `migration_status=centralized` is allowed for required stages.
9. By PR-15b closure, `migration_status=centralized` is forbidden for required stages.
10. Valid `migration_status` values are `centralized`, `stage_module`, and `exempt`.
11. Multiple centralized stages may share the same `command_ref`; PR-15a validates ref resolution, not per-stage command uniqueness.
```

### 5.2 `policies/stage-registry.json`

新增机器可读 stage registry，作为 Skill required stages 的可校验来源。`skills/*/SKILL.md` 仍是人类可读规范，但 validator 不得从 Markdown 猜 required stages。

Required fields:

| Field | Type | Requirement |
| --- | --- | --- |
| `artifact_type` | string | `project-cartographer-stage-registry` |
| `schema_version` | string | 与项目当前 schema version 一致 |
| `required_stages` | array | 每个可执行 required stage 一项 |
| `required_artifacts` | array | 每个 mode 的 required artifact 列表 |
| `required_metrics` | array | 每个 mode 的 required metric 列表 |

Stage item shape:

```json
{
  "skill": "repository-indexing",
  "stage": "repository_indexing",
  "required_in_modes": ["project_bootstrap", "path_bootstrap", "github_bootstrap"],
  "owner_script": "scripts/stages/repository-indexing.mjs",
  "migration_status": "stage_module",
  "input_artifacts": ["project-cartographer-input.json"],
  "output_artifacts": ["repository-index.json"],
  "metrics": ["repository_index_coverage_rate"],
  "failure_codes": ["stage_ownership.required_stage_missing"]
}
```

Required artifact shape:

```json
{
  "mode": "project_bootstrap",
  "artifacts": [
    {
      "artifact": "repository-index.json",
      "primary_owner_stage": "repository_indexing",
      "schema": "schemas/repository-index.schema.json",
      "required": true
    }
  ]
}
```

Required metric shape:

```json
{
  "mode": "project_bootstrap",
  "metrics": [
    {
      "metric": "repository_index_coverage_rate",
      "owner_stage": "repository_indexing",
      "required": true
    }
  ]
}
```

Rules:

```text
1. Stage registry is the denominator for `stage_skill_mapping_coverage`.
2. Every `owner_script` must exist by the end of PR-15b.
3. During PR-15a, owner_script may point to `scripts/run-project-cartographer.mjs` with `migration_status=centralized`.
4. By v3 closure, no required stage may remain `migration_status=centralized`.
5. Skill Markdown and stage registry drift must fail `npm run audit:spec-coverage`.
```

Skill Markdown sync contract:

Each `skills/*/SKILL.md` that declares required stages must include one fenced YAML block with exact stage ids:

```yaml
project_cartographer_required_stage_ids:
  - repository_indexing
  - skeleton_build
```

Rules:

```text
1. `audit:spec-coverage` must parse only this fenced YAML block for Skill-stage sync.
2. Free prose in Skill Markdown must not be parsed as authoritative stage data.
3. Every listed id must exist in `policies/stage-registry.json`.
4. Every stage registry item must have a matching Skill Markdown id unless `doc_sync_exempt=true` with reason.
5. Missing, duplicate, or unknown ids fail with `stage_registry.skill_doc_drift`.
6. `stage_registry_skill_doc_sync_rate` checks Skill docs -> registry.
7. `stage_registry_reverse_doc_sync_rate` checks registry -> Skill docs.
```

### 5.3 Stage Module Contract

Every `scripts/stages/*.mjs` module introduced in PR-15b must export the same contract:

```js
export const stageId = "repository_indexing";
export const skillId = "repository-indexing";
export const inputArtifacts = ["project-cartographer-input.json"];
export const outputArtifacts = ["repository-index.json"];
export async function runStage(ctx) {
  return {
    stage_id: stageId,
    status: "completed",
    produced_artifacts: ["repository-index.json"],
    metric_updates: { repository_index_coverage_rate: 1 },
    command_refs: ["project-cartographer-command-summary.json#/commands/cmd-001"],
    warnings: [],
    failure_codes: []
  };
}
```

Rules:

```text
1. `runStage(ctx)` may write only artifacts declared in `outputArtifacts`.
2. Stage modules must not read user prompt text directly; they consume canonical input and prior artifacts.
3. Stage modules must not mutate target repositories.
4. Stage failure must return structured `failure_codes` or throw a typed error caught by the runner.
5. `run-project-cartographer.mjs` remains the public CLI and orchestrates stage modules.
```

### 5.4 `human-gate-readable-summary` section

`final-answer-summary.md` 必须包含可读 Human Gate 摘要区。不是 JSON 链接，不是 claims 列表。

Required display blocks when Human Gate is triggered:

| Block | Required content | Validation |
| --- | --- | --- |
| `why_stopped` | `gate_reason_summary`、trigger codes | Must mention at least one trigger code |
| `blocking_metrics` | metric name、actual、target、impact | Every blocking metric displayed |
| `unknown_regions` | unknown count and ids | Required when unknowns exist |
| `recommended_decision` | decision and reason | Must equal Human Gate artifact |
| `recommended_scope_paths` | ordered paths plus rank reasons | Required when recommendation exists |
| `allowed_decisions` | all allowed decisions | Must cover artifact list |
| `next_action` | script/template/action but no auto-run claim | Must match recommended_next_action |
| `downstream_readiness` | per consumer reason | Must match completeness gate report |

Required Markdown headings:

```markdown
## Human Gate Summary
### Why Stopped
### Blocking Metrics
### Unknown Regions
### Recommended Decision
### Recommended Scope Paths
### Allowed Decisions
### Downstream Readiness
### Next Action
```

Rules:

```text
1. Validator must locate Human Gate blocks by exact heading, not fuzzy prose.
2. `### Blocking Metrics` must include metric, actual, target, and impact.
3. `### Recommended Scope Paths` must include ordered path, rank reason, and expected metric impact.
4. If no unknown regions exist, `### Unknown Regions` must say `none` and cite the artifact source.
```

The validator must reject:

```text
1. A link-only Human Gate answer.
2. A summary that lists paths without rank reasons.
3. A summary that says "validation passed" without execution_summary manifest support.
4. A summary that says downstream is blocked without per-agent reasons.
```

### 5.5 Scope recommendation v3 fields

Enhance `human-gate-work-order.project-cartographer.json`.

New or strengthened fields:

| Field | Required when | Requirement |
| --- | --- | --- |
| `recommended_scope_paths` | scope narrowing recommended | Top paths ordered and repo-relative |
| `recommended_scope_path_rank_reasons` | recommended paths non-empty | One item per path |
| `scope_path_metric_impacts` | recommended paths non-empty | Each path lists expected impacted metrics |
| `scope_path_overlap_analysis` | recommended paths non-empty | Declares parent/child overlaps and decision |
| `scope_recommendation_strategy` | recommended paths non-empty | `non_overlapping_top_n`, `overlap_allowed_with_reason`, or `fallback_structural_density` |

Example:

```json
{
  "recommended_scope_paths": [
    "frontend/desktop",
    "controllers",
    "service"
  ],
  "scope_path_overlap_analysis": {
    "top_n_has_parent_child_overlap": false,
    "removed_candidates": [
      {
        "path": "frontend",
        "removed_because": "parent_of_selected_path",
        "selected_more_specific_path": "frontend/desktop"
      }
    ]
  },
  "scope_path_metric_impacts": [
    {
      "path": "frontend/desktop",
      "expected_metric_impacts": [
        "entrypoint_detection_rate",
        "contract_source_detection_rate"
      ],
      "impact_basis_refs": [
        "entrypoint-map.json#/entrypoints",
        "contract-source-index.json#/contract_sources"
      ]
    }
  ]
}
```

Rules:

```text
1. Top 3 recommendations must not contain parent/child overlap unless `scope_recommendation_strategy=overlap_allowed_with_reason`.
2. If overlap is allowed, every overlap pair must have an explicit reason.
3. If a broader parent path is removed, it must appear in `removed_candidates`.
4. Each recommended path must include at least one expected metric impact.
5. A recommendation based only on file count must be marked `fallback_structural_density`.
```

Metric impact basis must be deterministic. Allowed basis values:

| Basis | Allows impact metric |
| --- | --- |
| `entrypoint_candidate_count_gt_zero` | `entrypoint_detection_rate` |
| `contract_source_candidate_count_gt_zero` | `contract_source_detection_rate` |
| `data_object_candidate_count_gt_zero` | `data_object_detection_rate` |
| `external_dependency_candidate_count_gt_zero` | `external_dependency_detection_rate` |
| `unknown_region_overlap_true` | `unknown_region_rate` |
| `requested_graybox_scope_match` | graybox readiness metric |
| `requested_whitebox_scope_match` | whitebox readiness metric |
| `requested_blackbox_scope_match` | blackbox readiness metric |

Each `scope_path_metric_impacts[]` item must include:

```json
{
  "path": "frontend/desktop",
  "expected_metric_impacts": ["entrypoint_detection_rate"],
  "impact_basis": [
    {
      "basis": "entrypoint_candidate_count_gt_zero",
      "candidate_count": 3,
      "artifact_refs": ["entrypoint-map.json#/entrypoints/0"]
    }
  ]
}
```

Rules:

```text
1. A metric impact without an allowed basis fails with `scope_recommendation.metric_impact_basis_invalid`.
2. A basis without candidate_count or artifact_refs fails with `scope_recommendation.metric_impact_missing`.
3. Generic artifact refs such as `entrypoint-map.json#/entrypoints` are allowed only if they include a count filter or item refs.
4. Consumer scope match basis cannot be the only basis for a recommendation; it must appear with entrypoint, contract, data object, external dependency, or unknown-region basis.
```

### 5.6 `execution_summary` manifest claim

Add an explicit final-answer manifest section:

```json
{
  "claim_id": "execution_summary",
  "allowed": true,
  "artifact_refs": [
    "project-cartographer-validation-summary.json#/execution_summary",
    "project-cartographer-run.json#/"
  ],
  "allowed_fields": [
    "adapter_input_generated",
    "runner_completed",
    "validate_run_completed",
    "validate_run_status",
    "final_summary_rendered",
    "final_summary_validated",
    "human_gate_detected",
    "auto_followup_run_performed"
  ]
}
```

Rules:

```text
1. Final answer may say a command completed only if the equivalent execution_summary field is true.
2. If `auto_followup_run_performed=false`, final answer may say it stopped before follow-up.
3. If a summary mentions a command not present in execution_summary or command summary, fail with final_answer.execution_claim_not_allowed.
```

### 5.7 `resume_command_template` Copy-Safe Standard

Human Gate resume instructions must be copy-safe. Copy-safe means:

```text
1. The command is a single-line shell command intended to run from the Project-Cartographer-Agent root.
2. Tool paths are repository-relative, for example `node scripts/create-input-from-gate-decision.mjs`.
3. User-selected values are placeholders wrapped in `<...>` unless they are artifact refs.
4. The command never writes into the target repository.
5. The command output path is inside the tool project or an explicitly approved output path.
6. The command references `schemas/human-gate-decision.schema.json` or an equivalent operator decision schema.
7. The command does not contain shell redirection that writes to target repo paths.
```

Validation:

```text
1. Missing template for a resumable Gate fails `gate_resume.resume_template_missing`.
2. Target-repo output path fails `gate_resume.resume_template_unsafe`.
3. Multi-line or non-placeholder user values fail `gate_resume.resume_template_not_copy_safe`.
```

## 6. Implementation Plan

### PR-15a: Stage Registry And Ownership Manifest

Problem:

```text
Current implementation has Skill stages, but the executable owner of each stage is implicit.
```

Scope:

```text
Add machine-readable stage registry and ownership manifest without refactoring runner internals.
```

Implementation contract:

```text
1. `policies/stage-registry.json` must use the exact shapes defined in section 5.2 for `required_stages`, `required_artifacts`, and `required_metrics`.
2. `stage-ownership-manifest.json#/stage_owners[]` must include `migration_status`.
3. PR-15a must set every required stage owner to `owner_script=scripts/run-project-cartographer.mjs` and `migration_status=centralized`.
4. PR-15a may reuse the same resolved runner `command_ref` for multiple centralized stages.
5. PR-15a must not create `scripts/stages/*.mjs`; that belongs to PR-15b.
6. PR-15a must update Skill Markdown with `project_cartographer_required_stage_ids` fenced YAML blocks.
7. PR-15a must validate both sync directions: Skill docs -> registry and registry -> Skill docs.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR15a-T1` | Add `policies/stage-registry.json` |
| `PR15a-T2` | Add `schemas/stage-registry.schema.json` |
| `PR15a-T3` | Add `schemas/stage-ownership-manifest.schema.json` |
| `PR15a-T4` | Emit `stage-ownership-manifest.json` in every standard run, with required stages temporarily owned by `scripts/run-project-cartographer.mjs` and `migration_status=centralized` |
| `PR15a-T5` | Extend `validate-run.mjs` to verify stage owner, artifact owner, metric owner, command refs |
| `PR15a-T6` | Extend `audit:spec-coverage` to compare Skill Markdown required stages with `policies/stage-registry.json` |
| `PR15a-T7` | Add `scripts/test-stage-ownership-v3.mjs` positive and negative fixtures |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `stage_skill_mapping_coverage` | `1.0` |
| `stage_artifact_owner_coverage` | `1.0` |
| `stage_metric_owner_coverage` | `1.0` |
| `stage_registry_skill_doc_sync_rate` | `1.0` |
| `stage_registry_reverse_doc_sync_rate` | `1.0` |
| `existing_v2_required_artifact_presence_rate` | `1.0` |
| `existing_v2_required_artifact_schema_pass_rate` | `1.0` |
| `unexpected_artifact_removal_count` | `0` |
| `npm run test:cartographer` | pass |

Commands:

```bash
npm run test:stage-registry-v3
npm run test:stage-ownership-v3
npm run test:cartographer
```

Test ownership:

| Test command | Must cover |
| --- | --- |
| `npm run test:stage-registry-v3` | `stage_registry.skill_doc_drift`; duplicate stage id; unknown Skill doc stage id; missing registry owner script; invalid mode; invalid required artifact shape; invalid required metric shape |
| `npm run test:stage-ownership-v3` | `stage_ownership.required_stage_missing`; `stage_ownership.artifact_owner_missing`; `stage_ownership.metric_owner_missing`; unresolved `command_ref`; invalid `migration_status`; forbidden missing primary owner |
| `npm run test:cartographer` | Existing positive fixture compatibility and v2 artifact preservation |

PR-15a must not pass if `test:stage-registry-v3` and `test:stage-ownership-v3` only inspect hand-authored fixture JSON without also running at least one real `run-project-cartographer.mjs` fixture.

Rollback:

```text
Remove stage registry validation and stop emitting stage-ownership-manifest.json.
No schema migration should be required for existing v2 artifacts.
```

### PR-15b: Stage Module Boundary

Problem:

```text
PR-15a makes stage ownership explicit, but the implementation is still centralized in the main runner.
```

Scope:

```text
Move required stages into `scripts/stages/*.mjs` modules while preserving the public runner CLI.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR15b-T1` | Add `scripts/stages/` directory |
| `PR15b-T2` | Add stage modules for task intake, runtime admission, scope admission, repository indexing, skeleton build, unknown analysis, module cartography, semantic indexing, view generation, completeness gate, Human Gate, final manifest |
| `PR15b-T3` | Refactor `run-project-cartographer.mjs` to orchestrate stage modules through the Stage Module Contract |
| `PR15b-T4` | Update `stage-ownership-manifest.json` so required stages point to concrete `scripts/stages/*.mjs` owner scripts |
| `PR15b-T5` | Fail validation if any required stage remains `migration_status=centralized` |
| `PR15b-T6` | Add regression fixture comparing pre-refactor and post-refactor required artifacts for schema and key metric equality |

Migration order:

```text
1. Governance/output stages: final manifest, Human Gate, completeness gate.
2. Repository stages: repository indexing, skeleton build, unknown analysis.
3. Semantic/view stages: module cartography, semantic indexing, view generation.
4. Intake stages: task intake, runtime admission, scope admission.
```

Rules:

```text
1. Each migration step must keep `npm run test:cartographer` passing before the next step.
2. If a stage cannot be moved without changing artifact semantics, keep it centralized and open a blocking exception; v3 closure must fail until the exception is removed.
3. Pre/post regression fixture must compare required artifact schemas and required metrics after each migration group.
```

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `stage_module_contract_coverage` | `1.0` |
| `centralized_required_stage_count` | `0` |
| `stage_output_artifact_schema_pass_rate` | `1.0` |
| `pre_post_refactor_required_metric_match_rate` | `1.0` for deterministic fixtures |
| `npm run test:cartographer` | pass |

Commands:

```bash
npm run test:stage-registry-v3
npm run test:stage-ownership-v3
npm run test:cartographer
```

Rollback:

```text
Restore centralized runner calls while keeping PR-15a stage registry and ownership manifest.
```

### PR-16: Human Gate Readable Summary v3

Problem:

```text
Human Gate works mechanically, but final summary is too thin for human decision making.
```

Scope:

```text
Make final-answer-summary.md display a complete Human Gate work order summary.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR16-T1` | Extend `render-final-answer-summary.mjs` with `human-gate-readable-summary` block |
| `PR16-T2` | Display trigger codes, gate reason, blocking metrics actual/target, unknown regions, recommended decision |
| `PR16-T3` | Display allowed decisions and decision matrix summary |
| `PR16-T4` | Display recommended next action without running it |
| `PR16-T5` | Extend `validate-final-answer-summary.mjs` to reject link-only or metric-missing summaries |
| `PR16-T6` | Add `scripts/test-human-gate-summary-v3.mjs` |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `human_gate_readable_summary_coverage` | `1.0` |
| `human_gate_metric_actual_target_display_rate` | `1.0` |
| `human_gate_allowed_decision_display_rate` | `1.0` |
| `link_only_human_gate_rejection_rate` | `1.0` |

Commands:

```bash
npm run test:human-gate-summary-v3
npm run test:human-gate-v2
```

### PR-17: Scope Recommendation UX v3

Problem:

```text
Real sealos run recommended overlapping paths: frontend/desktop and frontend.
```

Scope:

```text
Improve ranking output, de-duplicate parent/child overlaps, and expose why each path is recommended.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR17-T1` | Add `scope_path_overlap_analysis` to Human Gate artifact |
| `PR17-T2` | Add parent/child de-duplication for Top N recommendations |
| `PR17-T3` | Add `scope_path_metric_impacts` for each recommendation |
| `PR17-T4` | Add strategy enum: `non_overlapping_top_n`, `overlap_allowed_with_reason`, `fallback_structural_density` |
| `PR17-T5` | Render each path with rank reason and expected metric impact in final summary |
| `PR17-T6` | Add sealos-like fixture with `frontend`, `frontend/desktop`, `controllers` candidates |
| `PR17-T7` | Add negative fixtures for unresolved path, missing rank reason, unjustified overlap, missing metric impact |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `scope_recommendation_top3_non_overlap_rate` | `>= 0.95` aggregate; deterministic fixtures `1.0` |
| `scope_recommendation_overlap_reason_coverage` | `1.0` when overlap exists |
| `scope_rank_reason_display_rate` | `1.0` |
| `scope_metric_impact_coverage` | `1.0` |
| `scope_recommendation_stable_order_rate` | `1.0` for same input |

Commands:

```bash
npm run test:scope-recommendation-v3
npm run test:scope-recommendation
```

### PR-18: Downstream Readiness Summary v3

Problem:

```text
The run records downstream readiness reasons, but final answer does not show the human why.
```

Scope:

```text
Expose per-consumer allowed/blocked/inventory_only reasons in final summary and manifest.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR18-T1` | Add final summary section `downstream_readiness_summary` |
| `PR18-T2` | Render one row per requested consumer agent |
| `PR18-T3` | Include status, reason code, blocking metrics, and allowed scope |
| `PR18-T4` | Add manifest allowed claim `downstream_readiness_summary` |
| `PR18-T5` | Validate final summary against `completeness-gate-report.json#/downstream_readiness_reasons` |
| `PR18-T6` | Add `scripts/test-downstream-readiness-summary-v3.mjs` |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `downstream_readiness_display_coverage` | `1.0` |
| `downstream_readiness_reason_code_display_rate` | `1.0` |
| `blocked_consumer_metric_ref_display_rate` | `1.0` when metric-blocked |
| `downstream_readiness_v2_regression_rate` | `1.0` |

Commands:

```bash
npm run test:downstream-readiness-summary-v3
npm run test:downstream-readiness-v2
```

### PR-19: Execution Summary Manifest v3

Problem:

```text
Final answers need to say what was run, but command completion claims should not rely on indirect wording.
```

Scope:

```text
Add explicit execution_summary artifact/manifest support.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR19-T1` | Add `execution_summary` to `project-cartographer-validation-summary.json` |
| `PR19-T2` | Add `execution_summary` allowed claim to final manifest |
| `PR19-T3` | Render execution summary in final summary |
| `PR19-T4` | Validate that command-completion claims match execution summary and command summary |
| `PR19-T5` | Add negative fixture for command claim not in manifest |
| `PR19-T6` | Include `auto_followup_run_performed` in the initial execution summary schema |
| `PR19-T7` | Add `scripts/test-execution-summary-v3.mjs` |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `execution_summary_manifest_coverage` | `1.0` |
| `execution_summary_field_truth_rate` | `1.0` against actual artifacts |
| `non_manifest_execution_overclaim_rejection_rate` | `1.0` |
| `stdout_only_execution_claim_rejection_rate` | `1.0` |

Commands:

```bash
npm run test:execution-summary-v3
npm run test:final-manifest-v2
```

### PR-20: Human Gate Stop-And-Resume UX Guard

Problem:

```text
When recommended_decision=approve_with_scope, the agent should show recommended scope and stop. It must not auto-run the scoped follow-up.
```

Scope:

```text
Make stop-before-follow-up auditable and make resume instructions copy-safe.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR20-T1` | Set `execution_summary.auto_followup_run_performed=false` when Gate stops |
| `PR20-T2` | Add `resume_command_template` to Human Gate artifact |
| `PR20-T3` | Render recommended scope first, then allowed decisions, then resume command template |
| `PR20-T4` | Validate that final summary does not claim scoped run was performed |
| `PR20-T5` | Add negative fixture for auto-followup overclaim |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `gate_stop_before_followup_rate` | `1.0` |
| `resume_command_template_presence_rate` | `1.0` for resumable Gate |
| `auto_followup_overclaim_rejection_rate` | `1.0` |

Commands:

```bash
npm run test:gate-resume-ux-v3
npm run test:gate-resume
```

### PR-21: v3 Closure And Documentation

Problem:

```text
v3 needs a single closure gate proving all new behavior and v2 regressions are covered.
```

Scope:

```text
Add closure report, package scripts, README updates, and execution ledger.
```

Implementation tasks:

| Task | Change |
| --- | --- |
| `PR21-T1` | Add `scripts/generate-v3-validation-closure-report.mjs` |
| `PR21-T2` | Add `schemas/v3-validation-closure-report.schema.json` |
| `PR21-T3` | Add `docs/project-cartographer-v3-execution-ledger.md` |
| `PR21-T4` | Add README v3 usage section for Human Gate summary and scoped resume |
| `PR21-T5` | Add package scripts for all v3 tests and `verify:cartographer:v3` |
| `PR21-T6` | Ensure `verify:cartographer:v3` includes v2 regression suite |
| `PR21-T7` | Add a stable real-run-style fixture derived from the sealos Human Gate shape without depending on the live sealos worktree |

Acceptance criteria:

| Metric | Target |
| --- | ---: |
| `v3_required_artifact_standard_run_coverage` | `1.0` |
| `v3_negative_fixture_coverage` | `1.0` |
| `v3_regression_suite_pass_rate` | `1.0` |
| `v2_regression_suite_pass_rate` | `1.0` |
| `open_exception_count` | `0` |

Commands:

```bash
npm run verify:cartographer:v3
npm run closure:v3:enforce
```

## 7. Required Package Scripts

v3 must add these package scripts:

```json
{
  "test:stage-registry-v3": "node scripts/test-stage-registry-v3.mjs",
  "test:stage-ownership-v3": "node scripts/test-stage-ownership-v3.mjs",
  "test:human-gate-summary-v3": "node scripts/test-human-gate-summary-v3.mjs",
  "test:scope-recommendation-v3": "node scripts/test-scope-recommendation-v3.mjs",
  "test:downstream-readiness-summary-v3": "node scripts/test-downstream-readiness-summary-v3.mjs",
  "test:execution-summary-v3": "node scripts/test-execution-summary-v3.mjs",
  "test:gate-resume-ux-v3": "node scripts/test-gate-resume-ux-v3.mjs",
  "closure:v3": "node scripts/generate-v3-validation-closure-report.mjs",
  "closure:v3:enforce": "node scripts/generate-v3-validation-closure-report.mjs --enforce",
  "verify:cartographer:v3": "npm run validate && npm run verify:cartographer:v2 && npm run test:stage-registry-v3 && npm run test:stage-ownership-v3 && npm run test:human-gate-summary-v3 && npm run test:scope-recommendation-v3 && npm run test:downstream-readiness-summary-v3 && npm run test:execution-summary-v3 && npm run test:gate-resume-ux-v3 && npm run closure:v3:enforce"
}
```

## 8. Negative Fixture Requirements

v3 is not complete unless each failure mode has at least one negative fixture with exact failure-code assertion.

| Failure code | Fixture requirement |
| --- | --- |
| `stage_registry.skill_doc_drift` | Remove a required stage from stage registry while Skill doc still declares it |
| `stage_registry.duplicate_stage_id` | Define the same stage id twice in stage registry |
| `stage_registry.invalid_mode` | Use a mode not supported by canonical input scope modes |
| `stage_registry.invalid_required_artifact_shape` | Omit artifact, primary owner stage, or schema from required artifact item |
| `stage_registry.invalid_required_metric_shape` | Omit metric or owner stage from required metric item |
| `stage_ownership.required_stage_missing` | Remove one required stage owner |
| `stage_ownership.artifact_owner_missing` | Emit artifact without primary owner |
| `stage_ownership.metric_owner_missing` | Emit metric without owner stage |
| `stage_ownership.centralized_stage_remaining` | Leave required stage with `migration_status=centralized` after PR-15b |
| `stage_ownership.invalid_migration_status` | Use a migration status outside `centralized`, `stage_module`, or `exempt` |
| `command_ref.unresolved` | Point a stage owner command ref at a missing command summary entry |
| `execution_summary.truth_source_missing` | Set execution summary field true while removing its truth source artifact |
| `execution_summary.field_false_negative` | Set execution summary field false while truth source proves true |
| `execution_summary.field_false_positive` | Set execution summary field true while truth source proves false |
| `human_gate.summary_metric_missing` | Final summary omits actual/target metric |
| `human_gate.summary_decision_missing` | Final summary omits recommended decision |
| `scope_recommendation.unjustified_overlap` | Top 3 contains parent/child overlap without reason |
| `scope_recommendation.metric_impact_missing` | Recommended path has no metric impact |
| `scope_recommendation.metric_impact_basis_invalid` | Recommended path uses unsupported impact basis |
| `scope_recommendation.rank_reason_not_displayed` | Artifact has reason but final summary omits it |
| `downstream_readiness.summary_missing_agent` | Final summary omits a requested consumer agent |
| `final_answer.execution_claim_not_allowed` | Final summary claims a command not allowed by manifest |
| `gate_resume.resume_template_missing` | Resumable Gate has no resume command template |
| `gate_resume.resume_template_unsafe` | Resume command writes into target repo or unsafe path |
| `gate_resume.resume_template_not_copy_safe` | Resume command is not a single-line copy-safe template |
| `gate_resume.auto_followup_overclaim` | Final summary claims scoped follow-up ran when it did not |

## 9. Real-Run Acceptance Scenario

After v3, a stable sealos-shaped fixture and any live rerun of the sealos scenario must produce a final answer that includes all of:

```text
1. recommended_scope_paths shown before any long manifest claim list.
2. why_stopped section with every current blocking metric from the Human Gate artifact.
3. blocking metric rows must show metric, actual, target, and impact.
4. unknown_regions count and ids.
5. recommended_decision=approve_with_scope.
6. top scope paths with rank reasons and expected metric impacts.
7. parent/child overlap analysis; no unexplained frontend + frontend/desktop overlap.
8. downstream readiness per consumer agent.
9. explicit statement that no scoped follow-up was auto-run.
10. execution summary sourced from manifest, not stdout.
```

Stable fixture assertions may use fixed values copied from a known sealos-shaped run, such as:

```text
entrypoint_detection_rate actual=0.1132 target=0.8
contract_source_detection_rate actual=0.3419 target=0.7
```

Live sealos reruns must not assert exact values. They must assert that displayed values equal the current run artifacts.

## 10. Implementation Order And Dependency Rules

PR dependency order:

```text
PR-15a -> PR-15b -> PR-16 -> PR-17 -> PR-18 -> PR-19 -> PR-20 -> PR-21
```

Dependency rationale:

| PR | Depends on | Reason |
| --- | --- | --- |
| PR-15a | none | Establish machine-readable stage registry and ownership foundation |
| PR-15b | PR-15a | Move required stages to concrete stage modules after registry exists |
| PR-16 | PR-15a | Summary validation can use stable artifact ownership refs |
| PR-17 | PR-16 | Scope reasons must render in Human Gate summary |
| PR-18 | PR-16 | Downstream readiness renders in the same final summary validator |
| PR-19 | PR-16 | Execution claims share final-answer validation machinery |
| PR-20 | PR-17 and PR-19 | Stop/resume UX depends on recommendation and execution summary |
| PR-21 | all | Closure aggregates all v3 metrics |

PR size guard:

```text
1. A PR must not introduce more than one new major artifact family.
2. A PR must include positive and negative fixtures for its own failure codes.
3. A PR must preserve `npm run verify:cartographer:v2` unless the PR explicitly updates v2 closure with compatibility notes.
4. A PR must not change final-answer policy without adding negative overclaim fixtures.
```

## 11. Definition Of Done

v3 is done only when:

```text
npm run verify:cartographer:v3
npm run closure:v3:enforce
```

both pass, and the v3 closure report shows:

```json
{
  "pr_status": {
    "PR-15a": "verified",
    "PR-15b": "verified",
    "PR-16": "verified",
    "PR-17": "verified",
    "PR-18": "verified",
    "PR-19": "verified",
    "PR-20": "verified",
    "PR-21": "verified"
  },
  "metric_results": {
    "stage_skill_mapping_coverage": 1,
    "human_gate_readable_summary_coverage": 1,
    "scope_rank_reason_display_rate": 1,
    "downstream_readiness_display_coverage": 1,
    "execution_summary_manifest_coverage": 1,
    "v2_regression_suite_pass_rate": 1,
    "v3_regression_suite_pass_rate": 1
  },
  "open_exception_count": 0
}
```

## 12. Expected User Experience After v3

When a large project map is incomplete, the final answer should read like this shape:

```markdown
## Human Gate Summary

### Why Stopped

Human Gate stopped the run because downstream dispatch is blocked by current map completeness metrics. No scoped follow-up was run.

### Blocking Metrics

| Metric | Actual | Target | Impact |
| --- | ---: | ---: | --- |
| `entrypoint_detection_rate` | `0.1132` | `0.8` | Downstream agents may miss true entrypoints. |
| `contract_source_detection_rate` | `0.3419` | `0.7` | Graybox and whitebox consumers may infer incomplete contracts. |

### Unknown Regions

- `unknown:large-files`

### Recommended Decision

`approve_with_scope`

### Recommended Scope Paths

1. `frontend/desktop`
   - Rank reason: entrypoint and contract candidates found.
   - Expected metric impact: `entrypoint_detection_rate`, `contract_source_detection_rate`.
2. `controllers`
   - Rank reason: controller-style service entrypoints found.
   - Expected metric impact: `entrypoint_detection_rate`.

### Allowed Decisions

- `approve_with_scope`
- `approve_deep_index`
- `inventory_only`
- `request_changes`
- `reject`
- `veto`

### Downstream Readiness

- `Integration Inspector`: blocked because contract source coverage is below target.
- `Code Surgeon`: blocked because entrypoint coverage is below target.
- `Blackbox context`: inventory_only or blocked with reason.

### Next Action

Create a Human Gate decision with `approve_with_scope` and selected paths, then run the copy-safe `resume_command_template`.
```

This is the expected v3 UX standard. A final answer that only lists manifest claims or only links JSON artifacts must fail validation.
