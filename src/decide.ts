import type { InvoiceRead } from "./invoice.ts";
import type { RuleResult } from "./rules.ts";

export type Decision = "AUTO_APPROVE" | "ESCALATE_TO_HUMAN" | "REJECT";

export function decide(
  invoice: InvoiceRead,
  failedChecks: string[],
  results: RuleResult[],
): Decision {
  if (invoice.isInvoice === "no") return "REJECT";
  if (invoice.isInvoice === "unsure") return "ESCALATE_TO_HUMAN";
  if (failedChecks.length !== 0) return "ESCALATE_TO_HUMAN";
  const vendorMissing = results.some((r) => r.reasonCode === "VENDOR_MISSING");
  if (
    vendorMissing ||
    !invoice.invoiceNumber ||
    !invoice.poNumber ||
    !invoice.total
  )
    return "ESCALATE_TO_HUMAN";
  const anyRejects = results.some((r) => r.result === "reject");
  if (anyRejects) return "REJECT";
  const anyHuman = results.some((r) => r.result === "human");
  if (results.length === 0 || anyHuman) return "ESCALATE_TO_HUMAN";
  return "AUTO_APPROVE";
}
