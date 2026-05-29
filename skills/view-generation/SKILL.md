# View Generation Skill

```yaml
project_cartographer_required_stage_ids:
  - consumer_view_generation
```

Use this skill to produce separate consumer context views for downstream quality agents.

Required stages:

1. `consumer_view_generation`: emit only the requested consumer context views.
2. `whitebox-view-generation`: expose modules, symbols, entrypoints, contracts, data objects, tests, and unknowns useful to Code Surgeon.
3. `graybox-view-generation`: expose modules, entrypoints, contract sources, data objects, external dependencies, and unknowns useful to Integration Inspector.
4. `blackbox-view-generation`: expose user-facing routes, public pages, product entrypoints, and unknowns useful to Customer Advocate.

Required script trigger stages:

- `consumer_view_generation` must emit `whitebox-context-view.json`, `graybox-context-view.json`, or `blackbox-context-view.json` for requested consumers.

Outputs:

- `whitebox-context-view.json`
- `graybox-context-view.json`
- `blackbox-context-view.json`
- `*-context-admission.template.json`

Hard rules:

- Consumer views are filtered maps, not natural-language summaries.
- Every `map_artifact_ref` must resolve.
- Downstream agents must perform context admission before focused analysis.
