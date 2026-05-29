# Project Cartographer Optimization Plan v2

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的 v2 工程优化计划，目标是把 v1 已具备的“可建图、可校验、可 Human Gate 阻断”升级为“Human Gate 可决策、可续跑、可审计闭环”。

v1 解决的问题是：

```text
短请求 -> canonical input -> 建立项目地图 -> 校验 -> final-answer manifest 约束输出。
```

v2 要解决的问题是：

```text
当项目地图不完整或大项目触发 Human Gate 时，AI 必须清楚说明为什么停、推荐什么决策、批准后如何继续，并且所有面向人的说明仍受 manifest 约束。
```

本文档不是实现说明书，也不是一次评审报告。它是工程师可以按 PR 顺序直接执行的优化计划。

本文档的执行粒度约束：

```text
每个 PR 必须能在 1 个工程分支内独立实现、独立验证、独立回滚。
每个 PR 必须同时交付 schema/runner 或 validator/test fixture/package script。
每个 PR 禁止只改文档或只改 fixture 伪造通过。
每个指标必须有 artifact source、owner script 和 test command。
```

冲突时按以下优先级处理：

| 优先级 | 来源 | 用途 |
| ---: | --- | --- |
| 1 | `docs/project-cartographer-agent-spec.md` | 长期不变量、Agent 职责、产物边界 |
| 2 | `policies/*.json`、`schemas/*.schema.json` | 机器可校验规则 |
| 3 | `skills/*/SKILL.md` | Codex runtime 执行约束 |
| 4 | `docs/project-cartographer-optimization-plan-v1.md` | v1 已完成能力的基线 |
| 5 | 本文档 | v2 工程优化计划 |
| 6 | README、聊天记录、临时报告 | 面向人解释 |

## 1. v2 背景与问题清单

v1 在真实大项目 `sealos` 上已能正确阻断下游 Agent：

```text
completeness_gate.status = incomplete_needs_scope_narrowing
allowed_consumer_agents = []
human_gate.severity = gate_required
```

但实跑暴露出 5 个 v2 必须修复的问题：

| 问题编号 | 问题 | 当前失败形态 | v2 目标 |
| --- | --- | --- | --- |
| `P1` | Human Gate 不够可操作 | 最终回答只给 work order 链接，没有展示决策内容 | Human Gate summary 必须展示 trigger、metrics、unknown、allowed decisions、recommended decision、next action |
| `P2` | final answer manifest 过窄 | 渲染/校验成功、validate metrics 等真实信息不能合规复述 | Manifest 必须允许复述质量指标、Gate 工单摘要和执行验证摘要 |
| `P3` | 大项目口径误伤 | `scope_is_large_project actual=1 target=0` 直接阻断 | 大项目是策略触发信号，不是天然 blocking gap |
| `P4` | Scope narrowing 问题太开放 | 只问 “Which paths should be indexed first?” | Work order 必须给 recommended scope paths 和可复算 rank reasons |
| `P5` | Gate 后没有续跑闭环 | 人批准后需要手工重新拼 input | 必须支持从 Human Gate decision 生成下一轮 canonical input |

## 2. v2 总目标

v2 完成后，Project Cartographer 在大项目上的行为必须满足：

```text
1. 可以先完成 inventory/project map。
2. 如果入口、契约、unknown 等指标不足，必须 Gate。
3. Gate 必须给出可执行决策，而不是只给 JSON 链接。
4. 人批准 deep index 或 scope narrowing 后，工具能生成下一轮 input。
5. 最终回答只能引用 manifest 允许 claims，但 manifest 必须覆盖 Gate 决策所需关键信息。
6. 大项目不再因为“大”本身被判定为不可继续；只因指标不足、未知区域影响或权限不足而阻断。
```

### 2.1 v2 成功判定

v2 只有在以下指标全部达标时才允许声明完成：

| 指标 | 目标值 | 证据来源 |
| --- | ---: | --- |
| `human_gate_required_field_coverage` | `1.0` | `human-gate-work-order.project-cartographer.json` + schema |
| `human_gate_display_summary_coverage` | `1.0` | `final-answer-summary.md` validation |
| `recommended_decision_presence_rate` | `1.0` for gate-required runs | Human Gate fixture |
| `recommended_scope_path_ref_resolution_rate` | top 3 per-run `1.0`; all recommendations fixture-suite aggregate `>= 0.95` | source map / repository index refs |
| `gate_decision_to_input_success_rate` | `1.0` | Gate resume fixtures |
| `large_project_nonblocking_classification_rate` | `1.0` | large-project policy fixtures |
| `final_manifest_metric_claim_coverage` | `1.0` | final answer manifest |
| `non_manifest_claim_rejection_rate` | `1.0` | negative final-answer fixtures |
| `downstream_readiness_reason_coverage` | `1.0` | completeness gate report |
| `v2_regression_suite_pass_rate` | `1.0` | `npm run verify:cartographer:v2` |

### 2.2 v2 指标归属

以下表格定义每个效果目标的采集位置。实现时不得把终端输出、聊天总结或手工判断作为指标来源。

| 指标 | Owner script | Artifact source | Enforced by |
| --- | --- | --- | --- |
| `human_gate_required_field_coverage` | `scripts/validate-run.mjs` | `human-gate-work-order.project-cartographer.json` | `npm run test:human-gate-v2` |
| `human_gate_display_summary_coverage` | `scripts/validate-final-answer-summary.mjs` | `final-answer-summary.md` + Human Gate artifact | `npm run test:human-gate-v2` |
| `recommended_decision_presence_rate` | `scripts/validate-run.mjs` | Human Gate artifact | `npm run test:human-gate-v2` |
| `recommended_scope_path_ref_resolution_rate` | `scripts/validate-run.mjs` | `repository-index.json`, `project-cartographer-source-map.json`, Human Gate artifact | `npm run test:scope-recommendation` |
| `gate_decision_to_input_success_rate` | `scripts/create-input-from-gate-decision.mjs` test harness | Gate decision artifact + generated canonical input | `npm run test:gate-resume` |
| `large_project_nonblocking_classification_rate` | `scripts/validate-run.mjs` | `completeness-gate-report.json` | `npm run test:large-project-gate-v2` |
| `final_manifest_metric_claim_coverage` | `scripts/validate-final-answer-summary.mjs` | `project-cartographer-final-answer-manifest.json` | `npm run test:final-manifest-v2` |
| `non_manifest_claim_rejection_rate` | `scripts/validate-final-answer-summary.mjs` | negative final summary fixtures | `npm run test:final-manifest-v2` |
| `downstream_readiness_reason_coverage` | `scripts/validate-run.mjs` | `completeness-gate-report.json#/downstream_readiness_reasons` | `npm run test:downstream-readiness-v2` |
| `v2_regression_suite_pass_rate` | `scripts/generate-v2-validation-closure-report.mjs` | `v2-validation-closure-report.json` | `npm run verify:cartographer:v2` |

If an owner script cannot compute its metric because the triggering artifact is absent, it must record one of:

```text
not_applicable:<reason>
metric_unavailable:<metric_name>
trigger_artifact_missing:<artifact_name>
```

The validator must fail when a metric is silently omitted.

## 3. v2 非目标

v2 不做以下事情：

| 非目标 | 原因 |
| --- | --- |
| 不提升 TS/Go parser 本身的识别算法 | v1 已有 parser quality 路线；v2 聚焦 Gate 与续跑闭环 |
| 不接入真实 LSP / callgraph 深分析 | 属于 deep/refill 后续能力，不阻塞 v2 |
| 不让 Project Cartographer 输出风险结论 | 仍然只输出项目地图和上下文视图 |
| 不让 Human Gate 变成人工绕过 unknown 的机制 | 人只能批准继续索引、缩小范围或 inventory-only，不能把 unknown 改成 known |
| 不要求大项目一次性达到所有下游 readiness | v2 允许 inventory-ready、scope-ready、dispatch-ready 分级 |

