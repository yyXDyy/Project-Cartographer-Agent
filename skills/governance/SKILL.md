# Governance Skill

```yaml
project_cartographer_required_stage_ids:
  - completeness_gate
  - human_gate
  - final_answer_manifest
```

Use this skill to enforce completeness gates, Human Gate, final-answer boundaries, deterministic audit, and refill governance.

Required stages:

1. `completeness-gate`: compute metrics from artifacts and compare them with policy thresholds.
2. `human-gate`: emit a machine-readable work order when thresholds, scope, unknowns, or GitHub safety require human intervention.
3. `final-summary`: render only claims allowed by `project-cartographer-final-answer-manifest.json`.

Outputs:

- `completeness-gate-report.json`
- `human-gate-work-order.project-cartographer.json` when triggered
- `project-cartographer-final-answer-manifest.json`
- `deterministic-audit-report.json` in audit mode
- `project-cartographer-refill-response.json` and `project-cartographer-refill-diff.json` in refill mode

Hard rules:

- Human Gate cannot convert unknown to known.
- Final answers cannot claim all code understood, all integrations covered, quality passed, or release ready.
- Deterministic audit must independently recompute metrics and fail drift.
