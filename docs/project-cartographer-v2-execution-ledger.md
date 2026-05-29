# Project Cartographer v2 Execution Ledger

## Scope

This ledger records the implementation evidence for `project-cartographer-optimization-plan-v2.md`.

## PR Status

| PR | Status | Evidence |
| --- | --- | --- |
| `PR-8` Human Gate schema and display contract | verified | `npm run test:human-gate-v2` |
| `PR-9` Final manifest metric claims | verified | `npm run test:final-manifest-v2` |
| `PR-10` Large project gate semantics | verified | `npm run test:large-project-gate-v2` |
| `PR-11` Scope recommendation engine | verified | `npm run test:scope-recommendation` |
| `PR-12` Human Gate decision to input | verified | `npm run test:gate-resume` |
| `PR-13` Downstream readiness explanation | verified | `npm run test:downstream-readiness-v2` |
| `PR-14` v2 closure and docs | verified | `npm run closure:v2:enforce`, `npm run verify:cartographer:v2` |

## Required Artifacts

| Artifact | Owner |
| --- | --- |
| `human-gate-work-order.project-cartographer.json` v2 fields | `scripts/run-project-cartographer.mjs` |
| `project-cartographer-validation-summary.json` | `scripts/validate-run.mjs` |
| `human-gate-decision.project-cartographer.json` | operator input validated by `scripts/create-input-from-gate-decision.mjs` |
| `inventory-closeout-summary.json` | `scripts/create-input-from-gate-decision.mjs` |
| `v2-validation-closure-report.json` | `scripts/generate-v2-validation-closure-report.mjs` |

## Closure

The authoritative closure artifact is generated at:

```text
runs/v2-validation-closure-report.json
```

The goal is closed only when:

```text
open_exception_count = 0
v2_regression_suite_pass_rate = 1.0
```
