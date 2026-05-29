import express from "express";
import { UserRequest, UserResponse } from "./types";

const app = express();

app.post("/api/users", async function createUserHandler(req: UserRequest, res: UserResponse) {
  res.json({ ok: true });
});

app.listen(3000);

export const incrementalProbe = true;
