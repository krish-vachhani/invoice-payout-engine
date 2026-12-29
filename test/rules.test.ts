import { describe, expect, test } from "vitest";
import { loadErp } from "../src/erp.ts";
import type { InvoiceItem, InvoiceRead } from "../src/invoice.ts";
import { invoiceText } from "../src/invoiceText.ts";
import { readOffline } from "../src/offlineReader.ts";
import * as rules from "../src/rules.ts";
import { blankInvoice, field } from "./blankInvoice.ts";

const erp = loadErp();

// A clean invoice that matches PO-2026-001. Each test breaks one thing.
const bolts = item("BOLT-M8", 20, 800_00);
const washers = item("WSHR-M8", 10, 400_00);
const goodInvoice: InvoiceRead = {
  ...blankInvoice,
  vendorName: field("Apex Industrial Supplies Pvt Ltd"),
  invoiceNumber: field("APX-1"),
  poNumber: field("PO-2026-001"),
  currency: field("INR"),
  items: [bolts, washers],
  gst: field(3_600_00),
  total: field(23_600_00),
  bankAccount: field("004501029384"),
  ifsc: field("HDFC0000123"),
};

function item(sku: string, qty: number, unitPrice: number): InvoiceItem {
  return { sku: field(sku), description: null, qty: field(qty), unitPrice: field(unitPrice) };
}

function check(rule: rules.Rule, changes: Partial<InvoiceRead> = {}, records = erp) {
  const { result, reasonCode } = rule({ invoice: { ...goodInvoice, ...changes }, erp: records });
  return [result, reasonCode];
}

const PASS = ["pass", null];

describe("RULES", () => {
  test("every rule function in rules.ts is in the list", () => {
    const exported = Object.values(rules).filter((value) => typeof value === "function");
    expect(new Set(rules.RULES)).toEqual(new Set(exported));
    expect(rules.RULES).toHaveLength(exported.length);
  });

  test("every rule reports its own name", () => {
    for (const rule of rules.RULES) expect(rule({ invoice: goodInvoice, erp }).rule).toBe(rule.name);
  });

  test("no rule passes when nothing could be read", () => {
    for (const rule of rules.RULES) expect(rule({ invoice: blankInvoice, erp }).result, rule.name).toBe("human");
  });

  test.each(["01_apex_bolts_email.txt", "03_bharat_cartons.csv", "14_swiftfreight_valid_air_cargo.json"])(
    "%s passes every rule",
    (name) => {
      const invoice = readOffline(name, invoiceText(`data/incoming/${name}`));
      const notPassed = rules.RULES.map((rule) => rule({ invoice, erp })).filter((r) => r.result !== "pass");
      expect(notPassed).toEqual([]);
    },
  );
});

describe("isUnderApprovalCap", () => {
  test("exactly 50,000 passes", () => {
    expect(check(rules.isUnderApprovalCap, { total: field(50_000_00) })).toEqual(PASS);
  });
  test("one paisa more goes to a human", () => {
    expect(check(rules.isUnderApprovalCap, { total: field(50_000_01) })).toEqual(["human", "OVER_APPROVAL_CAP"]);
  });
  test("missing total", () => {
    expect(check(rules.isUnderApprovalCap, { total: null })).toEqual(["human", "TOTAL_MISSING"]);
  });
});

describe("isCurrencyInr", () => {
  test("INR passes", () => {
    expect(check(rules.isCurrencyInr)).toEqual(PASS);
  });
  test("USD", () => {
    expect(check(rules.isCurrencyInr, { currency: field("USD") })).toEqual(["human", "NOT_INR"]);
  });
  test("missing currency", () => {
    expect(check(rules.isCurrencyInr, { currency: null })).toEqual(["human", "CURRENCY_MISSING"]);
  });
});

describe("isVendorAllowed", () => {
  test("active vendor passes", () => {
    expect(check(rules.isVendorAllowed)).toEqual(PASS);
  });
  test("no name and no email", () => {
    expect(check(rules.isVendorAllowed, { vendorName: null })).toEqual(["human", "VENDOR_MISSING"]);
  });
  test("unknown vendor", () => {
    expect(check(rules.isVendorAllowed, { vendorName: field("Shady Consulting") })).toEqual(["reject", "UNKNOWN_VENDOR"]);
  });
  test("suspended vendor", () => {
    expect(check(rules.isVendorAllowed, { vendorName: field("NexGen Office Interiors") })).toEqual(["reject", "VENDOR_NOT_ACTIVE"]);
  });
  test("a status we have never seen is not allowed", () => {
    const records = { ...erp, vendors: erp.vendors.map((vendor) => ({ ...vendor, status: "on_hold" })) };
    expect(check(rules.isVendorAllowed, {}, records)).toEqual(["reject", "VENDOR_NOT_ACTIVE"]);
  });
  test("active vendor found only by email", () => {
    const changes = { vendorName: null, senderEmail: field("a@apexindustrial.in") };
    expect(check(rules.isVendorAllowed, changes)).toEqual(["human", "VENDOR_FROM_EMAIL_ONLY"]);
  });
  test("suspended vendor found by email is still rejected", () => {
    const changes = { vendorName: null, senderEmail: field("a@nexgeninteriors.in") };
    expect(check(rules.isVendorAllowed, changes)).toEqual(["reject", "VENDOR_NOT_ACTIVE"]);
  });
});

