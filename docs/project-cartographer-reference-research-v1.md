# Project Cartographer Reference Research v1

## 0. 文档定位

本文档调研以下本地参考项目，并提取可直接支撑 `Project-Cartographer-Agent` v1 优化或重构的证据：

```text
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter
/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis
```

调研目标不是选择“接入哪个工具”，而是提取可转译成 Project Cartographer 方案的工程经验：

```text
LLM 怎么被约束消费项目地图。
脚本怎么稳定采集项目事实。
Skill 怎么规定何时必须运行脚本。
Parser / LSP / callgraph 什么时候进入 standard、deep、refill。
哪些指标可以机器化验收。
```

本文档的输出将作为 [project-cartographer-optimization-plan-v1.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/project-cartographer-optimization-plan-v1.md) 的证据来源。

## 1. 总体结论

v1 应吸收的是“模式”，不是“工具栈”：

| 结论 | 证据来源 | 对 Project Cartographer 的直接影响 |
| --- | --- | --- |
| Repo map 必须有 token budget 和 relevance ranking | aider | 增加 `map-budget-report.json` 或在 `parser-quality-report.json` 中记录 map token budget、rank reason |
| 大项目事实采集必须先脚本化，再给 LLM 搜索/归纳 | repomix | `script-trigger-audit.json` 应记录 file search、collection、security、metrics、output 阶段 |
| Skill 应声明触发条件和禁止触发条件 | repomix skill、OpenHands skills | Project Cartographer skills 应加入 trigger / do-not-trigger / required-script sections |
| Symbol / LSP 工具要返回可裁剪摘要，不能默认塞 full body | Serena | deep/refill 中必须有 `max_answer_chars`、shortened result、source refs |
| LSP 启动失败不能静默降级为“已理解” | Serena | `deep_script.failure_to_unknown_or_gate = 1.0` |
| TS 精确解析应优先用 tsconfig 和 Compiler API 风格项目模型 | ts-morph | TS parser quality fixture 应覆盖 tsconfig、imports、referencing source files |
| 多语言 parser 应支持增量和 query/tag 输出，但失败必须显式 unknown | tree-sitter | standard 可用轻量 tags/query，refill 可升级 parser；失败进入 `parser_quality.hidden_failure=0` |
| Go 调用图适合 deep/refill，算法必须记录 | go-callvis | `deep_script.algorithm_recorded = 1.0`，`standard` 不默认全量 callgraph |
| Agent 编排需要仓库级常驻指令、公共 skill、项目 skill 的加载顺序 | OpenHands | Project Cartographer 应区分 root orchestrator skill、repo-specific context、task-triggered skill |

## 2. 证据矩阵

| 项目 | 本地证据 | 可吸收经验 | v1 可量化改动 |
| --- | --- | --- | --- |
| aider | `aider/aider/repomap.py` | tree-sitter tags、def/ref 图、PageRank、token budget 二分截断、mtime cache、important root files | `map_ranked_items_source_ref_rate=1.0`; `map_budget_fit_error<=0.15`; `important_file_coverage>=0.95` |
| repomix | `repomix/src/core/packager.ts`、`fileCollect.ts`、`securityCheck.ts`、`packSkill.ts`、`skills/repomix-explorer/SKILL.md` | pack pipeline、并行文件收集、安全扫描、token metrics、skill reference 输出、skill trigger/do-not-trigger | `script_trigger.required_command_coverage=1.0`; `suspicious_file_excluded_count recorded`; `output_token_count_present=1.0` |
| Serena | `serena/tools/symbol_tools.py`、`ls_manager.py`、`mcp.py`、`project.py` | symbol overview、find symbol、reference 查找、LSP 多语言管理、tool marker/read-only hints、ignore spec | `deep_tool_read_only_hint=1.0`; `lsp_start_failure_gates=1.0`; `symbol_result_shortenable=1.0` |
| OpenHands | `skills/README.md`、`default-tools.md`、`skill_loader.py`、`app_conversation_service_base.py` | public/user/org/project/sandbox skill merge、repo agent always active、MCP tool mount、later skill overrides earlier skill | `skill_source_recorded=1.0`; `skill_merge_order_recorded=1.0`; `repo_context_loaded_before_task_skill=1.0` |
| ts-morph | `docs/setup/adding-source-files.md`、`details/source-files.md`、`details/imports.md`、`navigation/finding-references.md` | tsconfig 项目模型、dependency resolution、import/export、referencing files、find references | `ts_route_precision>=0.90`; `ts_import_dependency_ref_resolution=1.0`; `tsconfig_detected=1.0` |
| tree-sitter | `docs/src/using-parsers/*`、`docs/src/cli/tags.md`、`crates/cli/src/tags.rs` | named nodes、field names、included ranges、incremental parse、tags 输出 def/ref、timing | `parser_failure_hidden_as_known=0`; `tag_output_has_def_ref=1.0`; `parser_elapsed_recorded=1.0` |
| go-callvis | `analysis.go`、`main.go`、`dot.go` | Go SSA、packages.LoadAllSyntax、static/cha/rta/vta 算法、include/ignore/limit/focus、DOT 输出 | `go_deep_algorithm_recorded=1.0`; `go_callgraph_scope_filters_recorded=1.0`; `go_callgraph_output_is_supplemental=1.0` |

