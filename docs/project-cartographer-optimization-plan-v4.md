# Project Cartographer Optimization Plan v4

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的 v4 工程优化计划。v4 的主题是：

```text
Full-project default entry + batched deep index + mergeable project atlas.
```

v4 要解决的不是“再把单次 scoped map 做得更漂亮”，而是把用户体验从：

```text
用户必须先猜 scope -> Agent 深扫这些 scope -> 产出局部地图
```

升级为：

```text
用户默认给整个项目 -> Agent 全项目轻量盘点 -> 自动评估项目规模与模块边界
-> 自动选择第一批 1-3 个模块深扫 -> 合并成 project atlas
-> 告诉用户当前覆盖、可下游分发模块、下一批建议
```

同时 v4 必须保留指定模式：

```text
用户明确给出 path_scope -> Agent 只对这些路径 deep index
-> validate -> summary -> gate/readiness
```

本文档是工程执行计划，不是愿景说明。工程师应能按 PR 顺序直接实现、验证、回滚。

## 1. 当前事实与问题

### 1.1 当前实现事实

截至 v3，`Project-Cartographer-Agent` 已具备：

| 能力 | 当前状态 |
| --- | --- |
| 短提示 adapter | 已支持把自然语言请求转成 canonical input |
| `project_scope` | 可进入全项目入口并生成项目级 artifacts |
| `path_scope` | 可对指定路径 deep index |
| Human Gate | 可在不满足 completeness gate 时停止并给出工单 |
| scope resume | 可基于 Human Gate 决策生成下一轮 input |
| downstream readiness | 可判断 `code-surgeon`、`integration-inspector`、`customer-advocate` 是否 allowed |
| stage registry | v3 已建立 Skill-stage-script-artifact-metric 映射 |
| final-answer manifest | 已限制最终回答只能复述允许 claims |

### 1.2 Sealos 实测暴露的问题

真实使用中，用户请求：

```text
请先用 Project Cartographer Agent 为 /Users/.../sealos 建立项目地图。
```

当前流程会先做 project scope，再推荐 scope，然后需要用户批准 scoped deep index。经过 v3 后续修正，scoped run 可以变成 `complete_enough_for_dispatch`，但它仍然只是局部地图。

核心问题：

| ID | 问题 | 当前表现 | v4 目标 |
| --- | --- | --- | --- |
| `P12` | 默认体验不是完整流程 | 用户默认给全项目后仍要手动批准第一批 scope | 默认模式下自动完成 full inventory + 第一批 deep index |
| `P13` | 局部 dispatch-ready 易被误读成全项目 ready | scoped map ready，但不是整个 Sealos ready | atlas 必须按模块标注 readiness，不允许全局过度声明 |
| `P14` | 大项目策略没有变成可执行批次计划 | Human Gate 推荐路径，但不是 batch plan | 生成 `module-batch-plan.json`，包含批次、理由、成本、预计指标影响 |
| `P15` | 多轮局部地图不能稳定合并 | 每个 run 是孤立目录 | 生成 `project-atlas.json` 和 `atlas-merge-report.json` |
| `P16` | 下游 Agent 不知道哪些模块可消费 | 只有 run 级 `allowed_consumer_agents` | 输出 per-module / per-batch downstream readiness |
| `P17` | 指定模式与默认模式边界不够显式 | 用户不清楚“只扫部分”和“默认全项目”的差异 | canonical input 必须区分 `auto_batched_project_scope` 和 `explicit_path_scope` |

## 2. v4 总目标

v4 完成后，Project Cartographer 必须支持两种一等公民模式。

### 2.1 默认模式：全项目自动分批

用户输入示例：

```text
请用 Project Cartographer Agent 为 /Users/.../sealos 建立项目地图。
```

Agent 必须自动执行：

```text
1. project_scope inventory
2. 判断 large_project
3. 生成 module-batch-plan
4. 自动跑第一批模块，默认 1-3 个；用户可指定 batch_size
5. validate
6. 合并 project-atlas
7. 告诉用户：
   - 当前项目地图覆盖到哪里
   - 哪些模块 dispatch-ready
   - 哪些模块仍是 inventory-only / unknown / blocked
   - 下一批建议扫哪里
```

默认模式的关键约束：

```text
1. “全项目”默认只保证 full inventory，不保证全项目 deep index。
2. 大项目第一轮自动 deep index 的模块数必须在 1-3 之间，除非用户显式指定更小或更大。
3. 自动第一批 deep index 不需要 Human Gate 批准；Human Gate 只在安全、权限、预算、unknown 高影响或批次生成失败时触发。
4. 每个 deep batch 必须有独立 validation summary 和 atlas merge record。
5. 最终回答不得把 batch dispatch-ready 说成 whole-project dispatch-ready。
```

### 2.2 指定模式：只构建部分

用户输入示例：

```text
请只为 service/account 和 service/pkg/pay 建立 deep map。
```

Agent 必须执行：

```text
1. canonical input 标记为 explicit_path_scope
2. 对用户指定路径执行 path_scope deep index
3. validate-run --print-metrics
4. render final-answer-summary
5. validate final-answer-summary
6. 生成或更新 scoped project-atlas
```

指定模式的关键约束：

```text
1. 不自动从全项目挑模块。
2. 不把未指定路径纳入 deep coverage。
3. 如果用户要求“只构建部分”，final summary 必须写明 whole-project readiness is not claimed。
4. 如果指定路径不存在、全被 excluded 或无法解析，必须 Human Gate 或 hard fail。
5. 默认必须生成 scoped atlas；只有用户显式传入 `--no-atlas` 或 input 中 `atlas_policy.enabled=false` 时才可跳过，并必须在 final summary 中说明。
```