describe("bankMatchesVendor", () => {
  test("same account and IFSC passes", () => {
    expect(check(rules.bankMatchesVendor)).toEqual(PASS);
  });
  test("vendor not found", () => {
    expect(check(rules.bankMatchesVendor, { vendorName: null })).toEqual(["human", "BANK_NOT_CHECKED"]);
  });
  test.each([{ bankAccount: null }, { ifsc: null }])("missing: %o", (changes) => {
    expect(check(rules.bankMatchesVendor, changes)).toEqual(["human", "BANK_DETAILS_MISSING"]);
  });
  test.each([{ bankAccount: field("999988887777") }, { ifsc: field("YESB0000111") }])("different: %o", (changes) => {
    expect(check(rules.bankMatchesVendor, changes)).toEqual(["human", "BANK_DETAILS_DIFFERENT"]);
  });
});

describe("addsUpToTotal", () => {
  test.each([23_600_00, 23_650_00, 23_550_00])("up to 50 off passes: %i", (total) => {
    expect(check(rules.addsUpToTotal, { total: field(total) })).toEqual(PASS);
  });
  test.each([23_650_01, 23_549_99])("more than 50 off: %i", (total) => {
    expect(check(rules.addsUpToTotal, { total: field(total) })).toEqual(["reject", "DOES_NOT_ADD_UP"]);
  });
  test.each([
    { items: [] },
    { gst: null },
    { total: null },
    { items: [{ ...bolts, qty: null }] },
    { items: [{ ...bolts, unitPrice: null }] },
  ])("missing value %#", (changes) => {
    expect(check(rules.addsUpToTotal, changes)).toEqual(["human", "ARITHMETIC_NOT_CHECKED"]);
  });
});

describe("isPurchaseOrderUsable", () => {
  const withStatus = (status: string) => ({ ...erp, purchaseOrders: erp.purchaseOrders.map((po) => ({ ...po, status })) });

  test.each(["open", "partially_billed"])("%s passes", (status) => {
    expect(check(rules.isPurchaseOrderUsable, {}, withStatus(status))).toEqual(PASS);
  });
  test.each(["closed", "frozen"])("%s is rejected", (status) => {
    expect(check(rules.isPurchaseOrderUsable, {}, withStatus(status))).toEqual(["reject", "PO_NOT_OPEN"]);
  });
  test("missing PO number", () => {
    expect(check(rules.isPurchaseOrderUsable, { poNumber: null })).toEqual(["human", "PO_MISSING"]);
  });
  test("PO that does not exist", () => {
    expect(check(rules.isPurchaseOrderUsable, { poNumber: field("PO-2026-999") })).toEqual(["reject", "PO_NOT_FOUND"]);
  });
  test("PO of another vendor", () => {
    expect(check(rules.isPurchaseOrderUsable, { poNumber: field("PO-2026-003") })).toEqual(["reject", "PO_OF_ANOTHER_VENDOR"]);
  });
  test("vendor not found", () => {
    expect(check(rules.isPurchaseOrderUsable, { vendorName: null })).toEqual(["human", "PO_VENDOR_NOT_CHECKED"]);
  });
});

