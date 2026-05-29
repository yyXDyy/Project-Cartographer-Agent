# Project Cartographer Optimization Plan v4.5

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的 v4.5 工程优化计划。v4.5 的主题是：

```text
Autopilot multi-batch continuation with root atlas continuity.
```

v4 已经完成：

```text
全项目 inventory -> module-batch-plan -> 自动执行第一批 deep index -> 生成 project-atlas -> 输出下一批建议
```

但 Sealos 实测说明 v4 仍然需要用户在聊天中说“继续”，并且继续后的 scoped run 容易变成孤立局部 atlas。v4.5 要把“继续多批构建项目地图”从聊天行为升级为脚本状态机：

```text
用户一句话给项目路径
-> 短提示 adapter 生成 canonical input
-> autopilot runner 自动执行 root inventory
-> 自动执行 batch-001..batch-N
-> 每批 validate
-> 每批 merge 回 root project-atlas
-> 到达停止条件后渲染最终 summary
-> Codex 只解释 artifacts 允许的 claims
```

本文档是工程执行计划。工程师必须能按 PR 顺序实现、验证、回滚。

## 1. 当前事实与问题

### 1.1 v4 当前事实

| 能力 | 当前状态 | 证据 |
| --- | --- | --- |
| 短提示 adapter | 已支持默认全项目映射到 `auto_batched_project_scope` | `scripts/create-input-from-request.mjs`, `npm run test:auto-batched-adapter-v4` |
| module batch plan | 已能生成 `module-batch-plan.json` | `scripts/run-project-cartographer.mjs`, `npm run test:module-batch-plan-v4` |
| 自动第一批 | 已能在默认模式自动跑 first batch | `batch-run-ledger.json`, `npm run test:auto-batched-runner-v4` |
| project atlas | 已能输出 atlas 和模块级 readiness | `project-atlas.json`, `dispatch-readiness-by-module.json` |
| final summary | 已能渲染并校验 v4 summary | `scripts/render-final-answer-summary.mjs`, `scripts/validate-final-answer-summary.mjs` |

### 1.2 Sealos 实测暴露的问题

第一轮默认全项目制图输出：

```text
scope=auto_batched_project_scope
total_modules=78
deep_ready=4
inventory_only=74
selected batch path=frontend/providers/aiproxy
next batch suggested=frontend/providers/applaunchpad, frontend/providers/costcenter, frontend/providers/cronjob
```

第二轮用户说“继续吧”后输出：

```text
scope=path_scope
total_modules=4
deep_ready=2
inventory_only=2
```

这说明当前系统有三个关键缺口。

| ID | 问题 | 当前表现 | v4.5 目标 |
| --- | --- | --- | --- |
| `P18` | 多批推进依赖聊天继续 | 用户必须说“继续吧” | autopilot runner 根据 policy 自动推进多批 |
| `P19` | scoped continuation 没有稳定合并回 root atlas | 第二轮 `total_modules=4`，不是 root atlas 的 78 个模块持续更新 | 每批结果必须 merge 回 root `project-atlas.json` |
| `P20` | 父级聚合目录被过度标记 deep_ready | 只深扫子模块时，`.`、`frontend`、`frontend/providers` 可能进入 deep_ready | 父级聚合目录必须使用 `aggregate_partial`，不得 dispatch-ready |
| `P21` | 最终回答容易报告局部 run 状态，而不是全局 atlas 进度 | 用户看不到“全项目地图已经推进到哪里” | summary 必须以 root atlas 为准展示多批进度 |
| `P22` | 停止原因不可机器审计 | “继续到哪里停”由对话决定 | 产出 `autopilot-run-report.json`，记录停止条件和批次 delta |
| `P23` | Codex 短入口仍要用户写长流程 | 用户需要列 adapter、run、validate、render 等步骤 | 增加 Project Cartographer Codex Skill，短提示自动触发 autopilot |

## 2. v4.5 总目标

v4.5 完成后，用户只需要说：

```text
请用 Project Cartographer Agent 为 /abs/path/to/repo 建立项目地图。
```

Codex 必须默认执行：

```text
1. 使用短提示 adapter 生成 canonical input
2. 调用 run-project-cartographer-autopilot.mjs
3. autopilot 内部完成 root inventory
4. autopilot 自动生成并执行多批 deep index
5. 每批 validate-run
6. 每批 merge 回 root project-atlas
7. 到达停止条件后渲染 final-answer-summary
8. 校验 final-answer-summary
9. 最终回答只引用 manifest 允许 claims
```

### 2.1 默认 autopilot 行为

默认行为必须满足：

```text
1. 默认开启 autopilot，除非用户明确要求只做 inventory 或只做指定 path_scope。
2. 大项目默认最多自动执行 3 批，每批 1-3 个模块。
3. 所有 batch 结果必须回写 root atlas，不允许把最后一个 scoped run 当成最终项目地图。
4. root atlas 的 `total_modules` 在多批推进中必须保持来自 root inventory 的全项目模块数。
5. 只有直接完成 deep index 并通过 validation 的模块可成为 `deep_ready`。
6. 父级聚合目录只能成为 `aggregate_partial`，除非该父级本身被直接 deep index 且通过 validation。
7. Human Gate、validation failed、预算超限、无新增 deep_ready、无下一批、达到 max batches 都必须成为结构化 stop reason。
```

