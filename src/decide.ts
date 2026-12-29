import type { InvoiceRead } from "./invoice.ts";
import type { RuleResult } from "./rules.ts";

export type Decision = "AUTO_APPROVE" | "ESCALATE_TO_HUMAN" | "REJECT";

// The codes are the reasons for this decision. Every other rule result stays in the record.
export type DecisionWithReasons = { decision: Decision; reasonCodes: string[] };

export function decide(
  invoice: InvoiceRead,
  failedChecks: string[],
  results: RuleResult[],
): DecisionWithReasons {
  if (invoice.isInvoice === "no") return { decision: "REJECT", reasonCodes: ["NOT_AN_INVOICE"] };

  const missing = missingValues(invoice, results);
  if (invoice.isInvoice === "unsure") return { decision: "ESCALATE_TO_HUMAN", reasonCodes: ["NOT_SURE_IF_INVOICE", ...missing] };
  if (failedChecks.length !== 0) return { decision: "ESCALATE_TO_HUMAN", reasonCodes: ["TEXT_CHECK_FAILED"] };
  if (missing.length !== 0) return { decision: "ESCALATE_TO_HUMAN", reasonCodes: missing };

  const rejects = results.filter((r) => r.result === "reject");
  if (rejects.length !== 0) return { decision: "REJECT", reasonCodes: codesOf(rejects) };

  const humans = results.filter((r) => r.result === "human");
  if (humans.length !== 0) return { decision: "ESCALATE_TO_HUMAN", reasonCodes: codesOf(humans) };

  if (results.length === 0) return { decision: "ESCALATE_TO_HUMAN", reasonCodes: ["NO_RULES_RAN"] };
  return { decision: "AUTO_APPROVE", reasonCodes: [] };
}

function missingValues(invoice: InvoiceRead, results: RuleResult[]): string[] {
  const missing: string[] = [];
  // Asks the rule, because a vendor without a name can still be found by the sender's email.
  if (results.some((r) => r.reasonCode === "VENDOR_MISSING")) missing.push("VENDOR_MISSING");
  if (!invoice.invoiceNumber) missing.push("INVOICE_NUMBER_MISSING");
  if (!invoice.poNumber) missing.push("PO_MISSING");
  if (!invoice.total) missing.push("TOTAL_MISSING");
  return missing;
}

function codesOf(results: RuleResult[]): string[] {
  return results.map((r) => r.reasonCode).filter((code) => code !== null);
}
