package service

import (
	"context"

	"example.com/cartographer/go-service-project/internal/model"
)

func CreateReport(ctx context.Context) model.ReportDTO {
	return model.ReportDTO{ReportID: "report-1"}
}

func GetReport(ctx context.Context) model.ReportDTO {
	return model.ReportDTO{ReportID: "report-1"}
}
