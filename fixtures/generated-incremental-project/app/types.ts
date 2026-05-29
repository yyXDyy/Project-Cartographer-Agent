export interface UserRequest {
  name: string;
}

export interface UserResponse {
  json(value: unknown): void;
}

export type UserCreatedEvent = {
  id: string;
};
