export function createStageModule({ stageId, skillId, inputArtifacts = [], outputArtifacts = [], metrics = [] }) {
  return {
    stageId,
    skillId,
    inputArtifacts,
    outputArtifacts,
    metrics,
    async runStage(ctx = {}) {
      return {
        stage_id: stageId,
        status: "completed",
        produced_artifacts: outputArtifacts,
        metric_updates: Object.fromEntries(metrics.map((metric) => [metric, ctx.metrics?.[metric] ?? null])),
        command_refs: ctx.command_refs ?? [],
        warnings: [],
        failure_codes: []
      };
    }
  };
}
