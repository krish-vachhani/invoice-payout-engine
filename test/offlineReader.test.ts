import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { invoiceText } from "../src/invoiceText.ts";
import { readOffline } from "../src/offlineReader.ts";
import { failedTextChecks } from "../src/textCheck.ts";

const files = readdirSync("data/incoming").sort();

function read(prefix: string) {
  const name = files.find((file) => file.startsWith(prefix))!;
  return readOffline(name, invoiceText(`data/incoming/${name}`));
}

test.each(files)("every field read from %s is in its text", (name) => {
  const text = invoiceText(`data/incoming/${name}`);
  expect(failedTextChecks(readOffline(name, text), text, name.endsWith(".csv"))).toEqual([]);
});

test.each([
  ["05", 324000, 2124000],
  ["11", 180000, 1180000],
  ["13", 324000, 2124000],
])("file %s: GST and total are read from '+ GST Rs X = Rs Y'", (file, gst, total) => {
  expect(read(file).gst?.value).toBe(gst);
  expect(read(file).total?.value).toBe(total);
});

test("files 11 and 13: vendor, invoice number and PO are read", () => {
  const fields = (file: string) => {
    const { vendorName, invoiceNumber, poNumber } = read(file);
    return [vendorName?.value, invoiceNumber?.value, poNumber?.value];
  };
  expect(fields("11")).toEqual(["CloudScale Infra Solutions", "CS-2026-4499", "PO-2026-009"]);
  expect(fields("13")).toEqual(["Shady Consulting Services", "SC-2026-007", "PO-2026-999"]);
});

test("file 05: no vendor name, but the sender's email is read", () => {
  expect(read("05").vendorName).toBeNull();
  expect(read("05").senderEmail?.value).toBe("accounts@bharatpack.com");
});

test("file 15: what cannot be read is null, and it is not called 'not an invoice'", () => {
  const { isInvoice, vendorName, invoiceNumber, poNumber, total } = read("15");
  expect(isInvoice).toBe("unsure");
  expect([vendorName, invoiceNumber, poNumber, total]).toEqual([null, null, null, null]);
});

test("files 16, 17 and 18 are not invoices, the rest may be", () => {
  const notInvoices = files.filter((file) => read(file).isInvoice === "no");
  expect(notInvoices.map((file) => file.slice(0, 2))).toEqual(["16", "17", "18"]);
});

test("two different bank accounts in one file: null, even with different labels", () => {
  expect(readOffline("x.txt", "Bank: 550011223344\nBank: 999988887777\n").bankAccount).toBeNull();
  expect(readOffline("x.txt", "Bank: 550011223344\nAccount Number: 999988887777\n").bankAccount).toBeNull();
});

test("a half-read number is caught by the text check", () => {
  const text = "2 x Bolts @ Rs 1,5O0 = Rs 3,000\nTotal: Rs 23,6O0\n";
  const failed = failedTextChecks(readOffline("x.txt", text), text);
  expect(failed).toContain("total");
  expect(failed).toContain("items[0].unitPrice");
});

test("CSV rows with different totals: nothing is read", () => {
  const text = "invoice_no,grand_total\nA-1,100\nA-1,200\n";
  expect(readOffline("x.csv", text).total).toBeNull();
});

test.each([
  ["01", 2360000, "004501029384", "HDFC0000123", [[20, 80000], [10, 40000]]],
  ["03", 2656000, "550011223344", "SBIN0004321", [[500, 4500]]],
  ["14", 3776000, "778899001122", "UTIB0000789", [[1, 3200000]]],
])("file %s, which will be paid, is read in full", (file, total, bankAccount, ifsc, items) => {
  const invoice = read(file);
  expect(invoice.total?.value).toBe(total);
  expect(invoice.bankAccount?.value).toBe(bankAccount);
  expect(invoice.ifsc?.value).toBe(ifsc);
  expect(invoice.items.map((item) => [item.qty?.value, item.unitPrice?.value])).toEqual(items);
});

test("file 13: the description stops before the amount, and the unit price is null", () => {
  const [item] = read("13").items;
  expect(item?.description?.value).toBe("Strategy Advisory");
  expect(item?.unitPrice).toBeNull();
});