## 4. v2 新增和强化产物

### 4.1 Human Gate Work Order v2 字段

强化 `human-gate-work-order.project-cartographer.json`，新增以下字段。

| 字段 | 必填条件 | 类型 | 验收 |
| --- | --- | --- | --- |
| `gate_reason_summary` | Human Gate 触发时必填 | string | 长度 `20..500`，必须引用 trigger code 或 blocking metric |
| `recommended_decision` | `severity=gate_required` 时必填 | enum | 必须属于 `allowed_decisions` |
| `decision_matrix` | Human Gate 触发时必填 | array | 每个 allowed decision 必须有 effect、risk、next_action |
| `recommended_scope_paths` | 需要 scope narrowing 时必填 | array | 每个 path 必须能在 repository index 或 unknown report 中解析 |
| `recommended_scope_path_rank_reasons` | 存在 recommended scope paths 时必填 | array | 每个 path 至少 1 个 reason，且有 source/artifact ref |
| `recommended_next_action` | Human Gate 触发时必填 | object | 必须说明 command/script、input patch、expected output dir |
| `resume_input_template_ref` | 可自动续跑时必填 | string | 指向可生成下一轮 input 的 artifact 或 schema |
| `operator_decision_schema_ref` | Human Gate 触发时必填 | string | 指向 `schemas/human-gate-decision.schema.json` |

Canonical shape:

```json
{
  "gate_reason_summary": "entrypoint_map.coverage_low and contract_source.coverage_low block downstream dispatch.",
  "recommended_decision": "approve_with_scope",
  "decision_matrix": [
    {
      "decision": "approve_with_scope",
      "effect": "Create a path-scoped follow-up input using approved_scope_paths.",
      "risk": "May miss unrelated modules outside the approved scope.",
      "next_action": {
        "script": "scripts/create-input-from-gate-decision.mjs",
        "args_template": [
          "<previous-run-dir>",
          "<human-gate-decision.json>",
          "--output",
          "<next-input.json>"
        ],
        "expected_output": "project-cartographer-input.json"
      }
    }
  ],
  "recommended_scope_paths": [
    "frontend/providers/applaunchpad",
    "service/account"
  ],
  "recommended_scope_path_rank_reasons": [
    {
      "path": "frontend/providers/applaunchpad",
      "rank": 1,
      "reasons": [
        "entrypoint_candidates_detected",
        "contract_source_candidates_detected"
      ],
      "artifact_refs": [
        "entrypoint-map.json#/entrypoints",
        "contract-source-index.json#/contract_sources"
      ],
      "source_refs": [
        "project-cartographer-source-map.json#/source_refs"
      ]
    }
  ],
  "recommended_next_action": {
    "decision": "approve_with_scope",
    "script": "scripts/create-input-from-gate-decision.mjs",
    "input_patch": {
      "scope.scope_mode": "path_scope",
      "scope.scope_paths": ["<approved_scope_paths>"],
      "index.requested_depth": "deep",
      "scope.prior_project_map_run": "<previous-run-dir>"
    },
    "expected_output_dir": "runs/<run-id>-scope"
  },
  "resume_input_template_ref": "schemas/project-cartographer-input.schema.json#/",
  "operator_decision_schema_ref": "schemas/human-gate-decision.schema.json#/"
}
```

Rules:

- The example above is abbreviated. The schema must require one `decision_matrix` item for every value in `allowed_decisions`.
- `recommended_next_action.decision` must equal `recommended_decision`.
- Every `decision_matrix[].decision` must be present in `allowed_decisions`.
- Every `decision_matrix[].decision` must be unique. Duplicate decisions must fail with `human_gate.decision_matrix_incomplete`.
- A `decision_matrix[].decision` outside `allowed_decisions` must fail with `human_gate.decision_not_allowed`.
- Every `recommended_scope_path_rank_reasons[].path` must also exist in `recommended_scope_paths`.
- A summary that only links to `human-gate-work-order.project-cartographer.json` without displaying the required fields must fail validation.

Authoritative required field set:

| Field | Required when | Coverage bucket |
| --- | --- | --- |
| `gate_reason_summary` | Any Human Gate is emitted | always-required |
| `recommended_decision` | `severity=gate_required` | gate-required |
| `decision_matrix` | Any Human Gate is emitted | always-required |
| `recommended_next_action` | `severity=gate_required` | gate-required |
| `resume_input_template_ref` | Any runnable decision exists in `allowed_decisions` | resumable-gate |
| `operator_decision_schema_ref` | Any Human Gate is emitted | always-required |
| `recommended_scope_paths` | Scope narrowing is recommended or required | scope-narrowing |
| `recommended_scope_path_rank_reasons` | `recommended_scope_paths` is non-empty | scope-narrowing |

`human_gate_required_field_coverage` must use this table as the denominator. Conditional fields are counted only when their `Required when` condition is true.

### 4.2 Completeness Gate 分级字段

强化 `completeness-gate-report.json`，把“大项目分类”和“阻断下游”拆开。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `scope_classification` | enum | `small_project`、`medium_project`、`large_project` |
| `index_readiness` | enum | `inventory_ready`、`map_ready`、`scope_ready`、`dispatch_ready`、`blocked` |
| `large_project_strategy` | enum/null | `multi_pass_recommended`、`deep_index_recommended`、`scope_narrowing_recommended` |
| `downstream_readiness_reasons` | array | 每个 consumer agent 为什么 allowed 或 blocked |
| `blocking_gap_kind` | enum per gap | `quality_metric`、`permission`、`unknown_impact`、`scope_ambiguity`、`budget` |

规则：

```text
scope_classification=large_project 不得单独生成 blocking gap。
large project 只能触发 strategy recommendation。
只有质量指标不足、unknown 影响、权限不足、预算不足或 scope 歧义才能阻断下游。
```

Readiness state machine:

| `index_readiness` | Required conditions | Downstream use |
| --- | --- | --- |
| `inventory_ready` | `repository_index_coverage_rate >= 0.95` and `unknown_region_rate <= 0.15` | 人类可浏览 inventory；consumer agents 默认不得 dispatch |
| `map_ready` | `inventory_ready` plus `module_map_coverage_rate >= 0.9` and `data_object_detection_rate >= 0.7` | 可作为项目地图参考；仍不得自动下游分析 |
| `scope_ready` | 用户或 Gate decision 给出 `scope_paths`，且 scope 内 entrypoint/contract/data object 指标达标 | 仅允许对应 scope 的 context admission |
| `dispatch_ready` | 请求的 consumer agents 都有 `allowed` readiness reason，且 required metrics 达标 | 允许下游 Agent 消费 context view |
| `blocked` | repo/path 不可读、schema 失败、权限不足、关键 unknown 高影响、预算不足且未授权 deep index | 不允许下游消费；必须 Human Gate 或失败退出 |

Large project combinations:

| Scenario | Expected status | Required gap kind |
| --- | --- | --- |
| `large_project` and all required metrics pass | Not blocked by size; may be `map_ready` or `dispatch_ready` | none |
| `large_project` and entrypoint/contract metrics fail | Gate required | `quality_metric` |
| `large_project` and unknown impact is high | Gate required | `unknown_impact` |
| `large_project` and budget exceeded | Gate required | `budget` |
| `large_project` only | Must not create blocking gap | must fail with `large_project.blocked_by_size_only` if blocked |

Compatibility with v1 `completeness-gate-report.status`:

| `index_readiness` | v1-compatible `status` | Notes |
| --- | --- | --- |
| `inventory_ready` | `inventory_only` | Inventory is useful for human browsing, but consumer agents remain blocked by default |
| `map_ready` | `incomplete_needs_scope_narrowing` | Project map exists, but downstream dispatch is still blocked unless scope metrics pass |
| `scope_ready` | `complete_enough_for_dispatch` only for approved scope; otherwise `incomplete_needs_scope_narrowing` | Must include `scope_paths` and readiness reasons for the allowed scope |
| `dispatch_ready` | `complete_enough_for_dispatch` | All requested consumer agents may consume their context views |
| `blocked` | `blocked` | Hard failure or missing permission; requires Human Gate or exits failed |

