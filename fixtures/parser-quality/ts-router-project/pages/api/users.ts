import { UserCreateRequest } from "../../src/schemas/user-contract";

export default async function usersApiHandler(req: UserCreateRequest, res: { json(value: unknown): void }) {
  res.json({ ok: true });
}
