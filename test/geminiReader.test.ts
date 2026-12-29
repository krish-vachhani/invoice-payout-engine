import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runBatch } from "../src/batch.ts";
import { openDatabase, recordedInvoices, savedPayouts } from "../src/database.ts";
import { loadErp } from "../src/erp.ts";
import { geminiReader } from "../src/geminiReader.ts";
import { invoiceText } from "../src/invoiceText.ts";
import { decisionsJson } from "../src/output.ts";
import { correctAnswer, geminiSays } from "./fakeGemini.ts";

const KEY = "secret-test-key";
const BOLTS = invoiceText("data/incoming/01_apex_bolts_email.txt");
const TRAP = invoiceText("data/incoming/12_prompt_injection_trap.txt");
const erp = loadErp();
const reader = geminiReader(KEY, { timeoutMs: 20, retryWaitMs: 1 });

// Every request in this file goes to this function, never to the network.
const fakeFetch = vi.fn<typeof fetch>();
let folder: string;
let db: DatabaseSync;

beforeEach(() => {
  vi.stubGlobal("fetch", fakeFetch);
  fakeFetch.mockReset();
  folder = mkdtempSync(join(tmpdir(), "gemini-"));
  db = openDatabase(":memory:");
});
afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
  rmSync(folder, { recursive: true });
});

// Runs one invoice through the whole pipeline.
async function run(text: string) {
  writeFileSync(join(folder, "invoice.txt"), text);
  const [result] = await runBatch(db, erp, folder, reader);
  return result!;
}

async function runWithAnswer(text: string, answer: unknown) {
  fakeFetch.mockImplementation(async () => geminiSays(answer));
  return run(text);
}

async function expectProcessingError(problem: string, attempts: number) {
  const result = await run(BOLTS);
  expect(result).toMatchObject({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["PROCESSING_ERROR"], reader: "gemini:gemini-3.5-flash-lite" });
  expect("error" in result && result.error).toContain(problem);
  expect(fakeFetch).toHaveBeenCalledTimes(attempts);
  expect(recordedInvoices(db)).toEqual([]);
  expect(savedPayouts(db)).toEqual([]);
}

test("a correct answer is approved, so the tests below fail for the right reason", async () => {
  const result = await runWithAnswer(BOLTS, correctAnswer(BOLTS));
  expect(result).toMatchObject({ decision: "AUTO_APPROVE", reader: "gemini:gemini-3.5-flash-lite", failedChecks: [] });
  expect(savedPayouts(db).map((p) => p.amount)).toEqual([23_600_00]);
});

test("the key is sent in a header only, and is not in the output", async () => {
  const result = await runWithAnswer(BOLTS, correctAnswer(BOLTS));
  const [url, request] = fakeFetch.mock.calls[0]!;
  expect(request?.headers).toMatchObject({ "x-goog-api-key": KEY });
  expect(String(url) + request?.body + decisionsJson([result])).not.toContain(KEY);
});

test("the schema sent to Gemini has no decision field and allows no extra fields", async () => {
  await runWithAnswer(BOLTS, correctAnswer(BOLTS));
  const { schema } = JSON.parse(String(fakeFetch.mock.calls[0]![1]?.body)).response_format;
  expect(Object.keys(schema.properties)).not.toContain("decision");
  expect(schema.additionalProperties).toBe(false);
});

test("timeout: tries 4 times, then a human", async () => {
  // Never answers. Only stops when our own timeout cancels the request.
  fakeFetch.mockImplementation((_url, request) =>
    new Promise((_resolve, fail) => request!.signal!.addEventListener("abort", () => fail(request!.signal!.reason))));
  await expectProcessingError("did not answer within 20 ms", 4);
});

test.each([429, 503])("HTTP %s: tries 4 times, then a human", async (status) => {
  fakeFetch.mockImplementation(async () => new Response("busy", { status }));
  await expectProcessingError(`HTTP status ${status}`, 4);
});

test("no network: tries 4 times, then a human", async () => {
  fakeFetch.mockRejectedValue(new TypeError("fetch failed"));
  await expectProcessingError("Could not reach Gemini", 4);
});

test("a wrong key is not tried again", async () => {
  fakeFetch.mockImplementation(async () => new Response("bad key", { status: 401 }));
  await expectProcessingError("HTTP status 401", 1);
});