Scope-level metric rules:

```text
scope_candidate_files =
  candidate source files whose repository-relative path starts with any approved scope path
  minus generated/vendor/dependency/build-output exclusions.

scope_metric_denominator =
  scope_candidate_files relevant to the metric family.

scope_metric_numerator =
  detected artifact refs under the same approved scope path set.

out_of_scope_unknowns =
  do not block scope_ready unless their path overlaps approved scope paths
  or their affected_consumer_agents intersects selected consumer agents with unknown path=".".
```

`scope_ready` may not be claimed when `scope_metric_denominator=0`; that case must become `blocked` with `scope.scope_ambiguity` unless the user chooses `inventory_only`.

### 4.3 Final Answer Manifest v2 Claims

强化 `project-cartographer-final-answer-manifest.json`，允许最终回答合规复述以下信息。

| claim_id | 必填条件 | 来源 |
| --- | --- | --- |
| `validation_summary` | 每次 render final summary 时 | `project-cartographer-validation-summary.json#/summary` |
| `quality_metrics_summary` | 每次有 completeness metrics 时 | `project-cartographer-validation-summary.json#/metrics` |
| `human_gate_summary` | Human Gate 触发时 | `human-gate-work-order.project-cartographer.json#/gate_reason_summary` |
| `human_gate_decisions` | Human Gate 触发时 | `human-gate-work-order.project-cartographer.json#/decision_matrix` |
| `recommended_next_action` | Human Gate 触发时 | `human-gate-work-order.project-cartographer.json#/recommended_next_action` |

新增 `project-cartographer-validation-summary.json`，避免 final answer 引用终端输出作为证据源。

Owner script:

```text
scripts/validate-run.mjs owns project-cartographer-validation-summary.json.
```

Required behavior:

- On successful validation, `validate-run.mjs` must write `project-cartographer-validation-summary.json` into the run directory.
- `--print-metrics` may print the same metrics to stdout, but stdout is not an artifact source.
- `render-final-answer-summary.mjs` must read metrics from `project-cartographer-validation-summary.json`, not from terminal output.
- `project-cartographer-validation-summary.json#/metrics_source_ref` must point back to `completeness-gate-report.json#/metrics`.

Minimum shape:

```json
{
  "artifact_type": "project-cartographer-validation-summary",
  "schema_version": "project-cartographer-v2",
  "run_id": "my-project-map",
  "validate_run_passed": true,
  "validated_artifacts": [
    "repository-index.json",
    "completeness-gate-report.json"
  ],
  "metrics": {
    "repository_index_coverage_rate": 0.9977,
    "unknown_region_rate": 0.0023,
    "entrypoint_detection_rate": 0.1132,
    "contract_source_detection_rate": 0.3419
  },
  "metrics_source_ref": "completeness-gate-report.json#/metrics",
  "summary": "validate-run passed with completeness metrics printed from artifact data.",
  "validator_version": "project-cartographer-v2",
  "created_at": "2026-05-28T00:00:00.000Z"
}
```

`quality_metrics_summary` 最小指标集合固定为：

```text
repository_index_coverage_rate
unknown_region_rate
module_map_coverage_rate
entrypoint_detection_rate
contract_source_detection_rate
consumer_view_generation_rate
consumer_view_ref_resolution_rate
```

If one of these metrics is unavailable, the renderer must emit `metric_unavailable:<metric_name>` and the validator must require the manifest claim to include that unavailable state.

禁止把以下内容加入 allowed claims：

```text
all code understood
all integrations covered
validated risk
quality passed
release ready
Human Gate bypassed
unknown resolved by human approval
```

### 4.4 Human Gate Decision Artifact

新增 `human-gate-decision.project-cartographer.json`，用于记录人工选择。

最小字段：

```json
{
  "artifact_type": "human-gate-decision-project-cartographer",
  "schema_version": "project-cartographer-v2",
  "run_id": "previous-run-id",
  "work_order_ref": "runs/previous-run/human-gate-work-order.project-cartographer.json#/",
  "decision": "approve_with_scope",
  "approved_scope_paths": ["frontend/providers/applaunchpad"],
  "approved_index_depth": "deep",
  "operator_label": "human",
  "decision_source": "chat",
  "decision_reason": "先聚焦 App Launchpad，避免全项目 deep index 成本过高。",
  "operator_note": "先聚焦 App Launchpad",
  "approved_at": "2026-05-28T00:00:00.000Z",
  "created_at": "2026-05-28T00:00:00.000Z"
}
```

决策枚举：

| decision | 含义 | 后续动作 |
| --- | --- | --- |
| `approve_deep_index` | 批准全项目 deep index | 生成 deep index input |
| `approve_with_scope` | 批准指定路径继续 | 生成 path-scope input |
| `inventory_only` | 接受当前清单，不给下游消费 | 生成 inventory closeout summary |
| `request_changes` | 要求调整规则或补产物 | 不自动续跑 |
| `reject` | 本次结果不可用 | 不自动续跑 |
| `veto` | 禁止继续执行 | 不自动续跑 |

Decision artifact rules:

- `work_order_ref` must point to the exact Human Gate work order being answered.
- `decision_source` enum: `chat`, `cli`, `file`, `automation`.
- `approve_with_scope` requires non-empty `approved_scope_paths`.
- `approve_deep_index` requires `approved_index_depth=deep`.
- `inventory_only` does not generate a next execution input. It generates an inventory closeout summary with `allowed_consumer_agents=[]`.
- `request_changes`, `reject`, and `veto` must not generate a runnable next input.

Inventory closeout summary shape:

```json
{
  "artifact_type": "inventory-closeout-summary",
  "schema_version": "project-cartographer-v2",
  "run_id": "previous-run-id",
  "decision_ref": "human-gate-decision.project-cartographer.json#/",
  "work_order_ref": "human-gate-work-order.project-cartographer.json#/",
  "allowed_consumer_agents": [],
  "closeout_reason": "operator_selected_inventory_only",
  "retained_artifacts": [
    "repository-index.json",
    "project-skeleton.json",
    "module-map.json"
  ],
  "claim_boundary": {
    "allowed": [
      "project map generated",
      "inventory accepted by operator",
      "downstream dispatch disabled"
    ],
    "forbidden": [
      "all code understood",
      "consumer agents allowed",
      "risk validated"
    ]
  },
  "created_at": "2026-05-28T00:00:00.000Z"
}
```

## 5. v2 PR 路线总表

v2 从 v1 之后开始编号，建议使用 `PR-8` 到 `PR-14`。

