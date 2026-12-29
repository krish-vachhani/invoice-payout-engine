import { readdirSync, readFileSync } from "node:fs";
import { runBatch, type FileResult } from "./batch.ts";
import { openDatabase, savedPayouts } from "./database.ts";
import { loadErp } from "./erp.ts";
import { geminiKeyOrExit } from "./geminiKey.ts";
import { geminiReader } from "./geminiReader.ts";
import type { InvoiceRead } from "./invoice.ts";
import { invoiceText } from "./invoiceText.ts";
import { formatPaise } from "./money.ts";
import { readOffline } from "./offlineReader.ts";

// Real Gemini on every file. Compares its fields with the offline reader, and the decisions with cases.md.
const FOLDER = "data/incoming";
const READ_AT_ONCE = 9; // one by one takes several minutes

const gemini = geminiReader(geminiKeyOrExit());
const fileNames = readdirSync(FOLDER).filter((name) => !name.startsWith(".")).sort();
const textOf = (fileName: string) => invoiceText(`${FOLDER}/${fileName}`);

// Read several files at once, but judge them in order afterwards: the decisions depend on the order.
const reads = new Map<string, PromiseSettledResult<InvoiceRead>>();
for (let i = 0; i < fileNames.length; i += READ_AT_ONCE) {
  const group = fileNames.slice(i, i + READ_AT_ONCE);
  const settled = await Promise.allSettled(group.map(async (name) => gemini.read(name, textOf(name))));
  group.forEach((name, j) => reads.set(name, settled[j]!));
  console.log(`Read ${reads.size} of ${fileNames.length} files`);
}
const alreadyRead = {
  name: gemini.name,
  read: (fileName: string) => {
    const read = reads.get(fileName)!;
    if (read.status === "rejected") throw read.reason;
    return read.value;
  },
};

const db = openDatabase(":memory:"); // gone when the program ends, invoices.db is never opened
const results = await runBatch(db, loadErp(), FOLDER, alreadyRead);
const payouts = savedPayouts(db);
db.close();

console.log(`\nFields where ${gemini.name} and the offline reader differ:`);
console.table(results.flatMap(fieldDifferences));

console.log("Files that could not be read, or failed the text check:");
console.table(results.flatMap(readingProblems));

const expected = expectedDecisions();
// A file that was never read goes to a human. That says nothing about Gemini, even if cases.md expects a human.
const read = results.filter((result) => !("error" in result));
const wrong = read.filter((result) => result.decision !== expected.get(result.fileName));
console.log("Decisions that differ from cases.md, for the files that were read:");
console.table(wrong.map((r) => ({ file: r.fileName, expected: expected.get(r.fileName), got: r.decision, reasons: r.reasonCodes.join(", ") })));

const paid = payouts.reduce((sum, payout) => sum + payout.amount, 0);
console.log(`Decisions as in cases.md: ${read.length - wrong.length} of ${read.length} files read. Not read: ${results.length - read.length}`);
console.log(`Payouts: ${payouts.length}, Rs ${formatPaise(paid)}`);
process.exitCode = wrong.length === 0 && read.length === results.length ? 0 : 1;

function fieldDifferences(result: FileResult) {
  if ("error" in result) return [];
  const fromGemini = fieldValues(result.invoice);
  const fromOffline = fieldValues(readOffline(result.fileName, textOf(result.fileName)));
  const names = new Set([...Object.keys(fromGemini), ...Object.keys(fromOffline)]);
  return [...names]
    .filter((name) => fromGemini[name] !== fromOffline[name])
    .map((name) => ({ file: result.fileName, field: name, gemini: fromGemini[name], offline: fromOffline[name] }));
}

// { total: 2360000, "items[0].qty": 20, ... }. Money is in paise. Compares values only, not the lines they came from.
function fieldValues(invoice: InvoiceRead): Record<string, string | number | null> {
  const { isInvoice, items, ...fields } = invoice;
  const values: Record<string, string | number | null> = { isInvoice };
  for (const [name, field] of Object.entries(fields)) values[name] = field?.value ?? null;
  items.forEach((item, i) => {
    for (const [name, field] of Object.entries(item)) values[`items[${i}].${name}`] = field?.value ?? null;
  });
  return values;
}

function readingProblems(result: FileResult) {
  if ("error" in result) return [{ file: result.fileName, problem: result.error }];
  return result.failedChecks.map((name) => ({ file: result.fileName, problem: `text check failed: ${name}` }));
}

function expectedDecisions(): Map<string, string> {
  const rows = readFileSync("cases.md", "utf8").matchAll(/^\| (\d\d_\S+) \| (AUTO_APPROVE|ESCALATE_TO_HUMAN|REJECT)/gm);
  return new Map([...rows].map(([, file, decision]) => [file!, decision!]));
}
