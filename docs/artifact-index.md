# Project Cartographer Artifact Index

This document lists the current implementation artifacts and their role in the Project Cartographer Agent runtime.

## Input

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `project-cartographer-input.json` | user fixture / orchestrator normalization | Canonical input for every run |
| `prompt-adapter-fixture-report.json` | `scripts/test-prompt-adapter.mjs` | Prompt-to-input fixture metrics for local paths, GitHub URLs, path scopes, invalid targets, and consumer selection |
| `policies/project-cartographer-policy.json` | maintained policy file | Exclusions, thresholds, large-project rules, forbidden final-answer phrases |

## Run Envelope And Scope

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `project-cartographer-run.json` | `scripts/run-project-cartographer.mjs` | Run envelope, target, mode, index depth |
| `scope-admission.json` | `scripts/run-project-cartographer.mjs` | Scope resolution, commit, worktree state, admission status |

## Trace

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `project-cartographer-command-summary.json` | runner | Command/logical-step audit trail |
| `project-cartographer-source-map.json` | runner | Source refs with file path, line span, evidence type, command ref |
| `project-cartographer-search-trace.json` | runner | Search queries, selected refs, unread hit counts |

## Project Map

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `repository-index.json` | runner | Indexed roots, exclusions, file counts, coverage |
| `project-skeleton.json` | runner | L1 roots, languages, build indicators |
| `module-map.json` | runner | L2 module candidates and domain candidates |
| `entrypoint-map.json` | runner | API/page/worker/CLI/controller entrypoints |
| `contract-source-index.json` | runner | Contract/schema/type/proto/OpenAPI candidates |
| `data-object-index.json` | runner | Domain model, DTO, event, config data objects |
| `external-dependency-index.json` | runner | External dependency candidates |
| `test-asset-index.json` | runner | Unit/integration/e2e/fixture/mock assets |
| `unknown-region-report.json` | runner | Unknown regions and consumer impact |

## Consumer Views

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `whitebox-context-view.json` | runner | Filtered context for Code Surgeon |
| `graybox-context-view.json` | runner | Filtered context for Integration Inspector |
| `blackbox-context-view.json` | runner | Filtered context for Customer Advocate |
| `*-context-admission.template.json` | runner | Required admission template for downstream Agents |
| `*-context-admission.json` | runner | Default admission result with decision, checked refs, unknown impacts, and refill requirements |

## Governance

| Artifact | Produced By | Purpose |
| --- | --- | --- |
| `completeness-gate-report.json` | runner | Metrics, gate status, blocking gaps |
| `human-gate-work-order.project-cartographer.json` | runner when triggered | Human work order with severity and allowed decisions |
| `project-cartographer-final-answer-manifest.json` | runner | Allowlist for final-answer claims |
| `github-mutation-audit.json` | GitHub mode | Read-only remote mutation audit |
| `repository-cache-manifest.json` | GitHub mode | Cache key, resolved commit, scope hash, invalidation reason, checkout path, and mutation audit ref |
| `index-cache-manifest.json` | `scripts/run-incremental-cartographer.mjs` | Incremental refresh cache status, scope hash, artifact hash stability, and run-time ratio |
| `changed-file-impact.json` | `scripts/run-incremental-cartographer.mjs` | Changed file impact map with affected artifact refs and fallback action |
| `project-cartographer-refill-response.json` | `scripts/run-refill-scope.mjs` | Response to downstream refill request after scoped re-indexing |
| `project-cartographer-refill-diff.json` | `scripts/run-refill-scope.mjs` | Changed-artifact and item-level semantic diff linking prior run refs to the refill run |
| `project-cartographer-map-diff` | `scripts/diff-project-map.mjs` | Cross-run changed-artifact and item-level semantic diff for arbitrary Project Cartographer runs |
| `deterministic-audit-report.json` | `scripts/deterministic-audit.mjs` | AI-free schema/ref/metric/claim audit result |
| `script-trigger-audit.json` | `scripts/run-project-cartographer.mjs` | Skill-required stage execution and command-ref coverage |
| `script-fact-pipeline-report.json` | `scripts/run-project-cartographer.mjs` | Scope/search/collect/process/security/metrics/output/validate pipeline audit |
| `map-budget-report.json` | `scripts/run-project-cartographer.mjs` | Ranked map items, important root files, and deterministic token budget |
| `llm-synthesis-boundary.json` | `scripts/run-project-cartographer.mjs` | Source and artifact boundaries for LLM-synthesized fields |
| `parser-quality-report.json` | `scripts/run-project-cartographer.mjs` | Parser success/failure/unknown accounting and fixture precision/recall |
| `v1-validation-closure-report.json` | `scripts/generate-v1-validation-closure-report.mjs` | Global v1 closure ledger for schemas, artifacts, fixtures, package commands, skills, and execution status |
| `deep-tools-report.json` | `scripts/test-deep-tools.mjs` | Optional deep/refill tool policy report for output caps, unavailable-tool gating, and supplemental Go callgraph metadata |

## Input Generation

| Script | Produced By | Purpose |
| --- | --- | --- |
| `scripts/create-input-from-request.mjs` | prompt-to-input adapter | Converts short local path, GitHub URL, path-scope, depth, and consumer-agent prompts into canonical `project-cartographer-input.json` without reading target source files or generating map facts |
| `scripts/run-incremental-cartographer.mjs` | incremental refresh runner | Reuses prior artifacts when observed file hashes are unchanged and falls back to full rebuild with changed-file impact reporting when they differ |
| `fixtures/prompt-to-input/cases.json` | maintained fixture set | Ground truth for prompt adapter partitions and release sample counts |

## Planning And Research

| Document | Produced By | Purpose |
| --- | --- | --- |
| `docs/project-cartographer-agent-spec.md` | maintained spec | Long-term Project Cartographer behavior, artifact contract, gates, and acceptance criteria |
| `docs/project-cartographer-optimization-plan-v1.md` | maintained plan | v1 optimization roadmap for LLM + script + skill-governed project cartography |
| `docs/project-cartographer-reference-research-v1.md` | local reference research | Evidence matrix from aider, repomix, Serena, OpenHands, ts-morph, tree-sitter, and go-callvis for v1 planning |
| `docs/spec-implementation-coverage.md` | coverage audit | Mapping between the long-term spec and current review-grade implementation |
| `docs/mvp-status.md` | implementation note | Current MVP/review-grade status and known boundaries |