| PR | 名称 | 工程目标 | 主要文件 | 效果目标 | 验收命令 |
| --- | --- | --- | --- | --- | --- |
| `PR-8` | Human Gate schema and display contract | 强化 work order 字段和 final summary 展示要求 | `schemas/human-gate-work-order.schema.json`, `scripts/run-project-cartographer.mjs`, `scripts/render-final-answer-summary.mjs`, `scripts/validate-final-answer-summary.mjs` | `human_gate_required_field_coverage=1.0`; `human_gate_display_summary_coverage=1.0` | `npm run test:human-gate-v2` |
| `PR-9` | Final manifest metric claims | 把 validate metrics、Gate summary、recommended next action 纳入 allowed claims | `schemas/final-answer-manifest.schema.json`, `schemas/project-cartographer-validation-summary.schema.json`, `scripts/validate-run.mjs`, `scripts/run-project-cartographer.mjs`, final fixtures | `final_manifest_metric_claim_coverage=1.0`; `non_manifest_claim_rejection_rate=1.0` | `npm run test:final-manifest-v2` |
| `PR-10` | Large project gate semantics | 拆分大项目 classification 和 blocking gaps | `policies/project-cartographer-policy.json`, `scripts/run-project-cartographer.mjs`, `schemas/completeness-gate-report.schema.json` | `large_project_nonblocking_classification_rate=1.0` | `npm run test:large-project-gate-v2` |
| `PR-11` | Scope recommendation engine | 自动生成 recommended scope paths 和 rank reasons | `scripts/run-project-cartographer.mjs`, `schemas/human-gate-work-order.schema.json`, recommendation fixtures | top 3 `recommended_scope_path_ref_resolution_rate=1.0`; all recommendations aggregate `>=0.95`; `rank_reason_coverage=1.0` | `npm run test:scope-recommendation` |
| `PR-12` | Human Gate decision to input | 从 gate decision 生成下一轮 canonical input | `scripts/create-input-from-gate-decision.mjs`, `schemas/human-gate-decision.schema.json` | `gate_decision_to_input_success_rate=1.0`; invalid decision rejection `=1.0` | `npm run test:gate-resume` |
| `PR-13` | Downstream readiness explanation | 每个 consumer agent 输出 allowed/blocked reason，并把 reasons 纳入 final manifest | `schemas/completeness-gate-report.schema.json`, `schemas/final-answer-manifest.schema.json`, context admission fixtures | `downstream_readiness_reason_coverage=1.0` | `npm run test:downstream-readiness-v2` |
| `PR-14` | v2 closure and docs | 汇总 v2 closure report、README 用法、执行账本 | `scripts/generate-v2-validation-closure-report.mjs`, `README.md`, docs ledger | `open_exception_count=0`; `v2_regression_suite_pass_rate=1.0` | `npm run closure:v2:enforce`; `npm run verify:cartographer:v2` |

所有 PR 必须同时通过：

```bash
npm run validate
npm run verify:cartographer
```

### 5.1 PR 接口契约

| PR | Start condition | Must deliver | Must not do | Exit evidence |
| --- | --- | --- | --- | --- |
| `PR-8` | v1 Human Gate fixture can reproduce a gate-required run | v2 Human Gate schema, runner field population, final summary display validator, `test:human-gate-v2` | Do not implement gate resume, scope rank engine, large-project semantics rewrite, or downstream readiness reasons | positive and negative Human Gate v2 fixtures pass/fail with expected codes |
| `PR-9` | `PR-8` merged and Human Gate fields are stable | validation summary artifact, manifest metric claims, final summary metric rendering, `test:final-manifest-v2` | Do not change completeness gate thresholds or readiness state machine | metrics claims are manifest-backed and non-manifest claims are rejected |
| `PR-10` | `PR-8` merged; existing large-project fixture still reproduces current blocking behavior | large-project classification/report schema and validator rules, `test:large-project-gate-v2` | Do not generate recommended scope ranking or resume input | size-only blocking fixture fails; low-quality large project still gates |
| `PR-11` | `PR-10` merged; large-project strategy exists | scope recommendation generation, rank reasons, path resolution validator, `test:scope-recommendation` | Do not create next canonical input from decisions | top 3 recommended paths resolve and rank reasons are present |
| `PR-12` | `PR-11` merged; recommended paths are schema-stable | decision schema, input generation script, inventory closeout path, `test:gate-resume` | Do not alter recommendation ranking or downstream readiness policy | approve decisions generate schema-valid input; reject/veto do not generate runnable input |
| `PR-13` | `PR-8` merged; completeness report can list requested consumer agents | readiness reasons, consistency validator, manifest claim append, `test:downstream-readiness-v2` | Do not change generic manifest validation owned by `PR-9` | each requested consumer agent has exactly one consistent readiness reason |
| `PR-14` | `PR-9`, `PR-12`, and `PR-13` merged | v2 closure report, README examples, execution ledger, `verify:cartographer:v2` | Do not change runner business logic | closure report has `open_exception_count=0` and full v2 suite passes |

### 5.2 Engineering Guardrails

每个 PR 必须遵守以下实现约束：

```text
1. Tests must create temporary run directories or use fixture run directories owned by the test.
2. Tests must not mutate the target repository being mapped.
3. Negative fixtures must assert the exact failure code, not only a non-zero exit.
4. Positive fixtures must assert both schema validity and artifact content.
5. New artifact fields must be covered by schema, validator, and at least one fixture.
6. New package scripts must be listed in package.json and included in PR-14 verify:cartographer:v2.
7. Any generated timestamp in fixtures must be normalized or pattern-validated to avoid flaky tests.
8. Any path recommendation must use repository-relative paths, not absolute local machine paths.
```

The following current v1 scripts are allowed extension points:

| Script | Allowed v2 extension |
| --- | --- |
| `scripts/run-project-cartographer.mjs` | Emit new v2 fields only when the owning PR requires them |
| `scripts/validate-run.mjs` | Write validation summary and enforce run artifact rules |
| `scripts/audit-run.mjs` | Add reusable artifact consistency checks |
| `scripts/render-final-answer-summary.mjs` | Render only manifest-backed v2 claims |
| `scripts/validate-final-answer-summary.mjs` | Reject missing Gate display or non-manifest claims |
| `scripts/test-project-cartographer.mjs` | Keep v1 regression coverage; do not overload with all v2 cases |

New v2 milestone tests should prefer separate scripts:

```text
scripts/test-human-gate-v2.mjs
scripts/test-final-manifest-v2.mjs
scripts/test-large-project-gate-v2.mjs
scripts/test-scope-recommendation.mjs
scripts/test-gate-resume.mjs
scripts/test-downstream-readiness-v2.mjs
```

## 6. PR 详细任务

### 6.1 PR-8 Human Gate Schema And Display Contract

目标：Human Gate 不再只是“有 JSON 文件”，而是形成可展示、可决策的工单。

Implementation boundary:

- PR-8 may modify `scripts/run-project-cartographer.mjs` only to populate the v2 Human Gate work order fields. It must not implement runnable resume input generation; `scripts/create-input-from-gate-decision.mjs` belongs to PR-12.
- In PR-8, `recommended_next_action` is a declarative descriptor. It may point to the future resume script contract, but PR-8 must not require that script to exist or execute.
- PR-8 must preserve all v1 Human Gate required fields and add v2 conditional validation on top.
- PR-8 must not change large-project blocking semantics, scope recommendation ranking, Gate decision input generation, or downstream readiness reasons. Those belong to PR-10, PR-11, PR-12, and PR-13.
- PR-8 may render Human Gate operational disclosure sections before PR-9 expands final-answer metric claims, but every displayed value must be backed by `human-gate-work-order.project-cartographer.json` artifact refs. PR-8 must not introduce non-manifest risk, quality, or validation claims.

Human Gate final summary required display sections:

| Section | Required when | Validation hint |
| --- | --- | --- |
| `trigger_codes` | Any Human Gate is emitted | Summary includes every trigger code or a count plus artifact ref |
| `severity` | Any Human Gate is emitted | Summary includes `blocking`, `gate_required`, or `warning` |
| `gate_reason_summary` | Any Human Gate is emitted | Summary includes the reason text |
| `blocking_metrics` | Gate has blocking metrics | Summary includes metric name, actual, and target |
| `unknown_regions` | Gate has unknown regions | Summary includes unknown ids or `none` |
| `allowed_decisions` | Any Human Gate is emitted | Summary includes the decision list |
| `recommended_decision` | `severity=gate_required` | Summary includes the recommended decision |
| `decision_matrix` | Any Human Gate is emitted | Summary includes each decision with effect/risk/next action summary |
| `recommended_scope_paths` | Present in work order | Summary includes recommended paths |
| `recommended_next_action` | `severity=gate_required` | Summary includes script/action and expected output |