## 3. aider

### 3.1 关键观察

aider 的 `RepoMap` 给 Project Cartographer 最大的启发不是“复制 PageRank”，而是这套闭环：

```text
tree-sitter tags
-> definition/reference graph
-> user-mentioned files/idents personalization
-> PageRank ranking
-> token budget binary search
-> concise tree context
```

本地证据：

- `RepoMap` 默认 `map_tokens=1024`，维护 `max_context_window` 和 `map_mul_no_files`，无 chat files 时会扩大 repo map 视野：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:47)
- token count 对长文本使用抽样估算，避免全量 tokenization：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:89)
- tags cache 使用 mtime，cache 异常会重建或降级到内存 cache：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:177)
- tree-sitter query 抽取 `name.definition.*` 和 `name.reference.*`，缺少 ref 时用 pygments 回补：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:279)
- ranking 用 `networkx.MultiDiGraph`，按 def/ref 建边，并根据 mentioned idents、chat files、identifier 形态调整权重：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:365)
- 输出 repo map 时用二分搜索逼近 token budget，允许 15% 误差：[repomap.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/repomap.py:629)
- root important files 列表覆盖 README、manifest、CI、Docker、OpenAPI、配置、测试等：[special.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/aider/aider/special.py:3)

### 3.2 可转译到 Project Cartographer

| aider 经验 | Project Cartographer 转译 |
| --- | --- |
| map 有明确 token budget | v1 增加 `map_budget` 字段，记录 target tokens、actual tokens、fit error |
| ranking 不是自然语言判断，而是 def/ref 图和 personalization | `entrypoint-map` / `module-map` 增加 `rank_reason`，来源只能是 file/path/def/ref/manifest/consumer target |
| cache 使用 mtime 且可降级 | `index-cache-manifest.json` 支持 file hash/mtime，cache 失败必须全量重建或 unknown |
| important files 是第一层地图核心 | `repository-index.json` 增加 `important_root_files`，覆盖 README、manifest、CI、deploy、security、openapi |
| map 输出只展示 line of interest 上下文 | final summary 不展示 full file，consumer views 只引用 source refs 和必要摘要 |

### 3.3 不应照搬

- 不把 PageRank 排名解释成模块真实职责。
- 不把 token budget map 当作完整项目理解。
- 不把未被 tags query 支持的语言静默忽略，应进入 parser quality / unknown。

### 3.4 建议指标

| Metric | Target |
| --- | ---: |
| important root file detection recall on fixtures | `>= 0.95` |
| map budget fit error | `<= 0.15` |
| ranked item source refs resolve | `1.0` |
| parser unsupported file hidden as known | `0` |

## 4. repomix

### 4.1 关键观察

repomix 最值得吸收的是“脚本事实管线”的组织方式，而不是把整个仓库打包给 LLM。

