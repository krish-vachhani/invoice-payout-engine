import type { Erp } from "./erp.ts";
import type { InvoiceRead } from "./invoice.ts";
import { formatPaise } from "./money.ts";

export type RuleInput = { invoice: InvoiceRead; erp: Erp };

export type RuleResult = {
  rule: string;
  result: "pass" | "human" | "reject";
  reasonCode: string | null; // null on a pass
  explanation: string;
};

export type Rule = (input: RuleInput) => RuleResult;

const APPROVAL_CAP = 50_000_00; // Rs 50,000 in paise

export function isUnderApprovalCap({ invoice }: RuleInput): RuleResult {
  const rule = "isUnderApprovalCap";
  const cap = formatPaise(APPROVAL_CAP);
  if (!invoice.total) {
    return { rule, result: "human", reasonCode: "TOTAL_MISSING", explanation: `No total to compare with the approval cap of ${cap}` };
  }
  const total = formatPaise(invoice.total.value);
  if (invoice.total.value > APPROVAL_CAP) {
    return { rule, result: "human", reasonCode: "OVER_APPROVAL_CAP", explanation: `Total ${total} is over the approval cap of ${cap}` };
  }
  return { rule, result: "pass", reasonCode: null, explanation: `Total ${total} is within the approval cap of ${cap}` };
}

// To add a rule, add one line here.
export const RULES: Rule[] = [
  isUnderApprovalCap,
];
