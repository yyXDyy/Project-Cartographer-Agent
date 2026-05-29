# Module Cartography Skill

```yaml
project_cartographer_required_stage_ids:
  - module_classification
  - entrypoint_discovery
  - external_dependency_discovery
```

Use this skill to convert indexed roots into stable module identities and discover module-level entrypoints and dependencies.

Required stages:

1. `module-classification`: assign stable `module_id`, root paths, type, domain candidates, confidence, and source refs.
2. `entrypoint-discovery`: find API, page, worker, controller, CLI, cron, and message handler candidates.
3. `external-dependency-discovery`: identify databases, queues, cloud APIs, Kubernetes APIs, payment providers, and other external services.

Outputs:

- `module-map.json`
- `entrypoint-map.json`
- `external-dependency-index.json`

Hard rules:

- Confidence-bearing items must have source refs.
- Low-confidence items remain candidates and must not silently become high-confidence consumer view facts.
- Stable IDs must be deterministic for the same path/symbol inputs.
