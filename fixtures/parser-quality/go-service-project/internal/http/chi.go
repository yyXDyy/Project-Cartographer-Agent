package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"example.com/cartographer/go-service-project/internal/service"
)

func RegisterChiRoutes(router chi.Router) {
	router.Put("/api/workspaces/{workspaceID}", UpdateWorkspaceChiHandler)
	router.Delete("/api/workspaces/{workspaceID}", DeleteWorkspaceChiHandler)
}

func UpdateWorkspaceChiHandler(w http.ResponseWriter, r *http.Request) {
	service.UpdateWorkspace(r.Context())
}

func DeleteWorkspaceChiHandler(w http.ResponseWriter, r *http.Request) {
	service.DeleteWorkspace(r.Context())
}
