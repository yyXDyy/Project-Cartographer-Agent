export default async function workspaceApiHandler(req: unknown, res: { json(value: unknown): void }) {
  res.json({ ok: true });
}
