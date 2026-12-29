import type { Field, InvoiceRead } from "../src/invoice.ts";

// Nothing could be read. Each test fills in only the fields it needs.
export const blankInvoice: InvoiceRead = {
  isInvoice: "yes", senderEmail: null, vendorName: null, invoiceNumber: null, poNumber: null, currency: null,
  items: [], subtotal: null, gst: null, total: null, bankAccount: null, ifsc: null,
};

export function field<T>(value: T): Field<T> {
  return { value, copiedFrom: String(value) };
}
