# Project Cartographer Optimization Plan v4.9

## Handoff-First Answer UX and Codex Reply Contract

### 1. Verdict

v4.9 的目标不是继续加深代码索引，而是把 v4.8 已经实现的 `common_handoff_interface_ready` 能力变成更像“交接完成报告”的默认回答体验。

2026-05-29 实测补充结论：只优化 `final-answer-summary.md` 不够。Codex 最终回复仍可能手写成“运行目录 + artifact 列表 + 指标摘要”，从而绕过 v4.9 的 handoff-first 结构。因此 v4.9 的真实完成标准必须同时约束：

1. 机器可审计摘要：`final-answer-summary.md`
2. Codex 可直接回复用户的草稿：`codex-handoff-answer.md`
3. Orchestrator skill 的使用规约：执行者必须优先引用 `codex-handoff-answer.md` 的第一屏结构，而不是自由手写产物清单。

评审结论：9.4 / 10。

通过线：9.2 / 10。

扣分项：

- 0.2：v4.9 主要优化最终回答层，不改变 Project Cartographer 的索引深度能力。
- 0.2：不同用户可能偏好不同摘要长度，因此需要同时提供 compact answer 和 full artifact list。
- 0.1：下游 Agent 自动执行仍不在本计划范围内，只输出可触发的 agent handoff command / next action。
- 0.1：真实大型仓库的“推荐下一批”质量仍依赖现有 ranking heuristic。

### 2. Problem Statement

v4.8 的 sealos 实测已经满足核心工程语义：

- `common_handoff_interface=ready`
- `project-handoff-packet.json` 已生成。
- `automated_dispatch=allowed_with_policy`
- `context_admission_required=true`
- `whole_project_deep_ready=false`
- `Human Gate` 不再主导叙事。

但用户可见回答仍有 5 个体验问题：

1. 回答开头仍像运行报告，缺少一句“地图已完成到可交接接口”的产品化结论。
2. `Ready For Agents` 的 next actions 没有在自然语言回答第一屏显式列出，用户仍需要自己理解哪个 Agent 下一步该怎么接。
3. artifact 清单太长，挤压了更重要的 handoff verdict、dispatch policy、deep-ready scope。
4. “下一批建议”仍只是一句路径列表，没有说明它是 optional continuation，不影响当前 handoff 可用。
5. `final-answer-summary.md` 虽然已经 handoff-first，但 Codex 对话回复如果不受约束，仍会把 artifact 链接放在第一屏，且漏掉三条 Agent route。

v4.9 要解决的是：用户只看最终回答，不打开 JSON，也能知道“现在可以把什么交给哪个 Agent，以及哪些动作仍被禁止”。这里的“最终回答”包括工具生成的 `final-answer-summary.md` 和 Codex 直接发给用户的自然语言回复。

### 3. Target User Experience

用户仍只需要输入：

```text
请用 Project Cartographer Agent 为 <repo> 建立项目地图。
工具项目：<Project-Cartographer-Agent>
```

最终回答第一屏必须是：

```text
已完成到 common_handoff_interface_ready。
project-handoff-packet.json 是灰盒/白盒/黑盒通用交接入口。
automated_dispatch=allowed_with_policy。
可自动交给下游 Agent 做 context-admission + scoped readonly analysis。
全局 full-depth dispatch / write runner / fault injection 仍 blocked。
```

第一屏还必须列出 Agent 路由：

```text
integration-inspector -> context_admission_then_graybox_plan
code-surgeon -> context_admission_then_whitebox_analysis
customer-advocate -> context_admission_then_user_flow_inventory
```

artifact 清单必须降级为“关键 4 个 + 展开清单”，不得占据主结论位置。

Codex 最终回复不得以“运行目录 / 最终摘要 / 交接包 / 项目地图 Atlas / canonical input”这类链接清单开头。可在 handoff verdict 和 agent routes 之后提供关键产物，且第一屏 artifact refs 不超过 4 个。

### 4. Scope

#### In Scope

- 新增 final response compact template。
- 新增 `agent_handoff_commands` 或等价 artifact refs，给出下游 Agent 如何消费 `project-handoff-packet.json`。
- 调整 `render-final-answer-summary.mjs` 的 section 顺序和摘要密度。
- 调整 `validate-final-answer-summary.mjs`，校验自然语言回答的第一屏是否 handoff-first。
- 调整 manifest allowed claims，允许引用 `agent_handoff_commands` 和 `compact_answer_verdict`。
- 新增 v4.9 snapshot 回归，覆盖 sealos-like 大项目回答。
- 新增“artifact list density”指标，防止回答退化成链接堆叠。
- 新增 Codex handoff answer renderer，产出 `codex-handoff-answer.md`，作为对话回复的受控草稿。
- 新增 Codex handoff answer validator，拒绝“artifact list first”的真实回复形态。
- 更新 orchestrator skill：最终回复必须先摘取 `codex-handoff-answer.md` 的 `Compact Handoff Verdict` 和 `Agent Handoff Routes`，再给产物链接。

