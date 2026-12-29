import { writeFileSync } from "node:fs";
import { runBatch } from "./batch.ts";
import { openDatabase, savedPayouts } from "./database.ts";
import { loadErp } from "./erp.ts";
import { geminiKeyOrExit } from "./geminiKey.ts";
import { geminiReader } from "./geminiReader.ts";
import { readOffline } from "./offlineReader.ts";
import { decisionsJson, ledgerJson, printSummary } from "./output.ts";
import type { Reader } from "./processInvoice.ts";

const offline = process.argv.includes("--offline");
const reader: Reader = offline ? { name: "offline", read: readOffline } : geminiReader(geminiKeyOrExit());

const erp = loadErp();
const db = openDatabase();
const results = await runBatch(db, erp, "data/incoming", reader);
const payouts = savedPayouts(db);
db.close();

writeFileSync("decisions.json", decisionsJson(results));
writeFileSync("payout_ledger.json", ledgerJson(payouts));
printSummary(results, payouts);
