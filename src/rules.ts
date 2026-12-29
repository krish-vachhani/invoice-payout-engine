import type { InvoiceRead } from "./invoice.ts";
import { formatPaise } from "./money.ts";
import { findVendor, type Erp } from "./erp.ts";
export type RuleInput = { invoice: InvoiceRead; erp: Erp };

export type RuleResult = {
  rule: string;
  result: "pass" | "human" | "reject";
  reasonCode: string | null; // null on a pass
  explanation: string;
};

export type Rule = (input: RuleInput) => RuleResult;

const APPROVAL_CAP = 50_000_00; // Rs 50,000 in paise

function pass(rule: string, explanation: string): RuleResult {
  return { rule, result: "pass", reasonCode: null, explanation };
}
function human(
  rule: string,
  reasonCode: string,
  explanation: string,
): RuleResult {
  return { rule, result: "human", reasonCode, explanation };
}
function reject(
  rule: string,
  reasonCode: string,
  explanation: string,
): RuleResult {
  return { rule, result: "reject", reasonCode, explanation };
}

export function isUnderApprovalCap({ invoice }: RuleInput): RuleResult {
  const rule = "isUnderApprovalCap";
  const cap = formatPaise(APPROVAL_CAP);
  if (!invoice.total)
    return human(
      rule,
      "TOTAL_MISSING",
      `No total to compare with the approval cap of ${cap}`,
    );
  const total = formatPaise(invoice.total.value);
  if (invoice.total.value > APPROVAL_CAP)
    return human(
      rule,
      "OVER_APPROVAL_CAP",
      `Total ${total} is over the approval cap of ${cap}`,
    );
  return pass(rule, `Total ${total} is within the approval cap of ${cap}`);
}

export function isCurrencyInr({ invoice }: RuleInput): RuleResult {
  const rule = "isCurrencyInr";
  if (!invoice.currency) {
    return human(rule, "CURRENCY_MISSING", "Currency is missing");
  }
  if (invoice.currency.value !== "INR") {
    return human(rule, "NOT_INR", "Currency is not INR");
  }
  return pass(rule, "Currency is INR");
}

export function isVendorAllowed({ invoice, erp }: RuleInput): RuleResult {
  const rule = "isVendorAllowed";
  const match = findVendor(invoice, erp.vendors);
  if (match == null) {
    if (!invoice.vendorName) {
      return human(rule, "VENDOR_MISSING", "Vendor is missing");
    }
    if (invoice.vendorName) {
      return reject(
        rule,
        "UNKNOWN_VENDOR",
        `Vendor "${invoice.vendorName.value}" is not in our records`,
      );
    }
  }
  if (match.vendor.status !== "active") {
    return reject(
      rule,
      "VENDOR_NOT_ACTIVE",
      `Vendor ${match!.vendor.name} is ${match!.vendor.status}`,
    );
  }
  if (match.foundBy === "email") {
    return human(rule, "VENDOR_FROM_EMAIL_ONLY", "Vendor found from email");
  }
  return pass(
    rule,
    `Vendor ${match.vendor.name} is ${match.vendor.status} and allowed`,
  );
}
// To add a rule, add one line here.
export const RULES: Rule[] = [
  isUnderApprovalCap,
  isCurrencyInr,
  isVendorAllowed,
];
