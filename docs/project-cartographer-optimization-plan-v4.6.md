# Project Cartographer Optimization Plan v4.6

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的 v4.6 工程优化计划。v4.6 的主题是：

```text
Dispatch Gate blocks downstream agents, not safe map continuation.
```

v4.5 已经建立了 autopilot 多批脚本、root atlas continuity 和 `aggregate_partial`。但 Sealos 实测显示：

```text
stop_reason=human_gate_required
batches=[]
deep_ready_after=3
next_batch_available=true
autopilot_next_batch_execution_rate=0
```

这说明 v4.5 把 `entrypoint_map.coverage_low` 同时当成了：

```text
1. 下游 dispatch 阻断原因
2. autopilot 继续建图阻断原因
```

这两个语义必须拆开。`entrypoint_map.coverage_low` 表示当前地图不足以放行灰盒/白盒/黑盒 Agent，但继续 deep index 下一批模块正是提升该指标的手段，不应默认被阻断。

## 1. 当前问题

| ID | 问题 | 当前表现 | v4.6 目标 |
| --- | --- | --- | --- |
| `P24` | Dispatch Gate 和 Map Continuation Gate 混用 | `entrypoint_map.coverage_low` 导致 autopilot 在 batch-002 前停止 | quality metric gate 只阻断下游 dispatch，不阻断安全的 map continuation |
| `P25` | root first batch 没进入 autopilot report | atlas 有 `batch-001`，但 `autopilot-run-report.batches=[]` | report 必须记录 `batch-001`，source=`root_run_first_batch` |
| `P26` | Human Gate 推荐路径和 atlas next batch 口径混淆 | 用户同时看到 `recommended_scope_paths` 和 `next_batch_recommendations` | final summary 必须区分人工 gate scope 和 autopilot next batch |
| `P27` | stop reason 不够精确 | `human_gate_required` 无法说明是 dispatch-only 还是 continuation-blocking | 新增 gate classification 和 continuation stop reason |

## 2. v4.6 总目标

v4.6 完成后，默认全项目 autopilot 必须遵守：

```text
1. root run 后即使存在 dispatch-only Human Gate，也继续执行 atlas next batch。
2. 只有安全、权限、预算、validation、merge、高影响 unknown、输入无效等原因可阻断 map continuation。
3. `autopilot-run-report.batches` 必须包含 root first batch。
4. final summary 必须同时展示：
   - downstream_dispatch_gate
   - map_continuation_gate
   - human_gate.recommended_scope_paths
   - project_atlas.next_batch_recommendations
5. 下游 Agent 仍然被 dispatch gate 阻断，不能因为 autopilot 继续建图而自动放行。
```

## 3. 非目标

| 非目标 | 原因 |
| --- | --- |
| 不放宽下游 dispatch 阈值 | v4.6 只拆 gate，不降低质量要求 |
| 不自动运行下游 Agent | Project Cartographer 仍只建图 |
| 不改变 batch ranking 算法 | 下一批选择质量不是本版本重点 |
| 不要求一次扫完整个 Sealos | autopilot 仍受 max batches / time budget 限制 |

## 4. 新增 Gate Model

### 4.1 `map_continuation_gate`

Purpose:

```text
Decide whether autopilot may continue building the map.
```

Allowed statuses:

```text
allowed
blocked
```

Blocking gap kinds:

```text
permission
safety
budget
unknown_impact
validation
merge
input_invalid
```

Non-blocking gap kinds:

```text
quality_metric
scope_ambiguity
```

Rule:

```text
entrypoint_map.coverage_low -> quality_metric -> map_continuation_gate=allowed
```

### 4.2 `downstream_dispatch_gate`

Purpose:

```text
Decide whether downstream agents may consume the map.
```

Allowed statuses:

```text
allowed
blocked
```

Rule:

```text
entrypoint_map.coverage_low -> downstream_dispatch_gate=blocked
```

### 4.3 Required Artifact Fields

`autopilot-run-report.json` must add:

```json
{
  "gate_classification": {
    "map_continuation_gate": {
      "status": "allowed",
      "blocking_gap_kinds": [],
      "non_blocking_gap_kinds": ["quality_metric"],
      "reason_codes": ["entrypoint_map.coverage_low"]
    },
    "downstream_dispatch_gate": {
      "status": "blocked",
      "reason_codes": ["entrypoint_map.coverage_low"]
    }
  }
}
```

## 5. Root First Batch Reporting

After root run, autopilot must inspect:

```text
project-atlas.json#/atlas_scope/deep_indexed_batches
module-batch-plan.json#/selected_batches/0
```

and append:

```json
{
  "batch_id": "batch-001",
  "source": "root_run_first_batch",
  "paths": ["frontend/providers/aiproxy", "frontend/providers/applaunchpad", "frontend/providers/costcenter"],
  "batch_run_dir": ".",
  "validation_status": "passed",
  "merge_status": "root_initial",
  "deep_ready_delta": 3,
  "aggregate_partial_delta": 3
}
```

Rules:

```text
1. Root first batch counts toward `batches_completed`.
2. Root first batch does not require `merge-project-atlas.mjs`.
3. Continuation batch ids start from the atlas next batch, usually `batch-002`.
4. `autopilot_next_batch_execution_rate` must measure continuation beyond root first batch.
```

## 6. Success Metrics

| Metric | Target | Source | Enforced by |
| --- | ---: | --- | --- |
| `dispatch_gate_blocks_dispatch_only_rate` | `1.0` | `autopilot-run-report.json` | `npm run test:gate-classification-v46` |
| `map_continuation_allowed_on_quality_gate_rate` | `1.0` | `autopilot-run-report.json` | `npm run test:gate-classification-v46` |
| `continuation_batch_runs_despite_dispatch_gate_rate` | `1.0` | `autopilot-run-report.json` | `npm run test:autopilot-dispatch-gate-v46` |
| `root_first_batch_reported_rate` | `1.0` | `autopilot-run-report.json` | `npm run test:root-first-batch-report-v46` |
| `human_gate_scope_and_next_batch_disambiguation_rate` | `1.0` | `final-answer-summary.md` | `npm run test:gate-summary-disambiguation-v46` |
| `dispatch_still_blocked_when_quality_gate_low_rate` | `1.0` | `completeness-gate-report.json` | `npm run test:autopilot-dispatch-gate-v46` |
| `v45_regression_suite_pass_rate` | `1.0` | closure report | `npm run verify:cartographer:v46` |
| `open_exception_count` | `0` | closure report | `npm run closure:v46:enforce` |

## 7. Metric Formula Registry

| Metric | Numerator | Denominator |
| --- | ---: | ---: |
| `dispatch_gate_blocks_dispatch_only_rate` | runs where dispatch gate is blocked but continuation gate is allowed for quality-only gaps | quality-only dispatch gate runs |
| `map_continuation_allowed_on_quality_gate_rate` | quality-only gate runs with `map_continuation_gate.status=allowed` | quality-only gate runs |
| `continuation_batch_runs_despite_dispatch_gate_rate` | quality-only gate runs with at least one continuation batch after root first batch | quality-only gate runs with next batch available |
| `root_first_batch_reported_rate` | autopilot reports containing `source=root_run_first_batch` for batch-001 | autopilot runs with root first batch |
| `human_gate_scope_and_next_batch_disambiguation_rate` | summaries that separately name Human Gate scope and Atlas next batch | summaries with both artifacts present |
| `dispatch_still_blocked_when_quality_gate_low_rate` | quality-low runs with `allowed_consumer_agents=[]` | quality-low runs |
| `v45_regression_suite_pass_rate` | v4.5 verification commands passed | v4.5 verification commands |

## 8. PR Plan

### PR-41: Gate Classification

Changes:

```text
1. Add gate classifier in autopilot runner.
2. Classify `quality_metric` gaps as dispatch-blocking but continuation-allowed.
3. Classify `unknown_impact`, safety, permission, budget, validation and merge gaps as continuation-blocking.
4. Emit `gate_classification` in `autopilot-run-report.json`.
```