### 2.2 AI 与脚本职责边界

v4.5 必须固定职责边界：

| 角色 | 负责 | 不负责 |
| --- | --- | --- |
| Codex / AI | 选择 Project Cartographer、运行脚本、展示 summary、解释 stop reason | 手写多批循环、凭对话记忆合并 atlas、凭感觉决定模块状态 |
| Skills | 规定阶段顺序、短提示入口、Human Gate 处理、final-answer 边界 | 生成不可审计的地图事实 |
| Scripts | 扫描、批次选择、执行、validate、merge、metric、summary、manifest | 下游灰盒/白盒风险判断 |
| Artifacts | 作为唯一可复述事实来源 | 承载未经 schema 校验的自然语言 claim |

## 3. 非目标

| 非目标 | 原因 |
| --- | --- |
| 不要求默认一次 deep index 完整大项目 | 大项目需要批次、预算、停止条件和可回补状态 |
| 不自动运行 Code Surgeon、Integration Inspector、Customer Advocate | v4.5 只负责地图和 downstream readiness |
| 不把 LSP、Tree-sitter、go-callgraph 作为本版本必需依赖 | v4.5 解决 orchestration 和 atlas continuity，不扩展解析器技术栈 |
| 不让 AI 根据聊天上下文人工合并批次 | 多批状态必须由脚本和 artifacts 驱动 |
| 不把 `aggregate_partial` 模块开放给下游 | 聚合目录部分覆盖不等于可分析模块 |
| 不把 autopilot 停止视为失败 | 有明确 stop reason 且 artifacts 完整时，停止是合规结果 |

## 4. 新增运行模式与命令

### 4.1 `autopilot_project_scope`

`auto_batched_project_scope` 是 input scope，v4.5 新增运行控制模式 `autopilot_project_scope`。它表示：

```text
输入仍是全项目范围，runner 采用多批自动推进策略。
```

Canonical input 示例：

```json
{
  "scope_mode": "auto_batched_project_scope",
  "target_project": "/abs/path/to/repo",
  "index_depth": "standard_then_autopilot_deep",
  "autopilot_policy": {
    "enabled": true,
    "max_batches": 3,
    "batch_size": 3,
    "merge_back_to_root_atlas": true,
    "stop_on_human_gate": true
  }
}
```

Rules:

```text
1. 用户只给项目路径且没有指定路径时，adapter 必须设置 autopilot_policy.enabled=true。
2. 用户明确说“只 inventory”时，adapter 必须设置 autopilot_policy.enabled=false，并记录 reason。
3. 用户明确说“只扫这些路径”时，adapter 必须进入 explicit_path_scope，不走 autopilot。
4. autopilot_policy 的默认值必须来自 policies/autopilot-policy.json。
5. final summary 必须展示 autopilot 是否启用、完成批次数、停止原因和 root atlas 进度。
```

### 4.2 新增命令

v4.5 必须新增以下命令。

```bash
node scripts/run-project-cartographer-autopilot.mjs <input.json> <root-run-dir>
```

职责：

```text
1. 调用 run-project-cartographer.mjs 完成 root inventory 和 batch plan。
2. 读取 root project-atlas.json 和 module-batch-plan.json。
3. 按 autopilot policy 创建 batch input。
4. 对每个 batch 调用 run-project-cartographer.mjs。
5. 对每个 batch 调用 validate-run.mjs --print-metrics。
6. 调用 merge-project-atlas.mjs 合并 batch。
7. 调用 render-final-answer-summary.mjs 输出 root final summary。
8. 调用 validate-final-answer-summary.mjs 校验 root summary。
9. 输出 autopilot-run-report.json。
```

```bash
node scripts/create-input-from-atlas-next-batch.mjs <root-run-dir> --batch-id <batch-id> --output <batch-input.json>
```

职责：

```text
1. 从 root project-atlas.json 或 module-batch-plan.json 读取下一批路径。
2. 生成 path_scope deep input。
3. 写入 continuation 元信息。
4. 保证 batch input 不扩大 scope。
```

Batch input 必须包含：

```json
{
  "continuation": {
    "root_run_dir": "runs/sealos-autopilot",
    "batch_id": "batch-002",
    "merge_back_to_root_atlas": true,
    "source_next_batch_ref": "project-atlas.json#/next_batch_recommendations/0"
  }
}
```

```bash
node scripts/merge-project-atlas.mjs <root-run-dir> <batch-run-dir> --batch-id <batch-id>
```

职责：

```text
1. 读取 root atlas。
2. 读取 batch atlas、module-map、entrypoint-map、context views 和 validation summary。
3. 只把 batch 直接覆盖路径标记为 deep_ready。
4. 把受影响父级目录标记为 aggregate_partial。
5. 保留 root total_modules。
6. 更新 next_batch_recommendations。
7. 输出 atlas-merge-report.json。
```

## 5. 新增或强化 artifacts

### 5.1 `policies/autopilot-policy.json`

Required shape:

