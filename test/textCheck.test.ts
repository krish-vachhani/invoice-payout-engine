import { expect, test } from "vitest";
import { fieldIsInText } from "../src/textCheck.ts";

const text = "Invoice: APX-2026-901\nGST: Rs 4050\nGrand Total: Rs 23,600\nBank: 004501029384";

test("23600 matches 23,600", () => {
  expect(fieldIsInText({ value: 2360000, copiedFrom: "Grand Total: Rs 23,600" }, "money", text)).toBe(true);
});

test("a made-up line fails", () => {
  expect(fieldIsInText({ value: 2360000, copiedFrom: "Amount Due: Rs 23,600" }, "money", text)).toBe(false);
});

test("the right line with the wrong number fails", () => {
  expect(fieldIsInText({ value: 2350000, copiedFrom: "Grand Total: Rs 23,600" }, "money", text)).toBe(false);
});

test("45 does not match inside 4050", () => {
  expect(fieldIsInText({ value: 4500, copiedFrom: "GST: Rs 4050" }, "money", text)).toBe(false);
  expect(fieldIsInText({ value: 45, copiedFrom: "GST: Rs 4050" }, "quantity", text)).toBe(false);
});

test("600 does not match inside 23,600", () => {
  expect(fieldIsInText({ value: 60000, copiedFrom: "Grand Total: Rs 23,600" }, "money", text)).toBe(false);
});

test("a line cut off in the middle of a number fails", () => {
  expect(fieldIsInText({ value: 2300, copiedFrom: "Grand Total: Rs 23" }, "money", text)).toBe(false);
});

test("a cut-off invoice number fails", () => {
  expect(fieldIsInText({ value: "APX-2026-90", copiedFrom: "Invoice: APX-2026-901" }, "text", text)).toBe(false);
});

test("a bank account must keep its leading zeros", () => {
  expect(fieldIsInText({ value: "004501029384", copiedFrom: "Bank: 004501029384" }, "text", text)).toBe(true);
  expect(fieldIsInText({ value: "4501029384", copiedFrom: "Bank: 004501029384" }, "text", text)).toBe(false);
});

test("numbers in a CSV row stay separate", () => {
  const row = "TAPE,Tape,10,800,1440,9440,550011223344";
  expect(fieldIsInText({ value: 10, copiedFrom: row }, "quantity", row, true)).toBe(true);
  expect(fieldIsInText({ value: 80000, copiedFrom: row }, "money", row, true)).toBe(true);
  expect(fieldIsInText({ value: 1080000, copiedFrom: row }, "money", row, true)).toBe(false);
});
