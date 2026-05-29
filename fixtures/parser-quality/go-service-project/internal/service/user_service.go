package service

import (
	"context"

	"example.com/cartographer/go-service-project/internal/model"
	"example.com/cartographer/go-service-project/internal/repository"
)

type UserService struct {
	Repo repository.UserRepository
}

func CreateUser(ctx context.Context) model.UserResponse {
	return model.UserResponse{UserID: "user-1"}
}

func GetUser(ctx context.Context) model.UserResponse {
	return model.UserResponse{UserID: "user-1"}
}

func (svc *UserService) Create(ctx context.Context, request model.CreateUserRequest) (model.UserResponse, error) {
	return svc.Repo.SaveUser(ctx, request)
}

func (svc *UserService) Get(ctx context.Context, userID string) (model.UserResponse, error) {
	return svc.Repo.FindUser(ctx, userID)
}
