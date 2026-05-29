# Project Cartographer Optimization Plan v4.7

## Bootstrap-Then-Delegate Handoff

### 1. Verdict

v4.7 的目标不是让 Project Cartographer 在大型仓库上默认完成全项目深度理解，而是让它默认完成一张可审计、可回补、可交给专业 Agent 的项目导航框架。

评审结论：9.4 / 10。

通过线：9.2 / 10。

扣分项：

- 0.3：下游 Agent 的真实执行仍在各自项目内完成，本计划只能约束 Cartographer 侧 handoff packet 和 admission contract。
- 0.2：metadata/config/docs 排序规则先采用 deterministic heuristic，后续可接入更强的语言特定索引器提升排序质量。
- 0.1：Human Gate 历史字段仍保留兼容，v4.7 新增 Policy Gate 语义而非删除旧语义。

### 2. Problem Statement

v4.6 已经实现多批 autopilot 和 gate split，但真实 sealos run 暴露了 4 个用户体验问题：

1. Project Cartographer 的回答仍容易让用户误解为“Human Gate 拦住了下一步”，而不是“地图可以继续、下游全局派发受限”。
2. whole-project handoff reference 没有独立产物，导致“全项目框架可移交”和“全项目 deep-ready”容易混淆。
3. `allowed_consumer_agents=[]` 过粗，无法表达 scoped readonly dispatch、context-admission dispatch、write/fault-injection block 这些不同模式。
4. autopilot merge 后 `project-cartographer-final-answer-manifest.json` 可能保留 root first batch 的旧 coverage claim，污染最终回答边界。
5. 下一批推荐可能把 `.chglog`、`.devcontainer`、`.github` 这类 metadata roots 排在早期业务模块前，降低多批推进价值。

### 3. Design Principle

Project Cartographer 是启动器和地图服务，不是终审官。

它必须默认完成：

- whole-project inventory scaffold。
- agent-specific context view。
- handoff packet。
- context-admission required contract。
- allowed / blocked dispatch modes。
- audit trace。

它不得默认声称：

- whole project deep-ready。
- all code understood。
- all integrations covered。
- downstream agents may skip context-admission。
- validated risk exists。

### 4. Target User Experience

用户只说：

```text
请用 Project Cartographer Agent 为 <repo> 建立项目地图。
```

系统默认应该完成：

1. 建立全项目 inventory scaffold。
2. 自动 deep index 第一批 1-3 个高价值模块。
3. 在预算内继续 autopilot batch。
4. 输出 whole-project handoff packet。
5. 明确哪些 scope 可直接交给专业 Agent。
6. 明确 inventory-only scope 只能作为 navigation seed，专业 Agent 必须 context-admission。
7. Human Gate 只作为 policy/audit trace，只有 hard safety gap 才停机。

### 5. Scope

#### In Scope

- 新增 `project-handoff-packet.json`。
- 新增 `dispatch_policy`，表达 dispatch mode 而非单个全局 allowlist。
- 让 final summary 和 manifest 显式允许引用 handoff verdict、dispatch modes、context-admission requirement。
- autopilot merge 后刷新 final-answer manifest 与 synthesis boundary，保证 coverage claim 不 stale。
- 优化 continuation next batch ranking，metadata/config/docs roots 默认后置。
- 增加 v4.7 regression tests 和 closure report。

#### Out of Scope

- 不实现 Integration Inspector 或 Code Surgeon 的真实自动运行。
- 不自动运行 fault injection。
- 不自动生成写入类 runner。
- 不把 inventory-only 模块标记为 deep-ready。
- 不移除旧 Human Gate artifact，保持兼容。

### 6. Core Semantics

#### 6.1 Whole-Project Handoff Reference

`whole_project_handoff_reference=available` 表示：

- 全项目 inventory scaffold 已生成。
- 模块状态已分类为 `deep_ready` / `aggregate_partial` / `inventory_only` / `unknown` / `blocked` / `not_in_scope`。
- 下游视图已生成。
- claim boundary 已生成。
- 专业 Agent 必须先做 context-admission。

它不表示：

- 全项目 deep-ready。
- 所有入口点都已识别。
- 所有服务调用都已理解。
- 可跳过专业 Agent 的二次确认。