Acceptance:

```bash
npm run test:gate-classification-v46
```

### PR-42: Continue On Dispatch-Only Gate

Changes:

```text
1. Replace `stop_on_human_gate` check with `map_continuation_gate.status`.
2. Continue batch loop when Human Gate is dispatch-only.
3. Preserve `human_gate_required=true` for final reporting.
4. Keep downstream `allowed_consumer_agents=[]` until completeness gate passes.
```

Acceptance:

```bash
npm run test:autopilot-dispatch-gate-v46
```

### PR-43: Root First Batch Report

Changes:

```text
1. Read root first batch from `module-batch-plan.json`.
2. Add it to `autopilot-run-report.batches`.
3. Mark `source=root_run_first_batch`.
4. Keep continuation batches with `source=autopilot_continuation`.
```

Acceptance:

```bash
npm run test:root-first-batch-report-v46
```

### PR-44: Summary Disambiguation

Changes:

```text
1. Render Map Continuation Gate and Downstream Dispatch Gate separately.
2. Render Human Gate recommended scope paths separately from Atlas next batch.
3. Validate that summaries do not conflate the two path lists.
```

Acceptance:

```bash
npm run test:gate-summary-disambiguation-v46
```

### PR-45: v4.6 Closure

Changes:

```text
1. Add v4.6 closure schema and generator.
2. Add package scripts.
3. Include v4.5 verification as regression.
```

Acceptance:

```bash
npm run closure:v46:enforce
npm run verify:cartographer:v46
```

## 9. Verification Matrix

| Requirement | Command | Evidence |
| --- | --- | --- |
| quality gate allows continuation | `npm run test:gate-classification-v46` | `autopilot-run-report.json#/gate_classification` |
| dispatch remains blocked | `npm run test:autopilot-dispatch-gate-v46` | `completeness-gate-report.json#/allowed_consumer_agents` |
| continuation batch runs after dispatch-only gate | `npm run test:autopilot-dispatch-gate-v46` | `autopilot-run-report.json#/batches` |
| root first batch reported | `npm run test:root-first-batch-report-v46` | `autopilot-run-report.json#/batches/0/source` |
| summary disambiguates path lists | `npm run test:gate-summary-disambiguation-v46` | `final-answer-summary.md` |
| no v4.5 regression | `npm run verify:cartographer:v45` | v4.6 closure |
| all v4.6 closed | `npm run verify:cartographer:v46` | v4.6 closure |

## 10. Completion Definition

v4.6 is complete only when:

```text
1. PR-41..PR-45 are verified.
2. `npm run verify:cartographer:v46` passes.
3. `open_exception_count=0`.
4. All metrics in Section 6 equal target.
5. A quality-only gate fixture proves:
   - downstream dispatch remains blocked
   - map continuation gate is allowed
   - at least one continuation batch runs
6. Final summary separately reports Human Gate scope paths and Atlas next batch paths.
```

## 11. Self Review And Sharp Critique

### 11.1 Score

```text
Final score: 9.4 / 10
```

### 11.2 Clarity

The plan is clear because it names exactly what was wrong in v4.5: Human Gate was used as a single stop signal. It replaces that with two gates and states how each one behaves.

### 11.3 Quantifiability

The plan is quantifiable because every behavior has a metric, target, artifact source and test command. The key metric is `continuation_batch_runs_despite_dispatch_gate_rate=1.0`.

### 11.4 Executability

The plan is executable because PR-41..PR-45 are small and ordered. The implementation only needs changes in the autopilot runner, final summary renderer/validator, tests, and closure scripts.

### 11.5 Remaining Risk

The plan does not improve batch ranking quality. It only ensures safe continuation is not blocked by downstream dispatch quality gates. Ranking can be improved in a later version.

### 11.6 Verdict

```text
Verdict: PASS
Required threshold: >= 9.2
Actual score: 9.4
```