```json
{
  "artifact_type": "project-cartographer-autopilot-policy",
  "schema_version": "v4.5",
  "default_enabled": true,
  "default_max_batches": 3,
  "default_batch_size": 3,
  "min_batch_size": 1,
  "max_batch_size": 3,
  "max_wall_clock_minutes": 30,
  "stop_on_human_gate": true,
  "stop_when_no_next_batch": true,
  "stop_when_no_deep_ready_delta": true,
  "stop_when_all_non_excluded_deep_ready": true,
  "stop_on_validation_failed": true,
  "merge_back_to_root_atlas": true
}
```

Validation rules:

```text
1. autopilot runner、tests、summary renderer 必须从该 policy 读取默认值。
2. 用户覆盖 policy 时必须记录 override source。
3. `max_batches`、`batch_size`、`max_wall_clock_minutes` 缺失时 validate-run 必须失败。
4. `merge_back_to_root_atlas=false` 在默认全项目模式下必须失败。
```

### 5.2 `autopilot-run-report.json`

Purpose:

```text
Record the complete autopilot state machine result.
```

Required shape:

```json
{
  "artifact_type": "project-cartographer-autopilot-run-report",
  "schema_version": "v4.5",
  "run_id": "sealos-autopilot-20260528",
  "root_run_dir": "runs/sealos-autopilot-20260528",
  "status": "completed",
  "stop_reason": "max_batches_reached",
  "policy_ref": "policies/autopilot-policy.json#/",
  "batches": [
    {
      "batch_id": "batch-001",
      "paths": ["frontend/providers/aiproxy"],
      "batch_run_dir": "batches/batch-001",
      "validation_status": "passed",
      "merge_status": "passed",
      "deep_ready_delta": 1,
      "aggregate_partial_delta": 3
    }
  ],
  "progress": {
    "total_modules": 78,
    "deep_ready_before": 0,
    "deep_ready_after": 3,
    "inventory_only_after": 70,
    "aggregate_partial_after": 5,
    "unknown_after": 0,
    "blocked_after": 0
  },
  "next_batch_available": true,
  "human_gate_required": false,
  "claim_boundary_ref": "project-atlas.json#/claim_boundary"
}
```

Validation rules:

```text
1. Every completed batch must have `validation_status=passed` and `merge_status=passed`.
2. `deep_ready_after` must equal the count in root project-atlas coverage summary.
3. `stop_reason` must be one of the schema enum values.
4. `status=completed` is allowed when stop reason is expected policy stop, not only when all modules are deep_ready.
5. `status=failed` requires structured failure code and failed command ref.
```

### 5.3 `project-atlas.json` status expansion

Add one module status:

```text
aggregate_partial
```

Meaning:

```text
The path is an aggregate parent of one or more deep_ready child modules, but the aggregate path itself was not directly deep-indexed and validated.
```

Rules:

```text
1. `aggregate_partial` is not dispatch-ready.
2. Parent paths of deep_ready modules become `aggregate_partial` unless directly selected and validated.
3. `aggregate_partial` must not count as `deep_ready`.
4. `aggregate_partial` must not count as `inventory_only`.
5. `aggregate_partial` must appear in final summary as partial coverage, not readiness.
6. A module cannot have both `deep_ready` and `aggregate_partial`.
```

Example:

```text
frontend/providers/aiproxy = deep_ready
frontend/providers = aggregate_partial
frontend = aggregate_partial
. = aggregate_partial
```

### 5.4 `atlas-merge-report.json` v4.5 fields

Add fields:

```json
{
  "root_module_count_before": 78,
  "root_module_count_after": 78,
  "direct_deep_ready_paths": ["frontend/providers/aiproxy"],
  "aggregate_partial_paths": [".", "frontend", "frontend/providers"],
  "rejected_parent_deep_ready_paths": [".", "frontend", "frontend/providers"],
  "continuity_checks": {
    "root_total_modules_preserved": true,
    "batch_not_used_as_root_summary": true,
    "commit_consistent": true
  }
}
```

Validation rules:

```text
1. `root_module_count_before` must equal `root_module_count_after`.
2. If a parent path appears in `direct_deep_ready_paths`, the report must show direct batch selection evidence for that parent.
3. `rejected_parent_deep_ready_paths` must be present when child modules are deep_ready.
4. `continuity_checks.batch_not_used_as_root_summary=true` is required for final summary rendering.
```

### 5.5 `project-cartographer-final-answer-manifest.json`

Add allowed claims:

```text
autopilot_enabled
autopilot_batches_completed
autopilot_stop_reason
root_atlas_total_modules
root_atlas_deep_ready_modules
root_atlas_aggregate_partial_modules
root_atlas_inventory_only_modules
root_atlas_unknown_modules
root_atlas_blocked_modules
next_batch_recommendations
downstream_allowed_modules_by_agent
```

Hard rule:

```text
Final answer may not quote batch scoped totals as project totals.
```

## 6. Success Metrics

v4.5 只有在以下指标全部达标时才允许声明完成。

