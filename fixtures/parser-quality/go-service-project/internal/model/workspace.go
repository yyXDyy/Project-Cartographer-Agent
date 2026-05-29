package model

type WorkspaceDTO struct {
	WorkspaceID string
	Name        string
}

type AuditEvent struct {
	ActorID string
	Action  string
}