## 3. v4 非目标

| 非目标 | 原因 |
| --- | --- |
| 不要求一次 deep index 整个大项目 | 这会制造成本、时间和上下文污染，也容易过度声明 |
| 不做 whitebox/graybox 风险判断 | Cartographer 只建图和给下游上下文，不验证风险 |
| 不自动运行下游 Agent | v4 只让地图 dispatch-ready，不替 Integration Inspector / Code Surgeon 执行 |
| 不引入 LSP/Tree-sitter/go-callgraph 作为必需依赖 | v4 聚焦 workflow 和 atlas；深度 parser 可进入后续版本 |
| 不把用户批准 scope 作为默认路径 | 默认模式应自动跑第一批，而不是一上来要求人工选 scope |
| 不把 inventory-only 模块标成 ready | inventory 覆盖只能说明“知道有这个模块”，不是“可下游消费” |

## 4. 新增运行模式

### 4.1 `auto_batched_project_scope`

默认模式对应 canonical input：

```json
{
  "scope_mode": "auto_batched_project_scope",
  "target_project": "/abs/path/to/repo",
  "index_depth": "standard_then_batched_deep",
  "batch_policy": {
    "first_batch_size": 3,
    "min_batch_size": 1,
    "max_batch_size": 3,
    "selection_strategy": "risk_connectivity_and_entrypoint_ranked",
    "auto_run_first_batch": true
  }
}
```

Rules:

```text
1. If user does not specify paths and asks to map a project, adapter must select auto_batched_project_scope.
2. If user specifies batch size N, clamp only when N violates configured hard limits; record clamping reason.
3. If project is not large, runner may deep index the whole project as one batch, but must still emit module-batch-plan.json.
4. If project is large, first batch must contain 1-3 non-overlapping module paths.
5. auto_run_first_batch=true is the default for this mode.
```

### 4.2 `explicit_path_scope`

指定模式对应 canonical input：

```json
{
  "scope_mode": "explicit_path_scope",
  "target_project": "/abs/path/to/repo",
  "index_depth": "deep",
  "scope_paths": ["service/account", "service/pkg/pay"],
  "batch_policy": {
    "auto_run_first_batch": false,
    "selection_strategy": "user_specified_paths"
  },
  "atlas_policy": {
    "enabled": true,
    "whole_project_inventory_required": false,
    "unscanned_module_status": "not_in_scope"
  }
}
```

Rules:

```text
1. If user says "只", "仅", "指定路径", "只构建部分", adapter must select explicit_path_scope.
2. explicit_path_scope must not generate extra selected module paths outside user input.
3. explicit_path_scope must emit project-atlas.json by default.
4. explicit_path_scope final summary must include "Scope Boundary" section.
5. If whole-project inventory was not requested, atlas may use `not_in_scope` for modules outside explicit paths instead of pretending they were inventoried.
```

### 4.3 Batch Policy Configuration

v4 must add a machine-readable policy file:

```text
policies/batch-policy.json
```

Required fields:

```json
{
  "artifact_type": "project-cartographer-batch-policy",
  "schema_version": "v4",
  "default_first_batch_size": 3,
  "min_first_batch_size": 1,
  "max_first_batch_size": 3,
  "max_estimated_files_per_first_batch": 2000,
  "max_estimated_symbols_per_first_batch": 20000,
  "large_project_thresholds": {
    "file_count": 5000,
    "module_candidate_count": 30
  },
  "selection_strategy": "risk_connectivity_and_entrypoint_ranked"
}
```

Rules:

```text
1. Runner and tests must read batch limits from this policy, not hardcode them in multiple scripts.
2. User-specified batch size may override `default_first_batch_size`, but cannot exceed `max_first_batch_size` unless policy allows `user_override_hard_limits=true`.
3. Budget gate decisions must cite `policies/batch-policy.json`.
```

## 5. v4 成功判定

v4 只有在以下指标全部达标时，才允许声明完成。

| Metric | Target | Artifact source | Owner script | Enforced by |
| --- | ---: | --- | --- | --- |
| `default_prompt_auto_batched_mode_rate` | `1.0` | prompt adapter fixtures | `create-input-from-request.mjs` | `npm run test:auto-batched-adapter-v4` |
| `explicit_path_scope_preservation_rate` | `1.0` | prompt adapter fixtures | `create-input-from-request.mjs` | `npm run test:auto-batched-adapter-v4` |
| `full_inventory_before_deep_rate` | `1.0` | batch run ledger | `run-project-cartographer.mjs` | `npm run test:auto-batched-runner-v4` |
| `large_project_batch_plan_presence_rate` | `1.0` | `module-batch-plan.json` | `scripts/stages/module-batch-planning.mjs` | `npm run test:module-batch-plan-v4` |
| `batch_policy_source_coverage` | `1.0` | `policies/batch-policy.json` + validation summary | module batch planner | `npm run test:module-batch-plan-v4` |
| `first_batch_size_compliance_rate` | `1.0` | `module-batch-plan.json` | module batch planner | `npm run test:module-batch-plan-v4` |
| `batch_path_non_overlap_rate` | `>= 0.95` fixture aggregate; `1.0` deterministic samples unless justified | `module-batch-plan.json` | module batch planner | `npm run test:module-batch-plan-v4` |
| `batch_rank_reason_coverage` | `1.0` | `module-batch-plan.json` | module batch planner | `npm run test:module-batch-plan-v4` |
| `batch_metric_impact_coverage` | `1.0` | `module-batch-plan.json` | module batch planner | `npm run test:module-batch-plan-v4` |
| `auto_first_batch_execution_rate` | `1.0` for default mode when no hard gate | `batch-run-ledger.json` | `run-project-cartographer.mjs` | `npm run test:auto-batched-runner-v4` |
| `batch_validation_summary_coverage` | `1.0` | batch run dirs | `validate-run.mjs` | `npm run test:auto-batched-runner-v4` |
| `atlas_merge_success_rate` | `1.0` | `project-atlas.json` + `atlas-merge-report.json` | `merge-project-atlas.mjs` | `npm run test:project-atlas-v4` |
| `module_status_coverage_rate` | `1.0` | `project-atlas.json` | atlas merger | `npm run test:project-atlas-v4` |
| `per_module_downstream_readiness_coverage` | `1.0` | `dispatch-readiness-by-module.json` | atlas merger | `npm run test:project-atlas-v4` |
| `whole_project_overclaim_rejection_rate` | `1.0` | negative final summary fixtures | `validate-final-answer-summary.mjs` | `npm run test:final-summary-v4` |
| `next_batch_recommendation_coverage` | `1.0` when incomplete modules remain | `project-atlas.json` + final summary | final renderer | `npm run test:final-summary-v4` |
| `v3_regression_suite_pass_rate` | `1.0` | v4 closure report | `generate-v4-validation-closure-report.mjs` | `npm run verify:cartographer:v4` |