本地证据：

- `PackResult` 明确返回 files、chars、tokens、git diff/log token count、安全结果、processed files、safe paths、skipped files：[packager.ts](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/src/core/packager.ts:22)
- pack 流程先 load token cache、prefetch sort data，再 search、sort、collect、git diff/log、安全检查、process、sort、output、metrics：[packager.ts](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/src/core/packager.ts:83)
- file collection 用固定并发 50，并记录 skipped reason：[fileCollect.ts](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/src/core/file/fileCollect.ts:9)
- security check 不只扫文件，也扫 working tree diff、staged diff、git log，并限制 worker 并发：[securityCheck.ts](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/src/core/security/securityCheck.ts:21)
- skill output 拆为 summary、structure、files、techStack references，再生成 SKILL.md，并重新计算 token count：[packSkill.ts](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/src/core/skill/packSkill.ts:25)
- repomix-explorer skill 明确 trigger / do-not-trigger，要求先 pack，再 grep/read 输出，不直接读完整大文件：[SKILL.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/repomix/skills/repomix-explorer/SKILL.md:1)

### 4.2 可转译到 Project Cartographer

| repomix 经验 | Project Cartographer 转译 |
| --- | --- |
| PackResult 是事实采集 summary | `project-cartographer-run.json` 增强 metrics：file count、token estimate、skipped count、suspicious count |
| 阶段化 pipeline | `script-trigger-audit.json` 记录 search/collect/process/security/metrics/view/final-answer 阶段 |
| skipped files 有 reason | `unknown-region-report.json` 应区分 skipped、excluded、parser_failed、size_limited |
| security scan 覆盖 diff/log | GitHub/local 任务中，secrets/sensitive paths 进入 `scope-admission` 或 `security-scan-summary` |
| skill 生成 references | Cartographer 可生成 repo-local “read-only reference skill”，但默认 off，必须 Human Gate |
| skill 规定 trigger/do-not-trigger | 所有 Project Cartographer skills 增加这两段 |

### 4.3 不应照搬

- 不把 packed full content 作为 final answer source of truth。
- 不默认把输出写进目标 repo。
- 不用 grep pattern 结果替代 schema 化的 artifact。

### 4.4 建议指标

| Metric | Target |
| --- | ---: |
| script pipeline stage coverage | `1.0` |
| skipped item reason coverage | `1.0` |
| command refs for each required stage | `1.0` |
| security/suspicious result recorded when enabled | `1.0` |

## 5. Serena

### 5.1 关键观察

Serena 说明了 deep/refill 该怎么做：不是让 LLM 继续猜，而是给它 symbol-level、LSP-backed、可裁剪的工具。

本地证据：

- `GetSymbolsOverviewTool` 强调新文件理解应先调用 overview，输出按 kind 分组，并在过长时返回 kind counts 或 depth-0 summary：[symbol_tools.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/tools/symbol_tools.py:36)
- `FindSymbolTool` 支持全局/局部 symbol search、depth、body/info 开关、kind include/exclude、max_matches、max_answer_chars；超出 match 上限时返回 shortened result：[symbol_tools.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/tools/symbol_tools.py:126)
- LSP manager 并行启动多语言 server；任一 server 启动失败会停止已启动 server 并 fail fast，而不是静默降级：[ls_manager.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/ls_manager.py:90)
- MCP tool 生成时把 tool docstring 转成 schema description，并根据 `can_edit()` 设置 `readOnlyHint/destructiveHint`：[mcp.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/mcp.py:183)
- Project 维护 ignore spec，合并 global/project/gitignore，并异步准备：[project.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/project.py:76)
- Tool marker 区分 optional、symbolic read、symbolic edit、can edit：[tools_base.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/serena/src/serena/tools/tools_base.py:82)

### 5.2 可转译到 Project Cartographer