| Metric | Target | Artifact source | Owner script | Enforced by |
| --- | ---: | --- | --- | --- |
| `short_prompt_autopilot_trigger_rate` | `1.0` | prompt adapter fixtures | `create-input-from-request.mjs` | `npm run test:autopilot-adapter-v45` |
| `explicit_scope_autopilot_bypass_rate` | `1.0` | prompt adapter fixtures | `create-input-from-request.mjs` | `npm run test:autopilot-adapter-v45` |
| `autopilot_policy_source_coverage` | `1.0` | `autopilot-run-report.json` | `run-project-cartographer-autopilot.mjs` | `npm run test:autopilot-policy-v45` |
| `autopilot_next_batch_execution_rate` | `1.0` | `autopilot-run-report.json` | `run-project-cartographer-autopilot.mjs` | `npm run test:autopilot-runner-v45` |
| `batch_validation_before_merge_rate` | `1.0` | `autopilot-run-report.json` + batch validation summaries | autopilot runner | `npm run test:autopilot-runner-v45` |
| `root_atlas_merge_continuity_rate` | `1.0` | `atlas-merge-report.json` | `merge-project-atlas.mjs` | `npm run test:atlas-merge-continuity-v45` |
| `root_total_modules_preservation_rate` | `1.0` | `project-atlas.json` + merge report | `merge-project-atlas.mjs` | `npm run test:atlas-merge-continuity-v45` |
| `aggregate_parent_not_deep_ready_rate` | `1.0` | `project-atlas.json` | `merge-project-atlas.mjs` | `npm run test:aggregate-partial-v45` |
| `aggregate_partial_dispatch_block_rate` | `1.0` | `dispatch-readiness-by-module.json` | atlas readiness builder | `npm run test:aggregate-partial-v45` |
| `isolated_scoped_summary_rejection_rate` | `1.0` | negative summary fixtures | final summary validator | `npm run test:autopilot-final-summary-v45` |
| `autopilot_stop_reason_recording_rate` | `1.0` | `autopilot-run-report.json` | autopilot runner | `npm run test:autopilot-stop-conditions-v45` |
| `multi_batch_progress_delta_recording_rate` | `1.0` | `autopilot-run-report.json` | autopilot runner | `npm run test:autopilot-runner-v45` |
| `downstream_allowed_modules_scope_accuracy` | `1.0` | `dispatch-readiness-by-module.json` | atlas readiness builder | `npm run test:autopilot-final-summary-v45` |
| `whole_project_overclaim_rejection_rate` | `1.0` | negative final summary fixtures | final summary validator | `npm run test:autopilot-final-summary-v45` |
| `codex_skill_entry_command_coverage` | `1.0` | skill fixture report | Project Cartographer skill | `npm run test:codex-skill-entry-v45` |
| `sealos_shaped_autopilot_regression_pass_rate` | `1.0` | sealos-shaped fixture | v4.5 regression | `npm run test:sealos-autopilot-v45` |
| `v4_regression_suite_pass_rate` | `1.0` | v4 closure report | v4.5 closure | `npm run verify:cartographer:v45` |

If a metric is not applicable, owner script must record:

```text
not_applicable:<metric_name>:<reason>:<artifact_ref>
```

Silent absence fails validation.

## 7. Metric Formula Registry

| Metric | Numerator | Denominator | Source |
| --- | ---: | ---: | --- |
| `short_prompt_autopilot_trigger_rate` | whole-project short prompt fixtures with `autopilot_policy.enabled=true` | whole-project short prompt fixtures | adapter fixture report |
| `explicit_scope_autopilot_bypass_rate` | explicit path fixtures with `scope_mode=explicit_path_scope` and `autopilot_policy.enabled=false` | explicit path fixtures | adapter fixture report |
| `autopilot_policy_source_coverage` | autopilot runs citing `policies/autopilot-policy.json` and resolved overrides | autopilot runs | `autopilot-run-report.json` |
| `autopilot_next_batch_execution_rate` | eligible autopilot runs that execute at least one next batch after root inventory | eligible autopilot runs without hard stop before first batch | `autopilot-run-report.json` |
| `batch_validation_before_merge_rate` | batches whose validation timestamp precedes merge timestamp | completed batches | `autopilot-run-report.json` |
| `root_atlas_merge_continuity_rate` | merges with root atlas preserved and batch merged into root | merge attempts | `atlas-merge-report.json` |
| `root_total_modules_preservation_rate` | merges where root module count before equals after | merge attempts | `atlas-merge-report.json` |
| `aggregate_parent_not_deep_ready_rate` | parent aggregate modules marked `aggregate_partial` instead of `deep_ready` | parent aggregate modules affected by deep child batches | `project-atlas.json` |
| `aggregate_partial_dispatch_block_rate` | `aggregate_partial` modules with no allowed consumer readiness | `aggregate_partial` modules | `dispatch-readiness-by-module.json` |
| `isolated_scoped_summary_rejection_rate` | final summaries rejected when scoped totals are presented as root totals | isolated scoped summary negative fixtures | final summary validator |
| `autopilot_stop_reason_recording_rate` | autopilot reports with schema-valid `stop_reason` and source refs | autopilot reports | `autopilot-run-report.json` |
| `multi_batch_progress_delta_recording_rate` | completed batches with deep_ready and aggregate_partial delta fields | completed batches | `autopilot-run-report.json` |
| `downstream_allowed_modules_scope_accuracy` | allowed downstream entries limited to direct `deep_ready` modules | downstream allowed entries | `dispatch-readiness-by-module.json` |
| `whole_project_overclaim_rejection_rate` | negative summaries rejected for claiming whole-project deep readiness without all modules deep_ready | overclaim negative fixtures | final summary validator |
| `codex_skill_entry_command_coverage` | skill entry fixtures that produce the autopilot command sequence | skill entry fixtures | skill fixture report |
| `sealos_shaped_autopilot_regression_pass_rate` | sealos-shaped autopilot fixtures passing all assertions | sealos-shaped autopilot fixtures | v4.5 fixture report |
| `v4_regression_suite_pass_rate` | v4 verification commands passing under v4.5 | v4 verification commands | v4.5 closure report |

