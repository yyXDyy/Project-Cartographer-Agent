# Project Cartographer Optimization Plan v4.8

## Default Whole-Project Common Handoff Interface

### 1. Verdict

v4.8 的目标是把 Project Cartographer 的默认完成语义从“全项目是否 deep-ready”改成“全项目通用交接接口是否 ready”。

评审结论：9.5 / 10。

通过线：9.2 / 10。

扣分项：

- 0.2：下游 Agent 的 context-admission 行为仍需要 Integration Inspector / Code Surgeon 各自实现配合，本计划只能定义 Cartographer 侧接口、策略和验收。
- 0.2：`entrypoint_detection_rate` 仍可低于全局 deep-ready 阈值，因此 v4.8 明确允许 common handoff ready，但不得声称 whole project deep-ready。
- 0.1：真实大型仓库的模块优先级仍依赖 heuristic + repository signals，后续可接入更强的语言专用索引器优化 batch ranking。

### 2. Problem Statement

v4.7 已经实现 `project-handoff-packet.json`、Policy Gate、dispatch policy 和 final-answer boundary，但 sealos 实测回答仍暴露 4 个问题：

1. 用户简单要求“建立项目地图”时，回答仍容易把 `Human Gate` / `approve_with_scope` 放在主要叙事里，让用户误以为流程没有完成。
2. `project-handoff-packet.json` 没有被固定列为第一关键产物，导致 whole-project handoff reference 对灰盒/白盒的价值不够显性。
3. `automated_dispatch=allowed_with_policy` 没有成为 headline，用户无法判断是否可以自动交给 Integration Inspector / Code Surgeon。
4. `entrypoint_detection_rate < 0.8` 仍会在文案上压过 common interface ready，导致“全项目 inventory + 局部 deep-ready + 下游 context-admission 合同”这套默认目标不清晰。

v4.8 要解决的不是“默认深度理解整个大仓库”，而是“默认搭好整个项目的可审计地图框架，并生成灰盒/白盒可接收的通用接口”。

### 3. Target Completion Semantics

#### 3.1 New Default Done

当用户只说：

```text
请用 Project Cartographer Agent 为 <repo> 建立项目地图。
```

系统默认完成状态必须优先判断：

```text
map_build_status=common_handoff_interface_ready
```

这个状态表示：

- whole-project inventory scaffold 已生成。
- module state classification 已生成。
- `project-handoff-packet.json` 已生成并通过 schema 校验。
- whitebox / graybox / blackbox context views 已生成。
- dispatch policy 已生成。
- context-admission contract 已生成。
- batch continuation queue 已生成。
- final-answer manifest 允许引用 handoff verdict、dispatch policy 和 next agent actions。

它不表示：

- whole project deep-ready。
- all code understood。
- all integrations understood。
- 可跳过下游 Agent 的 context-admission。
- 可自动运行 fault injection / write runner。

#### 3.2 Required Headline Claims

当 `map_build_status=common_handoff_interface_ready` 时，最终回答必须在前 12 行内出现以下信息：

```text
project_handoff_packet=available
whole_project_handoff_reference=available
automated_dispatch=allowed_with_policy
context_admission_required=true
whole_project_deep_ready=false|true
```

如果 `policy_gate.level=audit_only`，不得把 `approve_with_scope` 表述成用户必须立即处理的阻塞动作，只能作为 audit trace / optional continuation。

### 4. User Experience Target

#### 4.1 Default UX

用户输入最短化：

```text
请用 Project Cartographer Agent 为 /path/to/repo 建立项目地图。
工具项目：/path/to/Project-Cartographer-Agent
```

系统默认执行：

1. 短提示 adapter 生成 canonical input。
2. 使用 `auto_batched_project_scope`。
3. 生成全项目 inventory。
4. 自动 deep index 第一批 1-3 个高价值模块。
5. 在 autopilot budget 内继续多批推进。
6. 生成 `project-handoff-packet.json`。
7. 生成 whitebox / graybox / blackbox views。
8. 生成 dispatch policy 和 context-admission contract。
9. validate run。
10. render / validate final-answer-summary。
11. 输出可交接结论，不自动运行下游 Agent。