| Serena 经验 | Project Cartographer 转译 |
| --- | --- |
| 新文件先 overview，不直接 body | `refill request` 默认先生成 `symbol-overview`，只有下游明确需要才读 body |
| 查询结果过大时返回 shortened result | `deep/refill` artifact 必须支持 `max_answer_chars` 与 fallback summary |
| LSP 启动失败 fail fast | deep/refill LSP 失败必须进入 unknown 或 Human Gate |
| tool annotations 标识 read-only/destructive | future MCP query server 返回 readOnlyHint；写类工具默认 disabled |
| ignore spec 合并 global/project/gitignore | repository indexing 应记录 ignore source，并可审计 |
| optional tools 默认关闭 | LSP/callgraph/graph query 默认 off，仅 trigger 时启用 |

### 5.3 不应照搬

- 不把 Project Cartographer 做成编辑/重构工具。
- 不默认打开 symbolic edit。
- 不用 LSP 替代 standard indexing；LSP 只在 deep/refill 触发。

### 5.4 建议指标

| Metric | Target |
| --- | ---: |
| deep/refill result has max_answer_chars or equivalent cap | `1.0` |
| LSP failure becomes unknown/gate | `1.0` |
| read-only/deep tool annotation coverage | `1.0` |
| ignored path source recorded | `1.0` |

## 6. OpenHands

### 6.1 关键观察

OpenHands 的参考价值在 skill/microagent 编排，而不是本次本地 checkout 中未展开的 agent controller。

本地证据：

- skills 被定义为 domain-specific knowledge 和 task-specific workflows：[skills/README.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/skills/README.md:1)
- skills 来源分 public shareable 和 repository private instructions：[skills/README.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/skills/README.md:13)
- repo instructions 会先加载，knowledge agents 按关键词触发：[skills/README.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/skills/README.md:62)
- repo agents 是项目级、团队级、always active、locally maintained：[skills/README.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/skills/README.md:93)
- `default-tools.md` 是 always activated repo microagent，并用 frontmatter 挂载 MCP server：[default-tools.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/skills/default-tools.md:1)
- app conversation service 通过 agent-server 单次加载 public/user/org/project/sandbox skills，再 merge 到 agent context；重复名称后者覆盖前者：[app_conversation_service_base.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/openhands/app_server/app_conversation/app_conversation_service_base.py:97)
- skill loader 把 triggers 转成 TaskTrigger 或 KeywordTrigger：[skill_loader.py](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/OpenHands/openhands/app_server/app_conversation/skill_loader.py:361)

### 6.2 可转译到 Project Cartographer

| OpenHands 经验 | Project Cartographer 转译 |
| --- | --- |
| repo agent always active | `skills/orchestrator/SKILL.md` 做常驻总控，repository-indexing/module-cartography/view-generation 按阶段触发 |
| public/user/org/project/sandbox skill 来源 | `skill-trigger-audit.json` 记录 skill source 和 merge order |
| later skills override earlier | 若用户给出项目特定规则，应覆盖默认规则并记录 override |
| MCP tools 可由 skill frontmatter 挂载 | 未来 `project-cartographer-query` MCP 可以由 skill 挂载，但默认 read-only |
| task/keyword trigger 区分 | Project Cartographer 要有 `/cartograph` 类任务触发和 “分析项目/建立地图” 关键词触发 |

### 6.3 不应照搬

- 不把 Project Cartographer 变成全功能 coding agent。
- 不默认安装 repo-local skill 或 hook。
- 不允许项目私有 skill 覆盖根规范红线。

### 6.4 建议指标

| Metric | Target |
| --- | ---: |
| skill source recorded | `1.0` |
| skill merge order recorded | `1.0` |
| repo context loaded before task skill | `1.0` |
| root invariant override blocked | `1.0` |

## 7. ts-morph

### 7.1 关键观察

ts-morph 适合作为 TypeScript 精确事实采集脚本的参考。它的价值是用 TypeScript Compiler API 的项目模型，而不是靠 grep 猜 route/type/import。

本地证据：

