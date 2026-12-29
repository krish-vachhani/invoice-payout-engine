import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDatabase, recordedInvoices } from "../src/database.ts";
import { loadErp } from "../src/erp.ts";
import { readOffline } from "../src/offlineReader.ts";
import { processFile, type Reader } from "../src/processInvoice.ts";

const INCOMING = "data/incoming";
const BOLTS = `${INCOMING}/01_apex_bolts_email.txt`;
const erp = loadErp();
const offline: Reader = { name: "offline", read: readOffline };
const mustNotRead: Reader = { name: "other", read: () => { throw new Error("the reader was called"); } };

let folder: string;
let db: DatabaseSync;
const log = vi.spyOn(console, "log").mockImplementation(() => {});

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "invoices-"));
  db = openDatabase(join(folder, "test.db"));
  log.mockClear();
});
afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true });
});

async function runBatch(reader = offline) {
  const records = [];
  for (const name of readdirSync(INCOMING).sort()) records.push(await processFile(db, erp, `${INCOMING}/${name}`, reader));
  return records;
}

function reasonCodes(record: Awaited<ReturnType<typeof processFile>>) {
  return record.results.map((r) => r.reasonCode).filter((code) => code !== null);
}

const payouts = () => db.prepare("SELECT * FROM payouts ORDER BY invoice_id").all();

test("every file gets the decision written in cases.md", async () => {
  const table = readFileSync("cases.md", "utf8").matchAll(/^\| (\d\d_\S+) \| (AUTO_APPROVE|ESCALATE_TO_HUMAN|REJECT)/gm);
  const expected = [...table].map(([, file, decision]) => [file, decision]);
  expect(expected).toHaveLength(18);
  expect((await runBatch()).map((r) => [r.fileName, r.decision])).toEqual(expected);
});

test("files 04, 05 and 12 are stopped by the new rules", async () => {
  const records = await runBatch();
  expect(reasonCodes(records[3]!)).toContain("DUPLICATE_INVOICE");
  expect(reasonCodes(records[4]!)).toContain("DUPLICATE_INVOICE");
  const quantity = records[11]!.results.find((r) => r.reasonCode === "PO_QUANTITY_USED_UP");
  expect(quantity?.explanation).toContain("02_cloudscale_gpu_ocr.json");
});

test("a re-run returns the same records, without calling the reader or adding rows", async () => {
  const first = await runBatch();
  expect(log).not.toHaveBeenCalled();
  expect(await runBatch(mustNotRead)).toEqual(first);
  expect(recordedInvoices(db)).toHaveLength(18);
  expect(log).toHaveBeenCalledTimes(18);
  expect(log).toHaveBeenCalledWith("01_apex_bolts_email.txt: already processed, using saved result (reader: offline)");
});

test("the same file under a new name is a duplicate", async () => {
  await processFile(db, erp, BOLTS, offline);
  const copy = join(folder, "copy.txt");
  copyFileSync(BOLTS, copy);
  const record = await processFile(db, erp, copy, offline);
  expect(record.decision).toBe("REJECT");
  expect(reasonCodes(record)).toContain("DUPLICATE_INVOICE");
});

test("the same name with a different total goes to a human", async () => {
  await processFile(db, erp, BOLTS, offline);
  const changed = join(folder, "01_apex_bolts_email.txt");
  writeFileSync(changed, readFileSync(BOLTS, "utf8").replace("Rs 23,600", "Rs 23,610"));
  const record = await processFile(db, erp, changed, offline);
  expect(record.decision).toBe("ESCALATE_TO_HUMAN");
  expect(reasonCodes(record)).toContain("SAME_NUMBER_DIFFERENT_TOTAL");
});

async function processText(text: string) {
  const path = join(folder, "changed.txt");
  writeFileSync(path, text);
  return processFile(db, erp, path, offline);
}

test("quantity 0 and total 0: a human, and no payout of 0", async () => {
  const text = readFileSync(BOLTS, "utf8")
    .replace("Qty: 20", "Qty: 0").replace("Qty: 10", "Qty: 0")
    .replace("GST (18%): Rs 3,600", "GST (18%): Rs 0").replace("Grand Total: Rs 23,600", "Grand Total: Rs 0");
  const record = await processText(text);
  expect([record.decision, record.reasonCodes]).toEqual(["ESCALATE_TO_HUMAN", ["ZERO_VALUE"]]);
  expect(payouts()).toEqual([]);
});

