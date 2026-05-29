# Project Cartographer Orchestrator Skill

```yaml
project_cartographer_required_stage_ids:
  - scope_admission
  - repository_indexing
  - exclusion_and_unknown_analysis
  - consumer_view_generation
  - completeness_gate
  - project_handoff_packet
  - final_answer_manifest
```

Use this skill when asked to build a repository understanding map for a local repository, scoped path, or read-only GitHub checkout.

Default short prompt behavior:

- If the user gives a local project path and does not explicitly restrict paths, use the short prompt adapter and run `scripts/run-project-cartographer-autopilot.mjs`.
- The autopilot runner must perform root inventory, execute bounded batches, validate each batch, merge each batch back into the root atlas, refresh final-answer boundaries, render `final-answer-summary.md`, validate the summary, render `codex-handoff-answer.md`, and validate the Codex handoff answer.
- If the user explicitly says only a path/scope should be mapped, preserve `explicit_path_scope` and do not enable autopilot.
- A quality-metric Human Gate is a policy/audit trace, not a mandatory stop. It must not block map continuation, scoped readonly handoff, or context-admission dispatch.
- Stop only on hard-stop policy gates such as unreadable target, invalid input, safety/permission issue, validation/merge failure, or high-impact unknown that prevents even scoped readonly handoff.

Required flow:

1. Normalize the user request into `project-cartographer-input.json`.
2. Run `scope_admission` before reading project internals.
3. Build repository index and unknown-region report before downstream views.
4. Build module, entrypoint, contract, data object, external dependency, and test asset indexes.
5. Emit whitebox, graybox, and blackbox context views.
6. Run `unknown_gate` with `unknown-region-report.json` and `completeness-gate-report.json`.
7. Emit `project-handoff-packet.json` with whole-project handoff reference, dispatch policy modes, policy gate level, and context-admission requirement.
8. If policy gate level is `hard_stop`, stop and show `human-gate-work-order.project-cartographer.json`; otherwise continue and disclose the audit/policy trace in the final summary.
9. Run `final_answer_manifest` and render final answers only from `project-cartographer-final-answer-manifest.json`.
10. Render `codex-handoff-answer.md` and use it as the primary source for the chat reply.

Codex reply discipline:

- The chat reply must start with the same shape as `codex-handoff-answer.md`: compact handoff verdict first, then Agent Handoff Routes, then coverage/limits/optional continuation.
- The chat reply must include the three routes before artifact links:
  - `integration-inspector -> context_admission_then_graybox_plan`
  - `code-surgeon -> context_admission_then_whitebox_analysis`
  - `customer-advocate -> context_admission_then_user_flow_inventory`
- The chat reply must state `project-handoff-packet.json` is the shared handoff entry for graybox, whitebox, and blackbox agents.
- The chat reply must not start with a long artifact list such as run directory, final summary, handoff packet, atlas, and canonical input.
- If the reply is shortened, preserve compact verdict, Agent routes, blocked modes, and optional continuation; shorten the artifact list instead.
- Artifact links may appear after Agent Handoff Routes. First-screen artifact refs must stay at four or fewer.

Required script trigger stages:

- `scope_admission` must emit `scope-admission.json`.
- `unknown_gate` must emit `unknown-region-report.json` and `completeness-gate-report.json`.
- `project_handoff_packet` must emit `project-handoff-packet.json`.
- `final_answer_manifest` must emit `project-cartographer-final-answer-manifest.json`.
- `codex_handoff_answer` must emit `codex-handoff-answer.md`.

Handoff semantics:

- `whole_project_handoff_reference=available` means a whole-project navigation scaffold exists; it does not mean the whole project is deep-ready.
- `automated_dispatch=allowed_with_policy` allows downstream agents to start with context-admission or scoped readonly analysis.
- `global_full_depth_dispatch` must remain blocked unless `whole_project_deep_ready=true` and the completeness gate passed.
- `write_runner_dispatch`, `fault_injection_dispatch`, and validated-risk claims remain blocked unless the user explicitly authorizes the relevant downstream agent and evidence exists.
- Downstream agents must perform context-admission before using Project Cartographer refs for claims.

Forbidden:

- Do not claim all code is understood.
- Do not produce whitebox, graybox, or blackbox validated risk.
- Do not hide unknown regions.
- Do not mutate a GitHub remote.
- Do not tell the user that quality-metric Human Gate means all progress must stop.