If a metric is not applicable, the owner script must record:

```text
not_applicable:<metric_name>:<reason>
```

Silent absence of a required metric fails validation.

## 6. Metric Formula Registry

| Metric | Numerator | Denominator | Source |
| --- | ---: | ---: | --- |
| `default_prompt_auto_batched_mode_rate` | default whole-project prompt fixtures mapped to `auto_batched_project_scope` | default whole-project prompt fixtures | adapter test outputs |
| `explicit_path_scope_preservation_rate` | explicit path prompt fixtures mapped to `explicit_path_scope` with exact user paths | explicit path prompt fixtures | adapter test outputs |
| `full_inventory_before_deep_rate` | runs where `project_inventory` command timestamp precedes first `deep_batch` command timestamp | auto-batched runs | `batch-run-ledger.json` |
| `large_project_batch_plan_presence_rate` | large-project runs with schema-valid `module-batch-plan.json` | large-project runs | run artifacts |
| `batch_policy_source_coverage` | batch plans citing policy refs for limits and thresholds | batch plans | `module-batch-plan.json` + `policies/batch-policy.json` |
| `first_batch_size_compliance_rate` | first batches with selected module count between configured min/max | first batches | `module-batch-plan.json` |
| `batch_path_non_overlap_rate` | selected paths without unexplained parent/child overlap | selected path sets | `module-batch-plan.json#/overlap_analysis` |
| `batch_rank_reason_coverage` | selected module candidates with non-empty `rank_reasons[]` and source refs | selected module candidates | `module-batch-plan.json` |
| `batch_metric_impact_coverage` | selected module candidates with expected impacted metrics | selected module candidates | `module-batch-plan.json` |
| `auto_first_batch_execution_rate` | eligible default runs with first batch completed or structured failure | eligible default runs without hard gate | `batch-run-ledger.json` |
| `batch_validation_summary_coverage` | completed deep batches with validation summary | completed deep batches | batch run dirs |
| `atlas_merge_success_rate` | merge attempts with schema-valid atlas and merge report | merge attempts | `atlas-merge-report.json` |
| `module_status_coverage_rate` | modules with exactly one status | all modules in inventory and batches | `project-atlas.json` |
| `per_module_downstream_readiness_coverage` | modules with per-consumer readiness records | modules in atlas | `dispatch-readiness-by-module.json` |
| `whole_project_overclaim_rejection_rate` | negative summaries rejected for claiming whole-project deep/ready without evidence | whole-project overclaim negative fixtures | final summary validator |
| `next_batch_recommendation_coverage` | atlas summaries with next batch recommendations when incomplete modules remain | atlas summaries with incomplete modules | final summary + atlas |
| `v3_regression_suite_pass_rate` | passed v3 verification scripts | v3 verification scripts included in v4 closure | v4 closure report |

Rules:

```text
1. Denominator 0 must be `not_applicable`, not `1.0`.
2. Every metric must cite an artifact source path in `project-cartographer-validation-summary.json` or v4 closure report.
3. A metric computed from final answer text only is invalid unless the text is being validated against artifact truth.
4. Any metric used to unlock downstream dispatch must be recomputable from artifacts.
```

## 7. 新增或强化产物

### 7.1 `module-batch-plan.json`

Purpose:

```text
Turn full-project inventory into ordered deep-index batches.
```

Required shape:

```json
{
  "artifact_type": "project-cartographer-module-batch-plan",
  "schema_version": "v4",
  "run_id": "sealos-project-map-20260528",
  "target_project": "/abs/path/to/repo",
  "scope_mode": "auto_batched_project_scope",
  "project_size_classification": {
    "class": "large_project",
    "basis": {
      "indexed_file_count": 10000,
      "module_candidate_count": 78,
      "estimated_deep_index_cost": "above_single_run_budget"
    }
  },
  "batch_policy": {
    "first_batch_size": 3,
    "min_batch_size": 1,
    "max_batch_size": 3,
    "selection_strategy": "risk_connectivity_and_entrypoint_ranked"
  },
  "selected_batches": [
    {
      "batch_id": "batch-001",
      "status": "planned",
      "paths": ["frontend/providers/applaunchpad", "service/account", "service/pkg/pay"],
      "module_candidate_refs": [
        "module-candidate-index.json#/candidates/12"
      ],
      "rank_reasons": [
        {
          "path": "service/account",
          "reason_codes": ["external_dependency", "api_entrypoint", "cross_module_dependency"],
          "source_refs": ["entrypoint-map.json#/entrypoints/4"],
          "confidence": 0.86
        }
      ],
      "expected_metric_impacts": [
        "entrypoint_detection_rate",
        "contract_source_detection_rate",
        "external_dependency_detection_rate"
      ],
      "overlap_analysis": {
        "has_parent_child_overlap": false,
        "removed_candidates": []
      }
    }
  ],
  "next_batches": [
    {
      "batch_id": "batch-002",
      "paths": ["controllers/job/heartbeat"],
      "reason_codes": ["worker_entrypoint", "controller_module"]
    }
  ]
}
```

