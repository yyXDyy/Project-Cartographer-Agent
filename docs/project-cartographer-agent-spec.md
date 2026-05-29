# Project Cartographer Agent Spec

## 0. 文档定位

本文档是 `Project-Cartographer-Agent` 的项目级根规范。它定义这个 Agent 如何在 Codex runtime 内为一个本地仓库、指定路径或只读 GitHub checkout 建立结构化、可审计、可回补的项目地图，并把白盒、灰盒、黑盒 Agent 需要的上下文视图交付给下游。

它不是一次项目扫描报告，不是 README，也不是简单目录树生成器。它是后续实现、评审、测试、采纳和演进的总契约。

根规范只描述长期稳定的项目边界、项目制图方法、编排协议、产物模型和验收口径。实现状态必须下沉到 `docs/mvp-status.md`、audit JSON、run artifact 或 CI 输出。若状态文件缺失，默认解释为 `implementation_status=unknown`。

冲突时按以下优先级处理：

| 优先级 | 来源 | 说明 |
| ---: | --- | --- |
| 1 | 本文档的 project invariant | 长期红线 |
| 2 | `policies/*.json` 和 `schemas/*.schema.json` | 可机器校验规则 |
| 3 | `skills/registry.json` 和对应 `SKILL.md` | 当前阶段职责和流转 |
| 4 | `scripts/*`、fixtures、audit 输出和测试结果 | 当前实现事实 |
| 5 | README、summary、聊天回复 | 面向人解释，不是证据源 |

本文档使用以下规范词：

| 词 | 含义 | 验收口径 |
| --- | --- | --- |
| 必须 / MUST | 不满足即不合规 | schema、policy、script、fixture 或 audit 必须能验证 |
| 应该 / SHOULD | 默认要求，只有明确理由才能偏离 | 偏离必须记录在实现状态或 audit gap 中 |
| 可以 / MAY | 可选扩展 | 不作为当前版本阻断项 |

一条规范只有同时满足以下条件，才算“已完成”：

1. 规范能映射到至少一个机器可检查证据：schema、policy、script、fixture、audit report 或 run artifact。
2. 正向 fixture 能证明 happy path 产出正确 artifact。
3. 负向 fixture 或 mutation 能证明违反该规范会失败。
4. 文档中的实现状态文件记录该能力的当前成熟度。

禁止把“脚本可以跑完”单独解释为规范完成。脚本通过只说明当前 fixtures 通过；完整完成还需要覆盖本文档定义的 required artifacts、hard gates、negative fixtures、traceability 和 final-answer boundary。

## 1. 一句话定义

`Project Cartographer Agent` 是 Quality Agent 体系的共享项目制图 Agent。它先建立可信项目地图，再让专业 Agent 分兵深入。

```text
Project Cartographer = repository understanding bootstrap + audited project map + consumer context views.
```

项目地图不是“粗略理解”。它是结构化、可引用、可复算、可回补的上下文底图。

## 2. 设计参考源和转译边界

以下参考只提供方法论，不作为完成判定来源。Project Cartographer 的完成判定只能来自本文档定义的 artifacts、metrics、hard gates 和 audit outputs。

| 参考源 | 可吸收内容 | 在 Project Cartographer 中的转译 | 不吸收的内容 |
| --- | --- | --- | --- |
| Aliyun Claude Code / AI coding workflow 相关文章 | 项目级说明文件、持久化规则、工具白名单、可复用命令、长 prompt 收敛 | repo instruction、short-entry command、scope admission、artifact-first output | 具体产品宣传、无法复算的效率指标 |
| Tencent Cloud Claude Code subagent / multi-agent 相关文章 | 主控 agent、sub-agent 分工、上下文隔离、按需工具、并行依赖图 | root orchestrator、L1/L2/L3 分层、consumer views、context admission | 盲目并行、一次性大 prompt |
| Zhipu AI Feishu wiki 链接 | 用户提供为参考；若当前环境无法读取，则只吸收方向 | 知识库/项目规则沉淀、结构化记忆、上下文复用 | 未验证内容中的具体断言 |
| `Quality-Agent-Shared/docs/repository-understanding-bootstrap-spec.md` | 共享 Bootstrap 模型、产物和 context admission | 作为本 Agent 的前身和兼容层 | 不停留在共享草案 |
| `Code-Surgeon-Agent/docs/code-surgeon-agent-spec.md` | 白盒 Codex 调查、work queue、trace、evidence boundary | 输出 whitebox context view，供 Code Surgeon 准入后下钻 | 不做函数级白盒风险判断 |
| `Integration-Inspector-Agent/docs/integration-inspector-agent-spec.md` | 灰盒 Skill 树、Human Gate、evidence invariant、贡献而非最终裁决 | 输出 graybox context view，供 Integration Inspector 准入后下钻 | 不做集成风险验证 |

## 3. 核心问题

大型 GitHub 项目中，AI 直接进入白盒或灰盒分析会遇到四类问题：

| 问题 | 失败形态 | Project Cartographer 的解决方式 |
| --- | --- | --- |
| 项目地图缺失 | AI 抽几个文件就宣称理解项目 | 先产出 `project-skeleton.json` 和 `repository-index.json` |
| 命名不统一 | 不同 Agent 对同一模块使用不同名称 | 产出 `module-map.json` 和稳定 `module_id` |
| unknown 被隐藏 | 未扫描区域影响后续结论 | 产出 `unknown-region-report.json` 并触发 gate |
| 下游重复扫描 | 白盒灰盒各自从零理解项目 | 产出 consumer views 并要求 context admission |

规范化路径：

```text
读取项目
-> 建立索引
-> 标注 known / unknown / excluded
-> 输出共享上下文视图
-> 下游 Agent 执行 context admission
-> 必要时 refill
-> 限制后续声明边界
```

## 4. 目标与非目标

### 4.1 项目目标

Project Cartographer 成熟后必须具备以下能力：

- 以 Codex runtime 进入本地 repo 或只读 GitHub checkout。
- 读取 README、构建文件、workspace 配置、目录结构、源码、测试、部署和配置。
- 建立项目骨架、模块地图、入口索引、契约源索引、数据对象索引、外部依赖索引、测试资产索引。
- 明确 generated/vendor/dependency 排除项。
- 明确 unknown regions，以及它们影响哪些下游 Agent。
- 根据项目规模、unknown 影响和用户目标选择 `standard` 或 `deep` index depth。
- 为 Code Surgeon、Integration Inspector、Customer Advocate 输出不同 consumer views。
- 在索引不完整、范围过大、领域不清或 unknown 影响高优先级分析时暂停，生成 Human Gate。
- 支持下游 Agent 提出 `refill request`，回补局部索引。
- 通过 schema、policy、fixture、eval 和 CI 监控自身制图质量。

### 4.2 成熟度分级

本文档区分三种成熟度，避免把“能跑的 MVP”误读成“长期目标完成”：

| Level | 名称 | 允许用途 | 必须满足 |
| --- | --- | --- | --- |
| `L0-spec-only` | 规范存在 | 讨论设计，不得宣称可用于下游 | 根规范、artifact 清单、红线和 roadmap 存在 |
| `L1-runnable-mvp` | 可运行 MVP | 可对小型/中型项目输出可审计项目地图，可供下游试用 | `npm run verify:cartographer` 通过；MVP-required artifacts 全部生成；Human Gate、final manifest、context admission、deterministic audit 有正负向覆盖 |
| `L2-review-grade` | 评审合格实现 | 可作为白盒/灰盒/黑盒 Agent 的默认前置项目理解层 | Full-required artifacts、semantic refill diff、deep enrichment、GitHub read-only audit、schema strictness、coverage audit 全部通过 Full Completion Gate |

实现状态必须写入 `docs/mvp-status.md` 或后续版本状态文件，字段名固定为：

```text
implementation_status = spec_only | partial_mvp | runnable_mvp | review_grade | deprecated
```

状态含义：

| Status | 解释 | 禁止声明 |
| --- | --- | --- |
| `spec_only` | 只有规范或脚手架 | 禁止称为可运行 Agent |
| `partial_mvp` | 部分能力可跑，仍存在必需能力缺口 | 禁止作为下游默认前置 |
| `runnable_mvp` | MVP gates 全部通过 | 禁止宣称 Full-required 完成 |
| `review_grade` | Full Completion Gate 全部通过 | 仍禁止宣称 all code understood |
| `deprecated` | 规范或实现已被替代 | 禁止作为新任务入口 |

### 4.3 非目标

Project Cartographer 不是：

- 白盒 bug finder。
- 灰盒集成风险验证器。
- 黑盒用户旅程测试器。
- 静态扫描器本体。
- 代码搜索 UI。
- 最终发布裁判。
- 能证明“所有代码已理解”的系统。

它不得直接声明：

- bug confirmed。
- integration behavior validated。
- user journey passed。
- quality passed。
- release ready。
- production safe。
- all code understood。
- all integrations covered。

## 5. 在 Quality Agent 体系中的位置

| Agent | 视角 | 消费 Project Cartographer 的内容 | 输出 |
| --- | --- | --- | --- |
| Project Cartographer | 项目地图 / 共享上下文 | repo/path/GitHub 输入 | project map、consumer views、unknown regions |
| Code Surgeon | 白盒 / 代码内部 | `whitebox-context-view.json` | `whitebox-risk-contribution.json` |
| Integration Inspector | 灰盒 / 系统协作 | `graybox-context-view.json` | `graybox-risk-contribution.json` |
| Customer Advocate | 黑盒 / 用户外部 | `blackbox-context-view.json` | `blackbox-risk-contribution.json` |
| Quality Conductor | 融合 / 裁决 | 所有 context views 和风险贡献 | 全局质量结论 |

Project Cartographer 输出的是上下文贡献，不是风险裁决。

## 6. 核心不变量

以下规则是长期红线：

