# Project Cartographer Spec Implementation Coverage

This document is the machine-audited coverage map for `docs/project-cartographer-agent-spec.md`.

Rows in `## Requirement Coverage` are intentionally structured. `scripts/audit-spec-coverage.mjs` parses this table and enforces that implemented rows have positive and negative evidence, and that Full-required rows have fixture or mutation coverage.

## Coverage Summary

| Status | Meaning |
| --- | --- |
| `implemented` | Evidence exists and is covered by verification. |
| `partial` | Some implementation exists, but at least one full requirement is still missing. |
| `missing` | No usable implementation evidence exists. |
| `deferred` | Explicitly optional or not required for the current maturity level. |

Current implementation status: `review_grade`.

Reason: `npm run verify:cartographer`, `npm run audit:spec-coverage`, and the network-dependent `npm run test:github-remote` profile pass. Full-required rows are implemented with positive and negative evidence. Short prompt normalization is implemented as an input-generation layer and is covered by deterministic fixtures.

## Requirement Coverage

| spec_ref | requirement | tier | status | positive_evidence | negative_evidence | remaining_gap |
| --- | --- | --- | --- | --- | --- | --- |
| `0-completion-rule` | A requirement is complete only when mapped to machine-checkable evidence, positive fixture, negative fixture or accepted reason, and implementation status. | Full-required | implemented | `scripts/audit-spec-coverage.mjs`; `docs/spec-implementation-coverage.md`; `docs/mvp-status.md` | `coverage.positive_evidence_missing`; `coverage.negative_evidence_missing` |  |
| `4.2-status` | Implementation status must be recorded as `spec_only`, `partial_mvp`, `runnable_mvp`, `review_grade`, or `deprecated`. | MVP-required | implemented | `docs/mvp-status.md`; `scripts/audit-spec-coverage.mjs` | `coverage.status_missing`; `coverage.status_invalid` |  |
| `6-invariants` | Project Cartographer must not output downstream direct evidence, validated risk, release-ready claims, or all-code-understood claims. | MVP-required | implemented | `scripts/render-final-answer-summary.mjs`; `scripts/validate-final-answer-summary.mjs`; `policies/project-cartographer-policy.json` | `final-answer-overclaim`; `hidden-unknown` |  |
| `8.1-codex-runtime-contract` | Codex runtime runs must anchor target identity, write artifacts before summaries, preserve trace, stop on gates, and use manifest-only final answers. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `scripts/audit-run.mjs`; `project-cartographer-command-summary.json`; `project-cartographer-final-answer-manifest.json` | `missing-command-ref`; `missing-source-ref`; `manifest-disabled`; `final-answer-overclaim`; `gate-dispatch-not-stopped` |  |
| `9-skill-tree` | MVP skill registry must resolve to concrete skill files for orchestrator, intake/scope, indexing, cartography, semantic indexing, views, and governance. | MVP-required | implemented | `skills/registry.json`; `skills/*/SKILL.md`; `scripts/validate-project.mjs` | `validate-project registry-file check` |  |
| `9.4-stage-io-contract` | Each stage must have auditable inputs, actions, artifacts, pass criteria, and failure or gate routing. | Full-required | implemented | `skills/*/SKILL.md`; `scripts/run-project-cartographer.mjs`; `scripts/audit-run.mjs`; `docs/project-cartographer-agent-spec.md` | `missing-required-artifact`; `missing-standard-step`; `gate-dispatch-not-stopped`; `missing-downstream-handoff` |  |
| `9.5-index-before-specialization` | New projects must complete repository index and unknown-region reporting before selecting specialist whitebox, graybox, or blackbox targets. | MVP-required | implemented | `repository-index.json`; `unknown-region-report.json`; `completeness-gate-report.json`; `scripts/run-project-cartographer.mjs` | `consumer-before-index`; `repository_index.incomplete`; `unknown_region.hidden` |  |
| `10-canonical-input` | Runners and fixtures must use canonical `project-cartographer-input.json`. | MVP-required | implemented | `schemas/project-cartographer-input.schema.json`; `fixtures/*/input.json`; `scripts/run-project-cartographer.mjs` | `missing-target`; `diff-without-prior-map`; `manifest-disabled` |  |
| `10-run-modes` | The runner must support inventory, project, path, GitHub, refill, and deterministic audit modes. | Full-required | implemented | `scripts/run-project-cartographer.mjs`; `scripts/run-refill-scope.mjs`; `scripts/deterministic-audit.mjs`; `fixtures/*/input.json` | `input.mode_invalid schema/audit`; `diff-without-prior-map` |  |
| `10.5-short-prompt-normalization` | A short local path or GitHub prompt should normalize into canonical input with safe defaults. | Optional | implemented | `scripts/create-input-from-request.mjs`; `fixtures/prompt-to-input/cases.json`; `runs/prompt-to-input/prompt-adapter-fixture-report.json`; `README.md` | `prompt_adapter.invalid_target_accepted`; `prompt_adapter.target_parse_low`; `npm run test:prompt-adapter` |  |
| `11-scope-admission` | Scope admission must record scope mode, target, resolved commit, worktree status, scope paths, refs, admission status, and failure codes. | MVP-required | implemented | `schemas/scope-admission.schema.json`; `scripts/run-project-cartographer.mjs`; `runs/local-project/scope-admission.json` | `missing-target`; `diff-without-prior-map` |  |
| `12-standard-command-protocol` | Standard runs must record required logical command steps for scope, index, module, entrypoint, contract, data, test, and view generation. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `scripts/audit-run.mjs`; `project-cartographer-command-summary.json` | `missing-standard-step`; `command_protocol.missing_step audit` |  |
| `12-deep-command-protocol` | Deep runs must record `cmd.deep.001` through `cmd.deep.006`. | Full-required | implemented | `fixtures/deep-project/input.json`; `scripts/audit-run.mjs`; `runs/deep-project/project-cartographer-command-summary.json` | `missing-deep-step` |  |
| `12-deep-enrichment` | Deep mode must materially enrich parser, dependency, route, test-runner, unknown, and consumer view evidence. | Full-required | implemented | `scripts/run-project-cartographer.mjs`; `fixtures/deep-project/input.json`; `fixtures/deep-unknown-project/input.json`; `deep_enrichment`; `deep_resolution_status` | `missing-deep-step`; `missing-deep-enrichment`; `deep-unknown-project fixture` |  |
| `12-large-project-gate` | Large or high-unknown scopes must request deep indexing or Human Gate before focused downstream dispatch. | Full-required | implemented | `scripts/run-project-cartographer.mjs`; `fixtures/human-gate/input.json`; `fixtures/large-project/input.json`; `human-gate-work-order.project-cartographer.json` | `large-project fixture`; `human-gate fixture`; `gate-dispatch-not-stopped`; `human_gate.required_but_missing audit` |  |
| `12.5-whole-project-completion` | Whole-project understanding may only be claimed as a completeness-gated project map, never as all-code understanding. | Full-required | implemented | `completeness-gate-report.json`; `scripts/deterministic-audit.mjs`; `scripts/render-final-answer-summary.mjs`; `scripts/validate-final-answer-summary.mjs`; `fixtures/large-project/input.json` | `large-project fixture`; `metric-drift`; `final-answer-overclaim`; `hidden-unknown` |  |
| `13-artifact-base` | Every run artifact must contain `artifact_type`, `schema_version`, `run_id`, and `created_at`. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `scripts/audit-run.mjs`; `schemas/run-artifact-base.schema.json` | `missing-created-at` |  |
| `13-required-artifacts` | MVP-required artifacts must be emitted for valid non-audit runs. | MVP-required | implemented | `scripts/common.mjs REQUIRED_RUN_ARTIFACTS`; `scripts/validate-run.mjs`; fixture runs | `missing-required-artifact`; `missing artifact audit`; `validate-run` |  |
| `13-trace-source-search` | Command summary, source map, and search trace must be machine-readable and mutually resolvable. | MVP-required | implemented | `scripts/audit-run.mjs`; `schemas/command-summary.schema.json`; `schemas/source-map.schema.json`; `schemas/search-trace.schema.json` | `missing-command-ref`; `missing-source-ref`; `search-only-overclaimed-read` |  |
| `13-core-map-artifacts` | Repository, skeleton, module, entrypoint, contract, data object, dependency, test, and unknown artifacts must be generated. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `schemas/*index*.schema.json`; `runs/local-project/*.json` | `schema-invalid-module-type`; `schema-missing-contract-consumers`; `schema-missing-context-selection`; `validate-run schema checks` |  |
| `13-consumer-views` | Whitebox, graybox, and blackbox context views must be filtered maps with resolvable refs. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `schemas/context-view.schema.json`; `scripts/audit-run.mjs` | `unresolved-consumer-ref`; `selected-entrypoint-unresolved` |  |
| `14-confidence` | Confidence-bearing items must use valid confidence ranges and source refs. | MVP-required | implemented | `scripts/audit-run.mjs`; source refs in map artifacts | `confidence-without-source-ref`; `confidence-out-of-range` |  |
| `15-completeness-metrics` | Completeness metrics must be computed and independently recomputable by deterministic audit. | Full-required | implemented | `scripts/audit-run.mjs`; `scripts/deterministic-audit.mjs`; `completeness-gate-report.json` | `metric-drift` |  |
| `16-context-admission` | Downstream context admission templates and result artifacts must exist before focused dispatch. | Full-required | implemented | `scripts/run-project-cartographer.mjs`; `schemas/context-admission*.schema.json`; `*-context-admission.json` | `missing-context-admission`; `context_admission.view_ref_unresolved audit` |  |
| `16.1-downstream-handoff` | Each requested downstream consumer must receive a context package and must run context admission before focused analysis. | Full-required | implemented | `whitebox-context-view.json`; `graybox-context-view.json`; `blackbox-context-view.json`; `*-context-admission.json`; `scripts/audit-run.mjs` | `missing-context-admission`; `missing-downstream-handoff`; `unresolved-consumer-ref`; `selected-entrypoint-unresolved` |  |
| `17-human-gate` | Human Gate must emit machine-readable work orders with triggers, severity, decisions, timeout, metrics, unknowns, and operator questions. | MVP-required | implemented | `scripts/run-project-cartographer.mjs`; `fixtures/human-gate/input.json`; `schemas/human-gate-work-order.schema.json` | `human-gate fixture`; `human_gate.required_but_missing audit` |  |
| `18-final-answer-manifest` | Human-facing final answers must be manifest-only and disclose relevant unknowns. | MVP-required | implemented | `scripts/render-final-answer-summary.mjs`; `scripts/validate-final-answer-summary.mjs`; `project-cartographer-final-answer-manifest.json` | `final-answer-overclaim`; `hidden-unknown`; `manifest-disabled` |  |
| `19-refill-response` | Refill must emit response artifact, preserve prior refs, and avoid rewriting prior run truth. | Full-required | implemented | `scripts/run-refill-scope.mjs`; `fixtures/refill/request.json`; `project-cartographer-refill-response.json` | `refill fixture`; `validate-run runs/refill` |  |
| `19-refill-semantic-diff` | Refill must emit changed artifacts and item-level added, removed, and changed diffs with prior/current refs. | Full-required | implemented | `scripts/run-refill-scope.mjs`; `schemas/refill-diff.schema.json`; `project-cartographer-refill-diff.json` | `missing-refill-item-diff`; `missing-refill-item-ref` |  |
| `20-failure-codes` | Named failure codes must be emitted for invalid input, unresolved refs, hidden unknowns, overclaims, metric drift, and refill violations. | MVP-required | implemented | `policies/failure-codes.json`; `schemas/failure-codes.schema.json`; `scripts/validate-project.mjs`; `scripts/audit-run.mjs`; `scripts/test-project-cartographer.mjs`; `scripts/validate-final-answer-summary.mjs` | `failure-code-registry-missing-required-code`; negative fixture suite in `npm run verify:cartographer` |  |
| `21-full-completion-gate` | Full Completion Gate rows must map to evidence and block `review_grade` when incomplete. | Full-required | implemented | `docs/spec-implementation-coverage.md`; `scripts/audit-spec-coverage.mjs`; all Full-required rows marked implemented | `coverage.*` audit checks |  |
| `21-spec-coverage-audit` | Spec coverage file must map requirements to tier, status, positive evidence, negative evidence, and remaining gaps. | Full-required | implemented | `docs/spec-implementation-coverage.md`; `scripts/audit-spec-coverage.mjs` | `coverage.requirement_unmapped`; `coverage.positive_evidence_missing`; `coverage.negative_evidence_missing`; `coverage.fixture_missing` |  |
| `22-invocation-templates` | Users should be able to use short prompts and receive a manifest-bounded final answer with scope, gate, unknowns, consumer views, and artifacts. | Optional | implemented | `README.md`; `scripts/create-input-from-request.mjs`; `scripts/test-prompt-adapter.mjs`; `runs/prompt-to-input-e2e/local-run/final-answer-summary.md`; `runs/prompt-to-input-e2e/path-scope-run/final-answer-summary.md` | `prompt_adapter.invalid_target_accepted`; `prompt_adapter.target_parse_low`; `final-answer-overclaim`; `hidden-unknown` |  |
| `23-package-scripts` | Required package scripts must point to existing files and include validation, fixtures, final answer, test, verify, refill, deterministic audit, and spec coverage audit. | Full-required | implemented | `package.json`; `scripts/validate-project.mjs`; `scripts/audit-spec-coverage.mjs` | `script.target_missing`; `coverage.audit_missing` |  |
| `24-verification` | `npm run verify:cartographer` and `npm run audit:spec-coverage` must pass for review-grade readiness checks. | Full-required | implemented | `package.json`; `scripts/test-project-cartographer.mjs`; `scripts/audit-spec-coverage.mjs`; `scripts/test-github-remote.mjs` | `coverage.fixture_missing`; negative fixture suite; `failure-code-registry-missing-required-code` |  |
| `github-read-only` | GitHub bootstrap must resolve an immutable SHA, use read-only checkout, and fail mutation attempts. | Full-required | implemented | `scripts/run-project-cartographer.mjs`; `github-mutation-audit.json`; `repository-cache-manifest.json`; `fixtures/github-scope/input.json`; `fixtures/github-remote/input.json`; `scripts/test-github-remote.mjs` | `github-mutation-attempt`; `missing-cache-key` |  |
| `runtime-artifact-exclusion` | Runtime artifacts, checkout cache, build outputs, generated and dependency paths must not pollute source maps. | MVP-required | implemented | `policies/project-cartographer-policy.json`; `scripts/run-project-cartographer.mjs`; source-map assertions | `generated run artifact leakage assertion in test suite` |  |
| `policy-machine-readable` | Exclusions, thresholds, large-project criteria, and forbidden final-answer phrases must be machine-readable. | MVP-required | implemented | `policies/project-cartographer-policy.json`; `schemas/project-cartographer-policy.schema.json`; `scripts/validate-project.mjs` | `policy validation in npm run validate` |  |
| `repository-cache` | Repository cache must use a stable key, resolved SHA, invalidation rules, and mutation audit. | Full-required | implemented | `repository-cache-manifest.json`; `schemas/repository-cache-manifest.schema.json`; `scripts/run-project-cartographer.mjs` | `missing-cache-key`; `github-mutation-attempt` |  |
| `incremental-refresh` | Incremental refresh should reuse unchanged artifacts, detect changed files, resolve affected artifact refs, and fall back to full rebuild when uncertain. | Optional | implemented | `scripts/run-incremental-cartographer.mjs`; `schemas/index-cache-manifest.schema.json`; `schemas/changed-file-impact.schema.json`; `runs/incremental-unchanged/index-cache-manifest.json`; `runs/incremental-changed/changed-file-impact.json`; `npm run test:incremental-index` | `incremental.cache_stale`; `incremental.impact_unresolved`; `npm run test:incremental-index` |  |
| `optional-deep-tools` | Optional deep/refill tools should be default-off, output-capped, read-only/gated when unavailable, and record Go callgraph algorithm and scope filters when emitted. | Optional | implemented | `schemas/deep-tools-report.schema.json`; `runs/deep-tools/deep-tools-report.json`; `scripts/test-deep-tools.mjs`; `npm run test:deep-tools` | `deep_tool.output_too_large_uncapped`; `deep_tool.unavailable_not_gated`; `callgraph.algorithm_missing`; `npm run test:deep-tools` |  |
| `cross-run-map-diff` | Cross-run map diff must compare modules, entrypoints, contracts, data objects, dependencies, tests, and unknowns outside refill flow. | Full-required | implemented | `scripts/diff-project-map.mjs`; `scripts/map-diff-lib.mjs`; `schemas/project-map-diff.schema.json` | `cross-run-map-diff fixture`; `missing-refill-item-diff`; `missing-refill-item-ref` |  |
| `schema-strictness` | Schemas should encode enums, confidence ranges, required created_at, claim boundaries, and context view item shape. | Full-required | implemented | `schemas/module-map.schema.json`; `schemas/entrypoint-map.schema.json`; `schemas/context-view.schema.json`; `scripts/common.mjs` | `schema-invalid-module-type`; `schema-missing-context-selection`; `confidence-out-of-range` |  |