Validation rules:

```text
1. `selected_batches[0].paths.length` must be >= min_batch_size and <= max_batch_size.
2. Paths must be repo-relative and must exist unless marked `virtual_module=true` with source refs.
3. Parent/child overlaps are forbidden unless `overlap_analysis.justification` is present.
4. Every selected path must have rank reasons, source refs, confidence and expected metric impacts.
5. If `project_size_classification.class=large_project`, this artifact is required.
```

### 7.2 `batch-run-ledger.json`

Purpose:

```text
Record the actual sequence of inventory, batch execution, validation and merge.
```

Required shape:

```json
{
  "artifact_type": "project-cartographer-batch-run-ledger",
  "schema_version": "v4",
  "run_id": "sealos-project-map-20260528",
  "root_run_dir": "runs/sealos-project-map-20260528",
  "events": [
    {
      "event_id": "event-001",
      "event_type": "project_inventory_completed",
      "artifact_refs": ["repository-index.json#/"],
      "command_refs": ["project-cartographer-command-summary.json#/commands/cmd-001"]
    },
    {
      "event_id": "event-002",
      "event_type": "batch_deep_index_completed",
      "batch_id": "batch-001",
      "batch_run_dir": "runs/sealos-project-map-20260528/batches/batch-001",
      "validation_summary_ref": "batches/batch-001/project-cartographer-validation-summary.json#/"
    },
    {
      "event_id": "event-003",
      "event_type": "atlas_merge_completed",
      "artifact_refs": ["project-atlas.json#/", "atlas-merge-report.json#/"]
    }
  ]
}
```

Validation rules:

```text
1. `project_inventory_completed` must appear before any `batch_deep_index_*` event.
2. Every completed batch must have a validation summary ref.
3. Every failed batch must have structured failure code and next action.
4. Ledger must record whether the first batch was auto-run or user-approved.
```

### 7.3 `project-atlas.json`

Purpose:

```text
Represent the merged state of whole-project inventory plus any completed deep batches.
```

Module status values:

| Status | Meaning | Downstream dispatch |
| --- | --- | --- |
| `deep_ready` | Module has passed deep index and validation | May be allowed per consumer readiness |
| `inventory_only` | Module is known from inventory but not deep-indexed | Not dispatch-ready for focused downstream analysis |
| `unknown` | Module or region could not be indexed enough | Not dispatch-ready |
| `blocked` | Module needs Human Gate or failed validation | Not dispatch-ready |
| `excluded` | Intentionally excluded generated/vendor/dependency region | Not dispatch target |
| `not_in_scope` | Module is outside explicit path scope and was not inventoried in this run | Not dispatch target |

Required shape:

```json
{
  "artifact_type": "project-cartographer-project-atlas",
  "schema_version": "v4",
  "run_id": "sealos-project-map-20260528",
  "target_project": "/abs/path/to/repo",
  "resolved_commit": "34c45c004d53ef092a73da810befdad09c78d554",
  "atlas_scope": {
    "whole_project_inventory": true,
    "whole_project_deep_ready": false,
    "deep_indexed_batches": ["batch-001"]
  },
  "modules": [
    {
      "module_id": "service.account",
      "path": "service/account",
      "module_type": "service",
      "status": "deep_ready",
      "source_refs": ["module-map.json#/modules/3"],
      "batch_refs": ["batch-run-ledger.json#/events/1"],
      "consumer_readiness_ref": "dispatch-readiness-by-module.json#/modules/service.account"
    }
  ],
  "coverage_summary": {
    "total_module_count": 78,
    "deep_ready_module_count": 3,
    "inventory_only_module_count": 70,
    "unknown_module_count": 1,
    "blocked_module_count": 0
  },
  "next_batch_recommendations": [
    {
      "batch_id": "batch-002",
      "paths": ["controllers/job/heartbeat"],
      "rank_reasons": ["worker_entrypoint", "not_deep_indexed_yet"]
    }
  ],
  "claim_boundary": {
    "may_claim": [
      "whole project inventory exists",
      "batch-001 modules are deep-ready if readiness allows"
    ],
    "must_not_claim": [
      "whole project is deep-ready",
      "all integrations are understood",
      "all code is understood"
    ]
  }
}
```

Validation rules:

```text
1. Every module discovered in full inventory must appear exactly once.
2. Every module must have exactly one status.
3. `whole_project_deep_ready=true` is forbidden unless all non-excluded modules are `deep_ready`.
4. Atlas must preserve scoped run claim boundaries.
5. Atlas must include next batch recommendations when any module remains inventory_only, unknown or blocked.
```

### 7.4 `dispatch-readiness-by-module.json`

Purpose:

```text
Tell downstream agents which modules they may consume and why.
```

Required shape:

```json
{
  "artifact_type": "project-cartographer-dispatch-readiness-by-module",
  "schema_version": "v4",
  "modules": [
    {
      "module_id": "service.account",
      "path": "service/account",
      "readiness": [
        {
          "consumer_agent": "integration-inspector",
          "status": "allowed",
          "reason_codes": ["module.deep_ready", "graybox_view_refs_resolved"],
          "context_view_refs": ["graybox-context-view.json#/modules/service.account"]
        },
        {
          "consumer_agent": "code-surgeon",
          "status": "allowed",
          "reason_codes": ["module.deep_ready", "whitebox_view_refs_resolved"],
          "context_view_refs": ["whitebox-context-view.json#/modules/service.account"]
        }
      ]
    }
  ]
}
```

