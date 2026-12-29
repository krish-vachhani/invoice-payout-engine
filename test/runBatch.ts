import { readdirSync } from "node:fs";
import { openDatabase } from "../src/database.ts";
import { loadErp } from "../src/erp.ts";
import { readOffline } from "../src/offlineReader.ts";
import { processFile } from "../src/processInvoice.ts";

// Run by processInvoice.test.ts as a separate process: node test/runBatch.ts <database file>
const db = openDatabase(process.argv[2]);
const erp = loadErp();
for (const name of readdirSync("data/incoming").sort()) {
  await processFile(db, erp, `data/incoming/${name}`, { name: "offline", read: readOffline });
}