`human_gate_display_summary_coverage` must use this table as the denominator. Conditional sections are counted only when their `Required when` condition is true.

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR8-T1` | 扩展 `human-gate-work-order.schema.json` | 新字段缺失时 schema 失败；v1 required 字段仍被保留 |
| `PR8-T2` | Runner 在 gate-required 场景填充 `gate_reason_summary`、`decision_matrix`、`recommended_next_action` | Human Gate positive fixture 通过 |
| `PR8-T3` | Final summary 在 Human Gate 触发时展示工单摘要 | summary 包含 trigger、metrics、decisions、next action |
| `PR8-T4` | Final summary validator 拒绝“只给链接不展示内容”的 Gate summary | negative fixture 失败码为 `human_gate.summary_missing` |
| `PR8-T5` | Validator 拒绝 `decision_matrix` 未覆盖全部 `allowed_decisions` | negative fixture 失败码为 `human_gate.decision_matrix_incomplete` |

量化指标：

```text
human_gate_required_field_coverage = 1.0
human_gate_display_summary_coverage = 1.0
human_gate_link_only_answer_rejection = 1.0
human_gate_decision_matrix_coverage = 1.0
```

PR-8 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/human-gate-v2/complete-work-order` | schema passes; required-field coverage `1.0`; summary display coverage `1.0` |
| `fixtures/human-gate-v2/link-only-final-answer` | final summary validator fails with `human_gate.summary_missing` |
| `fixtures/human-gate-v2/recommended-decision-missing` | run validator fails with `human_gate.recommended_decision_missing` |
| `fixtures/human-gate-v2/recommended-decision-not-allowed` | run validator fails with `human_gate.decision_not_allowed` |
| `fixtures/human-gate-v2/decision-matrix-missing-decision` | run validator fails with `human_gate.decision_matrix_incomplete` |
| `fixtures/human-gate-v2/decision-matrix-duplicate-decision` | run validator fails with `human_gate.decision_matrix_incomplete` |

PR-8 package script:

```json
{
  "test:human-gate-v2": "node scripts/test-human-gate-v2.mjs"
}
```

### 6.2 PR-9 Final Manifest Metric Claims

目标：最终回答仍然 manifest-only，但允许复述用户真正需要判断的质量指标。

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR9-T1` | 新增 `project-cartographer-validation-summary.json` 和 schema | validate-run 后 artifact 存在且 schema 通过 |
| `PR9-T2` | 增加 quality metrics 相关 allowed claims | manifest schema 和 positive fixture 通过 |
| `PR9-T3` | Render summary 输出固定 metrics summary | 至少包含固定 7 个质量指标或 `metric_unavailable` |
| `PR9-T4` | Validator 拒绝未列入 manifest 的额外 claims | negative fixture 通过 |
| `PR9-T5` | 禁止把 render/validate 成功当作非 manifest claim 输出 | mutation fixture 通过 |

量化指标：

```text
final_manifest_metric_claim_coverage = 1.0
non_manifest_claim_rejection_rate = 1.0
forbidden_validation_overclaim_rejection = 1.0
```

PR-9 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/final-manifest-v2/metrics-allowed` | all fixed quality metrics appear as manifest-backed claims or explicit `metric_unavailable` |
| `fixtures/final-manifest-v2/non-manifest-metric` | validator fails with `final_answer.metric_claim_not_allowed` |
| `fixtures/final-manifest-v2/stdout-only-metrics` | validator fails when summary uses metrics absent from `project-cartographer-validation-summary.json` |
| `fixtures/final-manifest-v2/forbidden-validation-overclaim` | validator rejects `quality passed`, `release ready`, or equivalent overclaims |

PR-9 package script:

```json
{
  "test:final-manifest-v2": "node scripts/test-final-manifest-v2.mjs"
}
```

### 6.3 PR-10 Large Project Gate Semantics

目标：大项目不再因为“大”本身被阻断；大项目只触发索引策略。

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR10-T1` | 在 policy 中区分 `large_project_thresholds` 和 blocking thresholds | policy schema 通过 |
| `PR10-T2` | `completeness-gate-report.json` 新增 `scope_classification`、`index_readiness` 和 `large_project_strategy` | schema positive fixture 通过 |
| `PR10-T3` | 移除 `scope_is_large_project` 作为 blocking gap 的硬编码口径 | large-project fixture 不再因“大”单独 blocked |
| `PR10-T4` | 保留质量指标不足时的 blocking gaps | low-entrypoint / low-contract fixtures 仍 gate |
| `PR10-T5` | 增加 readiness state machine validator | 不合法状态组合失败 |

量化指标：

```text
large_project_nonblocking_classification_rate = 1.0
quality_metric_blocking_preservation_rate = 1.0
large_project_strategy_presence_rate = 1.0
```

PR-10 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/large-project-v2/large-but-quality-ok` | `scope_classification=large_project`; no `large_project.blocked_by_size_only`; readiness is not blocked by size alone |
| `fixtures/large-project-v2/large-low-entrypoint` | Gate is required with `blocking_gap_kind=quality_metric` |
| `fixtures/large-project-v2/large-high-unknown-impact` | Gate is required with `blocking_gap_kind=unknown_impact` |
| `fixtures/large-project-v2/large-budget-exceeded` | Gate is required with `blocking_gap_kind=budget` |
| `fixtures/large-project-v2/size-only-blocked` | validator fails with `large_project.blocked_by_size_only` |
| `fixtures/readiness-state/scope-empty-denominator` | validator fails with `scope.scope_ambiguity` |

PR-10 package script:

```json
{
  "test:large-project-gate-v2": "node scripts/test-large-project-gate-v2.mjs"
}
```

### 6.4 PR-11 Scope Recommendation Engine

目标：Human Gate 主动给出推荐路径，而不是只问人“你要扫哪里”。

推荐路径来源优先级：

| 优先级 | 信号 | 示例 |
| ---: | --- | --- |
| 1 | 用户 prompt 明确路径或领域词 | `applaunchpad`, `costcenter`, `account` |
| 2 | 入口候选密集路径 | API routes、controllers、cmd、pages |
| 3 | 契约源候选路径 | schemas、types、router、proto、OpenAPI |
| 4 | 模块 rank 和 source refs | `module-map.json`、`map-budget-report.json` |
| 5 | unknown impact | unknown region 影响下游 Agent 的路径 |

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR11-T1` | 生成 `recommended_scope_paths` | 每个 gate-required scope narrowing run 至少 3 个候选，除非仓库不足 3 个模块 |
| `PR11-T2` | 生成 `recommended_scope_path_rank_reasons` | 每个 path 至少 1 个 reason 和 artifact ref |
| `PR11-T3` | Validator 校验 path 可解析 | top 3 per-run resolution rate `=1.0`; all recommendations aggregate `>=0.95` |
| `PR11-T4` | negative fixture：推荐不存在路径必须失败 | failure code `scope_recommendation.unresolved_path` |

量化指标：

```text
recommended_scope_path_presence_rate = 1.0
recommended_scope_path_top3_ref_resolution_rate = 1.0
recommended_scope_path_ref_resolution_rate >= 0.95 across fixture suite
recommended_scope_path_rank_reason_coverage = 1.0
```

PR-11 deterministic ranking contract:

```text
score =
  100 * explicit_prompt_path_match
  + 40 * entrypoint_candidate_count_normalized
  + 30 * contract_source_candidate_count_normalized
  + 20 * data_object_candidate_count_normalized
  + 10 * unknown_impact_overlap
  + 5  * module_rank_signal
```

Tie-breakers must be deterministic:

```text
1. higher score
2. fewer path segments
3. lexicographic repository-relative path
```

The first implementation may tune weights only by editing the scoring constants in one named function. Fixtures must assert order for at least the top 3 recommendations.

PR-11 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/scope-recommendation/path-resolves` | top 3 paths resolve; each has rank reason and artifact ref |
| `fixtures/scope-recommendation/prompt-path-priority` | explicit prompt path outranks generic high-density paths |
| `fixtures/scope-recommendation/path-missing` | validator fails with `scope_recommendation.unresolved_path` |
| `fixtures/scope-recommendation/rank-reason-missing` | validator fails with `scope_recommendation.rank_reason_missing` |
| `fixtures/scope-recommendation/stable-tie-break` | repeated runs produce identical top 3 order |

PR-11 package script:

```json
{
  "test:scope-recommendation": "node scripts/test-scope-recommendation.mjs"
}
```

### 6.5 PR-12 Human Gate Decision To Input

目标：人批准 Gate 后，不需要手工拼下一轮 input。

新增脚本：

```bash
node scripts/create-input-from-gate-decision.mjs \
  <previous-run-dir> \
  <human-gate-decision.json> \
  --output <next-input.json>
```

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR12-T1` | 新增 `schemas/human-gate-decision.schema.json` | 正负向 fixture 通过 |
| `PR12-T2` | 实现 `create-input-from-gate-decision.mjs` | approve_deep_index / approve_with_scope 都能生成 input |
| `PR12-T3` | 生成 input 保留 target、consumer_agents、prior_project_map_run | schema 校验通过 |
| `PR12-T4` | 拒绝越权 decision | veto/reject 不生成下一轮执行 input |
| `PR12-T5` | inventory_only 生成 closeout summary 而不是 runnable input | allowed_consumer_agents 固定为 `[]` |

量化指标：

```text
gate_decision_to_input_success_rate = 1.0
invalid_gate_decision_rejection_rate = 1.0
prior_run_ref_preservation_rate = 1.0
target_repo_write_count = 0
```

PR-12 output rules:

| Decision | Output | Must include | Must not include |
| --- | --- | --- | --- |
| `approve_deep_index` | next canonical input | same target repo, `index.requested_depth=deep`, `scope.prior_project_map_run` | target repo writes |
| `approve_with_scope` | next canonical input | same target repo, `scope.scope_mode=path_scope`, non-empty `scope.scope_paths`, prior run ref | paths not present in work order recommendations unless explicitly approved |
| `inventory_only` | `inventory-closeout-summary.json` | `allowed_consumer_agents=[]`, closeout reason, retained artifacts | runnable next input |
| `request_changes` | no runnable output | rejection reason printed and recorded | canonical input |
| `reject` | no runnable output | rejection reason printed and recorded | canonical input |
| `veto` | no runnable output | veto reason printed and recorded | canonical input |

PR-12 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/gate-resume/approve-deep-index` | generated input schema passes and depth is `deep` |
| `fixtures/gate-resume/approve-with-scope` | generated input schema passes and scope paths are preserved |
| `fixtures/gate-resume/inventory-only` | closeout summary generated; no runnable input |
| `fixtures/gate-resume/request-changes` | no runnable input; script exits safely with non-runnable decision status |
| `fixtures/gate-resume/veto` | fails safely with `gate_resume.invalid_decision` |
| `fixtures/gate-resume/prior-run-ref-missing` | fails with `gate_resume.prior_run_ref_missing` |

PR-12 package script:

```json
{
  "test:gate-resume": "node scripts/test-gate-resume.mjs"
}
```

### 6.6 PR-13 Downstream Readiness Explanation

目标：下游 Agent 为什么 allowed 或 blocked 必须可解释。

Canonical shape:

```json
{
  "downstream_readiness_reasons": [
    {
      "consumer_agent": "integration-inspector",
      "readiness": "blocked",
      "reason_codes": [
        "contract_source.coverage_low"
      ],
      "required_metrics": [
        {
          "metric": "contract_source_detection_rate",
          "actual": 0.3419,
          "target": 0.7
        }
      ],
      "artifact_refs": [
        "completeness-gate-report.json#/metrics/contract_source_detection_rate",
        "contract-source-index.json#/"
      ],
      "next_action": "approve_with_scope_or_deep_index"
    }
  ]
}
```

Rules:

- Every requested `consumer_agents[]` item must have exactly one readiness reason.
- `readiness` enum: `allowed`, `blocked`, `inventory_only`.
- If `consumer_agent` appears in `allowed_consumer_agents`, its readiness reason must be `allowed`.
- If readiness reason is `blocked`, the agent must not appear in `allowed_consumer_agents`.
- PR-13 may only append `downstream_readiness_reasons` claim and fixtures to final manifest behavior. It must not change generic manifest validation semantics owned by PR-9.

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR13-T1` | `completeness-gate-report.json` 新增 `downstream_readiness_reasons` | 每个 consumer agent 有一条记录 |
| `PR13-T2` | Context admission template 引用 readiness reason | whitebox/graybox/blackbox templates 可解析 |
| `PR13-T3` | Final manifest 允许复述 readiness reason | final summary 合规展示，claim_id=`downstream_readiness_reasons` |
| `PR13-T4` | negative fixture：allowed_consumer_agents 与 reasons 冲突时失败 | failure code `downstream_readiness.reason_mismatch` |

量化指标：

```text
downstream_readiness_reason_coverage = 1.0
consumer_agent_reason_ref_resolution_rate = 1.0
reason_allowed_blocked_consistency_rate = 1.0
```

PR-13 consumer agent enum for v2 fixtures:

```text
integration-inspector
code-surgeon
blackbox-test-agent
```

PR-13 required fixtures:

| Fixture | Required assertions |
| --- | --- |
| `fixtures/downstream-readiness/all-blocked` | each requested consumer has one `blocked` reason and does not appear in `allowed_consumer_agents` |
| `fixtures/downstream-readiness/scope-allowed` | approved scope consumer has `allowed` reason and appears in `allowed_consumer_agents` |
| `fixtures/downstream-readiness/inventory-only` | all requested consumers have `inventory_only` or `blocked`; `allowed_consumer_agents=[]` |
| `fixtures/downstream-readiness/reason-mismatch` | validator fails with `downstream_readiness.reason_mismatch` |
| `fixtures/downstream-readiness/ref-missing` | validator fails with unresolved readiness reason artifact ref |

PR-13 package script:

```json
{
  "test:downstream-readiness-v2": "node scripts/test-downstream-readiness-v2.mjs"
}
```

### 6.7 PR-14 v2 Closure And Docs

目标：v2 形成闭环验收，用户能照文档使用。

任务：

| Task | 内容 | 验收 |
| --- | --- | --- |
| `PR14-T1` | 新增 `v2-validation-closure-report.json` | report schema 通过 |
| `PR14-T2` | 新增 `npm run verify:cartographer:v2` | 包含 v1 verification 和 v2 新测试 |
| `PR14-T3` | 更新 README 的 Human Gate 续跑示例 | 示例命令来自 passing fixtures |
| `PR14-T4` | 新增 v2 execution ledger | 所有 PR 状态、证据、异常可追溯 |

量化指标：

```text
v2_required_artifact_standard_run_coverage = 1.0
v2_negative_fixture_coverage = 1.0
open_exception_count = 0
v2_regression_suite_pass_rate = 1.0
```

PR-14 closure report required fields:

```json
{
  "artifact_type": "project-cartographer-v2-validation-closure-report",
  "schema_version": "project-cartographer-v2",
  "run_id": "v2-closure",
  "pr_status": {
    "PR-8": "verified",
    "PR-9": "verified",
    "PR-10": "verified",
    "PR-11": "verified",
    "PR-12": "verified",
    "PR-13": "verified",
    "PR-14": "verified"
  },
  "required_commands": [],
  "required_artifacts": [],
  "failure_code_coverage": [],
  "metric_results": {},
  "open_exceptions": [],
  "open_exception_count": 0,
  "created_at": "2026-05-28T00:00:00.000Z"
}
```

PR-14 package scripts:

```json
{
  "closure:v2": "node scripts/generate-v2-validation-closure-report.mjs",
  "closure:v2:enforce": "node scripts/generate-v2-validation-closure-report.mjs --enforce",
  "verify:cartographer:v2": "npm run verify:cartographer && npm run test:human-gate-v2 && npm run test:final-manifest-v2 && npm run test:large-project-gate-v2 && npm run test:scope-recommendation && npm run test:gate-resume && npm run test:downstream-readiness-v2 && npm run closure:v2:enforce"
}
```

README examples must be copied from passing fixture commands. Hand-written example JSON is not acceptable unless a fixture test also consumes the same file.

## 7. PR 依赖顺序

v2 必须按以下 DAG 执行：

```text
PR-8
  -> PR-9
  -> PR-10 -> PR-11 -> PR-12
  -> PR-13

