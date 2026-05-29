package httpapi

import (
	"net/http"

	"example.com/cartographer/go-service-project/internal/service"
)

func RegisterReportRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/reports", CreateReportHandler)
	mux.HandleFunc("/api/reports/{reportID}", GetReportHandler)
}

func CreateReportHandler(w http.ResponseWriter, r *http.Request) {
	service.CreateReport(r.Context())
}

func GetReportHandler(w http.ResponseWriter, r *http.Request) {
	service.GetReport(r.Context())
}
