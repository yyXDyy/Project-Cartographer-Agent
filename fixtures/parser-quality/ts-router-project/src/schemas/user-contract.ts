import { z } from "zod";

export const UserCreateSchema = z.object({
  email: z.string(),
  name: z.string()
});

export interface UserCreateRequest {
  email: string;
  name: string;
}

export interface UserCreateResponse {
  userId: string;
}