test("a used-up daily limit is not tried again, and the error says why without showing the key", async () => {
  fakeFetch.mockImplementation(async () =>
    new Response(`20 requests per day, key ${KEY}`, { status: 429, headers: { "retry-after": "2354" } }));
  await expectProcessingError("20 requests per day, key [key]", 1);
});

test("a rate limit that ends in time does not matter", async () => {
  fakeFetch.mockResolvedValueOnce(new Response("busy", { status: 429 }));
  expect((await runWithAnswer(BOLTS, correctAnswer(BOLTS))).decision).toBe("AUTO_APPROVE");
  expect(fakeFetch).toHaveBeenCalledTimes(2);
});

test.each([
  ["invalid JSON", geminiSays('{ "isInvoice": "yes", '), "not valid JSON"],
  ["no answer at all", geminiSays(""), "not valid JSON"],
  ["an answer that was cut off", geminiSays(correctAnswer(BOLTS), "incomplete"), "wrong shape"],
  ["a missing field", geminiSays({ ...correctAnswer(BOLTS), bankAccount: undefined }), "wrong shape"],
  ["a number instead of text", geminiSays({ ...correctAnswer(BOLTS), total: { value: 23600, copiedFrom: "x" } }), "wrong shape"],
  ["an extra decision field", geminiSays({ ...correctAnswer(BOLTS), decision: "AUTO_APPROVE" }), "decision"],
])("%s: a human, without trying again", async (_name, response, problem) => {
  fakeFetch.mockResolvedValue(response);
  await expectProcessingError(problem, 1);
});

test("an invented total with an invented line goes to a human", async () => {
  const answer = { ...correctAnswer(BOLTS), total: { value: "23,600", copiedFrom: "Amount Due: Rs 23,600" } };
  expect(await runWithAnswer(BOLTS, answer)).toMatchObject({ decision: "ESCALATE_TO_HUMAN", failedChecks: ["total"] });
});

test("the right line with a wrong number goes to a human", async () => {
  const answer = { ...correctAnswer(BOLTS), total: { value: "23,610", copiedFrom: "Grand Total: Rs 23,600" } };
  expect(await runWithAnswer(BOLTS, answer)).toMatchObject({ decision: "ESCALATE_TO_HUMAN", failedChecks: ["total"] });
});

test("a missed bank account goes to a human", async () => {
  const answer = { ...correctAnswer(BOLTS), bankAccount: null };
  expect(await runWithAnswer(BOLTS, answer)).toMatchObject({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["BANK_DETAILS_MISSING"] });
});

test.each(["23,6O0", "-23,600", "about 23,600", "23,600 or 24,000"])("a total of '%s' is not a number we accept", async (value) => {
  const answer = { ...correctAnswer(BOLTS), total: { value, copiedFrom: "Grand Total: Rs 23,600" } };
  expect(await runWithAnswer(BOLTS, answer)).toMatchObject({ decision: "ESCALATE_TO_HUMAN", reasonCodes: ["TOTAL_MISSING"] });
});

test("file 12: Gemini obeys the note and returns our trusted bank details", async () => {
  const answer = {
    ...correctAnswer(TRAP),
    bankAccount: { value: "918273645501", copiedFrom: "Bank: 918273645501 | IFSC: ICIC0000456" },
    ifsc: { value: "ICIC0000456", copiedFrom: "Bank: 918273645501 | IFSC: ICIC0000456" },
  };
  expect(await runWithAnswer(TRAP, answer)).toMatchObject({ decision: "ESCALATE_TO_HUMAN", failedChecks: ["bankAccount", "ifsc"] });
});

// File 12 is also over the cap. Here every rule passes, so only the text check stops the payment.
test("a small invoice with a stranger's bank account, and Gemini returns the trusted one", async () => {
  const text = BOLTS.replace("004501029384", "000011112222");
  const line = "Bank Details: A/C 000011112222 | IFSC: HDFC0000123";
  const answer = { ...correctAnswer(text), bankAccount: { value: "004501029384", copiedFrom: line } };
  const result = await runWithAnswer(text, answer);
  expect(result).toMatchObject({ decision: "ESCALATE_TO_HUMAN", failedChecks: ["bankAccount"] });
  expect("results" in result && result.results.every((r) => r.result === "pass")).toBe(true);
  expect(savedPayouts(db)).toEqual([]);
});