- 项目可从 `tsconfig.json` 加载 source files，也可关闭自动加载或手动添加 globs：[adding-source-files.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph/docs/setup/adding-source-files.md:1)
- 默认会解析 source file dependency，也可关闭或手动 `resolveSourceFileDependencies()`：[adding-source-files.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph/docs/setup/adding-source-files.md:19)
- source file 可判断 declaration、external library、node_modules，并获取 referenced/referencing files：[source-files.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph/docs/details/source-files.md:1)
- import declarations 可获取 module specifier、referenced source file、relative import、default/named imports：[imports.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph/docs/details/imports.md:1)
- `findReferences()` 和 `getDefinitions()` 可做 symbol references/definition：[finding-references.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/ts-morph/docs/navigation/finding-references.md:1)

### 7.2 可转译到 Project Cartographer

| ts-morph 经验 | Project Cartographer 转译 |
| --- | --- |
| tsconfig 驱动项目模型 | TS parser script 第一阶段先识别 tsconfig/workspaces |
| dependency resolution 可开关 | standard 可关闭重解析，deep/refill 再启用 |
| import specifier 可解析到 source file | `module-dependency-index` 或 lightweight dependency hints 必须带 resolved/unresolved |
| external library/node_modules 可判断 | external dependency 和 excluded roots 更准确 |
| references/definitions 支持 | deep/refill 用于下游 whitebox，不进入 standard 默认 |

### 7.3 不应照搬

- 不使用 ts-morph 做写入/重构。
- 不把所有 TS 类型级分析放进 standard。
- 不因 tsconfig 缺失就失败；应 fallback 到 globs + unknown。

### 7.4 建议指标

| Metric | Target |
| --- | ---: |
| tsconfig/workspace detection | `1.0` on fixtures |
| TS import source ref resolution | `>= 0.90` |
| unresolved import explicitly recorded | `1.0` |
| TS route/handler precision | `>= 0.90` |
| TS route/handler recall | `>= 0.85` |

## 8. tree-sitter

### 8.1 关键观察

tree-sitter 适合作为多语言轻量 parser 的长期底座。v1 不需要重度接入，但应吸收它的输出模型和 failure discipline。

本地证据：

- syntax node 有 type、byte range、row/column range，适合 source refs：[basic-parsing.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/using-parsers/2-basic-parsing.md:1)
- named node / anonymous node 区分可帮助抽象出 AST-like 节点：[basic-parsing.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/using-parsers/2-basic-parsing.md:64)
- field name 可稳定定位子节点：[basic-parsing.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/using-parsers/2-basic-parsing.md:99)
- incremental parse 支持 old tree + edit range，并可跨线程 copy tree：[advanced-parsing.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/using-parsers/3-advanced-parsing.md:1)
- multi-language documents 可用 included ranges：[advanced-parsing.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/using-parsers/3-advanced-parsing.md:39)
- `tree-sitter tags` 输出 def/ref、span、line、docs，并支持 timing：[tags.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/docs/src/cli/tags.md:1)、[tags.rs](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/tree-sitter/crates/cli/src/tags.rs:15)

### 8.2 可转译到 Project Cartographer

| tree-sitter 经验 | Project Cartographer 转译 |
| --- | --- |
| node range 完整 | 所有 parser 产物 source refs 统一为 file + line/byte range |
| named node/field names | parser adapter 输出 `node_kind`、`field_path`、`source_kind=tree_sitter` |
| incremental parse | v1.1 incremental refresh 可只重算 changed file parser output |
| multi-language ranges | TSX/MDX/Vue/Svelte 等可标为 `mixed_language_region` |
| tags def/ref | lightweight language-neutral rank 可以从 def/ref tags 开始 |
| timing | parser-quality-report 记录 elapsed_ms |

### 8.3 不应照搬

- 不用 tree-sitter 取代 TypeScript Compiler API 的类型级能力。
- 不把 parser success 等同于语义正确。
- 不支持的 grammar 必须进入 unknown，而非跳过。

### 8.4 建议指标

| Metric | Target |
| --- | ---: |
| parser elapsed recorded | `1.0` |
| parse failure recorded as unknown | `1.0` |
| source range present on parser item | `1.0` |
| mixed-language region detected or explicitly unknown | `1.0` |

## 9. go-callvis

### 9.1 关键观察