Join condition for PR-14:
  PR-9 + PR-10 + PR-11 + PR-12 + PR-13 -> PR-14
```

顺序理由：

| 顺序 | 原因 |
| --- | --- |
| `PR-8` 先行 | 没有 Gate 工单字段，后续 manifest、recommendation、resume 都没有稳定载体 |
| `PR-9` 在 `PR-8` 后 | final summary 必须先知道 Gate 字段，才能把它纳入 manifest |
| `PR-10` 在 `PR-8` 后 | 大项目口径变化依赖 Gate 字段，但不依赖 PR-9 的 final manifest |
| `PR-11` 在 `PR-10` 后 | 推荐路径要基于新的 large-project strategy，而不是旧 blocking gap |
| `PR-12` 在 `PR-11` 后 | gate decision input 需要消费 recommended scope paths |
| `PR-13` 在 `PR-8` 后 | downstream readiness reasons 需要 Gate 字段，但不依赖 resume input |
| `PR-14` 最后 | closure 必须覆盖 PR-8 到 PR-13 的所有 v2 artifact、指标和负向 fixture |

并行规则：

- Fixture 设计可以提前开始，但不得合并到对应 PR 之前。
- `PR-9`、`PR-10`、`PR-13` 可在 `PR-8` 后并行。
- `PR-11` 必须等待 `PR-10`，`PR-12` 必须等待 `PR-11`。
- `PR-14` 不得修改业务逻辑，只能做 closure、文档和验证编排。
- `PR-14` 不得在任一前置 PR 未通过自身 milestone test 时开始。

## 8. 标准运行与命令要求

v2 完成后，推荐用户流程是：

```bash
cd /Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent

printf '请用 Project Cartographer Agent 分析 /path/to/repo。' \
  | node scripts/create-input-from-request.mjs \
      --run-id my-project-map \
      --output-run-dir runs/my-project-map \
      --output fixtures/prompt-to-input/my-project-map-input.json

node scripts/run-project-cartographer.mjs \
  fixtures/prompt-to-input/my-project-map-input.json \
  runs/my-project-map

node scripts/validate-run.mjs runs/my-project-map --print-metrics

node scripts/render-final-answer-summary.mjs runs/my-project-map \
  > runs/my-project-map/final-answer-summary.md

node scripts/validate-final-answer-summary.mjs \
  runs/my-project-map \
  runs/my-project-map/final-answer-summary.md
```

如果触发 Human Gate，v2 续跑流程是：

```bash
cat > runs/my-project-map/human-gate-decision.project-cartographer.json <<'JSON'
{
  "artifact_type": "human-gate-decision-project-cartographer",
  "schema_version": "project-cartographer-v2",
  "run_id": "my-project-map",
  "work_order_ref": "runs/my-project-map/human-gate-work-order.project-cartographer.json#/",
  "decision": "approve_with_scope",
  "approved_scope_paths": ["frontend/providers/applaunchpad"],
  "approved_index_depth": "deep",
  "operator_label": "human",
  "decision_source": "chat",
  "decision_reason": "先聚焦 App Launchpad，避免全项目 deep index 成本过高。",
  "operator_note": "批准 scope narrowing",
  "approved_at": "2026-05-28T00:00:00.000Z",
  "created_at": "2026-05-28T00:00:00.000Z"
}
JSON

node scripts/create-input-from-gate-decision.mjs \
  runs/my-project-map \
  runs/my-project-map/human-gate-decision.project-cartographer.json \
  --output fixtures/prompt-to-input/my-project-map-next-input.json

node scripts/run-project-cartographer.mjs \
  fixtures/prompt-to-input/my-project-map-next-input.json \
  runs/my-project-map-next