#### Out of Scope

- 不改变索引深度策略。
- 不默认运行 Integration Inspector / Code Surgeon / Customer Advocate。
- 不自动运行 fault injection。
- 不自动生成写入类 runner。
- 不把 `inventory_only` 模块标为 deep-ready。
- 不删除完整 artifact list，只把它移到后段。

### 5. Answer Contract

#### 5.1 Required First Screen

最终回答前 18 行必须包含：

```text
handoff_status=common_handoff_interface_ready
handoff_packet=project-handoff-packet.json
automated_dispatch=allowed_with_policy
context_admission_required=true
whole_project_deep_ready=false
```

以及至少两个 blocked mode：

```text
global_full_depth_dispatch=blocked
fault_injection_dispatch=blocked
```

#### 5.2 Required Agent Routing Block

最终回答必须包含：

```text
integration-inspector -> context_admission_then_graybox_plan
code-surgeon -> context_admission_then_whitebox_analysis
customer-advocate -> context_admission_then_user_flow_inventory
```

每个路由必须附带：

- input artifact：`project-handoff-packet.json`
- admission：`required`
- allowed mode：`readonly/context-admission`
- blocked modes：`write_runner_dispatch`, `fault_injection_dispatch`

#### 5.3 Artifact Density Rule

第一屏最多列 4 个 artifact：

1. `project-handoff-packet.json`
2. `final-answer-summary.md`
3. `project-atlas.json`
4. `graybox-context-view.json` / `whitebox-context-view.json` 二选一或用 `agent context views`

完整 artifact list 必须放在 `Full Artifact Index` 区块，且不得早于 `Agent Handoff Routes`。

#### 5.4 Optional Continuation Rule

`Next Batch Recommendation` 必须明确标记为：

```text
optional_continuation=true
does_not_block_current_handoff=true
```

如果 `policy_gate.level=audit_only`，不得出现“需要批准后才能使用地图”这类表达。

### 6. Metrics

| Metric | Target | Measurement |
| --- | ---: | --- |
| `compact_handoff_verdict_first_screen_rate` | `1.0` | final answer 前 18 行包含 handoff status、packet、dispatch、context admission、deep-ready boundary |
| `agent_route_first_screen_rate` | `1.0` | Agent 路由在 artifact 长清单之前出现 |
| `agent_route_complete_rate` | `1.0` | 三个 Agent 的 next action、input artifact、allowed mode、blocked modes 均存在 |
| `artifact_density_first_screen_count` | `<=4` | 第一屏 artifact 链接/refs 数量不超过 4 |
| `full_artifact_index_preserved_rate` | `1.0` | 完整 artifact list 仍在后段可审计 |
| `optional_continuation_disclosure_rate` | `1.0` | next batch 明确 optional 且不阻断当前 handoff |
| `audit_only_manual_blocking_wording_rate` | `0.0` | audit-only 场景不得要求人工批准后才能使用地图 |
| `manifest_allowed_compact_answer_claims_rate` | `1.0` | compact verdict 中所有 claim 都来自 manifest allowed claims |
| `sealos_v49_answer_snapshot_pass_rate` | `1.0` | sealos-like 回答 snapshot 通过 |
| `codex_reply_handoff_first_rate` | `1.0` | `codex-handoff-answer.md` 第一屏包含 compact verdict 和 agent routes |
| `codex_reply_artifact_list_first_rate` | `0.0` | Codex 可回复草稿不得以 artifact 链接清单开头 |
| `codex_reply_agent_route_coverage_rate` | `1.0` | Codex 可回复草稿包含三个 Agent route 及 input/admission/mode/boundary |

### 7. PR Plan

#### PR-61: Compact Answer Verdict

实现：

- 在 `project-handoff-packet.json` 增加 `compact_answer_verdict`。
- 字段包括：
  - `handoff_status`
  - `handoff_packet_ref`
  - `automated_dispatch`
  - `context_admission_required`
  - `whole_project_deep_ready`
  - `blocked_dispatch_modes`
  - `summary_sentence`

