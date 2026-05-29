export default async function workspaceHandler(req, res) {
  return res.status(200).json({ workspaceId: req.query.workspaceId });
}
