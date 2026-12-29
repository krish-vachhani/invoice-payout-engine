import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { findPurchaseOrder, findVendor, loadErp } from "../src/erp.ts";
import { blankInvoice, field } from "./blankInvoice.ts";

const { vendors, purchaseOrders, pastPayouts } = loadErp();

describe("loadErp", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "erp-"));
    for (const name of ["vendors.json", "purchase_orders.json", "past_payouts.json"]) {
      cpSync(`data/${name}`, join(folder, name));
    }
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  function replaceIn(name: string, from: string, to: string) {
    const path = join(folder, name);
    const before = readFileSync(path, "utf8");
    expect(before).toContain(from);
    writeFileSync(path, before.replace(from, to));
  }

  test("loads all records with money in paise", () => {
    expect([vendors.length, purchaseOrders.length, pastPayouts.length]).toEqual([6, 10, 1]);
    expect(purchaseOrders[0]?.total).toBe(23_600_00);
    expect(purchaseOrders[0]?.items[0]?.unit_price).toBe(800_00);
    expect(pastPayouts[0]?.amount).toBe(21_240_00);
  });

  test("loads the GST rate in hundredths of a percent", () => {
    expect(purchaseOrders[0]?.gstRateInHundredthsOfPercent).toBe(1800);
    expect(purchaseOrders[7]?.gstRateInHundredthsOfPercent).toBe(0);
  });

  test.each(['"gst_typo": 0.18', '"gst_rate": -0.18', '"gst_rate": 18'])("stops on a bad GST rate: %s", (bad) => {
    replaceIn("purchase_orders.json", '"gst_rate": 0.18', bad);
    expect(() => loadErp(folder)).toThrow("gst_rate");
  });

  test("stops on a missing field", () => {
    replaceIn("vendors.json", '"ifsc"', '"ifsc_typo"');
    expect(() => loadErp(folder)).toThrow("ifsc");
  });

  test("stops on a negative amount", () => {
    replaceIn("past_payouts.json", "21240", "-21240");
    expect(() => loadErp(folder)).toThrow("not a valid amount");
  });

  test("stops on broken JSON", () => {
    writeFileSync(join(folder, "purchase_orders.json"), "[{");
    expect(() => loadErp(folder)).toThrow();
  });

  test("an unknown status does not stop the run", () => {
    replaceIn("vendors.json", '"active"', '"on_hold"');
    replaceIn("purchase_orders.json", '"open"', '"frozen"');
    const erp = loadErp(folder);
    expect(erp.vendors[0]?.status).toBe("on_hold");
    expect(erp.purchaseOrders[0]?.status).toBe("frozen");
  });
});

describe("findVendor", () => {
  test("by name, ignoring case and extra spaces", () => {
    const invoice = { ...blankInvoice, vendorName: field("  APEX  industrial Supplies Pvt Ltd ") };
    expect(findVendor(invoice, vendors)).toMatchObject({ vendor: { vendor_id: "VND-101" }, foundBy: "name" });
  });

  test("by sender domain when there is no name", () => {
    const invoice = { ...blankInvoice, senderEmail: field("accounts@BharatPack.com") };
    expect(findVendor(invoice, vendors)).toMatchObject({ vendor: { vendor_id: "VND-103" }, foundBy: "email" });
  });

  test.each(["a@bharatpack.com.evil.com", "a@notbharatpack.com", "a@mail.bharatpack.com", "bharatpack.com@evil.com"])(
    "a lookalike domain is not a match: %s",
    (email) => {
      expect(findVendor({ ...blankInvoice, senderEmail: field(email) }, vendors)).toBeNull();
    },
  );

  test("an unknown name does not fall back to the email", () => {
    const invoice = { ...blankInvoice, vendorName: field("Someone Else"), senderEmail: field("a@bharatpack.com") };
    expect(findVendor(invoice, vendors)).toBeNull();
  });

  test("no name and no email", () => {
    expect(findVendor(blankInvoice, vendors)).toBeNull();
  });
});

describe("findPurchaseOrder", () => {
  test("finds the PO by its number", () => {
    const invoice = { ...blankInvoice, poNumber: field("PO-2026-003") };
    expect(findPurchaseOrder(invoice, purchaseOrders)?.vendor_id).toBe("VND-103");
  });

  test("null when the PO does not exist or is missing", () => {
    expect(findPurchaseOrder({ ...blankInvoice, poNumber: field("PO-2026-999") }, purchaseOrders)).toBeNull();
    expect(findPurchaseOrder(blankInvoice, purchaseOrders)).toBeNull();
  });
});