效果目标：

- `compact_handoff_verdict_first_screen_rate=1`
- `manifest_allowed_compact_answer_claims_rate=1`
- `false_whole_project_deep_ready_claim_count=0`

验收：

```bash
node scripts/test-compact-answer-verdict-v49.mjs
```

#### PR-62: Agent Handoff Routes

实现：

- 在 `project-handoff-packet.json` 增加 `agent_handoff_routes`。
- 每个 route 必须包含：
  - `consumer_agent`
  - `next_action`
  - `primary_input_ref`
  - `context_view_ref`
  - `admission_required`
  - `allowed_modes`
  - `blocked_modes`
  - `handoff_prompt_seed`

效果目标：

- `agent_route_complete_rate=1`
- `graybox_route_present_rate=1`
- `whitebox_route_present_rate=1`
- `customer_advocate_route_present_rate=1`

验收：

```bash
node scripts/test-agent-handoff-routes-v49.mjs
```

#### PR-63: Handoff-First Natural Language Template

实现：

- 调整 `render-final-answer-summary.mjs`：
  - `Compact Handoff Verdict`
  - `Agent Handoff Routes`
  - `Coverage Snapshot`
  - `Limits`
  - `Optional Continuation`
  - `Full Artifact Index`
- `Key Handoff Artifacts` 保留，但不得早于 Agent routes。

效果目标：

- `agent_route_first_screen_rate=1`
- `artifact_density_first_screen_count<=4`
- `full_artifact_index_preserved_rate=1`

验收：

```bash
node scripts/test-handoff-first-answer-template-v49.mjs
```

#### PR-64: Final Answer Density Validator

实现：

- 在 `validate-final-answer-summary.mjs` 增加密度校验：
  - 第一屏最多 4 个 artifact refs。
  - 第一屏必须有 agent routes。
  - artifact list 必须在 `Full Artifact Index`。
- 保留 v4.8 manifest-only 约束。

效果目标：

- `artifact_density_first_screen_count<=4`
- `artifact_list_before_routes_rate=0`
- `unmanifested_compact_claim_count=0`

验收：

```bash
node scripts/test-final-answer-density-v49.mjs
```

#### PR-65: Optional Continuation Semantics

实现：

- 在 summary 的 `Optional Continuation` 中输出：
  - `optional_continuation=true`
  - `does_not_block_current_handoff=true`
  - `next_batch_paths`
  - `why_next`
- `Human Gate` audit-only 和 next batch recommendation 均不得覆盖 handoff ready 主结论。

效果目标：

- `optional_continuation_disclosure_rate=1`
- `next_batch_blocks_current_handoff_wording_rate=0`
- `audit_only_manual_blocking_wording_rate=0`

验收：

```bash
node scripts/test-optional-continuation-v49.mjs
```

#### PR-66: v4.9 Sealos Answer Snapshot

实现：

- 新增 sealos-like snapshot，断言：
  - 第一屏 handoff compact。
  - agent routes 在 artifact list 前。
  - `project-handoff-packet.json` 是主入口。
  - `automated_dispatch=allowed_with_policy` 明确。
  - next batch 是 optional continuation。
  - full artifact index 存在。

效果目标：

- `sealos_v49_answer_snapshot_pass_rate=1`
- `sealos_answer_user_action_clarity_score>=0.92`

验收：

```bash
node scripts/test-sealos-answer-snapshot-v49.mjs
```

#### PR-67: Codex Reply Handoff Contract

实现：

- 新增 `scripts/render-codex-handoff-answer.mjs <run-dir>`。
- 输出 `codex-handoff-answer.md`，作为 Codex 对话最终回复的推荐草稿。
- 该草稿必须：
  - 第一屏先输出 compact handoff verdict。
  - 紧跟三条 Agent route。
  - 明确 `project-handoff-packet.json` 是通用入口。
  - 明确 `global_full_depth_dispatch`、`write_runner_dispatch`、`fault_injection_dispatch` blocked。
  - 明确 next batch 是 optional continuation。
  - 第一屏 artifact refs 不超过 4 个。
  - 不得以“运行目录/最终摘要/交接包/Atlas/canonical input”链接清单开头。

效果目标：

- `codex_reply_handoff_first_rate=1`
- `codex_reply_artifact_list_first_rate=0`
- `codex_reply_agent_route_coverage_rate=1`

验收：

```bash
node scripts/test-codex-handoff-answer-v49.mjs
```

#### PR-68: Orchestrator Skill Reply Discipline

实现：