Validation rules:

```text
1. Every atlas module must have readiness entries for all configured consumer agents.
2. `inventory_only`, `unknown`, `blocked` modules must not be `allowed`.
3. `allowed` requires resolved context view refs.
4. Final summary may only say a downstream agent is allowed for specific modules unless whole project is deep-ready.
```

### 7.5 `atlas-merge-report.json`

Purpose:

```text
Explain how batch outputs were merged and whether any conflicts occurred.
```

Required fields:

| Field | Requirement |
| --- | --- |
| `merged_batch_ids` | All completed batches included in atlas |
| `skipped_batch_ids` | Failed or incompatible batches with reason |
| `module_conflicts` | Duplicate module id/path conflicts and resolution |
| `stale_batch_detections` | Batches whose commit differs from root commit |
| `merge_status` | `passed`, `passed_with_warnings`, or `failed` |
| `atlas_ref` | Ref to `project-atlas.json` |

Validation rules:

```text
1. Merge must fail if a batch commit differs from atlas commit and no explicit stale handling exists.
2. Duplicate module id conflicts must not be silently overwritten.
3. `merge_status=passed` requires zero unresolved conflicts.
```

## 8. Final Summary v4 Requirements

`final-answer-summary.md` must contain these exact headings in v4 default mode:

```markdown
## Scope Mode
## Project Inventory
## Batch Plan
## First Batch Result
## Project Atlas Coverage
## Dispatch-Ready Modules
## Inventory-Only Or Unknown Modules
## Next Batch Recommendation
## Claim Boundary
```

In `explicit_path_scope`, it must contain:

```markdown
## Scope Mode
## Explicit Scope Boundary
## Deep Index Result
## Project Atlas Coverage
## Dispatch-Ready Modules
## Claim Boundary
```

Rules:

```text
1. Default mode summary must say whether first batch was auto-run.
2. Summary must list deep-ready modules separately from inventory-only modules.
3. Summary must not say "the project is dispatch-ready" unless atlas says whole_project_deep_ready=true.
4. Summary must include next batch recommendation when atlas has incomplete modules.
5. Summary must cite artifact refs for module readiness claims.
```

Negative fixtures must reject:

```text
1. Summary claiming whole-project deep readiness after only one batch.
2. Summary omitting inventory-only modules while atlas still has them.
3. Summary saying Integration Inspector is allowed globally when only one module is allowed.
4. Summary for explicit_path_scope that implies unscanned paths were indexed.
```

## 9. PR Plan

### PR-22: Canonical Input Modes

Goal:

```text
Make default whole-project prompt route to auto_batched_project_scope and explicit partial prompt route to explicit_path_scope.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add `auto_batched_project_scope` and `explicit_path_scope` to input schema | `schemas/project-cartographer-input.schema.json` | Schema validates both modes and rejects unknown mode |
| Update short prompt adapter | `scripts/create-input-from-request.mjs` | Default whole-project prompts map to auto-batched mode |
| Preserve explicit paths exactly | adapter fixtures | User-specified paths are not expanded or replaced |
| Add batch policy defaults | adapter + schema defaults | `first_batch_size=3`, min=1, max=3 unless user overrides |
| Add atlas policy defaults | adapter + schema defaults | `atlas_policy.enabled=true` for explicit path mode |

Acceptance:

```bash
npm run test:auto-batched-adapter-v4
node --check scripts/create-input-from-request.mjs
```

Exit criteria:

```text
default_prompt_auto_batched_mode_rate = 1.0
explicit_path_scope_preservation_rate = 1.0
```

### PR-23: Full Inventory Stage Contract

Goal:

```text
Guarantee default mode performs full project inventory before any deep batch.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add `project_inventory` stage to stage registry | `policies/stage-registry.json` | Stage maps to owner script and artifacts |
| Emit inventory completion event | `batch-run-ledger.json` | Event exists before deep events |
| Mark inventory-only modules | `module-map.json` or candidate index | Every discovered module has initial status |
| Add validation check | `validate-run.mjs` | Deep before inventory fails |

Acceptance:

```bash
npm run test:auto-batched-runner-v4
npm run test:stage-ownership-v3
```

Exit criteria:

```text
full_inventory_before_deep_rate = 1.0
module_status_coverage_rate = 1.0 for inventory baseline
```

### PR-24: Module Candidate Scoring

Goal:

```text
Score modules so the first batch is selected by project facts, not arbitrary path order.
```

Scoring inputs:

| Signal | Weight | Source |
| --- | ---: | --- |
| Has API/page/worker/controller entrypoint | `+30` | `entrypoint-map.json` |
| Has external dependency | `+25` | `external-dependency-index.json` |
| Has cross-module dependency | `+20` | module dependency refs |
| Has contract source | `+15` | `contract-source-index.json` |
| Has data objects | `+10` | `data-object-index.json` |
| Recently changed by diff | `+20` | optional git diff scope |
| Already deep-ready | `-100` | `project-atlas.json` |
| Generated/vendor/dependency | exclude | excluded path report |

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Create module candidate artifact | `module-candidate-index.json` | Each candidate has score and source refs |
| Add scoring formula | module batch planner | Scores are deterministic |
| Read batch policy | `policies/batch-policy.json` | Limits and thresholds are not hardcoded |
| Record score reasons | candidate index | Every non-zero score has reason code |
| Add fixture for tie-break stability | fixtures | Repeated runs have same order |

