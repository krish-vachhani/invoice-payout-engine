import type { Field, InvoiceRead } from "./invoice.ts";
import { toPaise } from "./money.ts";

type Kind = "text" | "quantity" | "money";

export function fieldIsInText(field: Field<string | number>, kind: Kind, text: string, isCsv = false): boolean {
  if (field === null) return true; // nothing was claimed; the rules handle missing values
  const { value, copiedFrom } = field;
  if (!appearsWhole(copiedFrom, text)) return false;

  // In a CSV every comma is a column break: "10,800" is qty 10 and price 800.
  const cells = copiedFrom.split(",").map((cell) => cell.trim());
  if (typeof value === "string") return isCsv ? cells.includes(value) : appearsWhole(value, copiedFrom);

  const numbers = isCsv ? cells : (copiedFrom.match(/[\d,]+(\.\d+)?/g) ?? []);
  // toPaise turns "20" into 2000, so a quantity of 20 is compared as 2000 too.
  const wanted = kind === "quantity" ? value * 100 : value;
  return numbers.some((number) => toPaise(number) === wanted);
}

export function failedTextChecks(invoice: InvoiceRead, text: string, isCsv = false): string[] {
  const checks: [string, Field<string | number>, Kind][] = [
    ["senderEmail", invoice.senderEmail, "text"],
    ["vendorName", invoice.vendorName, "text"],
    ["invoiceNumber", invoice.invoiceNumber, "text"],
    ["poNumber", invoice.poNumber, "text"],
    ["currency", invoice.currency, "text"],
    ["subtotal", invoice.subtotal, "money"],
    ["gst", invoice.gst, "money"],
    ["total", invoice.total, "money"],
    ["bankAccount", invoice.bankAccount, "text"],
    ["ifsc", invoice.ifsc, "text"],
  ];
  invoice.items.forEach((item, i) => {
    checks.push(
      [`items[${i}].sku`, item.sku, "text"],
      [`items[${i}].description`, item.description, "text"],
      [`items[${i}].qty`, item.qty, "quantity"],
      [`items[${i}].unitPrice`, item.unitPrice, "money"],
    );
  });
  return checks.filter(([, field, kind]) => !fieldIsInText(field, kind, text, isCsv)).map(([name]) => name);
}

// True if `part` is in `text` and not cut off: "Rs 23" is not whole in "Rs 23,600", "Rs 23,600" is.
function appearsWhole(part: string, text: string): boolean {
  if (part.trim() === "") return false;
  const pieces = text.split(part); // the text before and after each place where `part` appears
  for (let i = 1; i < pieces.length; i++) {
    const cutOffAtStart = /\w[-,.]?$/.test(pieces[i - 1]!);
    const cutOffAtEnd = /^[-,.]?\w/.test(pieces[i]!);
    if (!cutOffAtStart && !cutOffAtEnd) return true;
  }
  return false;
}
