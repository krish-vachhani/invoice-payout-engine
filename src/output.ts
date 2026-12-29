import type { FileResult } from "./batch.ts";
import type { SavedPayout } from "./database.ts";
import type { Field, InvoiceRead } from "./invoice.ts";
import { formatPaise } from "./money.ts";

const REASONS_IN_TABLE = 3;

export function decisionsJson(results: FileResult[]): string {
  return toJson(results.map(readableResult));
}

export function ledgerJson(payouts: SavedPayout[]): string {
  return toJson({
    total: formatPaise(totalAmount(payouts)),
    payouts: payouts.map((payout) => ({ ...payout, amount: formatPaise(payout.amount) })),
  });
}

export function printSummary(results: FileResult[], payouts: SavedPayout[]): void {
  console.table(results.map((r) => ({ file: r.fileName, decision: r.decision, reasons: mainReasons(r.reasonCodes) })));
  for (const decision of ["AUTO_APPROVE", "ESCALATE_TO_HUMAN", "REJECT"]) {
    console.log(`${decision}: ${results.filter((r) => r.decision === decision).length}`);
  }
  console.log(`Payout ledger: ${payouts.length} payouts, Rs ${formatPaise(totalAmount(payouts))}`);
}

function readableResult(result: FileResult) {
  const { fileName, decision, reasonCodes, reader } = result;
  if ("error" in result) return { fileName, decision, reasonCodes, reader, error: result.error };
  return {
    fileName,
    decision,
    reasonCodes,
    reader,
    invoice: readableInvoice(result.invoice),
    failedTextChecks: result.failedChecks,
    ruleResults: result.results,
  };
}

function readableInvoice(invoice: InvoiceRead) {
  return {
    ...invoice,
    items: invoice.items.map((item) => ({ ...item, unitPrice: readableMoney(item.unitPrice) })),
    subtotal: readableMoney(invoice.subtotal),
    gst: readableMoney(invoice.gst),
    total: readableMoney(invoice.total),
  };
}

function readableMoney(field: Field<number>): Field<string> {
  return field && { value: formatPaise(field.value), copiedFrom: field.copiedFrom };
}

function mainReasons(codes: string[]): string {
  const shown = codes.slice(0, REASONS_IN_TABLE).join(", ");
  const hidden = codes.length - REASONS_IN_TABLE;
  return hidden > 0 ? `${shown}, +${hidden} more` : shown;
}

function totalAmount(payouts: SavedPayout[]): number {
  return payouts.reduce((sum, payout) => sum + payout.amount, 0);
}

function toJson(data: unknown): string {
  return JSON.stringify(data, null, 2) + "\n";
}