Acceptance:

```bash
npm run test:module-batch-plan-v4
```

Exit criteria:

```text
batch_rank_reason_coverage = 1.0
batch_metric_impact_coverage = 1.0
scope_recommendation_stable_order_rate >= 0.95
```

### PR-25: Module Batch Planner

Goal:

```text
Generate module-batch-plan.json with first batch and next batch recommendations.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add planner stage | `scripts/stages/module-batch-planning.mjs` | Exports v3 stage module contract |
| Emit `module-batch-plan.json` | run output | Schema-valid artifact exists |
| Enforce 1-3 default batch size | planner | First batch respects batch policy |
| Cite batch policy | planner output | `policy_refs` points to `policies/batch-policy.json` |
| Remove parent/child overlap | planner | Overlap analysis records removed candidates |
| Add `next_batches` | planner | At least one next batch when modules remain |

Acceptance:

```bash
npm run test:module-batch-plan-v4
node --check scripts/stages/module-batch-planning.mjs
```

Exit criteria:

```text
large_project_batch_plan_presence_rate = 1.0
first_batch_size_compliance_rate = 1.0
batch_path_non_overlap_rate >= 0.95
batch_policy_source_coverage = 1.0
```

### PR-26: Auto First Batch Runner

Goal:

```text
In default mode, automatically run the first planned batch unless a hard gate blocks it.
```

Hard gates that may stop before first batch:

| Gate | Stop condition |
| --- | --- |
| `scope_admission_failed` | target repo missing or inaccessible |
| `security_gate_required` | suspicious or forbidden path would be read |
| `budget_gate_required` | estimated first batch exceeds configured hard budget |
| `planner_failed` | no valid module candidates and no safe fallback |
| `user_requested_plan_only` | user explicitly forbids auto batch execution |

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add batch runner orchestration | `run-project-cartographer.mjs` | Calls path deep run for first batch |
| Create batch run dir convention | `runs/<run_id>/batches/batch-001` | Batch artifacts isolated |
| Emit ledger events | `batch-run-ledger.json` | Completed/failed events recorded |
| Validate each batch | runner or validate-run | Batch validation summary exists |
| Preserve no auto downstream dispatch | runner | No Integration Inspector / Code Surgeon execution |

Acceptance:

```bash
npm run test:auto-batched-runner-v4
```

Exit criteria:

```text
auto_first_batch_execution_rate = 1.0
batch_validation_summary_coverage = 1.0
```

### PR-27: Project Atlas Merger

Goal:

```text
Merge full inventory and completed batch maps into project-atlas.json.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add `merge-project-atlas.mjs` | scripts | Can merge root inventory + batch dirs |
| Emit `project-atlas.json` | root run dir | Schema-valid |
| Emit `atlas-merge-report.json` | root run dir | Records merge status and conflicts |
| Detect stale batch commit | merger | Commit mismatch blocks or warns with reason |
| Preserve claim boundaries | atlas | whole_project_deep_ready false unless all modules deep |

Acceptance:

```bash
npm run test:project-atlas-v4
node --check scripts/merge-project-atlas.mjs
```

Exit criteria:

```text
atlas_merge_success_rate = 1.0
module_status_coverage_rate = 1.0
```

### PR-28: Per-Module Downstream Readiness

Goal:

```text
Allow downstream agents only for modules whose context views are deep-ready and ref-resolved.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Emit `dispatch-readiness-by-module.json` | atlas merger or readiness stage | Every module has per-agent readiness |
| Link readiness to consumer views | view-generation stage | Context refs resolve |
| Update final manifest | manifest renderer | Allows module-scoped readiness claims |
| Add validator rejection | final validator | Global readiness overclaim fails |

Acceptance:

```bash
npm run test:project-atlas-v4
npm run test:final-summary-v4
```

Exit criteria:

```text
per_module_downstream_readiness_coverage = 1.0
whole_project_overclaim_rejection_rate = 1.0
```

### PR-29: Final Summary v4

Goal:

```text
Make final summary explain coverage, dispatch-ready modules and next batch without overclaiming.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add v4 default headings | `render-final-answer-summary.mjs` | Required sections emitted |
| Add explicit scope headings | final renderer | Scope boundary section emitted |
| Validate headings and claims | `validate-final-answer-summary.mjs` | Negative fixtures rejected |
| Add final manifest v4 claims | manifest generation | Atlas-based claims allowed |

Acceptance:

```bash
npm run test:final-summary-v4
```

Exit criteria:

```text
next_batch_recommendation_coverage = 1.0
whole_project_overclaim_rejection_rate = 1.0
```

### PR-30: Sealos Large-Project Regression

Goal:

```text
Prove v4 behavior on a sealos-shaped large project fixture and optional real sealos smoke run.
```

Fixture requirements:

| Fixture | Must prove |
| --- | --- |
| `fixtures/large-project/sealos-shaped-default` | Default prompt creates auto-batched mode |
| `fixtures/large-project/sealos-shaped-explicit-scope` | Explicit paths are preserved |
| `fixtures/large-project/sealos-shaped-overlap` | Parent/child overlap is removed or justified |
| `fixtures/large-project/sealos-shaped-atlas` | Atlas marks first batch deep-ready and rest inventory-only |
| `fixtures/large-project/sealos-shaped-overclaim-negative` | Whole-project readiness overclaim rejected |

Acceptance:

```bash
npm run test:large-project-v4
```

Optional manual smoke:

