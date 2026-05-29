# Intake And Scope Skill

```yaml
project_cartographer_required_stage_ids:
  - task_intake
  - runtime_admission
  - scope_admission
```

Use this skill to normalize a short user request into `project-cartographer-input.json` and decide whether the run is `project_bootstrap`, `path_bootstrap`, `github_bootstrap`, `inventory_only`, `refill_scope`, or `deterministic_audit`.

Required stages:

1. `task-intake`: capture target repo/path/GitHub URL, requested mode, consumer agents, and output run directory.
2. `runtime-admission`: confirm Codex can access the target without requiring forbidden secrets or remote writes.
3. `scope-admission`: resolve absolute target, commit/worktree status, scope paths, and failure codes.

Outputs:

- `project-cartographer-input.json`
- `scope-admission.json`

Hard rules:

- `diff_scope` requires `prior_project_map_run`; otherwise reject with `scope_admission.diff_without_prior_map`.
- GitHub scope must resolve to an immutable SHA before map claims are allowed.
- Short prompts are allowed, but artifacts must use the canonical input shape.