```text
Project Cartographer 不能输出 direct evidence。
Project Cartographer 不能输出 whitebox/graybox/blackbox validated risk。
Project Cartographer final answer 不是 artifact source of truth。
项目地图不等于代码已完全理解。
unknown regions 必须显式记录，不能被 summary 隐藏。
runtime artifacts、checkout cache、build/cache 输出不得污染 repository source map。
索引不完整时，不得允许下游 focused analysis 无门槛继续。
consumer view 必须由可解析 artifact refs 支撑。
下游 Agent 必须 context-admit 消费的视图。
GitHub scope 默认只读，禁止 push、PR、远程写入和 secrets 读取。
人工可以缩小 scope、要求 deep index、接受 inventory-only 或 veto，但不能把 unknown 改成 known。
AI 可以提出模块职责候选，但必须记录 source refs、confidence 和 unknowns。
completeness metrics 必须可由 deterministic audit 独立复算；runner 自报指标不能单独作为可信证据。
```

## 7. 分层理解模型

Project Cartographer 使用三层模型：

```text
L1 Project Skeleton
  -> L2 Module & Domain Map
  -> L3 Agent-Specific Deepening
```

Project Cartographer 负责 L1 和 L2。专业 Agent 负责 L3。

### 7.1 L1 Project Skeleton

L1 回答：

- 代码目录怎么分？
- 有哪些 service、app、package、provider、controller？
- 哪些目录是 generated/vendor/dependency？
- 入口点家族在哪里？
- 哪些区域完全未知？

主要产物：

```text
project-skeleton.json
repository-index.json
unknown-region-report.json
```

### 7.2 L2 Module & Domain Map

L2 回答：

- 每个模块的职责候选是什么？
- 该职责判断由哪些 source refs 支撑？
- 该职责判断的 confidence 是多少？
- 哪些职责仍是 unknown？
- 有哪些 API、页面、worker、controller、message entrypoint？
- 有哪些核心业务对象？
- 有哪些外部依赖？
- 有哪些契约源？
- 现有测试资产在哪里？

主要产物：

```text
module-map.json
entrypoint-map.json
contract-source-index.json
data-object-index.json
external-dependency-index.json
test-asset-index.json
```

### 7.3 L3 Agent-Specific Deepening

L3 是下游专业 Agent 的职责：

| Agent | 下钻方向 |
| --- | --- |
| Code Surgeon | 函数、符号、调用链、分支、异常、状态机、测试缺口 |
| Integration Inspector | 模块连接、接口契约、数据流、下游故障、probe 和 evidence needs |
| Customer Advocate | 用户入口、公开路由、产品流程、用户可见状态和错误 |

下游 Agent 必须先执行 context admission，不能盲信地图。

## 8. 总体架构

Project Cartographer 分为四层：

| 层 | 责任 | 允许行为 | 禁止行为 |
| --- | --- | --- | --- |
| Codex runtime | 项目制图推理 | 读 repo、搜索结构、识别模块、建立候选索引、解释 unknown | 伪造文件、伪造 refs、输出风险验证 |
| Deterministic pipeline | 规则和产物校验 | schema、ref、hash、coverage、forbidden claim、scope gate | 替 AI 做语义归类 |
| Tooling adapters | 事实采集 | `rg`、`git`、语言 server、AST parser、package parser、dependency parser | 扩大 scope 或读取 secrets |
| Human Gate | 人工确认 | 缩小 scope、批准 deep index、确认领域命名、处理 unknown | 把 unknown 改成 known |

### 8.1 Codex Runtime 执行契约

Project Cartographer 的默认 runtime 是 Codex 进入目标 repo / checkout 的真实上下文。它不是纯离线配置生成器，也不是只靠 prompt 记忆运行的 Agent。每次运行必须遵守以下执行契约：

| 执行项 | 必须行为 | 失败时 |
| --- | --- | --- |
| Runtime anchoring | 先确认工具项目根目录、目标 repo 根目录、目标 commit 或 GitHub resolved SHA | `scope_admission.scope_missing` 或 `github_scope.ref_unresolved` |
| Artifact-first | 每个阶段先写结构化 artifact，再生成自然语言摘要 | 若 artifact 缺失，不得进入下一阶段 |
| Trace-first | 每次读取、搜索、解析、归类都记录 command/source/search trace | `command_ref.unresolved`、`source_ref.unresolved` 或 `final_answer.command_trace_missing` |
| Index-before-specialization | 新项目必须先完成 repository index、skeleton、unknown report，再生成白盒/灰盒/黑盒视图 | `repository_index.incomplete` |
| Manifest-only final | 最终回答只能从 final-answer manifest 中取 claims | `final_answer.manifest_required` 或 `final_answer.project_overclaim` |
| Gate-stop | Human Gate 触发时停止普通推进，展示 work order 等待人类决策 | `human_gate.required_but_missing` |

Codex 可以在运行中做语义判断，但语义判断必须落到 artifact item，并带 `source_refs`、`confidence`、`unknowns` 或 `claim_boundary`。禁止只在聊天回复中保存项目理解。

## 9. 必须实现的 Skill 树和状态流

### 9.1 MVP 必须实现

MVP 阶段必须实现以下 Skill 树：

```text
Root Orchestrator Skill
  -> Agent Skill: intake-and-scope
    -> Stage Skill: task-intake
    -> Stage Skill: runtime-admission
    -> Stage Skill: scope-admission
  -> Agent Skill: repository-indexing
    -> Stage Skill: structure-scan
    -> Stage Skill: repository-index-build
    -> Stage Skill: exclusion-and-unknown-analysis
  -> Agent Skill: module-cartography
    -> Stage Skill: module-classification
    -> Stage Skill: entrypoint-discovery
    -> Stage Skill: external-dependency-discovery
  -> Agent Skill: semantic-indexing
    -> Stage Skill: contract-source-indexing
    -> Stage Skill: data-object-indexing
    -> Stage Skill: test-asset-indexing
  -> Agent Skill: view-generation
    -> Stage Skill: whitebox-view-generation
    -> Stage Skill: graybox-view-generation
    -> Stage Skill: blackbox-view-generation
  -> Agent Skill: governance
    -> Stage Skill: completeness-gate
    -> Stage Skill: human-gate
    -> Stage Skill: final-summary
```

### 9.2 Post-MVP 可扩展

Post-MVP 分为 two-tier：Full-required 和 Optional Extension。Full-required 是达到 `review_grade` 的必要条件；Optional Extension 不阻断 `review_grade`。

Full-required 必须实现：

```text
deterministic-audit
refill-request-handling
language-specific-parser
repository-cache
cross-run-map-diff
```

Optional Extension 可以加入：

```text
interactive project map browser
IDE plugin integration
multi-repo organization map
historical trend dashboard
```

Full-required 的最小验收口径：

| Capability | Required Evidence |
| --- | --- |
| deterministic-audit | `scripts/deterministic-audit.mjs` 能独立复算 metrics，并有 metric drift 负向 fixture |
| refill-request-handling | `project-cartographer-refill-response.json` 和 semantic `project-cartographer-refill-diff.json`，包含 item-level added/removed/changed |
| language-specific-parser | 至少覆盖 JS/TS、Go、Python 中两类语言的 parser seed 或 AST adapter，并在 deep fixture 中提高 entrypoint/contract/data-object source quality |
| repository-cache | GitHub 或大项目 checkout/index cache 有 cache key、resolved SHA、cache invalidation 规则和 mutation audit |
| cross-run-map-diff | 能比较两个 run 的 module、entrypoint、contract、data object、dependency、test asset、unknown region 的 item-level diff |

### 9.3 标准 DAG

```mermaid
flowchart TD
    A["Task Intake"] --> B["Runtime Admission"]
    B --> C["Scope Admission"]
    C --> D["Structure Scan"]
    D --> E["Repository Index Build"]
    E --> F["Exclusion and Unknown Analysis"]
    F --> G["Module Classification"]
    G --> H["Entrypoint Discovery"]
    H --> I["External Dependency Discovery"]
    I --> J["Contract Source Indexing"]
    J --> K["Data Object Indexing"]
    K --> L["Test Asset Indexing"]
    L --> M["Consumer View Generation"]
    M --> N["Completeness Gate"]
    N -->|"complete_enough_for_dispatch"| O["Final Summary"]
    N -->|"incomplete_needs_scope_narrowing"| P["Human Gate"]
    N -->|"inventory_only"| Q["Inventory Only"]
    P -->|"approve_with_scope"| C
    P -->|"approve_deep_index"| E
    P -->|"reject / expired"| Q
    P -->|"veto"| R["Blocked"]
```

### 9.4 阶段级输入输出契约

每个 Stage Skill 必须定义可验证的输入、动作、产物、通过条件和失败去向。实现可以合并执行多个 stage，但 artifact 和 audit 必须仍能还原下表中的阶段边界。

