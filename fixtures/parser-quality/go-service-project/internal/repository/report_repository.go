package repository

import (
	"context"

	"example.com/cartographer/go-service-project/internal/model"
)

type ReportRepository interface {
	SaveReport(ctx context.Context, report model.ReportDTO) error
}

type WorkspaceRepository interface {
	FindWorkspace(ctx context.Context, workspaceID string) (model.WorkspaceDTO, error)
}