test("a different vendor name from a known vendor's email: a human, never approved", async () => {
  const text = readFileSync(BOLTS, "utf8").replace("Vendor: Apex Industrial Supplies Pvt Ltd", "Vendor: Apex Industrial");
  const record = await processText(text);
  expect(record.decision).toBe("ESCALATE_TO_HUMAN");
  expect(record.reasonCodes).toContain("VENDOR_NAME_DIFFERENT");
  expect(payouts()).toEqual([]);
});

test("the same different name from an unknown email is rejected", async () => {
  const text = readFileSync(BOLTS, "utf8")
    .replace("Vendor: Apex Industrial Supplies Pvt Ltd", "Vendor: Apex Industrial").replace("From: billing@apexindustrial.in", "From: billing@apex.xyz");
  const record = await processText(text);
  expect([record.decision, record.reasonCodes]).toEqual(["REJECT", ["UNKNOWN_VENDOR"]]);
});

test("a value that is not in the file goes to a human", async () => {
  const wrongReader: Reader = {
    name: "wrong",
    read: (name, text) => ({ ...readOffline(name, text), ifsc: { value: "HDFC0000123", copiedFrom: "IFSC HDFC0000123" } }),
  };
  const record = await processFile(db, erp, BOLTS, wrongReader);
  expect([record.decision, record.failedChecks]).toEqual(["ESCALATE_TO_HUMAN", ["ifsc"]]);
});

test("an error while reading or saving leaves no row, and the next run tries again", async () => {
  await expect(processFile(db, erp, BOLTS, mustNotRead)).rejects.toThrow("the reader was called");
  db.exec("CREATE TRIGGER broken AFTER INSERT ON invoices BEGIN SELECT RAISE(ABORT, 'disk problem'); END");
  await expect(processFile(db, erp, BOLTS, offline)).rejects.toThrow("disk problem");
  expect(recordedInvoices(db)).toEqual([]);

  db.exec("DROP TRIGGER broken");
  expect((await processFile(db, erp, BOLTS, offline)).decision).toBe("AUTO_APPROVE");
});

test("another run saves the file while we are reading it: its result is used", async () => {
  const otherRun = openDatabase(join(folder, "test.db"));
  const slowReader: Reader = {
    name: "slow",
    read: async (name, text) => {
      await processFile(otherRun, erp, BOLTS, offline);
      return readOffline(name, text);
    },
  };
  const record = await processFile(db, erp, BOLTS, slowReader);
  otherRun.close();
  expect([record.decision, record.reader]).toEqual(["AUTO_APPROVE", "offline"]);
  expect(recordedInvoices(db)).toHaveLength(1);
});

test("two processes at the same time record each file once", async () => {
  const run = () => promisify(execFile)(process.execPath, ["test/runBatch.ts", join(folder, "test.db")]);
  await Promise.all([run(), run()]);
  const both = recordedInvoices(db).map((r) => [r.fileName, r.decision]);
  db.exec("DELETE FROM payouts; DELETE FROM invoices");
  expect(both).toEqual((await runBatch()).map((r) => [r.fileName, r.decision]));
}, 20_000);


test("3 payouts, Rs 87,920, to the accounts in vendors.json, also after a re-run", async () => {
  await runBatch();
  await runBatch();
  expect(payouts().map((p) => [p.invoice_key, p.amount_paise, p.bank_account, p.ifsc])).toEqual([
    ["VND-101:APX2026901", 23_600_00, "004501029384", "HDFC0000123"],
    ["VND-103:BP20260519", 26_560_00, "550011223344", "SBIN0004321"],
    ["VND-104:SF2026801", 37_760_00, "778899001122", "UTIB0000789"],
  ]);
});

test("if the payout can't be saved, the invoice is not saved either", async () => {
  db.exec("CREATE TRIGGER broken BEFORE INSERT ON payouts BEGIN SELECT RAISE(ABORT, 'disk problem'); END");
  await expect(processFile(db, erp, BOLTS, offline)).rejects.toThrow("disk problem");
  expect(recordedInvoices(db)).toEqual([]);
});