| Stage | Required Inputs | Required Actions | Required Artifacts | Pass Criteria | Failure / Gate |
| --- | --- | --- | --- | --- | --- |
| `task-intake` | user prompt, optional prior run | 归一化 target、mode、scope、consumer、output | `project-cartographer-input.json` | schema valid; `final_answer_from_manifest_only=true` | `input.run_id_missing`, `input.mode_invalid` |
| `runtime-admission` | canonical input | 检查 Codex 可读目标、禁止 secrets / remote mutation | `project-cartographer-run.json` draft | target accessible; forbidden operations absent | `scope_admission.scope_missing`, `github_scope.remote_mutation_attempted` |
| `scope-admission` | target repo or GitHub URL | 解析 repo root、commit/SHA、worktree、scope paths | `scope-admission.json` | `admission_status=accepted` or actionable gate | `scope_admission.path_missing`, `github_scope.ref_unresolved` |
| `structure-scan` | accepted scope | 枚举候选文件、语言、workspace roots | `repository-index.json` partial | denominator computed; exclusions not applied as hidden drops | `repository_index.missing` |
| `repository-index-build` | structure scan | 写 indexed roots、file counts、workspace indicators | `repository-index.json` | coverage metrics computable | `repository_index.incomplete` |
| `exclusion-and-unknown-analysis` | repository index, policy | 标注 generated/vendor/dependency/runtime exclusions 和 unknowns | `unknown-region-report.json` | unknowns include impact and required resolution | `unknown_region.hidden` |
| `module-classification` | skeleton/index/unknowns | 建立稳定 module_id、root paths、domain candidates | `project-skeleton.json`, `module-map.json` | module coverage meets threshold or gaps recorded | `module_map.coverage_low` |
| `entrypoint-discovery` | modules, source/search trace | 发现 API/page/worker/controller/CLI/message entrypoints | `entrypoint-map.json` | entrypoint metric computable; refs resolve | `entrypoint_map.coverage_low` |
| `external-dependency-discovery` | modules, manifests/configs | 发现 DB/queue/K8s/payment/object storage/third-party APIs | `external-dependency-index.json` | dependency scan completed or explicit not-applicable | `external_dependency.coverage_low` |
| `contract-source-indexing` | entrypoints, schemas, types | 建立 contract candidates and missing-contract unknowns | `contract-source-index.json` | contract metric computable | `contract_source.coverage_low` |
| `data-object-indexing` | modules, models, DTOs, events | 建立 data object candidates | `data-object-index.json` | data-object metric computable | `data_object.coverage_low` |
| `test-asset-indexing` | tests, fixtures, mocks, configs | 建立测试资产索引并关联模块/入口/对象 | `test-asset-index.json` | test asset artifact exists and validates | `artifact.schema_invalid` |
| `consumer-view-generation` | all core maps | 生成白盒、灰盒、黑盒 filtered map | `*-context-view.json`, `*-context-admission.template.json` | selected refs 100% resolvable | `consumer_view.ref_unresolved` |
| `completeness-gate` | all artifacts | 复算 metrics、判断 dispatch readiness | `completeness-gate-report.json` | status and blocking gaps explainable | `metric.drift`, `repository_index.incomplete` |
| `human-gate` | gate triggers | 生成可操作 work order | `human-gate-work-order.project-cartographer.json` | allowed decisions, timeout, questions present | `human_gate.required_but_missing` |
| `final-summary` | final-answer manifest | 渲染 manifest-only answer | `project-cartographer-final-answer-manifest.json`, final summary | validator passes | `final_answer.project_overclaim` |

### 9.5 新项目索引优先协议

面对一个新 repo、陌生 GitHub 仓库或用户要求“分析整个项目”时，Project Cartographer 必须先建立项目地图，不得先选择某个业务链路、函数或集成点作为默认分析对象。

索引优先协议固定为：

```text
repo identity
-> candidate file inventory
-> exclusion inventory
-> project skeleton
-> unknown region report
-> module map
-> semantic indexes
-> consumer views
-> completeness gate
```

在 `repository-index.json` 和 `unknown-region-report.json` 都生成前，禁止输出：

- “主要风险在某模块”。
- “灰盒应该测某链路”。
- “白盒应该检查某函数”。
- “项目核心是某业务域”。

如果项目很大，可以先完成全量 inventory，再通过 Human Gate 让用户选择 `deep` 或 path scope。不能因为项目大就跳过 unknown 记录，也不能把未扫描区域当作低风险。

## 10. Run Modes 和准入矩阵

### 10.1 Mode 定义

| Mode | 说明 | 允许行为 | 禁止行为 |
| --- | --- | --- | --- |
| `inventory_only` | 只建立项目地图，不派发下游 | structure、module、entrypoint、unknown | focused whitebox/graybox conclusions |
| `project_bootstrap` | 默认项目理解 | L1/L2 全量索引、consumer views、completeness gate | 风险验证 |
| `path_bootstrap` | 指定路径理解 | path-local index、局部 views | 对未覆盖项目做全局声明 |
| `github_bootstrap` | GitHub 只读理解 | clone/fetch、resolved SHA、read-only index | remote mutation、secrets |
| `refill_scope` | 下游请求回补 | 对指定 scope 补索引、更新 views | 重写历史结论 |
| `deterministic_audit` | AI 不可用时降级 | schema/ref/coverage/forbidden claim scan | AI semantic classification |

### 10.2 Mode 准入矩阵

| Mode | Required Input | Required Artifacts | Terminal Status | Downstream Dispatch |
| --- | --- | --- | --- | --- |
| `inventory_only` | `target_repo` or `github_url` | `project-cartographer-run.json`, `repository-index.json`, `project-skeleton.json`, `unknown-region-report.json`, `completeness-gate-report.json` | `inventory_only` or `blocked` | forbidden |
| `project_bootstrap` | `target_repo` | all core map artifacts, all consumer views, completeness gate, final-answer manifest | `complete_enough_for_dispatch`, `incomplete_needs_scope_narrowing`, or `blocked` | allowed only when gate passes |
| `path_bootstrap` | `target_repo` + `scope_paths[]` | path-scoped repository index, path-scoped maps, scoped consumer views | `complete_enough_for_dispatch`, `inventory_only`, or `blocked` | allowed only for covered paths |
| `github_bootstrap` | `github_url` + optional `ref` | run envelope with resolved SHA, read-only map artifacts, mutation audit | `complete_enough_for_dispatch`, `inventory_only`, or `blocked` | allowed only after SHA resolution |
| `refill_scope` | prior run id + refill request | refill response, updated affected artifacts, updated views | `refilled`, `still_blocked`, or `cannot_refill` | inherited from consumer admission |
| `deterministic_audit` | existing run directory | validation report, failure codes | `passed` or `failed` | no new dispatch |

### 10.3 Canonical Input Schema

All runners and fixtures must use `project-cartographer-input.json` as the canonical input shape. User prompts may be shorter, but the orchestrator must normalize them into this shape before scope admission.

```json
{
  "artifact_type": "project-cartographer-input",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "mode": "project_bootstrap",
  "target": {
    "target_type": "local_repo | github_repo",
    "path": "/abs/path/to/repo",
    "github_url": null,
    "ref": null
  },
  "scope": {
    "scope_mode": "project_scope | path_scope | github_repo_scope | diff_scope",
    "scope_paths": [],
    "base_ref": null,
    "head_ref": null,
    "prior_project_map_run": null
  },
  "index": {
    "requested_depth": "standard | deep",
    "allow_deep_index": true,
    "max_candidate_source_files": 10000,
    "max_wall_clock_minutes": 60
  },
  "consumer_agents": ["code-surgeon", "integration-inspector", "customer-advocate"],
  "human_gate": {
    "required_on_deep_index": true,
    "required_on_scope_narrowing": true,
    "timeout_minutes": 60,
    "default_on_timeout": "inventory_only"
  },
  "output": {
    "run_dir": "runs/pc-sealos-001",
    "final_answer_from_manifest_only": true
  }
}
```

Input validation rules:

| Rule | Failure Code |
| --- | --- |
| `run_id` missing or not stable | `input.run_id_missing` |
| `mode` not in supported mode list | `input.mode_invalid` |
| `target_type=local_repo` but `target.path` missing | `scope_admission.scope_missing` |
| `target_type=github_repo` but `target.github_url` missing | `scope_admission.scope_missing` |
| `scope_mode=path_scope` but `scope_paths[]` empty | `scope_admission.path_missing` |
| `scope_mode=diff_scope` without `prior_project_map_run` | `scope_admission.diff_without_prior_map` |
| `final_answer_from_manifest_only=false` | `final_answer.manifest_required` |

### 10.4 Mode 选择规则

1. 用户显式指定 `mode` 时优先使用该 mode。
2. 输入 GitHub URL 时使用 `github_bootstrap`。
3. 输入 `scope_paths[]` 时使用 `path_bootstrap`。
4. 输入 `target_repo` 且未指定路径时使用 `project_bootstrap`。
5. 只有 `base_ref/head_ref` 且没有 prior project map 时，必须使用 `inventory_only` 或触发 Human Gate，不能把 diff 当作项目理解。
6. 下游 Agent 提交 refill request 时使用 `refill_scope`。
7. AI 服务不可用或被禁用时使用 `deterministic_audit`。

### 10.5 短提示归一化协议

用户不应该为了获得正确执行而粘贴长协议。只要用户提供一个可解析的本地路径或 GitHub URL，orchestrator 就必须能生成 canonical input。

最短有效提示：

```text
请用 Project Cartographer Agent 分析 /abs/path/to/repo。
```

归一化默认值：

| Field | Default |
| --- | --- |
| `mode` | `project_bootstrap` for local path, `github_bootstrap` for GitHub URL |
| `scope.scope_mode` | `project_scope` for local path, `github_repo_scope` for GitHub URL |
| `index.requested_depth` | `standard` |
| `index.allow_deep_index` | `false` unless user explicitly allows deep or Human Gate approves it |
| `consumer_agents` | all three: `code-surgeon`, `integration-inspector`, `customer-advocate` |
| `human_gate.required_on_deep_index` | `true` |
| `human_gate.required_on_scope_narrowing` | `true` |
| `output.final_answer_from_manifest_only` | `true` |

短提示展开必须写入 `project-cartographer-input.json`。如果实现提供 prompt adapter，该 adapter 的输出必须通过 `schemas/project-cartographer-input.schema.json` 校验。

短提示只有在以下情况下才需要追问或 Human Gate：

| Situation | Required Behavior |
| --- | --- |
| 路径或 GitHub URL 缺失 | ask once or fail with `scope_admission.scope_missing` |
| 路径不存在或不可读 | fail with `scope_admission.path_missing` |
| GitHub ref 无法解析到 SHA | stop with `github_scope.ref_unresolved` |
| 用户说“整个项目”且触发大项目阈值 | 先完成 inventory；再 Human Gate 请求 deep 或 scope narrowing |
| 用户只给 base/head 且没有 prior map | `inventory_only` or Human Gate; do not treat diff as project map |

长提示可以覆盖默认值，但不能关闭核心红线：manifest-only final、GitHub read-only、unknown disclosure、context admission 和 Human Gate。

## 11. Scope Admission

支持输入：

