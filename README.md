# Vendor invoice → payout decision engine

Reads messy vendor invoices (emails, OCR text, CSV), checks them against trusted records, and decides for each one: `AUTO_APPROVE`, `ESCALATE_TO_HUMAN` or `REJECT`. Approved invoices go into a payout ledger, and no invoice is ever paid twice.

The LLM only reads. Plain code checks what it read, decides, and pays.

- [ASSIGNMENT.md](ASSIGNMENT.md): the original task
- [cases.md](cases.md): the expected decision for every file, written before the code
- [product-spec.md](product-spec.md): the plan and the reasons behind it

## Install

Needs Node 22.18 or newer in the 22 line, or Node 24+ (`nvm install` picks it from `.nvmrc`). The code uses Node's built-in SQLite and runs TypeScript directly, so there is no build step.

```sh
npm install
```

## Run

**Offline**, no API key needed. A simple parser reads the invoices:

```sh
npm start -- --offline
```

**With Gemini.** Create a key in [Google AI Studio](https://aistudio.google.com/apikey), then:

```sh
cp -n .env.example .env  # put your key in .env, which git ignores
rm -f invoices.db        # only if you ran offline before, see below
npm start
```

Both process every file in `data/incoming`, print a table, and write:

- `decisions.json`: for each file the decision, reason codes, extracted fields with the text they were copied from, failed text checks, every rule result, and the reader used (`offline` or `gemini:<model>`)
- `payout_ledger.json`: every approved payout, with the total

### Example output

You can compare your run with two saved ones:

- `decisions.json` and `payout_ledger.json` in the main folder come from the **offline** run. `npm start -- --offline` on a fresh database gives exactly the same files.
- [examples/gemini/](examples/gemini/) holds the same two files from one real **Gemini** run. Your own Gemini run may read small details differently.

### Running again

Every processed invoice is saved in `invoices.db`, which is not committed. A file with the same name and content gets its saved decision back: it is not read again and adds no payout. A decision that was made, and maybe paid, must not change because the program ran twice.

So after changing a rule, or to switch between offline and Gemini, delete `invoices.db` first. Otherwise you see the old results. This also deletes the record of what was paid, so do it only with test data.

A file that failed with an error is not saved, so the next run tries it again.

## Test

```sh
npm test
```

Type check and all tests. No key and no network: Gemini is replaced by a fake that times out, hits rate limits, sends broken answers, invents values, or obeys the note hidden in file 12. None of these may be approved.

## Eval

```sh
npm run eval
```

Needs a key. Reads all 18 files with the real Gemini, then prints every field that differs from the offline reader and every decision that differs from `cases.md`. It uses a temporary database in memory, so `invoices.db` and the output files are not touched. It exits with 1 if a decision differs or a file could not be read.

The model is `gemini-3.5-flash-lite`, set in one constant in `src/geminiReader.ts`. A free key allows 15 requests a minute, so a run takes a minute or two. The larger `gemini-helium` allows only 20 free requests a day, about one batch.

## How it decides

```
file → reader → text check → 12 rules → decision → database and ledger
```

1. **Read.** Gemini or the offline parser returns each value with the line it was copied from. Missing is `null`. There is no decision field, and an answer with extra fields is refused.
2. **Text check.** The line must be in the file, and the value must be in the line. Otherwise a human looks at it.
3. **Rules.** Vendor, bank details, purchase order, quantities, prices, GST, arithmetic, currency, Rs 50,000 cap, and duplicates. All of them run, and every result is recorded.
4. **Decide.** The first line that applies wins:
   1. Clearly not an invoice → `REJECT`
   2. Not sure it is an invoice, a failed text check, or no vendor, invoice number, PO or total → `ESCALATE_TO_HUMAN`
   3. Any rule says reject → `REJECT`
   4. Any rule says human → `ESCALATE_TO_HUMAN`
   5. Otherwise → `AUTO_APPROVE`
5. **Pay.** The payout goes to the account in `vendors.json`, never the one on the invoice. The database allows one payout per vendor and invoice number.

If Gemini times out, is overloaded or can't be reached, it is asked up to 4 times. If it says to wait more than a minute, for example because the daily limit is used up, we stop at once. If reading fails, or its answer is broken, the file goes to a human as `PROCESSING_ERROR`. It never switches to the offline reader by itself.

## Folders

| Path | What it is |
|---|---|
| `data/incoming/` | The 18 invoices to process |
| `data/*.json` | Trusted records: vendors, purchase orders, past payouts |
| `src/main.ts`, `batch.ts`, `processInvoice.ts` | Start the program, go through the folder, process one invoice |
| `src/geminiReader.ts`, `geminiAnswer.ts`, `geminiKey.ts` | Ask Gemini, check and convert its answer, load the key |
| `src/offlineReader.ts`, `invoicePatterns.ts`, `csvReader.ts` | The reader that needs no key |
| `src/textCheck.ts` | Is each value really in the file? |
| `src/rules.ts`, `decide.ts` | The 12 rules, and the final decision |
| `src/erp.ts`, `database.ts` | Trusted records, and SQLite |
| `src/output.ts` | The two JSON files and the table |
| `src/eval.ts` | Real Gemini compared with `cases.md` |
| `src/showFields.ts` | Prints what the offline reader sees: `node src/showFields.ts` |
| `test/` | Tests |
| `examples/gemini/` | Output of one real Gemini run |

## Known limits

- **The OCR text is trusted.** If OCR turned a 3 into an 8, the text check can't see it. The original PDF would be needed.
- **The text check proves a value is in the file, not that it is the right one.** Gemini could copy a real number from the wrong place. The rules catch most of these, because amounts must add up and match the purchase order.
- **Two different bank accounts in one file.** The offline reader returns `null` when it finds two. Gemini is told to do the same, but no code checks that it did. The payout would still go to the account in `vendors.json`.
- **Gemini does not always read a file the same way.** At a lower thinking level it sometimes made up a vendor name for file 05 from the email address. The text check caught it, so the file went to a human instead of being rejected as already paid. At the current level this did not happen in 11 reads. The instructions were improved using these same 18 files, so new invoices may do worse than the eval shows.
- **Use a paid Gemini key for real invoices.** Google uses what is sent with a free key to improve its products. The data in this repo is made up.
- **"Not an invoice" is the reader's judgement.** Gemini could wrongly reject a real invoice this way. That can delay a payment, never cause one.
- **The offline reader only knows the formats in this batch.** Anything else becomes `null` and goes to a human.
- **Old payouts have no quantities**, so they are compared with the purchase order by amount only.
- **There is no screen for the human** to approve an escalated invoice.
