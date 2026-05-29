package httpapi

import (
	"net/http"

	"example.com/cartographer/go-service-project/internal/service"
)

func RegisterNetHTTPRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/users", CreateUserHandler)
	mux.HandleFunc("/api/users/{userID}", GetUserHandler)
	http.HandleFunc("/api/health", HealthHandler)
	http.Handle("/api/audit", http.HandlerFunc(AuditHandler))
}

func CreateUserHandler(w http.ResponseWriter, r *http.Request) {
	service.CreateUser(r.Context())
}

func GetUserHandler(w http.ResponseWriter, r *http.Request) {
	service.GetUser(r.Context())
}

func HealthHandler(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
}

func AuditHandler(w http.ResponseWriter, r *http.Request) {
	service.RecordAudit(r.Context())
}