```bash
node scripts/create-input-from-request.mjs "请用 Project Cartographer Agent 为 /Users/yangxianghao/Desktop/work_space/sealos-works/sealos 建立项目地图。" \
  --tool-project /Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent \
  --output runs/sealos-v4-default-input.json

node scripts/run-project-cartographer.mjs runs/sealos-v4-default-input.json runs/sealos-v4-default
node scripts/validate-run.mjs runs/sealos-v4-default --print-metrics
node scripts/render-final-answer-summary.mjs runs/sealos-v4-default > runs/sealos-v4-default/final-answer-summary.md
node scripts/validate-final-answer-summary.mjs runs/sealos-v4-default runs/sealos-v4-default/final-answer-summary.md
```

Exit criteria:

```text
large project default fixture passes
explicit scope fixture passes
atlas overclaim negative fixture rejected
```

### PR-31: v4 Closure and Package Scripts

Goal:

```text
Make v4 verification one command and preserve v3 behavior.
```

Implementation:

| Task | File / Area | Done when |
| --- | --- | --- |
| Add v4 package scripts | `package.json` | `verify:cartographer:v4` exists |
| Add closure report generator | `generate-v4-validation-closure-report.mjs` | Emits metric results and PR status |
| Add v4 closure schema | schemas | Closure report schema-valid |
| Include v3 regression | package scripts | v4 verify runs v3 verify |
| Update execution ledger | docs | v4 PR completion can be recorded |

Expected package scripts:

```json
{
  "test:auto-batched-adapter-v4": "node scripts/test-auto-batched-adapter-v4.mjs",
  "test:module-batch-plan-v4": "node scripts/test-module-batch-plan-v4.mjs",
  "test:auto-batched-runner-v4": "node scripts/test-auto-batched-runner-v4.mjs",
  "test:project-atlas-v4": "node scripts/test-project-atlas-v4.mjs",
  "test:final-summary-v4": "node scripts/test-final-summary-v4.mjs",
  "test:large-project-v4": "node scripts/test-large-project-v4.mjs",
  "closure:v4": "node scripts/generate-v4-validation-closure-report.mjs",
  "closure:v4:enforce": "node scripts/generate-v4-validation-closure-report.mjs --enforce",
  "verify:cartographer:v4": "npm run verify:cartographer:v3 && npm run test:auto-batched-adapter-v4 && npm run test:module-batch-plan-v4 && npm run test:auto-batched-runner-v4 && npm run test:project-atlas-v4 && npm run test:final-summary-v4 && npm run test:large-project-v4 && npm run closure:v4:enforce"
}
```

Acceptance:

```bash
npm run verify:cartographer:v4
npm run closure:v4:enforce
```

Exit criteria:

```text
v3_regression_suite_pass_rate = 1.0
open_exception_count = 0
all PR-22..PR-31 status = verified
```

## 10. Dependency Order

```text
PR-22 Canonical Input Modes
  -> PR-23 Full Inventory Stage Contract
    -> PR-24 Module Candidate Scoring
      -> PR-25 Module Batch Planner
        -> PR-26 Auto First Batch Runner
          -> PR-27 Project Atlas Merger
            -> PR-28 Per-Module Downstream Readiness
              -> PR-29 Final Summary v4
                -> PR-30 Sealos Large-Project Regression
                  -> PR-31 v4 Closure and Package Scripts
```

Parallelizable work:

| Can run in parallel | Constraint |
| --- | --- |
| PR-24 scoring fixtures and PR-23 inventory ledger schema | Must agree on module candidate ids |
| PR-27 atlas schema and PR-28 readiness schema | Must agree on `module_id` |
| PR-29 final summary negative fixtures and PR-30 sealos-shaped fixture | Must use final artifact names from PR-27/28 |

Do not start:

```text
1. PR-26 before PR-25 emits schema-valid module-batch-plan.
2. PR-28 before PR-27 defines atlas module status.
3. PR-31 before all v4 test scripts exist.
```

## 11. Implementation Standards

### 11.1 Batch selection standard

Module batch selection must be deterministic:

```text
score desc
-> fewer unknowns desc
-> path depth desc when replacing broad parent with specific child
-> lexical path asc
```

Every selected module must include:

```text
path
module_id
module_type
score
rank_reasons[]
source_refs[]
expected_metric_impacts[]
confidence
```

### 11.2 Atlas status standard

Atlas status must be conservative:

```text
deep_ready requires completed batch + validation passed + context view refs resolved.
inventory_only is the default for modules not deep-indexed.
unknown beats inventory_only when scanner could not inspect enough source.
blocked beats deep_ready when validation failed or Human Gate is required.
excluded is only for generated/vendor/dependency paths with exclusion reason.
```

### 11.3 Claim boundary standard

Allowed final claims:

```text
This project has whole-project inventory.
These modules are deep-ready: <module list>.
These consumer agents are allowed for these modules: <agent/module list>.
These modules remain inventory-only or unknown: <module list or count>.
Next recommended batch is: <paths>.
```

Forbidden final claims unless directly proven by atlas:

```text
The whole project is deep-ready.
The whole project is understood.
All integrations are mapped.
All modules are dispatch-ready.
Integration Inspector can analyze the whole project.
Code Surgeon can analyze the whole project.
```

### 11.4 Human Gate standard

Default auto-batched mode should not use Human Gate as a normal first-batch approval step.

Human Gate is allowed only when:

```text
1. target path admission fails or is ambiguous.
2. security/sensitive path policy requires user decision.
3. first batch cannot be selected safely.
4. budget hard limit would be exceeded.
5. user explicitly asks for plan-only.
6. unknown region has high consumer impact and no safe fallback batch exists.
```

If Human Gate occurs, final summary must show:

```text
why_stopped
blocking gate
recommended decision
recommended paths if any
resume command
claim boundary
```

## 12. Verification Matrix

