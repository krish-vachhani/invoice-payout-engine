import { readdirSync } from "node:fs";
import type { Field } from "./invoice.ts";
import { invoiceText } from "./invoiceText.ts";
import { readOffline } from "./offlineReader.ts";
import { failedTextChecks } from "./textCheck.ts";

const FOLDER = "data/incoming";
const show = (field: Field<string>) => field?.value ?? "null";
const rupees = (field: Field<number>) => (field ? (field.value / 100).toFixed(2) : "null");

const files = readdirSync(FOLDER).sort().map((name) => {
  const text = invoiceText(`${FOLDER}/${name}`);
  const invoice = readOffline(name, text);
  const failed = failedTextChecks(invoice, text, name.endsWith(".csv"));
  return { file: name.slice(0, 2), invoice, failed };
});

console.table(files.map(({ file, invoice }) => ({
  file,
  invoice: invoice.isInvoice,
  vendor: show(invoice.vendorName),
  sender: show(invoice.senderEmail),
  number: show(invoice.invoiceNumber),
  po: show(invoice.poNumber),
})));
console.table(files.map(({ file, invoice, failed }) => ({
  file,
  cur: show(invoice.currency),
  subtotal: rupees(invoice.subtotal),
  gst: rupees(invoice.gst),
  total: rupees(invoice.total),
  account: show(invoice.bankAccount),
  ifsc: show(invoice.ifsc),
  textCheck: failed.join(", ") || "ok",
})));
console.table(files.flatMap(({ file, invoice }) => invoice.items.map((item) => ({
  file,
  sku: show(item.sku),
  description: show(item.description),
  qty: item.qty?.value ?? "null",
  unitPrice: rupees(item.unitPrice),
}))));
