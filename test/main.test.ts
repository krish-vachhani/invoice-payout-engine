import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openDatabase, recordedInvoices } from "../src/database.ts";

// Runs the real program in a temporary folder with its own copy of data/, so the project's own files are not touched.
let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "main-"));
  cpSync("data", join(folder, "data"), { recursive: true });
});
afterEach(() => rmSync(folder, { recursive: true }));

// Without a key, so a test can never reach the real Gemini.
const start = (...args: string[]) =>
  spawnSync(process.execPath, [resolve("src/main.ts"), ...args], { cwd: folder, encoding: "utf8", env: { ...process.env, GEMINI_API_KEY: "" } });
const output = (name: string) => readFileSync(join(folder, name), "utf8");

test("running twice writes two identical output files", () => {
  expect(start("--offline").status).toBe(0);
  const first = [output("decisions.json"), output("payout_ledger.json")];
  const second = start("--offline");
  expect(second.stdout).toContain("already processed");
  expect([output("decisions.json"), output("payout_ledger.json")]).toEqual(first);
});

test("the ledger has 3 payouts and the total, in rupees as text", () => {
  start("--offline");
  const ledger = JSON.parse(output("payout_ledger.json"));
  expect(ledger.total).toBe("87,920.00");
  expect(ledger.payouts.map((p: { amount: string }) => p.amount)).toEqual(["23,600.00", "26,560.00", "37,760.00"]);
});

test("decisions.json shows money as text, quantities as numbers, and where each came from", () => {
  start("--offline");
  const [bolts] = JSON.parse(output("decisions.json"));
  expect(bolts).toMatchObject({ decision: "AUTO_APPROVE", reasonCodes: [], reader: "offline", failedTextChecks: [] });
  expect(bolts.invoice.total.value).toBe("23,600.00");
  expect(bolts.invoice.total.copiedFrom).toContain("23,600");
  expect(typeof bolts.invoice.items[0].unitPrice.value).toBe("string");
  expect(typeof bolts.invoice.items[0].qty.value).toBe("number");
  expect(bolts.ruleResults).toHaveLength(12);
});

test("a broken file goes to a human, is not saved, and does not stop the batch", () => {
  start("--offline");
  const normal = JSON.parse(output("decisions.json"));
  rmSync(join(folder, "invoices.db"));

  writeFileSync(join(folder, "data/incoming/01_broken.json"), "{ not json");
  expect(start("--offline").status).toBe(0);
  const decisions = JSON.parse(output("decisions.json"));
  const broken = decisions.find((d: { fileName: string }) => d.fileName === "01_broken.json");
  expect(broken).toMatchObject({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["PROCESSING_ERROR"] });
  expect(broken.error).toContain("JSON");
  expect(decisions.filter((d: unknown) => d !== broken)).toEqual(normal);

  const db = openDatabase(join(folder, "invoices.db"));
  const saved = recordedInvoices(db).map((invoice) => invoice.fileName);
  db.close();
  expect(saved).toHaveLength(18);
  expect(saved).not.toContain("01_broken.json");
});

test("without a key it suggests --offline, and writes nothing", () => {
  const run = start();
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("npm start -- --offline");
  for (const name of ["invoices.db", "decisions.json", "payout_ledger.json"]) {
    expect(existsSync(join(folder, name))).toBe(false);
  }
});
