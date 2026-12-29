import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { InvoiceRecord } from "./database.ts";
import type { Erp } from "./erp.ts";
import { processFile, type Reader } from "./processInvoice.ts";

// Not saved in the database, so the next run tries the file again.
export type FailedFile = {
  fileName: string;
  reader: string;
  decision: "ESCALATE_TO_HUMAN";
  reasonCodes: string[];
  error: string;
};

export type FileResult = InvoiceRecord | FailedFile;

export async function runBatch(db: DatabaseSync, erp: Erp, folder: string, reader: Reader): Promise<FileResult[]> {
  // Hidden files such as .DS_Store are made by the computer, not sent by a vendor.
  const fileNames = readdirSync(folder).filter((name) => !name.startsWith(".")).sort();
  const results: FileResult[] = [];
  for (const fileName of fileNames) {
    try {
      results.push(await processFile(db, erp, join(folder, fileName), reader));
    } catch (error) {
      results.push(failedFile(fileName, reader.name, error));
    }
  }
  return results;
}

function failedFile(fileName: string, reader: string, error: unknown): FailedFile {
  const message = error instanceof Error ? error.message : String(error);
  return { fileName, reader, decision: "ESCALATE_TO_HUMAN", reasonCodes: ["PROCESSING_ERROR"], error: message };
}
