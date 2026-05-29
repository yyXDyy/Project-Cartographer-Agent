# Repository Indexing Skill

```yaml
project_cartographer_required_stage_ids:
  - repository_indexing
  - skeleton_build
  - exclusion_and_unknown_analysis
```

Use this skill to build the L1 project skeleton and repository index before any semantic or consumer view work.

Required stages:

1. `repository_indexing`: enumerate candidate files, workspace roots, indexed roots, file counts, extension counts, and workspace indicators.
2. `skeleton_build`: write project roots, detected languages, build indicators, and entrypoint family refs.
3. `exclusion-and-unknown-analysis`: classify generated/vendor/dependency/build/runtime outputs and explicit unknown regions.

Required script trigger stages:

- `repository_indexing` must emit `repository-index.json`.
- `skeleton_build` must emit `project-skeleton.json`.

Outputs:

- `repository-index.json`
- `project-skeleton.json`
- `unknown-region-report.json`

Hard rules:

- Exclusion rules come from `policies/project-cartographer-policy.json`.
- Runtime artifacts such as `runs/` and checkout/cache directories must never appear as source-map evidence.
- Unknown regions must include affected consumer agents and required resolution.
