import { DatabaseSync } from "node:sqlite";
import type { Decision } from "./decide.ts";
import type { Quantities } from "./erp.ts";
import type { InvoiceRead } from "./invoice.ts";
import type { RuleResult } from "./rules.ts";

export const DATABASE_FILE = "invoices.db";

// Everything we knew when we decided. A re-run returns this as it is.
export type InvoiceRecord = {
  fileName: string;
  contentHash: string;
  reader: string;
  invoice: InvoiceRead;
  failedChecks: string[];
  results: RuleResult[];
  decision: Decision;
  reasonCodes: string[];
};

// The few values the rules need from invoices recorded before this one.
export type EarlierInvoice = {
  id: number;
  fileName: string;
  invoiceKey: string | null;
  poNumber: string | null;
  poQuantities: Quantities | null;
  total: number | null;
  decision: Decision;
};

export type Payout = {
  invoiceId: number;
  invoiceKey: string;
  vendorId: string;
  invoiceNumber: string;
  poNumber: string;
  amount: number; // paise
  bankAccount: string; // from vendors.json
  ifsc: string; // from vendors.json
};

export type SavedPayout = Payout & { fileName: string };

export function openDatabase(path = DATABASE_FILE): DatabaseSync {
  // If another run is writing, wait up to 5 seconds for it instead of failing at once.
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id            INTEGER PRIMARY KEY,
      file_name     TEXT NOT NULL,
      content_hash  TEXT NOT NULL,
      invoice_key   TEXT, -- not unique: a duplicate gets its own row
      po_number     TEXT,
      po_quantities TEXT,
      total_paise   INTEGER,
      decision      TEXT NOT NULL,
      record        TEXT NOT NULL,
      UNIQUE (file_name, content_hash)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payouts (
      invoice_key    TEXT NOT NULL UNIQUE,
      invoice_id     INTEGER NOT NULL REFERENCES invoices (id),
      vendor_id      TEXT NOT NULL,
      invoice_number TEXT NOT NULL,
      po_number      TEXT NOT NULL,
      amount_paise   INTEGER NOT NULL,
      bank_account   TEXT NOT NULL,
      ifsc           TEXT NOT NULL
    ) STRICT;
  `);
  return db;
}

export function findSavedRecord(
  db: DatabaseSync,
  fileName: string,
  contentHash: string,
): InvoiceRecord | null {
  const row = db
    .prepare(
      "SELECT record FROM invoices WHERE file_name = ? AND content_hash = ?",
    )
    .get(fileName, contentHash);
  return row ? JSON.parse(String(row.record)) : null;
}

export function recordedInvoices(db: DatabaseSync): EarlierInvoice[] {
  const rows = db.prepare("SELECT * FROM invoices ORDER BY id").all();
  return rows.map((row) => ({
    id: row.id as number,
    fileName: row.file_name as string,
    invoiceKey: row.invoice_key as string | null,
    poNumber: row.po_number as string | null,
    poQuantities:
      row.po_quantities === null ? null : JSON.parse(String(row.po_quantities)),
    total: row.total_paise as number | null,
    decision: row.decision as Decision,
  }));
}

export function saveInvoice(
  db: DatabaseSync,
  record: InvoiceRecord,
  invoiceKey: string | null,
  poQuantities: Quantities | null,
): number {
  const { fileName, contentHash, invoice, decision } = record;
  const saved = db
    .prepare(
      `
    INSERT INTO invoices (file_name, content_hash, invoice_key, po_number, po_quantities, total_paise, decision, record)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      fileName,
      contentHash,
      invoiceKey,
      invoice.poNumber?.value ?? null,
      poQuantities && JSON.stringify(poQuantities),
      invoice.total?.value ?? null,
      decision,
      JSON.stringify(record),
    );
  return Number(saved.lastInsertRowid);
}

export function savePayout(db: DatabaseSync, payout: Payout): void {
  const {
    invoiceId,
    invoiceKey,
    vendorId,
    invoiceNumber,
    poNumber,
    amount,
    bankAccount,
    ifsc,
  } = payout;
  db.prepare(
    `
    INSERT INTO payouts (invoice_key, invoice_id, vendor_id, invoice_number, po_number, amount_paise, bank_account, ifsc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    invoiceKey,
    invoiceId,
    vendorId,
    invoiceNumber,
    poNumber,
    amount,
    bankAccount,
    ifsc,
  );
}

export function savedPayouts(db: DatabaseSync): SavedPayout[] {
  const rows = db
    .prepare(
      `
    SELECT payouts.*, invoices.file_name
    FROM payouts JOIN invoices ON invoices.id = payouts.invoice_id
    ORDER BY payouts.invoice_id
  `,
    )
    .all();
  return rows.map((row) => ({
    fileName: row.file_name as string,
    invoiceId: row.invoice_id as number,
    invoiceKey: row.invoice_key as string,
    vendorId: row.vendor_id as string,
    invoiceNumber: row.invoice_number as string,
    poNumber: row.po_number as string,
    amount: row.amount_paise as number,
    bankAccount: row.bank_account as string,
    ifsc: row.ifsc as string,
  }));
}
