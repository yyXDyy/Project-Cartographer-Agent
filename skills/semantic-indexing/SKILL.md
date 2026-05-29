# Semantic Indexing Skill

```yaml
project_cartographer_required_stage_ids:
  - contract_source_indexing
  - data_object_indexing
  - test_asset_indexing
```

Use this skill to identify source-level semantic anchors that downstream agents need without performing whitebox, graybox, or blackbox validation.

Required stages:

1. `contract-source-indexing`: collect OpenAPI, proto, schema, route schema, type definition, request/response, and inferred contract candidates.
2. `data-object-indexing`: collect domain models, API DTOs, DB models, events, payloads, and config objects.
3. `test-asset-indexing`: collect unit, integration, e2e, fixture, and mock assets.

Outputs:

- `contract-source-index.json`
- `data-object-index.json`
- `test-asset-index.json`

Hard rules:

- Parser or AST hits may use `evidence_type=ast`; search-only hits must remain `search_hit`.
- If semantic evidence is insufficient, disclose unknowns instead of inventing complete coverage.
- Do not claim bugs, integration behavior, or user journey validation.
