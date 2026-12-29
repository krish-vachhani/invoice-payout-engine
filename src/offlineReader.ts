import { readCsv } from "./csvReader.ts";
import type { Field, InvoiceItem, InvoiceRead } from "./invoice.ts";
import {
  BANK_ACCOUNT, CURRENCY, GST, IFSC, INVOICE_NUMBER, ITEM, PO_NUMBER, SENDER_EMAIL, SUBTOTAL, TOTAL, VENDOR_NAME,
} from "./invoicePatterns.ts";
import { toPaise } from "./money.ts";

export function readOffline(path: string, text: string): InvoiceRead {
  return path.endsWith(".csv") ? readCsv(text) : readText(text);
}

function readText(text: string): InvoiceRead {
  return {
    isInvoice: isInvoice(text),
    senderEmail: find(text, SENDER_EMAIL),
    vendorName: find(text, VENDOR_NAME),
    invoiceNumber: find(text, INVOICE_NUMBER),
    poNumber: find(text, PO_NUMBER),
    currency: find(text, CURRENCY),
    items: readItems(text),
    subtotal: findMoney(text, SUBTOTAL),
    gst: findMoney(text, GST),
    total: findMoney(text, TOTAL),
    bankAccount: find(text, BANK_ACCOUNT),
    ifsc: find(text, IFSC),
  };
}

function isInvoice(text: string): InvoiceRead["isInvoice"] {
  if (/not a tax invoice/i.test(text)) return "no";
  if (find(text, INVOICE_NUMBER) && findMoney(text, TOTAL)) return "yes";
  // Any billing word means a person should look, so a badly scanned invoice is never rejected here.
  if (/\b(invoice|inv|bill|total|amount|pay|payment|Rs|INR|USD)\b/i.test(text)) return "unsure";
  return "no";
}

// The first match wins, but if any other match has a different value the file is unclear: null.
function find(text: string, patterns: RegExp[]): Field<string> {
  const matches = patterns.flatMap((pattern) => [...text.matchAll(pattern)]);
  const values = matches.map((match) => match[1]!.trim());
  const [firstMatch] = matches;
  const [firstValue] = values;
  if (!firstMatch || !firstValue) return null;
  if (values.some((value) => value !== firstValue)) return null;
  return { value: firstValue, copiedFrom: firstMatch[0].trim() };
}

function findMoney(text: string, patterns: RegExp[]): Field<number> {
  const found = find(text, patterns);
  if (!found) return null;
  const paise = toPaise(found.value);
  if (paise === null) return null;
  return { value: paise, copiedFrom: found.copiedFrom };
}

// Uses the first item format that matches, because a later one would read the same line again.
function readItems(text: string): InvoiceItem[] {
  for (const pattern of ITEM) {
    const matches = [...text.matchAll(pattern)];
    if (matches.length > 0) return matches.map(toItem);
  }
  return [];
}

function toItem(match: RegExpExecArray): InvoiceItem {
  const copiedFrom = match[0];
  const { sku, description, qty, price } = match.groups!;
  const paise = price ? toPaise(price) : null;
  return {
    sku: sku ? { value: sku, copiedFrom } : null,
    description: description ? { value: description, copiedFrom } : null,
    qty: qty ? { value: Number(qty), copiedFrom } : null,
    unitPrice: paise !== null ? { value: paise, copiedFrom } : null,
  };
}