#### 4.2 Expected Final Answer Shape

最终回答必须按以下顺序组织：

1. `Common Handoff Verdict`
2. `Key Artifacts`
3. `Atlas Coverage`
4. `Ready For Agents`
5. `Audit / Limits`
6. `Next Batch Queue`

`Human Gate` 只有在 `policy_gate.level=hard_stop` 时才允许出现在第一屏；`audit_only` 或 `soft_limit` 只能放入 `Audit / Limits`。

### 5. Scope

#### In Scope

- 新增 common handoff interface 状态层。
- 扩展 `project-handoff-packet.json`，让它成为灰盒/白盒默认入口。
- 调整 final answer template，把 handoff packet 和 automated dispatch 放到 headline。
- 调整 manifest allowed claims，允许明确引用 common interface ready。
- 调整 Policy Gate 展示规则：audit-only 不再伪装成人工阻塞。
- 增加下游 Agent next actions：
  - Integration Inspector：`context_admission_then_graybox_plan`
  - Code Surgeon：`context_admission_then_whitebox_analysis`
  - Customer Advocate：`context_admission_then_user_flow_inventory`
- 增加 sealos-shaped v4.8 fixture / smoke 回归。

#### Out of Scope

- 不要求默认把全仓所有模块 deep-ready。
- 不自动运行 Integration Inspector / Code Surgeon。
- 不自动运行 fault injection。
- 不自动生成或执行写入类 runner。
- 不允许 inventory-only 模块被标记为 deep-ready。
- 不删除 Human Gate artifact，只改变它在 audit-only 场景下的叙事权重。

### 6. Metrics

#### 6.1 Primary Metrics

| Metric | Target | Measurement |
| --- | ---: | --- |
| `common_handoff_interface_ready_rate` | `1.0` | auto-batched project scope run 中 `project-handoff-packet.json#/common_handoff_interface/status = ready` |
| `handoff_packet_artifact_headline_rate` | `1.0` | final answer 前 12 行包含 `project-handoff-packet.json` 或等价 manifest claim |
| `automated_dispatch_headline_rate` | `1.0` | final answer 前 12 行包含 `automated_dispatch=allowed_with_policy` |
| `graybox_common_interface_ref_rate` | `1.0` | handoff packet 中 graybox view ref 存在且可解析 |
| `whitebox_common_interface_ref_rate` | `1.0` | handoff packet 中 whitebox view ref 存在且可解析 |
| `context_admission_contract_present_rate` | `1.0` | 每个 allowed consumer agent 都有 required checks / allowed decisions |
| `audit_only_manual_blocking_wording_rate` | `0.0` | audit-only 场景最终回答不得把 Human Gate 表述为必须人工批准后才能使用地图 |
| `false_whole_project_deep_ready_claim_count` | `0` | `whole_project_deep_ready=false` 时不得宣称全仓 deep-ready / all code understood |

#### 6.2 Secondary Metrics

| Metric | Target | Measurement |
| --- | ---: | --- |
| `default_short_prompt_completion_rate` | `1.0` | 仅 repo path + tool project path 可完成 canonical input + autopilot + summary validation |
| `next_agent_action_present_rate` | `1.0` | final summary 为 graybox / whitebox 至少列出 next action |
| `policy_blocked_modes_explicit_rate` | `1.0` | final summary 明确列出 blocked dispatch modes |
| `common_interface_ready_on_max_batches_rate` | `1.0` | autopilot `max_batches_reached` 时，只要接口条件满足，不把 run 定义为未完成 |
| `manifest_summary_handoff_match_rate` | `1.0` | final summary 中 handoff claims 均来自 manifest allowed claims |
| `sealos_v48_smoke_pass_rate` | `1.0` | sealos-shaped 或 real-sealos smoke fixture 通过 v4.8 回归 |

### 7. Artifact Contract

#### 7.1 `project-handoff-packet.json`

必须新增或补齐：