- 更新 `skills/orchestrator/SKILL.md`：
  - Autopilot 完成后必须渲染并校验 `codex-handoff-answer.md`。
  - Codex 给用户的最终回答必须优先复述 `codex-handoff-answer.md` 的第一屏。
  - 不得在 Agent routes 之前列长 artifact 清单。
  - 若需要精简，保留 compact verdict、Agent routes、边界和 optional continuation，删减产物列表。

效果目标：

- `orchestrator_reply_contract_documented_rate=1`
- `manual_reply_drift_guard_rate=1`

验收：

```bash
node scripts/test-orchestrator-reply-contract-v49.mjs
```

### 8. Dependency Order

必须按以下顺序实现：

1. PR-61：先产出 compact verdict 的结构化来源。
2. PR-62：再产出 agent handoff routes。
3. PR-63：调整自然语言模板。
4. PR-64：加 validator，防止回答退化。
5. PR-65：补 optional continuation 语义。
6. PR-66：用 sealos-like snapshot 收口。
7. PR-67：新增 Codex 可回复草稿与校验器，解决真实对话回复漂移。
8. PR-68：更新 orchestrator skill，把 Codex 回复规约写入使用入口。

不得先改自然语言模板，否则会出现 summary 引用未被 manifest 允许的字段。

### 9. Validation Commands

新增聚合命令：

```bash
npm run verify:cartographer:v49
```

必须展开为：

```bash
npm run verify:cartographer:v48
node scripts/test-compact-answer-verdict-v49.mjs
node scripts/test-agent-handoff-routes-v49.mjs
node scripts/test-handoff-first-answer-template-v49.mjs
node scripts/test-final-answer-density-v49.mjs
node scripts/test-optional-continuation-v49.mjs
node scripts/test-sealos-answer-snapshot-v49.mjs
node scripts/test-codex-handoff-answer-v49.mjs
node scripts/test-orchestrator-reply-contract-v49.mjs
node scripts/generate-v49-validation-closure-report.mjs --enforce
```

### 10. Completion Criteria

v4.9 只有在以下条件全部满足时才算完成：

1. `npm run verify:cartographer:v49` 通过。
2. `runs/v49-validation-closure-report.json#/open_exception_count = 0`。
3. 最终回答第一屏包含 compact handoff verdict。
4. `project-handoff-packet.json` 被明确表述为灰盒/白盒/黑盒通用入口。
5. 三个 Agent route 均在完整 artifact list 之前出现。
6. artifact 长清单不占据第一屏。
7. `automated_dispatch=allowed_with_policy` 仍在第一屏。
8. `context_admission_required=true` 仍在第一屏。
9. `Next Batch Recommendation` 被标记为 optional，不阻断当前 handoff。
10. `codex-handoff-answer.md` 存在且通过校验。
11. Orchestrator skill 明确要求最终回复优先使用 `codex-handoff-answer.md`。
12. v4.8 所有约束继续通过。

### 11. Self Review

| Dimension | Score | Reason |
| --- | ---: | --- |
| Clarity | 9.4 | 明确聚焦最终回答 UX，不再混入索引深度目标。 |
| Measurability | 9.3 | 每个优化点都有 metric，尤其加入 artifact density 和 route ordering。 |
| Executability | 9.4 | PR-61 到 PR-66 有改动对象、顺序、验收脚本和完成标准。 |
| User Experience Fit | 9.5 | 直接解决“回答像运行报告、下一步不够显性、artifact 清单过长”的实测问题。 |
| Safety Boundary | 9.4 | 保留 context-admission、blocked modes、manifest-only claims，不扩大执行权限。 |

综合评分：9.4 / 10。

### 12. Expected Result After v4.9

用户再次问：

```text
请用 Project Cartographer Agent 为 /Users/yangxianghao/Desktop/work_space/sealos-works/sealos 建立项目地图。
```

期望回答第一屏变成：

```text
已完成到 common_handoff_interface_ready。
主交接包：project-handoff-packet.json。
automated_dispatch=allowed_with_policy，context_admission_required=true。
可交给：
- Integration Inspector -> context_admission_then_graybox_plan
- Code Surgeon -> context_admission_then_whitebox_analysis
- Customer Advocate -> context_admission_then_user_flow_inventory
全局 full-depth dispatch / write runner / fault injection 仍 blocked。
下一批扫描是 optional continuation，不影响当前 handoff 可用。
```

这版完成后，Project Cartographer 的默认回答就不只是“建图产物列表”，而是一个可直接交给下游 Agent 的 handoff report。