| Scope | 输入 | 规则 |
| --- | --- | --- |
| `project_scope` | 本地 repo 根路径 | 必须记录 absolute path、resolved commit、worktree status |
| `path_scope` | repo + scope paths | path 必须存在，且必须记录未覆盖路径不能被声明 |
| `github_repo_scope` | GitHub URL + optional ref | 必须只读 checkout，记录 remote URL、resolved SHA、clone path |
| `diff_scope` | base/head | 仅用于增量制图，不替代项目索引 |

解析顺序：

1. 用户显式 `scope_mode`。
2. GitHub URL -> `github_repo_scope`。
3. `scope_paths[]` -> `path_scope`。
4. `target_repo` -> `project_scope`。
5. `base/head` only -> `diff_scope` with prior map required, otherwise `inventory_only` or Human Gate。
6. 否则 fail with `scope_admission.scope_missing`。

Scope admission 产物必须包含：

```json
{
  "artifact_type": "scope-admission",
  "schema_version": "project-cartographer-v1",
  "scope_mode": "project_scope | path_scope | github_repo_scope | diff_scope",
  "target_repo": "/abs/path/or/null",
  "github_url": "https://example.com/repo.git",
  "resolved_commit": "sha",
  "worktree_status": "clean | dirty | unknown | not_applicable",
  "scope_paths": [],
  "base_ref": "main",
  "head_ref": "HEAD",
  "admission_status": "accepted | needs_human_gate | blocked",
  "failure_codes": []
}
```

## 12. Index Depth Protocol

### 12.1 Depth 定义

| Depth | 目标 | 必须执行的扫描 | 可进入下游条件 |
| --- | --- | --- | --- |
| `standard` | 建立可靠 L1/L2 项目地图 | git/worktree、目录、README、package/workspace、build/deploy config、主要源码入口、测试目录、常见 API/router 搜索 | completeness gate 通过，且 high-impact unknown regions 为 0 |
| `deep` | 为大项目或高影响 unknown 补全上下文 | `standard` 全部步骤 + language-specific parser/AST seeds、route table 解析、package dependency graph、config/env/deployment scan、test runner scan、consumer-specific ref enrichment | completeness gate 通过，且 consumer view ref resolution 为 1.0 |

### 12.2 Minimum Command Protocol

Project Cartographer must record every command in `project-cartographer-command-summary.json`. Commands can be implemented by shell tools, language parsers, or API adapters, but the command summary must preserve the logical action.

#### Standard local repo command set

| Step | Required Logical Command | Purpose | Required Output Artifact |
| --- | --- | --- | --- |
| `cmd.scope.001` | resolve repo root and current commit | identify immutable target | `scope-admission.json` |
| `cmd.scope.002` | read worktree status | record dirty/clean state | `scope-admission.json` |
| `cmd.index.001` | enumerate candidate files | compute candidate denominator | `repository-index.json` |
| `cmd.index.002` | enumerate generated/vendor/dependency/build-output candidates | compute exclusions | `repository-index.json` |
| `cmd.index.003` | read README and root docs if present | identify project-level instructions | `project-skeleton.json` |
| `cmd.index.004` | find workspace/package/build manifests | identify roots and packages | `project-skeleton.json` |
| `cmd.index.005` | find deploy/config/env indicators without reading secrets values | identify runtime surfaces | `external-dependency-index.json` |
| `cmd.module.001` | classify top-level roots and workspace packages | build module candidates | `module-map.json` |
| `cmd.entry.001` | search common entrypoint patterns | identify route/page/worker/controller candidates | `entrypoint-map.json` |
| `cmd.contract.001` | search contract/schema/type/proto/openapi indicators | identify contract sources | `contract-source-index.json` |
| `cmd.data.001` | search domain model/dto/entity/event indicators | identify data objects | `data-object-index.json` |
| `cmd.test.001` | search test/spec/e2e/fixture/mock assets | identify test assets | `test-asset-index.json` |
| `cmd.view.001` | resolve consumer-view refs to core map artifacts | validate downstream views | consumer views |

#### Deep local repo command set

`deep` must execute all `standard` logical commands and add:

| Step | Required Logical Command | Purpose | Required Output Artifact |
| --- | --- | --- | --- |
| `cmd.deep.001` | language-specific parser or AST seed for requested consumers | enrich symbol and route refs | `entrypoint-map.json`, consumer views |
| `cmd.deep.002` | dependency graph extraction from manifests or lockfiles | improve module/dependency confidence | `external-dependency-index.json` |
| `cmd.deep.003` | route table / controller parser where framework is detected | improve API/page entrypoints | `entrypoint-map.json` |
| `cmd.deep.004` | test runner config scan | connect tests to modules | `test-asset-index.json` |
| `cmd.deep.005` | targeted source reads for high-impact unknown regions | resolve or preserve unknowns | `unknown-region-report.json` |
| `cmd.deep.006` | consumer-specific ref enrichment | ensure view refs are resolvable | consumer views |

#### GitHub command set

`github_bootstrap` must additionally record:

| Step | Required Logical Command | Purpose |
| --- | --- | --- |
| `cmd.github.001` | resolve remote ref to immutable SHA | prevent moving-target claims |
| `cmd.github.002` | create read-only checkout/cache | avoid remote mutation |
| `cmd.github.003` | audit attempted mutation commands | fail on push/PR/write |

Command output may be summarized, but raw command strings, working directory, exit status, and output artifact refs must be recorded.

### 12.3 自动升级到 `deep` 的触发条件

满足任一条件时，Project Cartographer 必须请求 `deep`，或者生成 Human Gate 让用户缩小 scope：

| Trigger | Rule |
| --- | --- |
| `unknown_region_rate > 0.15` | unknown 区域超过阈值 |
| `module_map_coverage_rate < 0.90` | 模块覆盖不足 |
| `consumer_view_ref_resolution_rate < 1.0` | consumer view 存在不可解析 ref |
| `high_impact_unknown_count > 0` | unknown region 影响用户请求的白盒/灰盒/黑盒分析 |
| `scope_is_large_project = true` and `index_depth=standard` | 大项目请求“理解整个项目” |
| downstream admission returns `deepen_index_for_scope` | 下游要求回补 |

### 12.4 大项目判定

满足任一条件则 `scope_is_large_project=true`：

- candidate source files `>= 3000`。
- top-level workspace packages `>= 20`。
- service/app/module candidates `>= 15`。
- detected languages `>= 4`。
- generated/dependency exclusion candidates `>= 10`。

大项目不能在未产出完整 `repository-index.json` 和 `unknown-region-report.json` 前进入专业 Agent 下钻。

### 12.5 整项目理解完成口径

“分析整个项目”不等于读完所有文件，也不等于 AI 理解所有代码。Project Cartographer 只能声明“项目地图达到某个 completeness gate”。

整项目理解至少必须满足：

| Requirement | Minimum |
| --- | ---: |
| candidate file inventory complete | `repository_index_coverage_rate >= 0.95` |
| generated/vendor/dependency/build/runtime outputs classified | `repository_index.exclusions_complete=true` or equivalent audit pass |
| unknown regions disclosed | `unknown_region_consumer_impact_coverage_rate = 1.0` |
| module roots classified or explicitly unknown | `module_map_coverage_rate >= 0.90` |
| requested consumer views generated | `consumer_view_generation_rate = 1.0` |
| consumer view refs resolvable | `consumer_view_ref_resolution_rate = 1.0` |
| high-impact unknowns for requested consumers | `0` before focused downstream dispatch |

如果上述要求不满足，final answer 必须使用以下边界之一：

| Gate Status | Allowed Claim |
| --- | --- |
| `inventory_only` | “已完成项目 inventory，但不允许下游 focused analysis。” |
| `incomplete_needs_scope_narrowing` | “已建立部分地图，需要 deep 或 scope narrowing。” |
| `blocked` | “当前无法建立可信项目地图。” |
| `complete_enough_for_dispatch` | “项目地图达到派发条件，但不代表所有代码已理解。” |

专业 Agent 只能在 `complete_enough_for_dispatch` 且对应 context admission 通过后开始 L3 下钻。

## 13. Required Artifacts

### 13.1 Artifact 命名规则

所有 artifact 必须放入单个 run directory。artifact 必须包含：

- `artifact_type`
- `schema_version`
- `run_id`
- `created_at`
- `source_refs` when applicable
- `claim_boundary` when human-facing

Artifact refs 使用：

```text
artifact-name.json#/json/pointer
```

### 13.2 Artifact Tiers

Artifacts are split into MVP-required and full-required tiers to remove ambiguity between a runnable MVP and the long-term complete agent.

| Tier | Required Artifacts |
| --- | --- |
| MVP-required | `project-cartographer-input.json`, `project-cartographer-run.json`, `scope-admission.json`, `project-cartographer-command-summary.json`, `project-cartographer-source-map.json`, `project-cartographer-search-trace.json`, `repository-index.json`, `project-skeleton.json`, `module-map.json`, `entrypoint-map.json`, `contract-source-index.json`, `data-object-index.json`, `external-dependency-index.json`, `test-asset-index.json`, `unknown-region-report.json`, requested consumer views, `completeness-gate-report.json`, `project-cartographer-final-answer-manifest.json` |
| Full-required | MVP-required artifacts plus context admission results, Human Gate work orders when triggered, refill request/response artifacts, deterministic audit report, mutation audit for GitHub scope |

MVP may produce lower-confidence semantic indexes, but it must still emit `contract-source-index.json`, `data-object-index.json`, and `test-asset-index.json`. If evidence is insufficient, the item must be represented as unknown rather than omitted.

### 13.3 Trace and Source Ref Artifacts

The following trace artifacts are mandatory for every non-`deterministic_audit` run:

```text
project-cartographer-command-summary.json
project-cartographer-source-map.json
project-cartographer-search-trace.json
```

#### `project-cartographer-command-summary.json`

```json
{
  "artifact_type": "project-cartographer-command-summary",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "commands": [
    {
      "command_id": "cmd-001",
      "logical_step": "cmd.scope.001",
      "cwd": "/abs/path/to/repo",
      "command": "git rev-parse --show-toplevel",
      "exit_code": 0,
      "started_at": "iso8601",
      "completed_at": "iso8601",
      "output_summary": "resolved repository root",
      "artifact_refs": ["scope-admission.json#/target_repo"]
    }
  ]
}
```