```json
{
  "common_handoff_interface": {
    "status": "ready",
    "ready_for": ["code-surgeon", "integration-inspector", "customer-advocate"],
    "whole_project_reference": "available",
    "whole_project_deep_ready": false,
    "context_admission_required": true,
    "primary_artifact_refs": {
      "project_atlas": "project-atlas.json#/",
      "module_map": "module-map.json#/",
      "repository_index": "repository-index.json#/",
      "whitebox_view": "whitebox-context-view.json#/",
      "graybox_view": "graybox-context-view.json#/",
      "blackbox_view": "blackbox-context-view.json#/"
    }
  }
}
```

验收标准：

- 所有 `primary_artifact_refs` 必须存在。
- `ready_for` 必须和 dispatch policy 中允许的 readonly/context-admission agents 一致。
- `whole_project_deep_ready=false` 时，`status` 仍可为 `ready`，但必须带 `context_admission_required=true`。

#### 7.2 `dispatch_policy`

必须明确：

```text
scoped_deep_ready_readonly_analysis=allowed
context_admission_only=allowed
inventory_guided_discovery=allowed
global_full_depth_dispatch=blocked unless whole_project_deep_ready=true
write_runner_dispatch=blocked
fault_injection_dispatch=blocked
validated_risk_claim_without_evidence=blocked
```

#### 7.3 `final-answer-summary.md`

必须新增固定区块：

```markdown
## Common Handoff Verdict

- project_handoff_packet=available
- common_handoff_interface=ready
- whole_project_handoff_reference=available
- whole_project_deep_ready=false
- automated_dispatch=allowed_with_policy
- context_admission_required=true
```

### 8. PR Plan

#### PR-53: Common Handoff Interface Schema

实现：

- 扩展 `schemas/project-handoff-packet.schema.json`。
- 在 `scripts/handoff-lib.mjs` 中生成 `common_handoff_interface`。
- 增加 artifact ref resolver，校验 `primary_artifact_refs` 均存在。

效果目标：

- `common_handoff_interface_ready_rate=1`
- `graybox_common_interface_ref_rate=1`
- `whitebox_common_interface_ref_rate=1`
- `handoff_primary_ref_resolution_rate=1`

验收：

```bash
node scripts/test-common-handoff-interface-v48.mjs
```

#### PR-54: Default Map Completion Status

实现：

- 新增 `map_build_status`。
- 当 common handoff interface ready 时，输出 `map_build_status=common_handoff_interface_ready`。
- `max_batches_reached` 不再等同失败；它只表示 deepening budget exhausted。
- `entrypoint_detection_rate < 0.8` 只阻断 `global_full_depth_dispatch`，不阻断 common handoff interface ready。

效果目标：

- `common_interface_ready_on_max_batches_rate=1`
- `default_map_completion_not_deep_ready_dependent_rate=1`
- `quality_metric_gap_does_not_block_common_interface_rate=1`
- `global_full_dispatch_blocked_when_not_deep_ready_rate=1`

验收：

```bash
node scripts/test-map-build-status-v48.mjs
```

#### PR-55: Handoff-First Final Answer Template

实现：

- 调整 `scripts/render-final-answer-summary.mjs`。
- 调整 final-answer validator，要求前 12 行包含：
  - `project_handoff_packet`
  - `common_handoff_interface`
  - `automated_dispatch`
  - `context_admission_required`
- `project-handoff-packet.json` 必须进入 Key Artifacts 第一组。

效果目标：

- `handoff_packet_artifact_headline_rate=1`
- `automated_dispatch_headline_rate=1`
- `final_answer_handoff_verdict_present_rate=1`
- `false_whole_project_deep_ready_claim_count=0`

验收：

```bash
node scripts/test-final-answer-handoff-first-v48.mjs
```

#### PR-56: Audit-Only Human Gate Demotion

实现：

- 当 `policy_gate.level=audit_only`：
  - final answer 不得使用“停止在 Human Gate”“需要批准后继续使用地图”等主叙事。
  - `approve_with_scope` 只出现在 `Audit / Limits` 或 `Optional Continuation`。
  - `Human Gate required` 旧 claim 仍可保留在 manifest，但 summary 必须解释其 audit-only 含义。
