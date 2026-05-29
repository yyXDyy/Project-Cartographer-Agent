package service

import (
	"context"

	"example.com/cartographer/go-service-project/internal/model"
)

func CreateInvoice(ctx context.Context) model.InvoiceResponse {
	return model.InvoiceResponse{InvoiceID: "inv-1"}
}

func GetInvoice(ctx context.Context) model.InvoiceResponse {
	return model.InvoiceResponse{InvoiceID: "inv-1"}
}

func RecordAudit(ctx context.Context) model.AuditEvent {
	return model.AuditEvent{Action: "create"}
}

func UpdateWorkspace(ctx context.Context) model.WorkspaceDTO {
	return model.WorkspaceDTO{WorkspaceID: "ws-1"}
}

func DeleteWorkspace(ctx context.Context) model.WorkspaceDTO {
	return model.WorkspaceDTO{WorkspaceID: "ws-1"}
}