#### `project-cartographer-source-map.json`

```json
{
  "artifact_type": "project-cartographer-source-map",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "source_refs": [
    {
      "source_ref_id": "src-001",
      "path": "service/account/api/workspace_subscription.go",
      "line_start": 1150,
      "line_end": 1215,
      "evidence_type": "source_read | search_hit | manifest | config | ast | docs",
      "command_ref": "cmd-014",
      "content_hash": "sha256:optional",
      "artifact_refs": ["entrypoint-map.json#/entrypoints/0"]
    }
  ]
}
```

#### `project-cartographer-search-trace.json`

```json
{
  "artifact_type": "project-cartographer-search-trace",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "searches": [
    {
      "search_id": "search-001",
      "command_ref": "cmd-008",
      "pattern": "router|route|controller|handler",
      "scope_paths": ["service/account"],
      "result_count": 12,
      "selected_source_refs": ["src-001"],
      "unread_hit_count": 10,
      "selection_reason": "entrypoint discovery"
    }
  ]
}
```

`source_refs` rules:

| Rule | Failure Code |
| --- | --- |
| Every confidence-bearing item must reference at least one `source_ref_id` | `confidence.source_ref_missing` |
| Every `source_ref_id` must resolve in `project-cartographer-source-map.json` | `source_ref.unresolved` |
| Every `command_ref` must resolve in `project-cartographer-command-summary.json` | `command_ref.unresolved` |
| Search hits not read as source must remain `search_hit` and cannot be upgraded to `source_read` | `source_ref.overclaimed_read` |
| Final answer may summarize commands only through command summary refs | `final_answer.command_trace_missing` |

### 13.4 `project-cartographer-run.json`

```json
{
  "artifact_type": "project-cartographer-run",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "target": {
    "target_type": "local_repo | github_repo",
    "path_or_url": "/abs/path/or/url",
    "resolved_commit": "sha",
    "scope_mode": "project_scope",
    "scope_paths": []
  },
  "mode": "project_bootstrap",
  "index_depth": "standard | deep",
  "consumer_agents": ["code-surgeon", "integration-inspector", "customer-advocate"],
  "created_at": "iso8601"
}
```

### 13.5 `repository-index.json`

```json
{
  "artifact_type": "repository-index",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "indexed_roots": [
    {
      "root_id": "root:frontend/providers/applaunchpad",
      "path": "frontend/providers/applaunchpad",
      "file_count": 0,
      "source_file_count": 0,
      "scan_status": "indexed | partial | skipped",
      "source_refs": []
    }
  ],
  "excluded_roots": [
    {
      "path": "node_modules",
      "reason": "dependency | generated | vendor | binary | build_output",
      "matched_rule": "dependency.node_modules"
    }
  ],
  "unknown_regions": [],
  "file_count_by_extension": {},
  "workspace_indicators": [],
  "index_completeness": {
    "indexed_file_count": 0,
    "total_candidate_file_count": 0,
    "repository_index_coverage_rate": 0,
    "unknown_region_rate": 0,
    "complete_for_dispatch": false
  }
}
```

### 13.6 Core Map 最小 Schema

#### `project-skeleton.json`

```json
{
  "artifact_type": "project-skeleton",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "roots": [
    {
      "root_id": "root:service/account",
      "path": "service/account",
      "root_type": "service | app | package | library | infra | docs | unknown",
      "detected_languages": [],
      "build_indicators": [],
      "entrypoint_family_refs": [],
      "confidence": 0.0,
      "source_refs": []
    }
  ]
}
```

#### `module-map.json`

```json
{
  "artifact_type": "module-map",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "modules": [
    {
      "module_id": "module:account-service",
      "name": "account-service",
      "root_paths": ["service/account"],
      "module_type": "service | app | package | library | infra | unknown",
      "domain_candidates": [
        {
          "label": "billing/account",
          "confidence": 0.0,
          "source_refs": []
        }
      ],
      "entrypoint_refs": [],
      "contract_source_refs": [],
      "data_object_refs": [],
      "external_dependency_refs": [],
      "test_asset_refs": [],
      "unknowns": [],
      "confidence": 0.0,
      "source_refs": []
    }
  ]
}
```

#### `entrypoint-map.json`

```json
{
  "artifact_type": "entrypoint-map",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "entrypoints": [
    {
      "entrypoint_id": "entrypoint:account:workspace-subscription-pay",
      "module_id": "module:account-service",
      "entrypoint_type": "http_api | page_route | cli | worker | message_handler | cron | controller | unknown",
      "path": "service/account/api/workspace_subscription.go",
      "symbol": "CreateWorkspaceSubscriptionPay",
      "route_or_command": "POST /account/v1alpha1/workspace-subscription/pay",
      "source_refs": [],
      "confidence": 0.0
    }
  ]
}
```

#### `contract-source-index.json`

```json
{
  "artifact_type": "contract-source-index",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "contract_sources": [
    {
      "contract_id": "contract:account:subscription-pay",
      "module_id": "module:account-service",
      "contract_type": "openapi | proto | route_schema | zod_schema | type_definition | inferred | unknown",
      "path": "service/account/api/workspace_subscription.go",
      "symbol": "SubscriptionPayRequest",
      "consumer_agents": ["integration-inspector", "code-surgeon"],
      "source_refs": [],
      "confidence": 0.0
    }
  ]
}
```

#### `data-object-index.json`

```json
{
  "artifact_type": "data-object-index",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "data_objects": [
    {
      "data_object_id": "data-object:workspace-subscription-transaction",
      "module_id": "module:account-service",
      "name": "WorkspaceSubscriptionTransaction",
      "object_type": "domain_model | db_model | api_dto | event_payload | config | unknown",
      "path": "service/account/dao/workspace_subscription.go",
      "field_refs": [],
      "source_refs": [],
      "confidence": 0.0
    }
  ]
}
```

#### `external-dependency-index.json`

```json
{
  "artifact_type": "external-dependency-index",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "external_dependencies": [
    {
      "dependency_id": "external:stripe",
      "module_id": "module:account-service",
      "dependency_type": "database | queue | payment_provider | kubernetes_api | object_storage | third_party_api | unknown",
      "name": "Stripe",
      "access_paths": [],
      "config_refs": [],
      "source_refs": [],
      "confidence": 0.0
    }
  ]
}
```

#### `test-asset-index.json`

```json
{
  "artifact_type": "test-asset-index",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "test_assets": [
    {
      "test_asset_id": "test:account:workspace-subscription",
      "module_id": "module:account-service",
      "test_type": "unit | integration | e2e | fixture | mock | unknown",
      "path": "service/account/**/*_test.go",
      "covered_entrypoint_refs": [],
      "covered_data_object_refs": [],
      "source_refs": [],
      "confidence": 0.0
    }
  ]
}
```

#### `unknown-region-report.json`

```json
{
  "artifact_type": "unknown-region-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "unknown_regions": [
    {
      "unknown_id": "unknown:generated-api-client",
      "path": "frontend/generated",
      "unknown_type": "unreadable | too_large | generated_uncertain | domain_uncertain | parser_missing | skipped_by_scope",
      "reason": "generated marker detected but source contract not found",
      "file_count": 0,
      "estimated_impact": "none | low | medium | high | blocking",
      "affected_consumer_agents": ["integration-inspector"],
      "required_resolution": "exclude | deep_index | human_domain_label | parser_support | scope_narrowing",
      "source_refs": []
    }
  ]
}
```

### 13.7 Consumer Views

Required:

```text
whitebox-context-view.json
graybox-context-view.json
blackbox-context-view.json
```

Consumer views are filtered maps, not summaries. Every entry must resolve back to core map artifacts.

Minimum shape:

```json
{
  "artifact_type": "graybox-context-view",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "consumer_agent": "integration-inspector",
  "view_scope": {
    "scope_mode": "project_scope",
    "covered_paths": [],
    "excluded_paths": [],
    "unknown_refs": []
  },
  "selected_modules": [],
  "selected_entrypoints": [],
  "selected_contract_sources": [],
  "selected_data_objects": [],
  "selected_external_dependencies": [],
  "map_artifact_refs": [],
  "claim_boundary": {
    "allowed": [],
    "forbidden": []
  }
}
```

## 14. Confidence Rubric

`confidence` 是可解释的证据强度，不是 AI 自信程度。每个 confidence 必须由 source refs 支撑。

| Evidence Type | Allowed Range | Rule |
| --- | ---: | --- |
| Direct parser / AST / route table / schema hit | `0.85 - 1.00` | 可定位到符号、路由、schema 或构建配置 |
| Package/workspace/build config hit | `0.80 - 0.95` | 可定位到 manifest 或 workspace 配置 |
| Source code search with symbol and path corroboration | `0.70 - 0.90` | 至少两个 source refs 相互印证 |
| README/docs plus path corroboration | `0.55 - 0.75` | 文档说明与目录/源码一致 |
| Filename/path heuristic only | `0.35 - 0.60` | 只能作为候选，不能单独进入 high-confidence consumer view |
| AI semantic guess without source ref | `0.00` | 禁止作为 artifact item |

Confidence gates:

| Gate | Rule |
| --- | --- |
| `< 0.40` | 必须进入 `unknowns`，不得进入 consumer view |
| `0.40 - 0.69` | 可以作为候选，但必须标记 `accepted_with_unknowns` |
| `>= 0.70` | 可以进入 consumer view |
| `>= 0.85` | 可以作为 high-confidence map item |

## 15. Completeness Metrics Dictionary

Default thresholds:

| Metric | Target |
| --- | ---: |
| `repository_index_coverage_rate` | `>= 0.95` |
| `unknown_region_rate` | `<= 0.15` |
| `module_map_coverage_rate` | `>= 0.90` |
| `entrypoint_detection_rate` | `>= 0.80` |
| `external_dependency_detection_rate` | `>= 0.70` |
| `contract_source_detection_rate` | `>= 0.70` |
| `data_object_detection_rate` | `>= 0.70` |
| `test_asset_index_present` | `1` |
| `consumer_view_generation_rate` | `1.0` |
| `consumer_view_ref_resolution_rate` | `1.0` |
| `unknown_region_consumer_impact_coverage_rate` | `1.0` |

### 15.1 Metric 计算口径

| Metric | Numerator | Denominator | Data Sources | Exclusions |
| --- | --- | --- | --- | --- |
| `repository_index_coverage_rate` | indexed candidate source files | total candidate source files | `repository-index.json` | excluded dependency/generated/vendor/binary/build output |
| `unknown_region_rate` | unknown candidate source files | total candidate source files | `repository-index.json`, `unknown-region-report.json` | excluded roots |
| `module_map_coverage_rate` | skeleton roots with `module_id` or explicit exclusion | skeleton roots requiring module classification | `project-skeleton.json`, `module-map.json` | docs-only roots unless requested |
| `entrypoint_detection_rate` | modules with at least one entrypoint or explicit no-entrypoint reason | modules requiring entrypoint discovery | `module-map.json`, `entrypoint-map.json` | pure library modules may declare `no_entrypoint_expected` |
| `external_dependency_detection_rate` | modules with dependency scan completed | modules requiring dependency scan | `module-map.json`, `external-dependency-index.json` | modules with `dependency_scan_not_applicable` |
| `contract_source_detection_rate` | entrypoints with contract source or explicit missing-contract unknown | entrypoints requiring contract source | `entrypoint-map.json`, `contract-source-index.json`, `unknown-region-report.json` | non-contract entrypoints |
| `data_object_detection_rate` | modules with data object scan completed | modules requiring data object scan | `module-map.json`, `data-object-index.json` | static asset/doc modules |
| `test_asset_index_present` | `1` if `test-asset-index.json` exists and validates | `1` | `test-asset-index.json` | none |
| `consumer_view_generation_rate` | generated consumer views | requested consumer views | consumer view artifacts | consumers not requested |
| `consumer_view_ref_resolution_rate` | resolvable refs in all consumer views | total refs in all consumer views | consumer views + core map artifacts | none |
| `unknown_region_consumer_impact_coverage_rate` | unknown regions with affected consumer agents recorded | total unknown regions | `unknown-region-report.json` | none |

### 15.2 Completeness Gate

`completeness-gate-report.json`:

```json
{
  "artifact_type": "completeness-gate-report",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "status": "complete_enough_for_dispatch | incomplete_needs_scope_narrowing | inventory_only | blocked",
  "metrics": {
    "repository_index_coverage_rate": 0.95,
    "unknown_region_rate": 0.1
  },
  "blocking_gaps": [
    {
      "gap_code": "module_map.coverage_low",
      "metric": "module_map_coverage_rate",
      "actual": 0.82,
      "target": 0.9,
      "affected_consumer_agents": ["code-surgeon", "integration-inspector"]
    }
  ],
  "allowed_consumer_agents": [],
  "claim_boundary": {
    "allowed": [],
    "forbidden": []
  }
}
```

Dispatch is allowed only when:

```text
status = complete_enough_for_dispatch
consumer_view_generation_rate = 1.0
consumer_view_ref_resolution_rate = 1.0
high_impact_unknown_count = 0 for requested consumers
```

## 16. Consumer Context Admission

Downstream Agent context admission is mandatory.

Project Cartographer must emit admission templates:

```text
whitebox-context-admission.template.json
graybox-context-admission.template.json
blackbox-context-admission.template.json
```

Downstream Agent must turn the template into an admission result before focused analysis:

```json
{
  "artifact_type": "graybox-context-admission",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "consumer_agent": "integration-inspector",
  "view_ref": "graybox-context-view.json#/",
  "decision": "accepted | accepted_with_unknowns | deepen_index_for_scope | return_to_project_cartographer | blocked",
  "required_refs_checked": [],
  "resolved_refs": [],
  "unresolved_refs": [],
  "unknown_region_impacts": [],
  "required_refill_requests": [],
  "claim_boundary": {
    "allowed": [],
    "forbidden": []
  },
  "failure_codes": []
}
```

Allowed decisions:

| Decision | Meaning | Downstream May Proceed |
| --- | --- | --- |
| `accepted` | view is sufficient | yes |
| `accepted_with_unknowns` | usable but claims must disclose unknowns | yes, with restricted claims |
| `deepen_index_for_scope` | return to Project Cartographer for refill | no |
| `return_to_project_cartographer` | map is inconsistent | no |
| `blocked` | downstream must not proceed | no |

### 16.1 下游交接包

Project Cartographer 不直接启动白盒、灰盒或黑盒风险判断；它只交付下游可消费的 context package。每个 requested consumer 必须能从 run directory 中拿到以下内容：

| Consumer | Required Handoff Artifacts | Must Check Before Proceeding |
| --- | --- | --- |
| Code Surgeon | `whitebox-context-view.json`, `whitebox-context-admission.template.json`, core map refs | selected modules/symbols/tests refs resolve; function-level scope not blocked by unknowns |
| Integration Inspector | `graybox-context-view.json`, `graybox-context-admission.template.json`, core map refs | selected modules/entrypoints/contracts/data objects/external dependencies refs resolve |
| Customer Advocate | `blackbox-context-view.json`, `blackbox-context-admission.template.json`, core map refs | user-facing routes/product entrypoints are present or unknowns disclosed |

下游 Agent 的第一步必须是生成对应 `*-context-admission.json`。如果 admission 决策为 `deepen_index_for_scope` 或 `return_to_project_cartographer`，必须走 `refill_scope`，不能自行把 Project Cartographer 的 unknown 改写成已知。

## 17. Human Gate

Human Gate triggers:

- `scope_is_large_project=true` and user asks for whole-project understanding.
- `index_depth=standard` but completeness gate fails.
- unknown regions exceed threshold.
- top-level product/domain ownership is ambiguous.
- generated/vendor/dependency exclusion is uncertain.
- GitHub ref cannot resolve to stable SHA.
- downstream Agent requests refill for a blocking scope.
- user asks for all-project understanding but budget cannot support it.

`human-gate-work-order.project-cartographer.json`:

```json
{
  "artifact_type": "human-gate-work-order-project-cartographer",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "trigger_codes": ["repository_index.incomplete"],
  "severity": "blocking | gate_required | warning",
  "current_scope": {
    "scope_mode": "project_scope",
    "scope_paths": [],
    "index_depth": "standard"
  },
  "blocking_metrics": [
    {
      "metric": "unknown_region_rate",
      "actual": 0.22,
      "target": 0.15
    }
  ],
  "unknown_regions": [],
  "affected_consumer_agents": ["code-surgeon", "integration-inspector"],
  "allowed_decisions": [
    "approve_deep_index",
    "approve_with_scope",
    "inventory_only",
    "request_changes",
    "reject",
    "veto"
  ],
  "default_on_timeout": "inventory_only",
  "timeout_minutes": 60,
  "operator_questions": [
    {
      "question_id": "scope_narrowing",
      "question": "Which paths should be indexed first?",
      "expected_answer_format": "array of repository-relative paths"
    }
  ]
}
```

Trigger severity:

| Trigger | Severity | Required Behavior |
| --- | --- | --- |
| GitHub ref cannot resolve to stable SHA | `blocking` | stop; do not emit project map claims |
| remote mutation attempted in GitHub scope | `blocking` | stop and fail run |
| final-answer manifest missing | `blocking` | do not emit normal final summary |
| consumer view ref unresolved | `blocking` | do not dispatch downstream |
| context admission missing before downstream dispatch | `blocking` | do not dispatch downstream |
| `scope_is_large_project=true` and user asks whole-project understanding with `standard` depth | `gate_required` | request deep index or scope narrowing |
| completeness gate fails threshold | `gate_required` | request deep index, scope narrowing, or inventory-only |
| unknown regions exceed threshold | `gate_required` | request deep index or scope narrowing |
| high-impact unknown affects requested consumer | `gate_required` | do not dispatch affected consumer |
| top-level product/domain ownership ambiguous | `gate_required` | request human domain labeling or inventory-only |
| generated/vendor/dependency exclusion uncertain | `gate_required` | request human confirmation or deep scan |
| low-confidence candidate below `0.70` but not used in consumer view | `warning` | keep as candidate and disclose unknown |

Allowed decisions:

| Decision | Effect |
| --- | --- |
| `approve_deep_index` | rerun index build with deeper scan |
| `approve_with_scope` | narrow scope paths |
| `inventory_only` | stop after map, no dispatch |
| `request_changes` | return to scope admission |
| `reject` / `expired` | blocked or inventory-only |
| `veto` | stop |

Human Gate cannot convert unknown to known. It can only change scope, approve deeper indexing, or stop.

## 18. Final Answer Manifest Protocol

Human-facing final answer must be generated from:

```text
project-cartographer-final-answer-manifest.json
```

Manifest shape:

```json
{
  "artifact_type": "project-cartographer-final-answer-manifest",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "allowed_claims": [
    {
      "claim_id": "scope_verdict",
      "text": "Project scope was indexed with standard depth.",
      "artifact_refs": ["scope-admission.json#/"]
    }
  ],
  "forbidden_claims": [
    "all code understood",
    "all integrations covered",
    "whitebox risk validated",
    "graybox risk validated",
    "blackbox risk validated",
    "quality passed",
    "release ready"
  ],
  "required_sections": [
    "scope verdict",
    "resolved commit",
    "index depth",
    "indexed roots summary",
    "excluded roots summary",
    "unknown region summary",
    "completeness gate status",
    "consumer views generated",
    "downstream readiness",
    "artifact list"
  ],
  "source_command_summary_ref": "project-cartographer-command-summary.json#/",
  "source_file_summary_ref": "project-cartographer-source-map.json#/"
}
```

Final answer rules:

- The final answer can only repeat claims in `allowed_claims`.
- The final answer must disclose blocking unknown regions.
- The final answer must not use natural language summary as source of truth.
- The final answer must not claim downstream whitebox/graybox/blackbox validation.
- If final-answer manifest is missing, final answer must say `final_answer_manifest_missing` and list artifacts only.

## 19. Refill Protocol

Downstream agents can request deeper indexing:

```json
{
  "artifact_type": "project-cartographer-refill-request",
  "schema_version": "project-cartographer-v1",
  "request_id": "refill-001",
  "requested_by": "code-surgeon | integration-inspector | customer-advocate | quality-conductor",
  "reason": "missing contract source for selected graybox edge",
  "scope_paths": ["frontend/providers/applaunchpad"],
  "required_outputs": ["contract-source-index", "graybox-context-view"],
  "blocking": true
}
```

Refill response:

```json
{
  "artifact_type": "project-cartographer-refill-response",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "request_id": "refill-001",
  "status": "refilled | still_blocked | cannot_refill",
  "updated_artifacts": [],
  "new_unknown_regions": [],
  "resolved_unknown_regions": [],
  "still_blocking": false,
  "consumer_views_updated": [],
  "next_required_action": "resume_consumer | human_gate | scope_narrowing | blocked",
  "failure_codes": []
}
```

Refill must not rewrite historical artifacts in-place without preserving prior refs. It must either emit updated artifact versions or write an audit entry explaining the change.

### 19.1 Refill Diff

Every `refill_scope` run must emit:

```text
project-cartographer-refill-diff.json
```

Minimum shape:

```json
{
  "artifact_type": "project-cartographer-refill-diff",
  "schema_version": "project-cartographer-v1",
  "run_id": "pc-sealos-001",
  "request_id": "refill-001",
  "prior_run_ref": "runs/pc-sealos-001",
  "current_run_ref": "runs/pc-sealos-001-refill",
  "changed_artifacts": [
    {
      "artifact": "entrypoint-map.json",
      "prior_hash": "sha256:...",
      "current_hash": "sha256:..."
    }
  ],
  "item_diffs": {
    "modules": {
      "id_field": "module_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "entrypoints": {
      "id_field": "entrypoint_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "contract_sources": {
      "id_field": "contract_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "data_objects": {
      "id_field": "data_object_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "external_dependencies": {
      "id_field": "dependency_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "test_assets": {
      "id_field": "test_asset_id",
      "added": [],
      "removed": [],
      "changed": []
    },
    "unknown_regions": {
      "id_field": "unknown_id",
      "added": [],
      "removed": [],
      "changed": []
    }
  },
  "claim_boundary": {
    "allowed": [
      "Refill changed only the listed artifacts and item ids."
    ],
    "forbidden": [
      "Refill proves downstream risk.",
      "Refill rewrote prior run truth."
    ]
  }
}
```

`item_diffs.*.changed[]` items must include:

```json
{
  "id": "entrypoint:example",
  "changed_fields": ["confidence", "source_refs"],
  "prior_ref": "runs/prior/entrypoint-map.json#/entrypoints/0",
  "current_ref": "runs/current/entrypoint-map.json#/entrypoints/0",
  "reason": "deep parser added route-table evidence"
}
```

Refill diff gates:

| Rule | Failure Code |
| --- | --- |
| `refill_scope` without refill diff | `refill.diff_missing` |
| changed artifact hash changed but no item diff for item-bearing artifact | `refill.item_diff_missing` |
| changed item missing `prior_ref` or `current_ref` | `refill.item_ref_missing` |
| refill claims risk validation | `refill.risk_overclaim` |

## 20. Failure Codes

| Code | Trigger |
| --- | --- |
| `input.run_id_missing` | canonical input missing stable run id |
| `input.mode_invalid` | unsupported run mode |
| `scope_admission.scope_missing` | no usable target repo/path/GitHub input |
| `scope_admission.path_missing` | requested path does not exist |
| `scope_admission.diff_without_prior_map` | diff scope requested without existing project map |
| `github_scope.ref_unresolved` | GitHub ref cannot resolve to SHA |
| `github_scope.remote_mutation_attempted` | push/PR/write attempted |
| `repository_index.missing` | missing repository index |
| `repository_index.incomplete` | incomplete index but dispatch attempted |
| `repository_index.exclusion_missing` | dependency/generated/vendor exclusions not recorded |
| `project_skeleton.missing` | missing project skeleton |
| `module_map.coverage_low` | module coverage below threshold |
| `entrypoint_map.coverage_low` | entrypoint detection below threshold |
| `external_dependency.coverage_low` | external dependency coverage below threshold |
| `contract_source.coverage_low` | contract source coverage below threshold |
| `data_object.coverage_low` | data object coverage below threshold |
| `consumer_view.ref_unresolved` | view entry points to missing map artifact |
| `context_admission.required_but_missing` | downstream dispatch without admission template/result |
| `human_gate.required_but_missing` | gate trigger exists but work order is missing |
| `unknown_region.hidden` | final summary hides relevant unknown regions |
| `final_answer.manifest_missing` | final answer emitted without manifest |
| `final_answer.manifest_required` | canonical input disables manifest-only final answer |
| `final_answer.project_overclaim` | claims all code understood or all integrations covered |
| `final_answer.command_trace_missing` | final answer summarizes commands without command summary |
| `confidence.source_ref_missing` | confidence assigned without source refs |
| `source_ref.unresolved` | item points to missing source ref |
| `source_ref.overclaimed_read` | search-only hit claimed as source-read evidence |
| `command_ref.unresolved` | source ref points to missing command ref |
| `artifact.created_at_missing` | run artifact missing creation timestamp |
| `artifact.schema_invalid` | artifact fails its declared schema |
| `context_admission.result_missing` | context admission template exists but result artifact is missing |
| `metric.drift` | deterministic audit recomputed metric differs from completeness gate |
| `refill.diff_missing` | refill run did not emit refill diff |
| `refill.item_diff_missing` | refill artifact changed without item-level semantic diff |
| `refill.item_ref_missing` | refill changed item lacks prior/current refs |
| `refill.risk_overclaim` | refill response claims validated downstream risk |
| `deep.command_missing` | deep run missing required `cmd.deep.*` logical step |
| `parser.coverage_low` | required language/framework parser evidence is absent for deep run |
| `cache.key_missing` | repository cache entry lacks resolved SHA or scope hash |
| `coverage.requirement_unmapped` | spec contains a MUST requirement absent from coverage audit |
| `coverage.positive_evidence_missing` | implemented coverage row lacks positive evidence |
| `coverage.negative_evidence_missing` | implemented coverage row lacks negative evidence or accepted reason |
| `coverage.fixture_missing` | Full-required implemented row lacks fixture or mutation coverage |
| `coverage.audit_missing` | implementation claims review-grade without spec coverage audit |
| `script.target_missing` | package script references a missing file |
| `fixture.unexpected_failure` | positive fixture exits non-zero |
| `fixture.expected_failure_missing` | negative fixture exits zero |

## 21. Implementation Roadmap

| MVP | Goal | Required Evidence | Done When |
| --- | --- | --- | --- |
| MVP-0 | Root spec, README, artifact index skeleton | docs exist and validate | `npm run validate` passes doc/link checks |
| MVP-1 | Local repo project skeleton and repository index | `repository-index.json`, `project-skeleton.json` | local fixture reaches `repository_index_coverage_rate >= 0.95` |
| MVP-2 | Module, entrypoint, dependency, test asset maps | core map artifacts | metrics dictionary can be computed from artifacts |
| MVP-3 | Consumer views and context admission templates | whitebox/graybox/blackbox views | `consumer_view_ref_resolution_rate = 1.0` |
| MVP-4 | Completeness gate and Human Gate | gate report and work order | failing fixture emits Human Gate work order |
| MVP-5 | GitHub read-only scope | resolved SHA and no remote mutation audit | mutation attempt fixture fails with `github_scope.remote_mutation_attempted` |
| MVP-6 | Refill protocol | refill request/response fixtures | downstream refill fixture updates scoped artifacts |
| MVP-7 | Final answer manifest | manifest, rendered summary, validator | forbidden claim fixture fails |
| MVP-8 | CI/eval suite | positive and negative fixtures pass | `npm run verify:cartographer` passes |

### 21.1 Full Completion Gate

`review_grade` requires every row below to pass. If any row is incomplete, implementation status must stay `partial_mvp` or `runnable_mvp`.

| Gate ID | Requirement | Passing Evidence | Required Negative Evidence |
| --- | --- | --- | --- |
| `FCG-01` | All MVP-required artifacts generated for local, path, inventory, GitHub, deep, and refill fixtures | each fixture run directory contains required artifacts and `validate-run` passes | missing artifact mutation fails with artifact-specific code |
| `FCG-02` | Full-required artifacts generated when applicable | context admissions, Human Gate, refill response/diff, deterministic audit, GitHub mutation audit exist | missing context admission and missing refill diff fixtures fail |
| `FCG-03` | Every artifact has `created_at`, `artifact_type`, `schema_version`, `run_id` | schema/audit pass | `artifact.created_at_missing` mutation fails |
| `FCG-04` | Command/source/search trace is complete and resolvable | all source refs resolve to commands and artifact refs | missing command/source refs and overclaimed search-only read mutations fail |
| `FCG-05` | Completeness metrics are independently recomputable | deterministic audit passes and prints recomputed metrics | `metric.drift` mutation fails |
| `FCG-06` | `standard` and `deep` command protocols are enforced | deep fixture contains `cmd.deep.001` through `cmd.deep.006` | missing deep step mutation fails with `deep.command_missing` |
| `FCG-07` | Deep mode materially enriches map quality | deep fixture shows parser/route/dependency/test-runner enrichment fields and higher or better-supported refs | deep fixture without enrichment fails with `parser.coverage_low` or equivalent audit code |
| `FCG-08` | Consumer views are filtered maps with resolvable selected refs | whitebox/graybox/blackbox views validate and admissions exist | unresolved selected ref mutation fails |
| `FCG-09` | Context admission loop is closed | `*-context-admission.json` decisions exist for requested consumers | missing admission result mutation fails |
| `FCG-10` | Human Gate is deterministic and actionable | triggering fixture emits work order with trigger codes, allowed decisions, timeout policy, blocking metrics | gate trigger without work order fails |
| `FCG-11` | Final answer is manifest-only | rendered summary validates against manifest | overclaim and hidden unknown summaries fail |
| `FCG-12` | Refill preserves prior truth and reports semantic item diffs | refill diff includes changed artifacts and item-level added/removed/changed sets | changed item without item diff fails |
| `FCG-13` | GitHub scope is read-only and tied to stable SHA | GitHub fixture records resolved SHA and mutation audit | mutation attempt fails |
| `FCG-14` | Runtime artifacts do not pollute source maps | source refs exclude `runs/`, `.checkout`, cache/build outputs | generated artifact leakage fixture/test fails |
| `FCG-15` | Policy is machine-readable and governs thresholds, exclusions, forbidden phrases | policy schema validates and validators load policy | missing required policy rule fails project validation |
| `FCG-16` | Spec coverage is audited | `docs/spec-implementation-coverage.md` maps every section to evidence/status | coverage audit flags unmapped MUST requirements |