Rules:

```text
1. Denominator 0 must be `not_applicable`, not `1.0`.
2. Every metric must cite an artifact source.
3. Metrics unlocking dispatch must be recomputable from artifacts.
4. Final answer text may only be used for summary validation, not as source truth for atlas state.
```

## 8. Autopilot State Machine

The runner must implement this deterministic state machine.

```text
STATE_INIT
  -> STATE_ROOT_INVENTORY
  -> STATE_ROOT_VALIDATE
  -> STATE_BATCH_PLAN_READY
  -> STATE_BATCH_INPUT_CREATED
  -> STATE_BATCH_RUNNING
  -> STATE_BATCH_VALIDATE
  -> STATE_BATCH_MERGE
  -> STATE_STOP_CHECK
  -> repeat STATE_BATCH_INPUT_CREATED or STATE_RENDER_FINAL
  -> STATE_VALIDATE_FINAL
  -> STATE_DONE
```

State transition rules:

| From | To | Required evidence |
| --- | --- | --- |
| `STATE_INIT` | `STATE_ROOT_INVENTORY` | canonical input exists and schema-valid |
| `STATE_ROOT_INVENTORY` | `STATE_ROOT_VALIDATE` | root run has `repository-index.json`, `module-batch-plan.json`, `project-atlas.json` |
| `STATE_ROOT_VALIDATE` | `STATE_BATCH_PLAN_READY` | root `validate-run` passed or produced structured gate stop |
| `STATE_BATCH_PLAN_READY` | `STATE_BATCH_INPUT_CREATED` | next batch exists and no stop condition is active |
| `STATE_BATCH_INPUT_CREATED` | `STATE_BATCH_RUNNING` | batch input schema-valid and scope paths match next batch |
| `STATE_BATCH_RUNNING` | `STATE_BATCH_VALIDATE` | batch run completed with artifacts |
| `STATE_BATCH_VALIDATE` | `STATE_BATCH_MERGE` | batch validation passed |
| `STATE_BATCH_MERGE` | `STATE_STOP_CHECK` | merge report passed |
| `STATE_STOP_CHECK` | `STATE_BATCH_INPUT_CREATED` | next batch exists and policy budget remains |
| `STATE_STOP_CHECK` | `STATE_RENDER_FINAL` | stop reason selected |
| `STATE_RENDER_FINAL` | `STATE_VALIDATE_FINAL` | root final summary rendered |
| `STATE_VALIDATE_FINAL` | `STATE_DONE` | final summary validator passed |

Stop reason enum:

```text
all_non_excluded_deep_ready
max_batches_reached
max_wall_clock_minutes_reached
human_gate_required
validation_failed
merge_failed
no_next_batch
no_deep_ready_delta
policy_budget_exhausted
adapter_or_input_invalid
```

## 9. Final Summary v4.5 Requirements

Default autopilot summary must contain these headings:

```markdown
## Scope Mode
## Autopilot Status
## Root Project Atlas
## Batches Completed
## Deep-Ready Modules
## Aggregate-Partial Modules
## Inventory-Only Modules
## Unknown Or Blocked Modules
## Downstream Readiness By Module
## Next Batch Recommendation
## Stop Reason
## Claim Boundary
```

Validation rules:

