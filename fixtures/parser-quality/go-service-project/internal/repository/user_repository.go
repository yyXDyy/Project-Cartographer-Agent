package repository

import (
	"context"

	"example.com/cartographer/go-service-project/internal/model"
)

type UserRepository interface {
	SaveUser(ctx context.Context, request model.CreateUserRequest) (model.UserResponse, error)
	FindUser(ctx context.Context, userID string) (model.UserResponse, error)
}

type InvoiceRepository interface {
	SaveInvoice(ctx context.Context, invoice model.InvoiceRecord) error
}
