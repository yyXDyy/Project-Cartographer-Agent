# Project Cartographer MVP Status

## Current Status

`implementation_status=review_grade`

Implemented:

- Canonical input normalization through `scripts/run-project-cartographer.mjs`.
- Local `project_bootstrap` and `path_bootstrap`.
- Core MVP artifacts and trace artifacts.
- Completeness gate and Human Gate work order.
- Final answer manifest, renderer, and final-answer validator.
- Basic deterministic audit through `scripts/deterministic-audit.mjs`.
- Deterministic audit now delegates to `validate-run` for schema/ref/metric/claim checks.
- Deterministic audit independently recomputes completeness metrics through the shared audit module and fails metric drift.
- Refill request/response runner performs scoped re-indexing using the prior run input and request scope.
- Refill emits `project-cartographer-refill-diff.json` to record changed artifact names, prior/current run refs, and item-level added/removed/changed semantic diffs for modules, entrypoints, contracts, data objects, dependencies, tests, and unknown regions.
- Read-only local GitHub-style checkout mode without remote mutation.
- Prompt-to-input adapter through `scripts/create-input-from-request.mjs`, with local path, GitHub URL, path-scope, invalid target, and consumer-selection fixture partitions.
- Short request E2E coverage for local path and path-scope prompts, including runner execution, `validate-run`, final summary rendering, and final-answer validation.
- GitHub bootstrap emits `repository-cache-manifest.json` with cache key, resolved commit, scope hash, invalidation reason, checkout path, read-only flag, and mutation audit ref.
- Heuristic parser seeds for JavaScript/TypeScript, Go, and Python route/symbol discovery are wired into entrypoint, contract, and data-object indexes.
- Generated runtime output directories such as `runs/`, `.checkout`, and cache/build outputs are excluded from source-map evidence.
- Positive and negative fixtures covered by `npm run verify:cartographer`.
- Per-artifact JSON Schemas are present and wired into `validate-run`.
- Every run artifact now includes `created_at`; validation fails with `artifact.created_at_missing` when it is absent.
- Machine-readable policy exists at `policies/project-cartographer-policy.json` for exclusion rules, completeness thresholds, large-project thresholds, and forbidden final-answer phrases.
- Skill registry entries now resolve to concrete `skills/*/SKILL.md` files, and project validation fails if a registered skill is missing.
- Context admission is now closed-loop: the runner emits `whitebox/graybox/blackbox-context-admission.json`, validates view refs, and fails when an admission result is missing.
- Local target paths are kept as scan roots when they are nested inside a larger Git repository, preventing accidental promotion to an enclosing monorepo scope.
- Deterministic audit now enforces spec enums, confidence range `[0, 1]`, and consumer selected-ref resolution for entrypoints, contracts, data objects, and external dependencies.
- Deep index protocol now records `cmd.deep.001` through `cmd.deep.006`; validation fails if a deep run is missing a required deep logical step.
- Deep index now performs concrete enrichment for manifest dependency graph hints, route-table/controller hints, test runner commands, targeted high-impact unknown reads, and consumer-specific view enrichment (`source_kind`, `route_source`, `runner_command`, `deep_resolution_status`, and `deep_enrichment` fields).
- `inventory_only` now has a positive fixture and validation coverage.
- Refill semantic diff validation now fails when item-level diffs or changed item refs are missing.
- Cross-run map diff is available through `scripts/diff-project-map.mjs` and reuses the shared semantic diff library for modules, entrypoints, contracts, data objects, dependencies, tests, and unknown regions.
- Incremental refresh is available through `scripts/run-incremental-cartographer.mjs`; it emits `index-cache-manifest.json` and `changed-file-impact.json`, reuses prior artifacts when observed file hashes are unchanged, and falls back to full rebuild when changed files are detected.
- Optional deep/refill tool governance is covered by `scripts/test-deep-tools.mjs`, including output caps, unavailable LSP/callgraph gating, and supplemental Go callgraph algorithm/scope metadata.
- Stage-level contracts, index-before-specialization, Human Gate dispatch stop, and requested-consumer handoff are audited by `validate-run` and covered by negative mutations.
- Large-project threshold behavior is covered by `fixtures/large-project/input.json` and blocks downstream dispatch with a Human Gate work order.
- Failure codes are centralized in `policies/failure-codes.json` and validated by `scripts/validate-project.mjs`.
- Real read-only GitHub remote behavior is covered by the network-dependent `npm run test:github-remote` profile.

Known limits:

- `npm run test:github-remote` expects network access and local `git`; default `npm run verify:cartographer` remains network-independent.
- Core JSON schemas now encode stricter module, entrypoint, contract, data object, dependency, test asset, repository index, skeleton, context-view, deep-enrichment, confidence range, enum, and claim-boundary structure; cross-artifact semantic validation still lives in `scripts/validate-run.mjs`.
- Parser support is heuristic rather than framework-specific AST/typechecker integration.
- Prompt-to-input normalization remains an input-generation layer only; deterministic runners consume canonical input and remain the source of project map facts.