- 当 `policy_gate.level=hard_stop`：
  - 必须第一屏展示 hard stop reason 和 work order。

效果目标：

- `audit_only_manual_blocking_wording_rate=0`
- `audit_only_optional_continuation_wording_rate=1`
- `hard_stop_first_screen_rate=1`
- `human_gate_artifact_preserved_rate=1`

验收：

```bash
node scripts/test-audit-only-human-gate-demotion-v48.mjs
```

#### PR-57: Downstream Agent Next Actions

实现：

- 在 `project-handoff-packet.json` 和 final summary 中为每个 consumer agent 输出 next action。
- 最小集合：
  - `integration-inspector`: `context_admission_then_graybox_plan`
  - `code-surgeon`: `context_admission_then_whitebox_analysis`
  - `customer-advocate`: `context_admission_then_user_flow_inventory`
- 每个 next action 必须包含：
  - allowed input refs。
  - required admission checks。
  - allowed output boundary。
  - blocked actions。

效果目标：

- `graybox_next_action_present_rate=1`
- `whitebox_next_action_present_rate=1`
- `customer_advocate_next_action_present_rate=1`
- `next_action_blocked_modes_present_rate=1`

验收：

```bash
node scripts/test-downstream-next-actions-v48.mjs
```

#### PR-58: Manifest Claims For Common Interface

实现：

- 更新 `scripts/final-answer-boundary-lib.mjs`。
- manifest 必须允许引用：
  - `project_handoff_packet`
  - `common_handoff_interface`
  - `map_build_status`
  - `automated_dispatch_policy`
  - `context_admission_required`
  - `next_agent_actions`
- validator 必须拒绝 final summary 中未被 manifest 允许的 handoff claim。

效果目标：

- `manifest_allowed_common_interface_claims_present_rate=1`
- `manifest_summary_handoff_match_rate=1`
- `unmanifested_handoff_claim_count=0`

验收：

```bash
node scripts/test-common-interface-manifest-claims-v48.mjs
```

#### PR-59: Short Prompt Autopilot Default

实现：

- 更新 short prompt adapter 默认策略：
  - `scope_mode=auto_batched_project_scope`
  - `autopilot.enabled=true`
  - `autopilot.default_completion_target=common_handoff_interface_ready`
  - `autopilot.max_batches` 使用 policy 默认值。
- 用户未要求 deep all 时，不把 full deep index 作为默认目标。

效果目标：

- `default_short_prompt_completion_rate=1`
- `short_prompt_auto_batched_scope_rate=1`
- `short_prompt_common_interface_target_rate=1`
- `manual_extra_prompt_required_for_default_map_rate=0`

验收：

```bash
node scripts/test-short-prompt-autopilot-default-v48.mjs
```

#### PR-60: v4.8 Sealos Regression

实现：

- 新增 sealos-shaped v4.8 fixture，覆盖：
  - 78-like module inventory。
  - partial deep-ready。
  - `entrypoint_detection_rate < 0.8`。
  - `policy_gate.level=audit_only`。
  - `max_batches_reached`。
- 如果本地存在 real sealos repo，新增 smoke 命令但不得作为 CI 必需条件。

效果目标：

- `sealos_v48_smoke_pass_rate=1`
- `partial_deep_ready_common_interface_ready_rate=1`
- `entrypoint_low_dispatch_policy_correct_rate=1`
- `approve_with_scope_not_primary_next_step_rate=1`

验收：

```bash
node scripts/test-sealos-shaped-v48.mjs
node scripts/test-v48-final-answer-snapshot.mjs
```

### 9. Dependency Order

必须按以下顺序实现：

1. PR-53：先定义 common handoff interface schema。
2. PR-54：再定义 map build completion status。
3. PR-58：补 manifest claim 边界，避免 summary 先行越权。
4. PR-55：调整最终回答模板。
5. PR-56：降低 audit-only Human Gate 的主叙事权重。
6. PR-57：加入下游 Agent next actions。
7. PR-59：把短提示默认行为接到新完成语义。
8. PR-60：用 sealos-shaped fixture 和 snapshot 收口。