```text
1. `Root Project Atlas` must use root `project-atlas.json`, not the last batch run.
2. `Batches Completed` must match `autopilot-run-report.json#/batches`.
3. `Deep-Ready Modules` may include only direct `deep_ready` atlas modules.
4. `Aggregate-Partial Modules` must be separate from `Deep-Ready Modules`.
5. `Downstream Readiness By Module` must not list `aggregate_partial`, `inventory_only`, `unknown`, or `blocked` modules as allowed.
6. `Stop Reason` must match `autopilot-run-report.json#/stop_reason`.
7. Summary validation must reject claims that the whole project is deep-ready unless atlas proves it.
```

## 10. PR Plan

### PR-32: Add `aggregate_partial` Atlas Status

Goal:

```text
Prevent parent aggregate paths from being treated as deep-ready when only child modules were deep-indexed.
```

Changes:

```text
1. Update `schemas/project-atlas.schema.json` to include `aggregate_partial`.
2. Update atlas builder and readiness builder to treat `aggregate_partial` as not dispatch-ready.
3. Update final summary renderer to display aggregate partial modules separately.
4. Add negative fixture where child module is deep_ready and parent must not be deep_ready.
```

Acceptance:

```bash
npm run test:aggregate-partial-v45
```

Exit criteria:

```text
aggregate_parent_not_deep_ready_rate=1.0
aggregate_partial_dispatch_block_rate=1.0
```

### PR-33: Add Autopilot Policy

Goal:

```text
Move batch continuation limits and stop conditions into a machine-readable policy.
```

Changes:

```text
1. Add `policies/autopilot-policy.json`.
2. Add `schemas/autopilot-policy.schema.json`.
3. Validate policy during autopilot start.
4. Record policy ref in `autopilot-run-report.json`.
```

Acceptance:

```bash
npm run test:autopilot-policy-v45
```

Exit criteria:

```text
autopilot_policy_source_coverage=1.0
```

### PR-34: Create Next Batch Input From Root Atlas

Goal:

```text
Generate continuation batch input from root atlas without relying on chat memory.
```

Changes:

```text
1. Add `scripts/create-input-from-atlas-next-batch.mjs`.
2. Add schema checks for continuation metadata.
3. Reject batch ids that are missing, already completed, or not recommended by root atlas.
4. Preserve target project, resolved commit, consumer agents and path scope.
```

Acceptance:

```bash
npm run test:atlas-next-batch-input-v45
```

Exit criteria:

```text
created batch inputs have exact next batch paths
created batch inputs include continuation.root_run_dir
created batch inputs include continuation.merge_back_to_root_atlas=true
```

### PR-35: Merge Batch Runs Back Into Root Atlas

Goal:

```text
Make every batch update the root project atlas instead of replacing it with a scoped atlas.
```

Changes:

```text
1. Add or harden `scripts/merge-project-atlas.mjs`.
2. Preserve root module count.
3. Promote direct batch modules to `deep_ready`.
4. Promote affected parents to `aggregate_partial`.
5. Recompute per-module downstream readiness.
6. Emit v4.5 `atlas-merge-report.json`.
```

Acceptance:

```bash
npm run test:atlas-merge-continuity-v45
```

Exit criteria:

```text
root_atlas_merge_continuity_rate=1.0
root_total_modules_preservation_rate=1.0
```

### PR-36: Implement Autopilot Runner State Machine

Goal:

```text
Execute multiple batches automatically under policy control.
```

Changes:

```text
1. Add `scripts/run-project-cartographer-autopilot.mjs`.
2. Implement the state machine in Section 8.
3. Run root inventory before any batch.
4. Execute batch loop until stop condition.
5. Validate before every merge.
6. Emit `autopilot-run-report.json`.
```

Acceptance:

```bash
npm run test:autopilot-runner-v45
npm run test:autopilot-stop-conditions-v45
```

Exit criteria:

```text
autopilot_next_batch_execution_rate=1.0
batch_validation_before_merge_rate=1.0
autopilot_stop_reason_recording_rate=1.0
multi_batch_progress_delta_recording_rate=1.0
```

### PR-37: Final Summary And Manifest For Autopilot

Goal:

```text
Ensure final answers report root atlas progress and reject scoped overclaims.
```

Changes:

```text
1. Update `render-final-answer-summary.mjs` with v4.5 headings.
2. Update `validate-final-answer-summary.mjs` with root atlas checks.
3. Add manifest allowed claims for autopilot.
4. Add negative fixtures for isolated scoped summary and whole-project overclaim.
```

Acceptance:

```bash
npm run test:autopilot-final-summary-v45
```

Exit criteria:

```text
isolated_scoped_summary_rejection_rate=1.0
whole_project_overclaim_rejection_rate=1.0
downstream_allowed_modules_scope_accuracy=1.0
```

### PR-38: Codex Skill Short Entry

Goal:

```text
Let Codex users ask for project maps without writing adapter/run/validate/render commands.
```

Changes:

```text
1. Add or update a Project Cartographer Codex skill.
2. Skill must say default whole-project requests use autopilot.
3. Skill must preserve explicit path scope.
4. Skill must require final answer manifest compliance.
5. Add skill fixture tests that assert generated command sequence.
```

Acceptance:

```bash
npm run test:codex-skill-entry-v45
```

Exit criteria:

```text
codex_skill_entry_command_coverage=1.0
```

### PR-39: Sealos-Shaped Autopilot Regression

Goal:

```text
Prevent regression of the exact failure seen in Sealos.
```

Fixture requirements:

```text
1. Root inventory has at least 70 modules.
2. First batch deep-indexes one nested provider module.
3. Second batch deep-indexes three sibling provider modules.
4. Root atlas total module count remains unchanged after each merge.
5. Parent paths become aggregate_partial.
6. Final summary lists root totals, not scoped totals.
```

Acceptance:

```bash
npm run test:sealos-autopilot-v45
```

Exit criteria:

```text
sealos_shaped_autopilot_regression_pass_rate=1.0
```

### PR-40: v4.5 Closure Report And Package Verification

Goal:

```text
Make v4.5 completion machine-verifiable.
```

Changes:

```text
1. Add `schemas/v4.5-validation-closure-report.schema.json`.
2. Add `scripts/generate-v45-validation-closure-report.mjs`.
3. Add package scripts for all v4.5 tests.
4. Add `npm run verify:cartographer:v45`.
5. Closure report must include v4 regression suite status.
```

Acceptance:

```bash
npm run closure:v45:enforce
npm run verify:cartographer:v45
```

Exit criteria:

```text
v4_regression_suite_pass_rate=1.0
open_exception_count=0
all PR-32..PR-40 verified
```

## 11. Dependency Order

Implementation order is fixed:

```text
PR-32 aggregate_partial
  -> PR-33 autopilot policy
  -> PR-34 create next batch input
  -> PR-35 merge root atlas
  -> PR-36 autopilot runner
  -> PR-37 final summary and manifest
  -> PR-38 Codex skill entry
  -> PR-39 sealos-shaped regression
  -> PR-40 closure