describe("itemsAreWithinPurchaseOrder", () => {
  const checkItems = (...items: InvoiceItem[]) => check(rules.itemsAreWithinPurchaseOrder, { items });

  test("the full PO, or less than it, passes", () => {
    expect(checkItems(bolts, washers)).toEqual(PASS);
    expect(checkItems(item("BOLT-M8", 5, 700_00))).toEqual(PASS);
  });
  test("PO not found", () => {
    expect(check(rules.itemsAreWithinPurchaseOrder, { poNumber: null })).toEqual(["human", "ITEMS_NOT_CHECKED"]);
  });
  test("no items", () => {
    expect(checkItems()).toEqual(["human", "ITEMS_MISSING"]);
  });
  test("item with no quantity or no price", () => {
    expect(checkItems({ ...bolts, qty: null })).toEqual(["human", "ITEM_INCOMPLETE"]);
    expect(checkItems({ ...bolts, unitPrice: null })).toEqual(["human", "ITEM_INCOMPLETE"]);
  });
  test("one more than ordered", () => {
    expect(checkItems(item("BOLT-M8", 21, 800_00))).toEqual(["human", "QUANTITY_OVER_PO"]);
  });
  test("one paisa over the PO price", () => {
    expect(checkItems(item("BOLT-M8", 20, 800_01))).toEqual(["human", "PRICE_OVER_PO"]);
  });
  test("no SKU: matched by description, ignoring case and spaces", () => {
    const byDescription = { ...bolts, sku: null, description: field("stainless  M8 bolts (box of 100)") };
    expect(checkItems(byDescription)).toEqual(PASS);
  });
  test("item not on the PO", () => {
    expect(checkItems(item("VALVE-2IN", 1, 100_00))).toEqual(["human", "ITEM_NOT_ON_PO"]);
    expect(checkItems({ ...bolts, sku: null, description: field("M8 Bolts") })).toEqual(["human", "ITEM_NOT_ON_PO"]);
    expect(checkItems({ ...bolts, sku: null })).toEqual(["human", "ITEM_NOT_ON_PO"]);
  });
  test("an unknown SKU is not rescued by a matching description", () => {
    const wrongSku = { ...bolts, sku: field("BOLT-M9"), description: field("Stainless M8 Bolts (Box of 100)") };
    expect(checkItems(wrongSku)).toEqual(["human", "ITEM_NOT_ON_PO"]);
  });
  test("the same item on two lines is added up, also when one line has no SKU", () => {
    const tenBolts = item("BOLT-M8", 10, 800_00);
    const elevenByDescription = { ...item("", 11, 800_00), sku: null, description: field("Stainless M8 Bolts (Box of 100)") };
    expect(checkItems(tenBolts, tenBolts)).toEqual(PASS);
    expect(checkItems(tenBolts, elevenByDescription)).toEqual(["human", "QUANTITY_OVER_PO"]);
  });
});

describe("totalIsWithinPurchaseOrder", () => {
  test.each([10_000_00, 23_600_00, 23_650_00])("up to 50 over the PO passes: %i", (total) => {
    expect(check(rules.totalIsWithinPurchaseOrder, { total: field(total) })).toEqual(PASS);
  });
  test("one paisa more than 50 over", () => {
    expect(check(rules.totalIsWithinPurchaseOrder, { total: field(23_650_01) })).toEqual(["human", "TOTAL_OVER_PO"]);
  });
  test("missing total or PO not found", () => {
    expect(check(rules.totalIsWithinPurchaseOrder, { total: null })).toEqual(["human", "PO_TOTAL_NOT_CHECKED"]);
    expect(check(rules.totalIsWithinPurchaseOrder, { poNumber: null })).toEqual(["human", "PO_TOTAL_NOT_CHECKED"]);
  });
});

describe("gstMatchesPurchaseOrder", () => {
  test("5 valves with GST 9,000: only this rule stops it", () => {
    const invoice: InvoiceRead = {
      ...goodInvoice,
      poNumber: field("PO-2026-005"),
      items: [item("VALVE-2IN", 5, 1_500_00)],
      gst: field(9_000_00),
      total: field(16_500_00),
    };
    const notPassed = rules.RULES.map((rule) => rule({ invoice, erp })).filter((r) => r.result !== "pass");
    expect(notPassed).toEqual([
      {
        rule: "gstMatchesPurchaseOrder",
        result: "human",
        reasonCode: "GST_DIFFERENT",
        explanation: "GST is 9,000.00, but 18% of 7,500.00 is 1,350.00",
      },
    ]);
  });
  test.each([3_600_00, 3_650_00, 3_550_00])("up to 50 off passes: %i", (gst) => {
    expect(check(rules.gstMatchesPurchaseOrder, { gst: field(gst) })).toEqual(PASS);
  });
  test.each([3_650_01, 3_549_99])("more than 50 off: %i", (gst) => {
    expect(check(rules.gstMatchesPurchaseOrder, { gst: field(gst) })).toEqual(["human", "GST_DIFFERENT"]);
  });
  test("a PO with 0% GST", () => {
    const changes = { poNumber: field("PO-2026-008"), items: [item("SAAS-PRO", 1, 450_00)] };
    expect(check(rules.gstMatchesPurchaseOrder, { ...changes, gst: field(0) })).toEqual(PASS);
    expect(check(rules.gstMatchesPurchaseOrder, { ...changes, gst: field(81_00) })).toEqual(["human", "GST_DIFFERENT"]);
  });
  test.each([
    { poNumber: null },
    { poNumber: field("PO-2026-999") },
    { gst: null },
    { items: [] },
    { items: [{ ...bolts, qty: null }] },
    { items: [{ ...bolts, unitPrice: null }] },
  ])("can't be calculated %#", (changes) => {
    expect(check(rules.gstMatchesPurchaseOrder, changes)).toEqual(["human", "GST_NOT_CHECKED"]);
  });
});
