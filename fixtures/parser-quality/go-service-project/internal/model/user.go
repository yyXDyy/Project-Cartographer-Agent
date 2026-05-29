package model

type CreateUserRequest struct {
	Email string
	Name  string
}

type UserResponse struct {
	UserID string
}

type UserRecord struct {
	UserID string
	Email  string
}