#### 6.2 Automated Dispatch Trigger

v4.7 中 `automated_dispatch.status=allowed_with_policy` 表示可以自动触发下游 Agent 的只读/context-admission 工作，但必须受 mode 限制。

允许模式：

- `scoped_deep_ready_readonly_analysis`：仅限 deep-ready modules。
- `context_admission_only`：可用于 inventory-only modules，但下游 Agent 必须验证路径、入口、契约和数据对象。
- `inventory_guided_discovery`：仅作为导航种子。

阻断模式：

- `global_full_depth_dispatch`，除非 `whole_project_deep_ready=true` 且 completeness gate passed。
- `write_runner_dispatch`。
- `fault_injection_dispatch`。
- `validated_risk_claim_without_evidence`。

#### 6.3 Policy Gate

Human Gate 语义调整为 Policy Gate：

| Level | Blocks Map Continuation | Blocks Scoped Readonly Dispatch | Blocks Write/Fault Injection | Typical Reason |
| --- | --- | --- | --- | --- |
| `audit_only` | no | no | yes | quality metric gap, partial deep-ready |
| `soft_limit` | no | no, but context-admission required | yes | incomplete contract/entrypoint coverage |
| `hard_stop` | yes | yes | yes | input invalid, unreadable repo, high-impact unknown, safety/permission |

旧 `human-gate-work-order.project-cartographer.json` 继续生成，但 final answer 必须说明它是 audit/policy trace 还是 hard stop。

### 7. PR Plan

#### PR-46: Project Handoff Packet

实现：

- 新增 `schemas/project-handoff-packet.schema.json`。
- 在 `run-project-cartographer.mjs` 和 autopilot root finalization 中输出 `project-handoff-packet.json`。
- packet 必须包含：
  - `whole_project_handoff_reference`
  - `atlas_summary`
  - `module_state_summary`
  - `deep_ready_scopes`
  - `aggregate_partial_scopes`
  - `inventory_only_scopes`
  - `unknown_scopes`
  - `blocked_scopes`
  - `agent_views`
  - `context_admission`
  - `claim_boundary`

效果目标：

- `handoff_packet_schema_valid_rate=1`
- `whole_project_handoff_reference_available_rate=1`
- `handoff_packet_module_state_consistency_rate=1`
- `agent_view_ref_resolution_rate=1`

验收：

- `node scripts/test-handoff-packet-v47.mjs`
- `project-handoff-packet.json#/whole_project_handoff_reference/status = available` for auto-batched project scope。

#### PR-47: Dispatch Policy Matrix

实现：

- 新增 `dispatch_policy` 到 `project-handoff-packet.json`。
- 生成 mode matrix：
  - `global_full_depth_dispatch`
  - `scoped_deep_ready_readonly_analysis`
  - `context_admission_only`
  - `inventory_guided_discovery`
  - `write_runner_dispatch`
  - `fault_injection_dispatch`
  - `validated_risk_claim_without_evidence`
- 每个 mode 必须包含 `status`、`allowed_agents`、`scope_policy`、`reason_codes`、`artifact_refs`。

效果目标：

- `scoped_readonly_dispatch_available_when_deep_ready_exists_rate=1`
- `context_admission_dispatch_available_for_inventory_only_rate=1`
- `write_or_fault_injection_block_rate=1`
- `global_full_dispatch_blocked_when_not_whole_project_deep_ready_rate=1`

验收：

- `node scripts/test-dispatch-policy-v47.mjs`

#### PR-48: Context Admission Contract

实现：

- 在 handoff packet 中生成 `context_admission.required=true`。
- 为每个 consumer agent 输出：
  - `required_checks`
  - `allowed_decisions`
  - `can_request_scoped_deepening`
  - `must_verify_refs_before_claims`
- final summary 必须说明下游 Agent 不能跳过 context-admission。

效果目标：

- `downstream_context_admission_required_rate=1`
- `scoped_deepening_request_supported_rate=1`
- `final_summary_context_admission_disclosure_rate=1`

验收：

- `node scripts/test-context-admission-contract-v47.mjs`

#### PR-49: Policy Gate UX

实现：