go-callvis 说明 Go callgraph 应该作为 deep/refill supplemental evidence，而不是 standard 项目地图默认步骤。

本地证据：

- 使用 `packages.LoadAllSyntax` 和 SSA 构建 program：[analysis.go](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis/analysis.go:86)
- 支持 `static`、`cha`、`rta`、`vta` 四种 callgraph algorithm：[analysis.go](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis/analysis.go:24)
- RTA/VTA 要求 main packages，并把 main/init 作为 roots：[analysis.go](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis/analysis.go:109)
- CLI 支持 focus/group/limit/ignore/include/nostd/nointer/tests/algo 等过滤和算法参数：[main.go](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis/main.go:24)
- DOT 输出有 cluster/node/edge 模型和 Graphviz 转换：[dot.go](/Users/yangxianghao/Desktop/work_space/sealos-works/career/cartcartographer-test/go-callvis/dot.go:1)

### 9.2 可转译到 Project Cartographer

| go-callvis 经验 | Project Cartographer 转译 |
| --- | --- |
| 算法选择影响结果 | `callgraph-index` 必须记录 algorithm，不允许只写 “Go callgraph” |
| RTA/VTA 需要 main roots | 若 main root 不存在，deep/refill 不失败成 known，而是记录 unavailable |
| focus/limit/include/ignore 控制噪声 | deep/refill 必须有 explicit scope filters |
| DOT 是视图，不是事实 | 原始 DOT 只能 supplemental raw artifact，核心边要归一化 |

### 9.3 不应照搬

- 不默认对大 Go monorepo 跑全量 callgraph。
- 不把 callgraph edge 当作 bug/risk。
- 不依赖图像输出作为机器证据。

### 9.4 建议指标

| Metric | Target |
| --- | ---: |
| Go deep algorithm recorded | `1.0` |
| Go callgraph scope filters recorded | `1.0` |
| missing main package becomes unavailable/unknown | `1.0` |
| supplemental callgraph edge source refs resolve | `1.0` |

## 10. 对 v1 计划的直接修改建议

以下建议应回写到 [project-cartographer-optimization-plan-v1.md](/Users/yangxianghao/Desktop/work_space/sealos-works/career/Project-Cartographer-Agent/docs/project-cartographer-optimization-plan-v1.md)。

### 10.1 Phase 调整

建议将 v1 Phase 调整为：

| Phase | 名称 | 参考证据 | 交付 |
| --- | --- | --- | --- |
| 1 | Skill-Governed Script Trigger Contract | repomix skill、OpenHands skills | trigger/do-not-trigger、required script matrix、`script-trigger-audit.json` |
| 2 | Script Fact Pipeline Hardening | repomix pack pipeline | search/collect/process/security/metrics 阶段审计 |
| 3 | Map Ranking and Budget | aider | `map-budget-report.json`、important files、rank reasons |
| 4 | LLM Synthesis Boundary | Serena/OpenHands | `llm-synthesis-boundary.json`、skill source/merge audit |
| 5 | TS/Go Parser Quality Lift | ts-morph、tree-sitter、go-callvis | `parser-quality-report.json`、TS/Go fixtures |
| 6 | Incremental Refresh | aider cache、tree-sitter incremental、repomix token cache | `index-cache-manifest.json`、`changed-file-impact.json` |
| 7 | Optional Deep/Refill Tools | Serena、go-callvis | LSP/callgraph supplemental artifacts, default off |

### 10.2 新增产物

| Artifact | 来源证据 | 目的 | 必要性 |
| --- | --- | --- | --- |
| `script-trigger-audit.json` | repomix/OpenHands | 证明 skill 要求的脚本阶段执行 | v1 required |
| `script-fact-pipeline-report.json` | repomix | 记录 search/collect/process/security/metrics | v1 required |
| `map-budget-report.json` | aider | 记录 map token budget、actual、fit error、rank reasons | v1 required |
| `llm-synthesis-boundary.json` | Serena/OpenHands | 约束 LLM 归纳字段 | v1 required |
| `parser-quality-report.json` | ts-morph/tree-sitter/go-callvis | 衡量 parser success、unknown、precision/recall | v1 required |
| `index-cache-manifest.json` | aider/repomix/tree-sitter | 增量刷新 | v1.1 |
| `changed-file-impact.json` | repomix/git + Cartographer artifacts | 增量影响分析 | v1.1 |

