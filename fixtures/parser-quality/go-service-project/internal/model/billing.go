package model

type InvoiceRecord struct {
	InvoiceID string
	Amount    int64
}

type InvoiceResponse struct {
	InvoiceID string
}
