import express from "express";
import { BillingInvoice } from "../models/billing-invoice";

export const billingRouter = express.Router();

billingRouter.post("/api/billing/invoices", async function createInvoiceHandler(req, res) {
  const invoice: BillingInvoice = { invoiceId: "inv_1", amount: 100 };
  res.json(invoice);
});

billingRouter.get("/api/billing/invoices/:invoiceId", async function getInvoiceHandler(req, res) {
  res.json({ invoiceId: req.params.invoiceId });
});
