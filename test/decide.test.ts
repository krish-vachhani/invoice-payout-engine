import { expect, test } from "vitest";
import { decide } from "../src/decide.ts";
import type { InvoiceRead } from "../src/invoice.ts";
import type { RuleResult } from "../src/rules.ts";
import { blankInvoice, field } from "./blankInvoice.ts";

const invoice: InvoiceRead = {
  ...blankInvoice, invoiceNumber: field("INV-1"), poNumber: field("PO-001"), total: field(100_00),
};
const pass: RuleResult = { rule: "a", result: "pass", reasonCode: null, explanation: "" };
const human: RuleResult = { rule: "b", result: "human", reasonCode: "NOT_INR", explanation: "" };
const reject: RuleResult = { rule: "c", result: "reject", reasonCode: "PO_NOT_OPEN", explanation: "" };
const vendorMissing: RuleResult = { rule: "d", result: "human", reasonCode: "VENDOR_MISSING", explanation: "" };

test("not an invoice is rejected before anything else", () => {
  expect(decide({ ...blankInvoice, isInvoice: "no" }, ["total"], [human, reject]))
    .toEqual({ decision: "REJECT", reasonCodes: ["NOT_AN_INVOICE"] });
});

test("not sure if it is an invoice goes to a human", () => {
  expect(decide({ ...invoice, isInvoice: "unsure" }, [], [reject]))
    .toEqual({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["NOT_SURE_IF_INVOICE"] });
});

test("not sure if it is an invoice also lists every missing value", () => {
  expect(decide({ ...blankInvoice, isInvoice: "unsure" }, [], [vendorMissing])).toEqual({
    decision: "ESCALATE_TO_HUMAN",
    reasonCodes: ["NOT_SURE_IF_INVOICE", "VENDOR_MISSING", "INVOICE_NUMBER_MISSING", "PO_MISSING", "TOTAL_MISSING"],
  });
});

test("a failed text check goes to a human, even with a reject reason", () => {
  expect(decide(invoice, ["total"], [reject]))
    .toEqual({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["TEXT_CHECK_FAILED"] });
});

test("every missing value gets its own code, and wins over a reject reason", () => {
  expect(decide(blankInvoice, [], [vendorMissing, reject])).toEqual({
    decision: "ESCALATE_TO_HUMAN",
    reasonCodes: ["VENDOR_MISSING", "INVOICE_NUMBER_MISSING", "PO_MISSING", "TOTAL_MISSING"],
  });
});

test("a reject lists only the reject codes", () => {
  expect(decide(invoice, [], [pass, human, reject])).toEqual({ decision: "REJECT", reasonCodes: ["PO_NOT_OPEN"] });
});

test("an escalation lists the human codes", () => {
  expect(decide(invoice, [], [pass, human])).toEqual({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["NOT_INR"] });
});

test("no rules ran goes to a human", () => {
  expect(decide(invoice, [], [])).toEqual({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["NO_RULES_RAN"] });
});

test("all rules passed is approved, with no reasons", () => {
  expect(decide(invoice, [], [pass])).toEqual({ decision: "AUTO_APPROVE", reasonCodes: [] });
});
