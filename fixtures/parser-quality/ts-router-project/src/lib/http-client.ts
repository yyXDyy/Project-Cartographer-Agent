import { UserCreateRequest } from "@schemas/user-contract";
import { WorkspaceDto } from "@models/workspace-dto";
import remoteClient from "@acme/http-client";

export function postUser(payload: UserCreateRequest) {
  return remoteClient.post<WorkspaceDto>("/external/users", payload);
}