不得先做 PR-55，否则 final answer 可能引用 manifest 未允许的 claim。

### 10. Validation Commands

新增聚合命令：

```bash
npm run verify:cartographer:v48
```

必须展开为：

```bash
npm run verify:cartographer:v47
node scripts/test-common-handoff-interface-v48.mjs
node scripts/test-map-build-status-v48.mjs
node scripts/test-common-interface-manifest-claims-v48.mjs
node scripts/test-final-answer-handoff-first-v48.mjs
node scripts/test-audit-only-human-gate-demotion-v48.mjs
node scripts/test-downstream-next-actions-v48.mjs
node scripts/test-short-prompt-autopilot-default-v48.mjs
node scripts/test-sealos-shaped-v48.mjs
node scripts/test-v48-final-answer-snapshot.mjs
node scripts/generate-v48-validation-closure-report.mjs --enforce
```

### 11. Completion Criteria

v4.8 只有在以下条件全部满足时才算完成：

1. `npm run verify:cartographer:v48` 通过。
2. `runs/v48-validation-closure-report.json#/open_exception_count = 0`。
3. 默认短提示 run 可生成 `map_build_status=common_handoff_interface_ready`。
4. `project-handoff-packet.json#/common_handoff_interface/status = ready`。
5. final summary 第一屏明确：
   - `project_handoff_packet=available`
   - `common_handoff_interface=ready`
   - `automated_dispatch=allowed_with_policy`
   - `context_admission_required=true`
6. `policy_gate.level=audit_only` 时，Human Gate 不再被表述为主阻塞动作。
7. `entrypoint_detection_rate < 0.8` 时：
   - `global_full_depth_dispatch=blocked`
   - `scoped_deep_ready_readonly_analysis=allowed`
   - `context_admission_only=allowed`
   - `common_handoff_interface.status=ready`
8. graybox / whitebox next actions 均存在且包含 required admission checks。
9. final answer 中没有未被 `project-cartographer-final-answer-manifest.json` 允许的 claim。
10. sealos-shaped v4.8 snapshot 显示：
    - whole-project inventory exists。
    - partial deep-ready exists。
    - common handoff ready。
    - automated dispatch allowed with policy。
    - whole-project deep-ready false。

### 12. Self Review

| Dimension | Score | Reason |
| --- | ---: | --- |
| Clarity | 9.6 | 明确把默认完成目标改为 common handoff interface ready，并区分 deep-ready / dispatch / audit。 |
| Measurability | 9.5 | 每个优化点都有 target metric 和验收命令。 |
| Executability | 9.4 | PR-53 到 PR-60 有依赖顺序、改动对象、测试脚本和完成标准。 |
| UX Fit | 9.6 | 直接解决短提示、handoff packet 不显性、Human Gate 误导和 dispatch headline 缺失问题。 |
| Safety Boundary | 9.5 | 允许只读/context-admission 自动派发，同时继续阻断 write runner、fault injection 和无证据风险 claim。 |

综合评分：9.5 / 10。

### 13. Expected Result After v4.8

对 sealos 这类大型项目，用户再次只输入：

```text
请用 Project Cartographer Agent 为 /Users/yangxianghao/Desktop/work_space/sealos-works/sealos 建立项目地图。
```

期望回答主结论变为：

```text
项目地图已完成到 common handoff interface ready。
project-handoff-packet.json 可作为灰盒/白盒通用交接入口。
whole-project inventory 已建立，当前不是 whole-project deep-ready。
automated_dispatch=allowed_with_policy，可自动交给下游 Agent 做 context-admission 和 scoped readonly analysis。
write runner / fault injection / 全局 full-depth dispatch 仍被阻断。
```

这才符合默认体验：用户不需要额外批准多轮 scope，Project Cartographer 自动搭好全项目框架；专业 Agent 再根据自己的任务决定是否深挖具体模块。