```

## 9. v2 Fixture Matrix

v2 至少需要以下 fixture：

| Fixture | 目的 | Minimal mutation / input condition | 预期 |
| --- | --- | --- | --- |
| `fixtures/human-gate-v2/link-only-final-answer` | 防止只给链接不展示工单 | Summary only contains artifact link and omits trigger/metrics/decisions | validator fails with `human_gate.summary_missing` |
| `fixtures/human-gate-v2/complete-work-order` | Gate 工单字段完整 | Work order contains all v2 required fields | validator passes |
| `fixtures/human-gate-v2/decision-matrix-missing-decision` | decision matrix 必须覆盖 allowed decisions | Work order omits one `allowed_decisions` value from `decision_matrix` | validator fails with `human_gate.decision_matrix_incomplete` |
| `fixtures/final-manifest-v2/metrics-allowed` | metrics claim 合规输出 | Manifest includes `quality_metrics_summary` backed by fixed metric set | validator passes |
| `fixtures/final-manifest-v2/non-manifest-metric` | 未授权 metric claim | Summary mentions metric not present in allowed claims | validator fails with `final_answer.metric_claim_not_allowed` |
| `fixtures/large-project-v2/large-but-quality-ok` | 大项目本身不阻断 | Candidate files exceed large threshold; all required quality metrics pass | status not blocked by size |
| `fixtures/large-project-v2/large-low-entrypoint` | 大项目且入口不足 | Candidate files exceed threshold; entrypoint rate below threshold | gate_required with `quality_metric` gap |
| `fixtures/large-project-v2/size-only-blocked` | 防止 size-only blocking 回归 | Only `scope_classification=large_project` differs from passing fixture | fails with `large_project.blocked_by_size_only` |
| `fixtures/scope-recommendation/path-resolves` | 推荐路径可解析 | Recommended paths all exist in repository index/source map | passes |
| `fixtures/scope-recommendation/path-missing` | 推荐不存在路径 | `recommended_scope_paths` contains `not/a/real/path` | fails with `scope_recommendation.unresolved_path` |
| `fixtures/scope-recommendation/rank-reason-missing` | 推荐路径必须有理由 | Path exists but has no rank reason/artifact ref | fails with `scope_recommendation.rank_reason_missing` |
| `fixtures/gate-resume/approve-deep-index` | 生成 deep input | Decision is `approve_deep_index`, depth is `deep` | passes |
| `fixtures/gate-resume/approve-with-scope` | 生成 path-scope input | Decision is `approve_with_scope`, scope paths non-empty | passes |
| `fixtures/gate-resume/inventory-only` | inventory closeout 不续跑 | Decision is `inventory_only` | closeout generated; no runnable input |
| `fixtures/gate-resume/veto` | 不生成执行 input | Decision is `veto` | fails safely with `gate_resume.invalid_decision` |
| `fixtures/downstream-readiness/reason-mismatch` | readiness 与 reason 冲突 | Agent listed as allowed but reason says blocked | fails with `downstream_readiness.reason_mismatch` |
| `fixtures/readiness-state/scope-empty-denominator` | scope 指标分母为 0 不得 claimed ready | approved scope has no candidate files | fails with `scope.scope_ambiguity` |
| `fixtures/validation-summary/missing-owner-artifact` | final answer 不得引用 stdout metrics | validation summary missing but summary includes validation claim | fails with `final_answer.metric_claim_not_allowed` |

## 10. Failure Codes

v2 新增 failure codes：

| Code | Severity | 触发条件 |
| --- | --- | --- |
| `human_gate.summary_missing` | blocking | final summary 未展示 Gate 工单核心内容 |
| `human_gate.recommended_decision_missing` | blocking | gate_required 但缺少 recommended_decision |
| `human_gate.decision_not_allowed` | blocking | recommended_decision 不在 allowed_decisions 内 |
| `human_gate.decision_matrix_incomplete` | blocking | decision_matrix does not include exactly one item for every allowed_decisions value |
| `scope_recommendation.unresolved_path` | blocking | 推荐 scope path 无法解析 |
| `scope_recommendation.rank_reason_missing` | blocking | 推荐路径缺少 rank reason |
| `large_project.blocked_by_size_only` | blocking | 仅因 large_project 分类阻断 |
| `final_answer.metric_claim_not_allowed` | blocking | summary 输出未授权 metric claim |
| `gate_resume.invalid_decision` | blocking | 无效或越权 decision 生成 input |
| `gate_resume.prior_run_ref_missing` | blocking | 续跑 input 缺少 prior run ref |
| `downstream_readiness.reason_mismatch` | blocking | allowed_consumer_agents 与 readiness reasons 冲突 |
| `scope.scope_ambiguity` | blocking | approved scope cannot resolve candidate files or scope metric denominator is zero |

Failure-code coverage matrix:

| Code | Owned by PR | Positive fixture | Negative fixture | Validator |
| --- | --- | --- | --- | --- |
| `human_gate.summary_missing` | `PR-8` | `fixtures/human-gate-v2/complete-work-order` | `fixtures/human-gate-v2/link-only-final-answer` | `scripts/validate-final-answer-summary.mjs` |
| `human_gate.recommended_decision_missing` | `PR-8` | `fixtures/human-gate-v2/complete-work-order` | work order mutation: remove `recommended_decision` | `scripts/validate-run.mjs` |
| `human_gate.decision_not_allowed` | `PR-8` | `fixtures/human-gate-v2/complete-work-order` | work order mutation: set recommendation outside `allowed_decisions` | `scripts/validate-run.mjs` |
| `human_gate.decision_matrix_incomplete` | `PR-8` | `fixtures/human-gate-v2/complete-work-order` | `fixtures/human-gate-v2/decision-matrix-missing-decision` | `scripts/validate-run.mjs` |
| `final_answer.metric_claim_not_allowed` | `PR-9` | `fixtures/final-manifest-v2/metrics-allowed` | `fixtures/final-manifest-v2/non-manifest-metric` | `scripts/validate-final-answer-summary.mjs` |
| `large_project.blocked_by_size_only` | `PR-10` | `fixtures/large-project-v2/large-but-quality-ok` | `fixtures/large-project-v2/size-only-blocked` | `scripts/validate-run.mjs` |
| `scope_recommendation.unresolved_path` | `PR-11` | `fixtures/scope-recommendation/path-resolves` | `fixtures/scope-recommendation/path-missing` | `scripts/validate-run.mjs` |
| `scope_recommendation.rank_reason_missing` | `PR-11` | `fixtures/scope-recommendation/path-resolves` | `fixtures/scope-recommendation/rank-reason-missing` | `scripts/validate-run.mjs` |
| `gate_resume.invalid_decision` | `PR-12` | `fixtures/gate-resume/approve-with-scope` | `fixtures/gate-resume/veto` | `scripts/create-input-from-gate-decision.mjs` |
| `gate_resume.prior_run_ref_missing` | `PR-12` | `fixtures/gate-resume/approve-with-scope` | decision mutation: remove `work_order_ref` or previous run ref | `scripts/create-input-from-gate-decision.mjs` |
| `downstream_readiness.reason_mismatch` | `PR-13` | downstream readiness passing fixture | `fixtures/downstream-readiness/reason-mismatch` | `scripts/validate-run.mjs` |
| `scope.scope_ambiguity` | `PR-10` | scope-ready passing fixture | `fixtures/readiness-state/scope-empty-denominator` | `scripts/validate-run.mjs` |

## 11. Review Checklist

### 11.1 Authoritative v2 Artifact List

v2 artifact rollout rule:

- Standard run must emit baseline v1 artifacts.
- v2 required artifacts are added only when their trigger condition applies.
- Closure run must verify both emitted artifacts and trigger-conditioned omissions.

Authoritative v2 artifact additions:

| Artifact | Required when | Not required when |
| --- | --- | --- |
| `project-cartographer-validation-summary.json` | Every successful standard run after `PR-9` | Never optional after `PR-9` lands |
| `human-gate-work-order.project-cartographer.json` with v2 fields | Completeness gate status is not dispatch-ready or inventory-only closeout requires human decision | Gate not triggered |
| `human-gate-decision.project-cartographer.json` | Operator supplies a decision for resume or closeout | Normal initial run |
| `inventory-closeout-summary.json` | Human decision is `inventory_only` | Resume decision is runnable |
| `v2-validation-closure-report.json` | `npm run closure:v2` or `npm run closure:v2:enforce` | Normal standard run |

`v2_required_artifact_standard_run_coverage` is computed as:

```text
number of required v2 artifacts emitted under their trigger condition
/ number of required v2 artifacts expected under their trigger condition
```

The metric must be `1.0` in `PR-14`.

### 11.2 Metric Formula Table

| Metric | Formula |
| --- | --- |
| `human_gate_required_field_coverage` | present required v2 Human Gate fields / expected required v2 Human Gate fields |
| `human_gate_display_summary_coverage` | displayed required Gate summary sections / expected required Gate summary sections |
| `human_gate_decision_matrix_coverage` | unique decision matrix decisions that appear in `allowed_decisions` / `allowed_decisions`; duplicate decision count and unknown decision count must both be `0` |
| `recommended_decision_presence_rate` | gate-required runs with valid `recommended_decision` / gate-required runs |
| `recommended_scope_path_top3_ref_resolution_rate` | resolvable top 3 recommended paths / top 3 recommended paths |
| `recommended_scope_path_ref_resolution_rate` | resolvable recommended paths across fixture suite / all recommended paths across fixture suite |
| `gate_decision_to_input_success_rate` | valid runnable decisions producing schema-valid input / valid runnable decisions |
| `large_project_nonblocking_classification_rate` | large-project-only fixtures not blocked by size / large-project-only fixtures |
| `large_project_strategy_presence_rate` | large-project runs with non-null `large_project_strategy` / large-project runs |
| `final_manifest_metric_claim_coverage` | required metric claims present in manifest / expected required metric claims |
| `non_manifest_claim_rejection_rate` | non-manifest claim negative fixtures rejected / non-manifest claim negative fixtures |
| `downstream_readiness_reason_coverage` | consumer agents with exactly one readiness reason / requested consumer agents |
| `consumer_agent_reason_ref_resolution_rate` | resolved readiness reason artifact refs / total readiness reason artifact refs |
| `reason_allowed_blocked_consistency_rate` | consumer readiness reasons consistent with `allowed_consumer_agents` / consumer readiness reasons |
| `target_repo_write_count` | count of command summary entries where `cwd` is target repo and `mutation_class` is not `read` or `metadata_read` |
| `v2_negative_fixture_coverage` | v2 failure codes with at least one negative fixture / v2 failure codes |
| `v2_regression_suite_pass_rate` | passing v2 verification commands / total v2 verification commands |

### 11.3 Per-PR Checklist

每个 v2 PR 必须满足：

```text
schema added or updated
runner emits or preserves owned artifact fields
validator checks owned metrics
positive fixture passes
negative fixture fails with expected failure code
package.json exposes milestone test command
npm run validate passes
npm run verify:cartographer passes
```

`PR-14` 额外要求：

```text
npm run verify:cartographer:v2 passes
npm run closure:v2:enforce passes
open_exception_count = 0
README examples are copied from passing fixtures
docs/project-cartographer-v2-execution-ledger.md lists PR-8 through PR-14 as verified
```

## 12. v2 完成后允许和禁止声明

允许声明：

```text
Project Cartographer can produce actionable Human Gate work orders.
Project Cartographer can explain why downstream agents are blocked or allowed.
Project Cartographer can create next canonical input from an approved Human Gate decision.
Large projects are classified separately from blocking completeness gaps.
Final answers can include approved quality metrics and Gate decisions from manifest claims.
```

禁止声明：

```text
Project Cartographer understands all code.
Project Cartographer validates whitebox/graybox/blackbox risks.
Project Cartographer can bypass Human Gate.
Human approval resolves unknown regions.
Large project maps are always ready for downstream agents.
Quality passed.
Release ready.
```