## Known Review-Grade Gaps

| Gap | Why It Matters | Next Implementation Step |
| --- | --- | --- |
| Network-dependent GitHub remote profile is kept outside default verification. | Default verification must remain deterministic and offline-friendly. | Run `npm run test:github-remote` when network and local `git` are available. |

## Verification

Current implementation must pass:

```bash
npm run validate
npm run verify:cartographer
npm run audit:spec-coverage
npm run test:github-remote
```

The suite covers:

- local project bootstrap
- path bootstrap
- read-only GitHub-style bootstrap
- network-dependent read-only GitHub remote bootstrap
- repository cache manifest for GitHub checkout
- Human Gate generation
- deterministic audit
- refill response
- refill changed-artifact diff
- refill semantic item-level diff
- cross-run project map diff
- parser seed AST evidence and enriched entrypoint confidence
- deep run logical command coverage
- deep dependency/route/test-runner enrichment assertions
- deep targeted unknown read assertions
- deep consumer-specific view enrichment assertions
- inventory-only positive fixture
- generated run artifact exclusion from source map
- missing target negative fixture
- diff scope without prior map negative fixture
- manifest-disabled negative fixture
- unresolved consumer ref mutation
- confidence without source ref mutation
- missing command ref mutation
- missing source ref mutation
- search-only evidence overclaimed as source read mutation
- GitHub mutation audit mutation
- missing repository cache key mutation
- metric drift mutation
- missing `created_at` mutation
- missing context admission result mutation
- confidence out-of-range mutation
- schema invalid module type mutation
- schema missing context selection mutation
- unresolved selected entrypoint mutation
- missing deep logical step mutation
- missing deep enrichment mutation
- missing refill semantic item diff mutation
- missing refill item ref mutation
- final-answer overclaim mutation
- hidden unknown final-answer mutation
