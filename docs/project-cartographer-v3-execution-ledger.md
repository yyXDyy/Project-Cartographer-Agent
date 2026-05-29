# Project Cartographer v3 Execution Ledger

## Scope

This ledger tracks v3 implementation evidence for `Project-Cartographer-Agent`.

## PR Evidence

| PR | Evidence command | Required artifact |
| --- | --- | --- |
| PR-15a | `npm run test:stage-registry-v3`, `npm run test:stage-ownership-v3` | `policies/stage-registry.json`, `stage-ownership-manifest.json` |
| PR-15b | `npm run test:stage-ownership-v3`, `npm run closure:v3:enforce` | `scripts/stages/*.mjs`, `stage-ownership-manifest.json` |
| PR-16 | `npm run test:human-gate-summary-v3` | `final-answer-summary.md` |
| PR-17 | `npm run test:scope-recommendation-v3` | `human-gate-work-order.project-cartographer.json` |
| PR-18 | `npm run test:downstream-readiness-summary-v3` | `completeness-gate-report.json`, `final-answer-summary.md` |
| PR-19 | `npm run test:execution-summary-v3` | `project-cartographer-validation-summary.json` |
| PR-20 | `npm run test:gate-resume-ux-v3` | `human-gate-work-order.project-cartographer.json` |
| PR-21 | `npm run verify:cartographer:v3`, `npm run closure:v3:enforce` | `runs/v3-validation-closure-report.json` |

## Closure Rule

v3 is complete only when:

```bash
npm run verify:cartographer:v3
npm run closure:v3:enforce
```

Both commands must pass and `runs/v3-validation-closure-report.json#/open_exception_count` must equal `0`.