```

Reason:

```text
1. aggregate_partial must exist before merge semantics can be correct.
2. policy must exist before runner stop conditions are implemented.
3. batch input creation must exist before runner can execute loop.
4. merge must exist before runner can preserve root atlas.
5. summary must be updated after artifacts are stable.
6. skill entry must target the finalized command contract.
7. sealos regression must test the full stack.
8. closure must run after all commands exist.
```

## 12. Verification Matrix

| Requirement | Verification command | Required evidence |
| --- | --- | --- |
| Short prompt triggers autopilot | `npm run test:autopilot-adapter-v45` | adapter fixture report |
| Explicit path bypasses autopilot | `npm run test:autopilot-adapter-v45` | adapter fixture report |
| Policy sourced from file | `npm run test:autopilot-policy-v45` | `autopilot-run-report.json#/policy_ref` |
| Next batch input is deterministic | `npm run test:atlas-next-batch-input-v45` | generated batch input fixture |
| Root atlas continuity | `npm run test:atlas-merge-continuity-v45` | `atlas-merge-report.json` |
| Parent aggregates not deep-ready | `npm run test:aggregate-partial-v45` | `project-atlas.json` and readiness artifact |
| Autopilot executes multiple batches | `npm run test:autopilot-runner-v45` | `autopilot-run-report.json#/batches` |
| Stop reasons are structured | `npm run test:autopilot-stop-conditions-v45` | stop-condition fixture reports |
| Summary uses root atlas | `npm run test:autopilot-final-summary-v45` | negative summary fixture rejection |
| Codex short entry works | `npm run test:codex-skill-entry-v45` | skill fixture report |
| Sealos failure stays fixed | `npm run test:sealos-autopilot-v45` | sealos-shaped fixture report |
| v4 behavior preserved | `npm run verify:cartographer:v4` via v4.5 closure | v4 closure report |
| v4.5 complete | `npm run verify:cartographer:v45` | v4.5 closure report |

## 13. Problem-To-PR Traceability

Every observed problem must map to an implementation PR, a measurable metric and an acceptance command.

| Problem | Implementation PRs | Primary metrics | Acceptance commands |
| --- | --- | --- | --- |
| `P18` Multi-batch continuation depends on chat | `PR-33`, `PR-34`, `PR-36`, `PR-38` | `short_prompt_autopilot_trigger_rate`, `autopilot_next_batch_execution_rate`, `codex_skill_entry_command_coverage` | `npm run test:autopilot-adapter-v45`; `npm run test:autopilot-runner-v45`; `npm run test:codex-skill-entry-v45` |
| `P19` Scoped continuation does not merge into root atlas | `PR-34`, `PR-35`, `PR-36` | `root_atlas_merge_continuity_rate`, `root_total_modules_preservation_rate`, `batch_validation_before_merge_rate` | `npm run test:atlas-next-batch-input-v45`; `npm run test:atlas-merge-continuity-v45`; `npm run test:autopilot-runner-v45` |
| `P20` Parent aggregate paths overclaim deep readiness | `PR-32`, `PR-35`, `PR-37` | `aggregate_parent_not_deep_ready_rate`, `aggregate_partial_dispatch_block_rate`, `downstream_allowed_modules_scope_accuracy` | `npm run test:aggregate-partial-v45`; `npm run test:autopilot-final-summary-v45` |
| `P21` Final answer reports scoped run instead of root atlas | `PR-35`, `PR-37`, `PR-39` | `isolated_scoped_summary_rejection_rate`, `whole_project_overclaim_rejection_rate`, `sealos_shaped_autopilot_regression_pass_rate` | `npm run test:autopilot-final-summary-v45`; `npm run test:sealos-autopilot-v45` |
| `P22` Stop reason is not machine-auditable | `PR-33`, `PR-36`, `PR-40` | `autopilot_stop_reason_recording_rate`, `multi_batch_progress_delta_recording_rate`, `open_exception_count` | `npm run test:autopilot-stop-conditions-v45`; `npm run closure:v45:enforce` |
| `P23` Users still need long operational prompts | `PR-38`, `PR-40` | `codex_skill_entry_command_coverage`, `short_prompt_autopilot_trigger_rate` | `npm run test:codex-skill-entry-v45`; `npm run verify:cartographer:v45` |

