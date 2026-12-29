import { z } from "zod";
import type { Field, InvoiceRead } from "./invoice.ts";
import { toPaise } from "./money.ts";

// Every value is text, exactly as written. Strict: an extra field such as "decision" is an error.
const Copied = z.strictObject({ value: z.string(), copiedFrom: z.string() }).nullable();
type Copied = z.infer<typeof Copied>;

export const GeminiAnswer = z.strictObject({
  isInvoice: z.enum(["yes", "no", "unsure"]),
  senderEmail: Copied,
  vendorName: Copied,
  invoiceNumber: Copied,
  poNumber: Copied,
  currency: Copied,
  items: z.array(z.strictObject({ sku: Copied, description: Copied, qty: Copied, unitPrice: Copied })),
  subtotal: Copied,
  gst: Copied,
  total: Copied,
  bankAccount: Copied,
  ifsc: Copied,
});

export function toInvoice(answer: z.infer<typeof GeminiAnswer>): InvoiceRead {
  return {
    isInvoice: answer.isInvoice,
    senderEmail: textField(answer.senderEmail),
    vendorName: textField(answer.vendorName),
    invoiceNumber: textField(answer.invoiceNumber),
    poNumber: textField(answer.poNumber),
    currency: textField(answer.currency),
    items: answer.items.map((item) => ({
      sku: textField(item.sku),
      description: textField(item.description),
      qty: quantityField(item.qty),
      unitPrice: moneyField(item.unitPrice),
    })),
    subtotal: moneyField(answer.subtotal),
    gst: moneyField(answer.gst),
    total: moneyField(answer.total),
    bankAccount: textField(answer.bankAccount),
    ifsc: textField(answer.ifsc),
  };
}

function textField(copied: Copied): Field<string> {
  const value = copied?.value.trim();
  return copied && value ? { value, copiedFrom: copied.copiedFrom.trim() } : null;
}

// Removes only a known currency sign. Anything else that is not a plain amount ("23,6O0", "-500") is null.
function moneyField(copied: Copied): Field<number> {
  const field = textField(copied);
  if (!field) return null;
  const amount = field.value.replace(/^(Rs\.?|₹|INR|USD|\$)\s*/i, "").replace(/\s*(INR|USD|\/-)$/i, "");
  const paise = toPaise(amount);
  return paise !== null ? { value: paise, copiedFrom: field.copiedFrom } : null;
}

function quantityField(copied: Copied): Field<number> {
  const field = textField(copied);
  return field && /^\d+$/.test(field.value) ? { value: Number(field.value), copiedFrom: field.copiedFrom } : null;
}
