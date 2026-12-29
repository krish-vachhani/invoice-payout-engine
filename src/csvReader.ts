import type { Field, InvoiceItem, InvoiceRead } from "./invoice.ts";
import { toPaise } from "./money.ts";

const INVOICE_COLUMNS = [
  "invoice_no", "vendor_name", "po_number", "currency", "gst_amount", "grand_total", "bank_account", "ifsc",
];

const UNREADABLE: InvoiceRead = {
  isInvoice: "unsure", senderEmail: null, vendorName: null, invoiceNumber: null, poNumber: null, currency: null,
  items: [], subtotal: null, gst: null, total: null, bankAccount: null, ifsc: null,
};

// One row per item. The invoice's own columns (number, total, bank...) repeat on every row.
export function readCsv(text: string): InvoiceRead {
  const [header = "", ...rows] = text.trim().split("\n");
  const columns = header.split(",");
  const firstRow = rows[0];
  if (!firstRow) return UNREADABLE;

  const items: InvoiceItem[] = [];
  for (const row of rows) {
    // A comma inside a cell shifts every column after it, so no value can be trusted.
    if (row.split(",").length !== columns.length) return UNREADABLE;
    // Rows that disagree on the invoice number or total could be two invoices in one file.
    for (const column of INVOICE_COLUMNS) {
      if (textCell(row, columns, column)?.value !== textCell(firstRow, columns, column)?.value) return UNREADABLE;
    }
    items.push({
      sku: textCell(row, columns, "sku"),
      description: textCell(row, columns, "description"),
      qty: quantityCell(row, columns, "qty"),
      unitPrice: moneyCell(row, columns, "unit_price"),
    });
  }

  const invoiceNumber = textCell(firstRow, columns, "invoice_no");
  const total = moneyCell(firstRow, columns, "grand_total");
  return {
    isInvoice: invoiceNumber && total ? "yes" : "unsure",
    senderEmail: null,
    vendorName: textCell(firstRow, columns, "vendor_name"),
    invoiceNumber,
    poNumber: textCell(firstRow, columns, "po_number"),
    currency: textCell(firstRow, columns, "currency"),
    items,
    subtotal: null,
    gst: moneyCell(firstRow, columns, "gst_amount"),
    total,
    bankAccount: textCell(firstRow, columns, "bank_account"),
    ifsc: textCell(firstRow, columns, "ifsc"),
  };
}

function textCell(row: string, columns: string[], column: string): Field<string> {
  const value = row.split(",")[columns.indexOf(column)]?.trim();
  return value ? { value, copiedFrom: row } : null;
}

function moneyCell(row: string, columns: string[], column: string): Field<number> {
  const paise = toPaise(textCell(row, columns, column)?.value ?? "");
  return paise !== null ? { value: paise, copiedFrom: row } : null;
}

function quantityCell(row: string, columns: string[], column: string): Field<number> {
  const quantity = textCell(row, columns, column)?.value ?? "";
  return /^\d+$/.test(quantity) ? { value: Number(quantity), copiedFrom: row } : null;
}