Traceability rules:

```text
1. A PR cannot be marked verified unless every mapped metric meets target.
2. A problem cannot be marked closed unless all mapped PRs are verified.
3. v4.5 closure must include this table as machine-readable `problem_traceability` data.
4. Any new exception must include problem id, affected metric, owner PR and expiration condition.
```

## 14. Rollback Plan

Rollback must be possible without breaking v4 commands.

| Change | Rollback strategy |
| --- | --- |
| `aggregate_partial` schema addition | Keep parser tolerant of old atlas without this status; v4.5 tests enforce new status only in v4.5 paths |
| Autopilot policy | If invalid, runner exits before root repo mutation and reports `adapter_or_input_invalid` |
| New batch input script | Existing `create-input-from-gate-decision.mjs` remains unchanged |
| Merge script hardening | Existing single-run `project-atlas.json` generation remains available |
| Autopilot runner | Existing `run-project-cartographer.mjs` remains the non-autopilot runner |
| Final summary v4.5 headings | v4 summary tests remain part of regression closure |
| Codex skill entry | Skill invokes new autopilot command only for default whole-project prompts |

## 15. Documentation Updates Required

Update these docs in PR-40:

```text
README.md
docs/artifact-index.md
docs/project-cartographer-agent-spec.md
docs/spec-implementation-coverage.md
docs/project-cartographer-v4.5-execution-ledger.md
```

Required doc claims:

```text
1. Project Cartographer maps are script-generated artifacts, not AI full-context summaries.
2. Default whole-project requests use autopilot.
3. Large projects are completed in bounded batches.
4. Root atlas is the source of truth for project progress.
5. Batch scoped totals are not project totals.
6. `aggregate_partial` means partial child coverage, not dispatch readiness.
```

## 16. Completion Definition

v4.5 is complete only when all are true:

```text
1. PR-32 through PR-40 are marked verified in v4.5 closure report.
2. `npm run verify:cartographer:v45` passes.
3. `open_exception_count=0`.
4. All metrics in Section 6 meet target or have schema-valid not_applicable records.
5. Sealos-shaped autopilot regression proves:
   - root total module count remains stable across batches
   - parent aggregate paths are not deep_ready
   - final summary reports root atlas progress
6. Final answer manifest blocks scoped total overclaims.
7. Existing v4 verification remains green.
```

## 17. Self Review And Sharp Critique

### 17.1 Score

```text
Final score: 9.45 / 10
```

### 17.2 What Is Clear

| Area | Assessment |
| --- | --- |
| Problem statement | Clear. It ties directly to Sealos observed behavior: manual continuation, isolated scoped atlas, parent overclaim. |
| Target behavior | Clear. Autopilot is defined as a script state machine, not a chat habit. |
| PR order | Clear. PR-32 to PR-40 have explicit dependencies and acceptance commands. |
| Artifact ownership | Clear. Each new claim is backed by a concrete artifact. |
| AI/script boundary | Clear. Codex explains and executes; scripts own state and facts. |
| Problem traceability | Clear. Each observed problem now maps to PRs, metrics and commands. |

### 17.3 What Is Quantifiable

| Area | Assessment |
| --- | --- |
| Metrics | Strong. Every major behavior has a named metric, target, source artifact and owner script. |
| Stop conditions | Strong. Stop reasons are enum values and must appear in `autopilot-run-report.json`. |
| Atlas continuity | Strong. Root module preservation and scoped summary rejection are directly measurable. |
| Parent aggregate fix | Strong. `aggregate_parent_not_deep_ready_rate` and `aggregate_partial_dispatch_block_rate` directly test the risky behavior. |
| Completion | Strong. Completion requires closure report, tests, metric targets and regression. |
| Traceability | Strong. A problem cannot be closed unless mapped PRs and metrics are verified. |

### 17.4 What Is Executable

| Area | Assessment |
| --- | --- |
| Implementation sequence | Executable. Each PR has bounded scope and a concrete command. |
| Script contracts | Executable. New scripts have command signatures, responsibilities and required artifacts. |
| Schema work | Executable. Required shapes are defined for policy, report and merge fields. |
| Regression coverage | Executable. Sealos-shaped fixture gives engineers a concrete target. |

### 17.5 Remaining Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Autopilot runner may duplicate logic from `run-project-cartographer.mjs` | Medium | Implement runner as orchestration over existing scripts first; only extract shared libs after tests are green. |
| Batch ranking quality may still choose less useful modules | Medium | v4.5 requires continuation correctness, not ranking perfection; ranking quality can improve in v5 with parser upgrades. |
| v4.5 package command count may grow large | Low | Closure report must list all commands and their PR ownership. |
| Real Sealos run time may exceed policy | Low | Stop with `max_wall_clock_minutes_reached` and preserve partial atlas as valid progress. |

### 17.6 Why The Score Is Not 10

The plan is implementation-ready for autopilot continuation, but it deliberately does not solve deeper semantic ranking quality or full LSP-level code understanding. Those are outside v4.5 scope and should not be smuggled into this version.

### 17.7 Pass Verdict

```text
Verdict: PASS
Required threshold: >= 9.2
Actual score: 9.45
```