- 在 handoff packet 和 final summary 中输出：
  - `policy_gate.level`
  - `map_continuation`
  - `scoped_readonly_dispatch`
  - `global_full_depth_dispatch`
  - `write_or_fault_injection`
- quality metric gap 默认为 `audit_only` 或 `soft_limit`，不得阻断 scoped readonly dispatch。
- high-impact unknown / validation / permission / safety gap 才可 `hard_stop`。

效果目标：

- `quality_metric_gap_hard_stop_rate=0`
- `quality_metric_gap_allows_scoped_readonly_dispatch_rate=1`
- `hard_safety_gap_stop_rate=1`
- `audit_trace_generated_rate=1`

验收：

- `node scripts/test-policy-gate-ux-v47.mjs`

#### PR-50: Post-Merge Manifest Refresh

实现：

- 新增 `scripts/refresh-final-answer-boundary.mjs <run-dir>`。
- refresh 必须基于当前 artifacts 重建：
  - `project-cartographer-final-answer-manifest.json`
  - `llm-synthesis-boundary.json`
- autopilot runner 在最终 render 前必须调用 refresh。
- validator 必须拒绝 stale `project_atlas_coverage` claim。

效果目标：

- `post_merge_manifest_refresh_rate=1`
- `stale_manifest_claim_count=0`
- `summary_manifest_atlas_coverage_match_rate=1`

验收：

- `node scripts/test-post-merge-manifest-refresh-v47.mjs`

#### PR-51: Continuation Ranking Hygiene

实现：

- continuation batch 排序必须后置 metadata/config/docs roots：
  - `.chglog`
  - `.devcontainer`
  - `.github`
  - `docs`
  - `proposal`
  - changelog-only roots
  - config-only roots
  - locale/i18n-only roots
- 这些 root 只有在显式请求或具备 entrypoint/contract/data-object/external-dependency 信号时才可进入早期 batch。

效果目标：

- `metadata_root_early_batch_rate=0`
- `business_or_service_signal_next_batch_rate=1` when such modules remain。
- `explicit_metadata_scope_preserved_rate=1`

验收：

- `node scripts/test-continuation-ranking-hygiene-v47.mjs`

#### PR-52: Final Summary Handoff UX

实现：

final summary 必须包含：

- `## Handoff Verdict`
- `whole_project_handoff_reference`
- `whole_project_deep_ready`
- `automated_dispatch`
- `scoped_deep_ready_modules`
- `context_admission_required`
- `blocked_dispatch_modes`
- `## Policy Gate`
- `policy_gate.level`

效果目标：

- `final_answer_handoff_verdict_present_rate=1`
- `final_answer_no_false_whole_project_deep_claim_rate=1`
- `final_answer_next_agent_action_present_rate=1`
- `manifest_allowed_handoff_claims_present_rate=1`

验收：

- `node scripts/test-final-summary-handoff-ux-v47.mjs`

### 8. Validation Commands

```bash
npm run verify:cartographer:v47
```

The command must include:

```bash
npm run verify:cartographer:v46
node scripts/test-handoff-packet-v47.mjs
node scripts/test-dispatch-policy-v47.mjs
node scripts/test-context-admission-contract-v47.mjs
node scripts/test-policy-gate-ux-v47.mjs
node scripts/test-post-merge-manifest-refresh-v47.mjs
node scripts/test-continuation-ranking-hygiene-v47.mjs
node scripts/test-final-summary-handoff-ux-v47.mjs
node scripts/generate-v47-validation-closure-report.mjs --enforce
```

### 9. Completion Criteria

v4.7 is complete only if all are true:

1. `npm run verify:cartographer:v47` passes.
2. `runs/v47-validation-closure-report.json#/open_exception_count = 0`。
3. `project-handoff-packet.json` exists in v4.7 fixtures and real autopilot runs。
4. Quality metric gap does not block scoped readonly/context-admission dispatch。
5. Final summary and manifest coverage match current post-merge `project-atlas.json`。
6. Continuation next batch does not prioritize metadata roots while business/service candidates remain。
7. Final summary clearly distinguishes:
   - whole-project inventory scaffold available。
   - whole-project deep-ready false。
   - scoped deep-ready dispatch allowed。
   - context-admission required。
   - write/fault injection blocked。

