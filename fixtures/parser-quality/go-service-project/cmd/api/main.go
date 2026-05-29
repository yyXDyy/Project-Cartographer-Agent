package main

import (
	"net/http"

	apihttp "example.com/cartographer/go-service-project/internal/http"
)

func main() {
	mux := http.NewServeMux()
	apihttp.RegisterNetHTTPRoutes(mux)
	http.ListenAndServe(":8080", mux)
}
