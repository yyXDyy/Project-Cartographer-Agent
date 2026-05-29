package httpapi

import (
	"github.com/gin-gonic/gin"

	"example.com/cartographer/go-service-project/internal/service"
)

func RegisterGinRoutes(router *gin.Engine) {
	router.POST("/api/invoices", CreateInvoiceGinHandler)
	router.GET("/api/invoices/:invoiceID", GetInvoiceGinHandler)
}

func CreateInvoiceGinHandler(ctx *gin.Context) {
	service.CreateInvoice(ctx)
}

func GetInvoiceGinHandler(ctx *gin.Context) {
	service.GetInvoice(ctx)
}
