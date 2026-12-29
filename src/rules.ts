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
    return reject(
      rule,
      "UNKNOWN_VENDOR",
      `Vendor "${invoice.vendorName.value}" is not in our records`,
    );
  }
  if (match.vendor.status !== "active") {
    return reject(
      rule,
      "VENDOR_NOT_ACTIVE",
      `Vendor ${match.vendor.name} is ${match.vendor.status}`,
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

export function bankMatchesVendor({ invoice, erp }: RuleInput): RuleResult {
  const rule = "bankMatchesVendor";
  const match = findVendor(invoice, erp.vendors);
  if (match === null)
    return human(
      rule,
      "BANK_NOT_CHECKED",
      "Vendor not found, so the bank details can't be compared",
    );

  if (!invoice.bankAccount || !invoice.ifsc) {
    return human(rule, "BANK_DETAILS_MISSING", "Bank details missing");
  }
  if (
    invoice.bankAccount.value !== match.vendor.bank_account ||
    invoice.ifsc.value !== match.vendor.ifsc
  ) {
    return human(
      rule,
      "BANK_DETAILS_DIFFERENT",
      `Invoice says ${invoice.bankAccount.value} / ${invoice.ifsc.value}, our record is ${match.vendor.bank_account} / ${match.vendor.ifsc}`,
    );
  }
  return pass(rule, "Bank details matches vendor details");
}

const ROUNDING_TOLERANCE = 50_00; // Rs 50 in paise, next to APPROVAL_CAP

export function addsUpToTotal({ invoice }: RuleInput): RuleResult {
  const rule = "addsUpToTotal";

  if (invoice.items.length === 0 || !invoice.gst || !invoice.total) {
    return human(
      rule,
      "ARITHMETIC_NOT_CHECKED",
      "There is an issue with items or GST or Total",
    );
  }
  let sum = 0;
  for (const item of invoice.items) {
    if (!item.qty || !item.unitPrice) {
      return human(
        rule,
        "ARITHMETIC_NOT_CHECKED",
        "There is an issue with quantity or unit price of item",
      );
    }
    sum += item.qty.value * item.unitPrice.value;
  }
  sum += invoice.gst.value;
  if (Math.abs(invoice.total.value - sum) > ROUNDING_TOLERANCE) {
    return reject(
      rule,
      "DOES_NOT_ADD_UP",
      `Items and GST add up to ${formatPaise(sum)}, but the invoice says ${formatPaise(invoice.total.value)}`,
    );
  }
  return pass(
    rule,
    `Items and GST add up to ${formatPaise(sum)}, invoice total ${formatPaise(invoice.total.value)}`,
  );
}

// To add a rule, add one line here.
export const RULES: Rule[] = [
  isUnderApprovalCap,
  isCurrencyInr,
  isVendorAllowed,
  bankMatchesVendor,
  addsUpToTotal,
];
