import { writeFileSync } from "node:fs";
import { runBatch } from "./batch.ts";
import { openDatabase, savedPayouts } from "./database.ts";
import { loadErp } from "./erp.ts";
import { readOffline } from "./offlineReader.ts";
import { decisionsJson, ledgerJson, printSummary } from "./output.ts";

if (!process.argv.includes("--offline")) {
  console.error("The Gemini reader is not built yet. Use: npm start -- --offline");
  process.exit(1);
}

const erp = loadErp();
const db = openDatabase();
const results = await runBatch(db, erp, "data/incoming", { name: "offline", read: readOffline });
const payouts = savedPayouts(db);
db.close();

writeFileSync("decisions.json", decisionsJson(results));
writeFileSync("payout_ledger.json", ledgerJson(payouts));
printSummary(results, payouts);
