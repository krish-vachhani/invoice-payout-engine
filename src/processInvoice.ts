import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { findSavedRecord, recordedInvoices, saveInvoice, savePayout, type InvoiceRecord } from "./database.ts";
import { decide } from "./decide.ts";
import { findPurchaseOrder, findVendor, invoiceKey, purchaseOrderQuantities, type Erp } from "./erp.ts";
import type { InvoiceRead } from "./invoice.ts";
import { invoiceText } from "./invoiceText.ts";
import { RULES } from "./rules.ts";
import { failedTextChecks } from "./textCheck.ts";

export type Reader = {
  name: string;
  read: (fileName: string, text: string) => InvoiceRead | Promise<InvoiceRead>;
};

type ReadFile = Omit<InvoiceRecord, "results" | "decision" | "reasonCodes">; // read, but not judged yet

export async function processFile(db: DatabaseSync, erp: Erp, path: string, reader: Reader): Promise<InvoiceRecord> {
  const fileName = basename(path);
  const contentHash = createHash("sha256").update(readFileSync(path)).digest("hex");
  const saved = savedResult(db, fileName, contentHash);
  if (saved) return saved;

  const text = invoiceText(path);
  const invoice = await reader.read(fileName, text);
  const failedChecks = failedTextChecks(invoice, text, fileName.endsWith(".csv"));
  return processInvoice(db, erp, { fileName, contentHash, reader: reader.name, invoice, failedChecks });
}

// Checks, decision and saving are one transaction: another run sees all of it or nothing.
export function processInvoice(db: DatabaseSync, erp: Erp, file: ReadFile): InvoiceRecord {
  db.exec("BEGIN IMMEDIATE");
  try {
    // Look again: another run may have saved this file while we were reading it.
    const record = savedResult(db, file.fileName, file.contentHash) ?? judgeAndSave(db, erp, file);
    db.exec("COMMIT");
    return record;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function savedResult(db: DatabaseSync, fileName: string, contentHash: string): InvoiceRecord | null {
  const saved = findSavedRecord(db, fileName, contentHash);
  if (saved) console.log(`${fileName}: already processed, using saved result (reader: ${saved.reader})`);
  return saved;
}

function judgeAndSave(db: DatabaseSync, erp: Erp, file: ReadFile): InvoiceRecord {
  const { invoice, failedChecks } = file;
  // This invoice is not saved yet, so everything in the table is earlier.
  const earlierInvoices = recordedInvoices(db);
  const results = RULES.map((rule) => rule({ invoice, erp, earlierInvoices }));
  const record = { ...file, results, ...decide(invoice, failedChecks, results) };

  const key = invoiceKey(invoice, erp.vendors);
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  const invoiceId = saveInvoice(db, record, key, po && purchaseOrderQuantities(invoice, po));

  if (record.decision === "AUTO_APPROVE") {
    const vendor = findVendor(invoice, erp.vendors)?.vendor;
    if (!key || !vendor || !po || !invoice.invoiceNumber || !invoice.total) {
      throw new Error(`${file.fileName} was approved, but a value needed to pay it is missing`);
    }
    savePayout(db, {
      invoiceId,
      invoiceKey: key,
      vendorId: vendor.vendor_id,
      invoiceNumber: invoice.invoiceNumber.value,
      poNumber: po.po_number,
      amount: invoice.total.value,
      bankAccount: vendor.bank_account,
      ifsc: vendor.ifsc,
    });
  }
  return record;
}
