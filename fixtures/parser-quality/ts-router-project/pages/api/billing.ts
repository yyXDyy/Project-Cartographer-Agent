export default async function billingApiHandler(req: unknown, res: { json(value: unknown): void }) {
  res.json({ ok: true });
}