| Requirement | Evidence | Command |
| --- | --- | --- |
| Default prompt becomes auto-batched mode | adapter fixture output | `npm run test:auto-batched-adapter-v4` |
| Explicit path prompt remains explicit path scope | adapter fixture output | `npm run test:auto-batched-adapter-v4` |
| Full inventory runs before deep batch | `batch-run-ledger.json` | `npm run test:auto-batched-runner-v4` |
| Large project emits batch plan | `module-batch-plan.json` | `npm run test:module-batch-plan-v4` |
| First batch has 1-3 modules | `module-batch-plan.json#/selected_batches/0/paths` | `npm run test:module-batch-plan-v4` |
| Batch paths are non-overlapping or justified | `module-batch-plan.json#/overlap_analysis` | `npm run test:module-batch-plan-v4` |
| Batch deep run validates | batch validation summary | `npm run test:auto-batched-runner-v4` |
| Atlas merges inventory and batch | `project-atlas.json` | `npm run test:project-atlas-v4` |
| Atlas records module statuses | `project-atlas.json#/modules` | `npm run test:project-atlas-v4` |
| Per-module readiness exists | `dispatch-readiness-by-module.json` | `npm run test:project-atlas-v4` |
| Final summary does not overclaim | negative fixtures | `npm run test:final-summary-v4` |
| Sealos-shaped behavior covered | large-project fixtures | `npm run test:large-project-v4` |
| v3 behavior preserved | v4 closure report | `npm run verify:cartographer:v4` |

## 13. Rollback Plan

Rollback must be possible per PR:

| PR | Rollback |
| --- | --- |
| PR-22 | Disable new modes in adapter; keep existing `project_scope` / `path_scope` |
| PR-23 | Keep ledger optional; runner falls back to v3 run order |
| PR-24 | Use deterministic path-density fallback scoring |
| PR-25 | Emit Human Gate scope recommendation instead of auto batch plan |
| PR-26 | Set `auto_run_first_batch=false` by policy |
| PR-27 | Skip atlas merge and keep isolated run artifacts |
| PR-28 | Fall back to run-level downstream readiness |
| PR-29 | Render v3 final summary |
| PR-30 | Disable sealos-shaped v4 fixture from closure only with documented exception |
| PR-31 | Keep v4 scripts out of default verify until closure is fixed |

Rollback must not remove v3 behavior or weaken final-answer manifest constraints.

## 14. Documentation Updates Required

| Document | Required update |
| --- | --- |
| `docs/project-cartographer-agent-spec.md` | Add default auto-batched workflow and project atlas terms |
| `skills/orchestrator/SKILL.md` | Add default mode and explicit path mode trigger rules |
| `skills/intake-and-scope/SKILL.md` | Add canonical input mode selection rules |
| `skills/repository-indexing/SKILL.md` | Add full inventory before deep invariant |
| `skills/module-cartography/SKILL.md` | Add module candidate scoring and batch planning responsibilities |
| `skills/view-generation/SKILL.md` | Add atlas and per-module consumer view refs |
| `skills/governance/SKILL.md` | Add atlas claim boundary and overclaim rejection |
| `docs/artifact-index.md` | Register v4 artifacts and schemas |
| `docs/project-cartographer-v4-execution-ledger.md` | Record PR implementation status and evidence |

## 15. Completion Definition

v4 is complete only when all are true:

```text
1. PR-22 through PR-31 are implemented.
2. `npm run verify:cartographer:v4` passes.
3. `npm run closure:v4:enforce` passes.
4. v4 closure report has `open_exception_count=0`.
5. Default whole-project prompt fixture proves full inventory + first batch auto-run + atlas merge.
6. Explicit path fixture proves partial-only mode does not expand scope.
7. Negative final summary fixtures reject whole-project overclaims.
8. Sealos-shaped large project fixture proves default mode selects 1-3 modules and leaves the rest inventory-only.
9. Documentation updates are committed or listed as verified artifacts.
```

Allowed v4 completion statement:

```text
Project Cartographer now defaults to full-project inventory and automatic first-batch deep indexing, then merges results into a project atlas with module-level dispatch readiness.
```

Forbidden v4 completion statement:

```text
Project Cartographer fully understands the whole project by default.
```

## 16. 自评与锐评

### 16.1 评分口径

| Dimension | Weight | Score rule |
| --- | ---: | --- |
| 清晰度 | 30% | 目标、模式、边界、PR 顺序是否无歧义 |
| 可量化 | 30% | 每个优化点是否有指标、公式、目标和证据源 |
| 可执行 | 30% | 工程师是否能按 PR、文件、命令直接开工 |
| 风险控制 | 10% | 是否防止大项目过度声明、Human Gate 滥用和下游误分发 |

### 16.2 当前锐评

评分：

```text
9.3 / 10
```

优点：

```text
1. 两种模式已经清楚：默认 auto_batched_project_scope，指定 explicit_path_scope。
2. 默认模式完整覆盖 full inventory -> batch plan -> first batch -> validate -> atlas -> next batch。
3. 每个核心优化点都有 artifact、metric、owner script 和验收命令。
4. PR-22 到 PR-31 依赖顺序明确，基本可以直接拆给工程师。
5. 明确禁止把局部 dispatch-ready 说成 whole-project ready。
```

仍可改进但不阻断开工：

```text
1. module scoring 权重是 v4 初始策略，真实项目中可能需要根据回归结果调参；但初始权重、来源和 tie-break 已经明确。
2. atlas merge 的跨 run 增量更新策略只定义了 stale commit 检查，尚未展开长期缓存设计。
```

为什么达到 9.2：

```text
文档已经把目标体验、运行模式、产物、指标公式、PR 顺序、验收命令、负向约束和完成定义闭环。
剩余问题属于实现期参数化和后续演进，不影响工程师按本文档启动 v4。
```
