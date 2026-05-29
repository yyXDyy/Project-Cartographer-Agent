import { Router } from "express";
import { WorkspaceDto } from "../models/workspace-dto";

export const workspaceRouter = Router();

workspaceRouter.put("/api/workspaces/:workspaceId", async function updateWorkspaceHandler(req, res) {
  const workspace: WorkspaceDto = { workspaceId: req.params.workspaceId, name: req.body.name };
  res.json(workspace);
});

workspaceRouter.delete("/api/workspaces/:workspaceId", async function deleteWorkspaceHandler(req, res) {
  res.json({ deleted: true });
});