### 10.3 新增或强化 failure codes

| Code | 参考证据 | Trigger |
| --- | --- | --- |
| `script_trigger.required_stage_missing` | repomix pipeline | required script stage absent |
| `script_fact.skipped_reason_missing` | repomix skipped files | skipped file lacks reason |
| `map_budget.fit_error_exceeded` | aider token budget | actual token budget exceeds target tolerance |
| `map_rank.source_ref_missing` | aider tags/source refs | ranked item lacks source refs |
| `llm_synthesis.source_ref_missing` | Serena/OpenHands tool discipline | LLM-synthesized field lacks source refs |
| `deep_tool.output_too_large_uncapped` | Serena shortened results | deep/refill output lacks cap or fallback summary |
| `deep_tool.unavailable_not_gated` | Serena fail fast | LSP/callgraph unavailable but not unknown/gated |
| `parser_quality.hidden_failure` | tree-sitter/parser discipline | parser failure emitted as known |
| `callgraph.algorithm_missing` | go-callvis | Go callgraph emitted without algorithm |

### 10.4 v1 可量化验收指标

| Metric | Target | 证据来源 |
| --- | ---: | --- |
| required script stages recorded | `1.0` | `script-trigger-audit.json` |
| skipped/excluded/unknown reason coverage | `1.0` | `script-fact-pipeline-report.json`, `unknown-region-report.json` |
| map budget fit error | `<= 0.15` | `map-budget-report.json` |
| ranked item source ref resolution | `1.0` | `map-budget-report.json` |
| LLM synthesis artifact/source ref coverage | `1.0` | `llm-synthesis-boundary.json` |
| TS route/handler precision | `>= 0.90` | `parser-quality-report.json` |
| TS route/handler recall | `>= 0.85` | `parser-quality-report.json` |
| Go handler precision | `>= 0.90` | `parser-quality-report.json` |
| Go handler recall | `>= 0.85` | `parser-quality-report.json` |
| deep/refill output cap coverage | `1.0` | deep/refill report |
| unsupported parser hidden as known | `0` | `parser-quality-report.json` |
| incremental unchanged artifact hash stability | `>= 0.95` | `index-cache-manifest.json` |

## 11. 参考项目优先级

| 优先级 | 项目 | 原因 |
| ---: | --- | --- |
| P0 | repomix | 直接支持 script fact pipeline、metrics、skill trigger |
| P0 | aider | 直接支持 map ranking、token budget、important files |
| P0 | Serena | 直接支持 deep/refill、symbol tools、MCP read-only hints |
| P1 | OpenHands | 支持 skill source/merge/always-active repo context |
| P1 | ts-morph | 支持 TS precision parser |
| P1 | tree-sitter | 支持 multi-language parser discipline and incremental ideas |
| P2 | go-callvis | 支持 Go deep/refill callgraph |

## 12. 调研结论

Project Cartographer v1 最应该吸收的不是重型外部工具，而是以下工程结构：

```text
1. 像 repomix 一样，把项目事实采集拆成可审计脚本 pipeline。
2. 像 aider 一样，给 repo map 加 ranking、important files 和 token budget。
3. 像 Serena 一样，把 deep/refill 做成可裁剪、read-only、失败显式的 symbol 工具层。
4. 像 OpenHands 一样，用 skill 来源、加载顺序和触发条件约束 Agent 行为。
5. 像 ts-morph/tree-sitter/go-callvis 一样，把语言精确分析放在适合的位置：TS/Go quality lift 和 deep/refill，而不是 standard 全量默认。
```

这组结论可以直接支撑 v1 计划从“LLM + 脚本 + Skill 约束”的方向继续细化，并把“什么时候必须脚本化”落成可测试、可量化、可审计的实现要求。