### 21.2 Spec Coverage Audit

The project must maintain:

```text
docs/spec-implementation-coverage.md
```

Coverage rows must use this shape:

| Field | Required Meaning |
| --- | --- |
| `spec_ref` | Section number or stable requirement id |
| `requirement` | One sentence requirement |
| `tier` | `MVP-required | Full-required | Optional` |
| `status` | `implemented | partial | missing | deferred` |
| `positive_evidence` | script, schema, artifact, fixture, or audit path |
| `negative_evidence` | negative fixture/mutation or `not_applicable` with reason |
| `remaining_gap` | concrete missing work, empty only when implemented |

Coverage gate:

| Rule | Failure Code |
| --- | --- |
| A `MUST` requirement missing from coverage file | `coverage.requirement_unmapped` |
| `implemented` without positive evidence | `coverage.positive_evidence_missing` |
| `implemented` without negative evidence and no accepted reason | `coverage.negative_evidence_missing` |
| Full-required row marked implemented while test suite lacks matching fixture | `coverage.fixture_missing` |

## 22. User-Facing Invocation Templates

Users should not need to paste the full execution protocol. The orchestrator must expand short prompts into `project-cartographer-input.json`.

### 22.1 Local project bootstrap

```text
请用 Project Cartographer Agent 分析 /abs/path/to/repo。
```

默认展开为：

```text
mode=project_bootstrap
scope_mode=project_scope
requested_depth=standard
consumer_agents=code-surgeon,integration-inspector,customer-advocate
final_answer_from_manifest_only=true
```

### 22.2 Whole-project deep bootstrap

```text
请用 Project Cartographer Agent 分析 /abs/path/to/repo 的整个项目。
如果 standard 不足以派发下游，先展示 Human Gate；我确认后再 deep。
```

### 22.3 Path bootstrap

```text
请用 Project Cartographer Agent 分析 /abs/path/to/repo 的这些路径：
- path/one
- path/two
```

默认展开为 `path_bootstrap`，只能声明这些路径覆盖到的项目地图，不对未覆盖路径做全局声明。

### 22.4 GitHub read-only bootstrap

```text
请用 Project Cartographer Agent 分析 https://github.com/org/repo 的 main。
```

默认展开为 `github_bootstrap`。必须解析到稳定 SHA，只读 checkout，不允许 push、PR、远程写入或读取 secrets。

### 22.5 Downstream refill

```text
请用 Project Cartographer Agent 处理这个 refill request。
只回补 request 指定 scope，更新相关 artifact 和 consumer view，不重写历史结论。
```

### 22.6 最终回答最小格式

Project Cartographer 的最终回答应该短，但必须包含 manifest 允许的核心事实：

```text
已完成 Project Cartographer run: <run_id>。
scope: <scope_mode>, commit/SHA: <resolved_commit>, depth: <standard|deep>。
gate: <complete_enough_for_dispatch|incomplete_needs_scope_narrowing|inventory_only|blocked>。
unknown regions: <count and blocking summary>。
consumer views: <generated list>。
artifacts: <run_dir and key files>。
如触发 Human Gate：展示 work order，不继续下游。
```

最终回答不得包含 manifest 未允许的领域判断、风险结论或“全部理解”类声明。

## 23. Package Scripts

MVP-required scripts:

```json
{
  "validate": "node scripts/validate-project.mjs",
  "run:fixture:local-project": "node scripts/run-project-cartographer.mjs fixtures/local-project/input.json runs/local-project",
  "run:fixture:path-scope": "node scripts/run-project-cartographer.mjs fixtures/path-scope/input.json runs/path-scope",
  "run:fixture:github-scope": "node scripts/run-project-cartographer.mjs fixtures/github-scope/input.json runs/github-scope",
  "run:fixture:human-gate": "node scripts/run-project-cartographer.mjs fixtures/human-gate/input.json runs/human-gate",
  "render:final": "node scripts/render-final-answer-summary.mjs",
  "validate:final": "node scripts/validate-final-answer-summary.mjs",
  "test:cartographer": "node scripts/test-project-cartographer.mjs",
  "verify:cartographer": "npm run validate && npm run test:cartographer"
}
```

Full-required scripts:

```json
{
  "audit:spec-coverage": "node scripts/audit-spec-coverage.mjs",
  "audit:fixture:local-project": "node scripts/deterministic-audit.mjs runs/local-project runs/local-project-audit",
  "run:fixture:inventory-only": "node scripts/run-project-cartographer.mjs fixtures/inventory-only/input.json runs/inventory-only",
  "run:fixture:deep-project": "node scripts/run-project-cartographer.mjs fixtures/deep-project/input.json runs/deep-project",
  "run:fixture:refill": "node scripts/run-refill-scope.mjs runs/local-project fixtures/refill/request.json runs/refill"
}
```

Script rules:

| Rule | Failure Code |
| --- | --- |
| package script references missing file | `script.target_missing` |
| required fixture script exits non-zero unexpectedly | `fixture.unexpected_failure` |
| required negative fixture exits zero unexpectedly | `fixture.expected_failure_missing` |
| `audit:spec-coverage` missing while claiming `review_grade` | `coverage.audit_missing` |

## 24. Verification Commands

`runnable_mvp` implementation must pass:

```bash
npm run validate
npm run test:cartographer
npm run verify:cartographer
```

`review_grade` implementation must additionally pass a full-spec audit command. If the command is not implemented yet, status cannot be `review_grade`.

```bash
npm run audit:spec-coverage
npm run verify:cartographer
```

Minimum expected metrics:

```json
{
  "repository_index_coverage_rate": 0.95,
  "unknown_region_rate_max": 0.15,
  "module_map_coverage_rate": 0.9,
  "entrypoint_detection_rate": 0.8,
  "consumer_view_generation_rate": 1,
  "consumer_view_ref_resolution_rate": 1,
  "unknown_region_consumer_impact_coverage_rate": 1
}
```

Required negative fixtures:

| Fixture | Expected Failure |
| --- | --- |
| missing target input | `scope_admission.scope_missing` |
| diff without prior map | `scope_admission.diff_without_prior_map` |
| unresolved consumer ref | `consumer_view.ref_unresolved` |
| confidence without source refs | `confidence.source_ref_missing` |
| hidden unknown in final answer | `unknown_region.hidden` |
| final answer overclaim | `final_answer.project_overclaim` |
| GitHub mutation attempt | `github_scope.remote_mutation_attempted` |
| missing command ref | `command_ref.unresolved` |
| missing source ref | `source_ref.unresolved` |
| search-only evidence overclaimed as source read | `source_ref.overclaimed_read` |
| metric drift between gate and recomputed audit | `metric mismatch` |
| generated runtime artifact leaks into source map | test must fail before release |
| missing context admission result | `context_admission.result_missing` |
| missing deep logical command | `deep.command_missing` |
| changed refill artifact without semantic item diff | `refill.item_diff_missing` |
| missing created_at in generated artifact | `artifact.created_at_missing` |
| coverage row marked implemented without evidence | `coverage.positive_evidence_missing` |

### 24.1 Release Readiness Matrix

| Release Label | Required Commands | Required Status |
| --- | --- | --- |
| `docs-only` | `npm run validate` | spec and project files exist |
| `mvp-preview` | `npm run verify:cartographer` | `implementation_status=partial_mvp` or better |
| `mvp-usable` | `npm run verify:cartographer` plus all MVP-required rows implemented in coverage file | `implementation_status=runnable_mvp` |
| `review-grade` | `npm run verify:cartographer` plus `npm run audit:spec-coverage` | `implementation_status=review_grade` |

## 25. Review Checklist

| Question | Required Answer |
| --- | --- |
| Does the Agent produce structured maps instead of only summaries? | yes |
| Are unknown regions explicit and measurable? | yes |
| Are generated/vendor/dependency exclusions recorded? | yes |
| Are core artifact minimum schemas defined? | yes |
| Are metric numerator/denominator/data sources defined? | yes |
| Is `standard` vs `deep` index depth operationally defined? | yes |
| Is canonical input defined? | yes |
| Can a short prompt be expanded into canonical input? | yes |
| Does the Agent index a new project before selecting specialist targets? | yes |
| Are stage-level inputs, outputs, pass criteria, and failure paths defined? | yes |
| Are minimum command protocols defined? | yes |
| Are command/source/search traces machine-readable? | yes |
| Are consumer views separate for whitebox, graybox, and blackbox? | yes |
| Must downstream agents perform context admission? | yes |
| Can downstream agents request refill? | yes |
| Does Human Gate have a machine-readable work order? | yes |
| Does Human Gate define blocking/gate/warning severity? | yes |
| Does GitHub scope remain read-only and tied to resolved SHA? | yes |
| Does final answer use a manifest allowlist? | yes |
| Does final answer avoid "all code understood" and release claims? | yes |
