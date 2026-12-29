import type { Field, InvoiceItem, InvoiceRead } from "../src/invoice.ts";
import { formatPaise } from "../src/money.ts";
import { readOffline } from "../src/offlineReader.ts";

type Copied = { value: string; copiedFrom: string } | null;

// What Gemini would say if it read the text perfectly. Each test then breaks one thing.
export function correctAnswer(text: string) {
  const { isInvoice, items, subtotal, gst, total, ...textFields }: InvoiceRead = readOffline("x.txt", text);
  return {
    isInvoice, ...textFields,
    items: items.map(correctItem),
    subtotal: money(subtotal), gst: money(gst), total: money(total),
  };
}

function correctItem({ sku, description, qty, unitPrice }: InvoiceItem) {
  return { sku, description, qty: qty && { ...qty, value: String(qty.value) }, unitPrice: money(unitPrice) };
}

function money(field: Field<number>): Copied {
  return field && { value: `Rs ${formatPaise(field.value)}`, copiedFrom: field.copiedFrom };
}

// The same envelope the real API sends.
export function geminiSays(answer: unknown, status = "completed"): Response {
  const text = typeof answer === "string" ? answer : JSON.stringify(answer);
  return Response.json({ status, steps: [{ type: "thought", signature: "x" }, { type: "model_output", content: [{ type: "text", text }] }] });
}
