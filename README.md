# Vendor invoice → payout decision engine

> **Needs Node 22.18 or newer in the 22 line, or Node 24+.** Check with `node -v`.
> With nvm: `nvm install` picks the right version from `.nvmrc`.
>
> Why: the code uses Node's built-in SQLite and runs TypeScript files directly, with no build step. Older versions cannot do both without extra flags.

**Status:** the whole batch runs offline and is tested. The Gemini reader is not built yet.

The original task is in [ASSIGNMENT.md](ASSIGNMENT.md). The expected decision for every file is in [cases.md](cases.md).

## Install

```sh
npm install
```

## Run

```sh
npm start -- --offline   # no API key needed
npm start                # will read invoices with Gemini. Not built yet: prints a message and stops
```

It processes every file in `data/incoming` in sorted order, prints a table, and writes two files:

- `decisions.json`: for each file the decision, its reason codes, the extracted fields with the text they were copied from, failed text checks, every rule result, and the reader used.
- `payout_ledger.json`: every approved payout in the database, with the total.

Amounts are text such as `"23,600.00"`, in the currency of the invoice.

If a file cannot be processed, the batch continues. That file is `ESCALATE_TO_HUMAN` with the code `PROCESSING_ERROR` and the error message.

## Run again, or start fresh

Every processed invoice is saved in `invoices.db`, a local SQLite file that is not committed.

**Running again uses the saved results.** If a file has the same name and the same content as before, the program returns the saved decision. It does not read the file with the LLM again, and it does not add a payout. The console shows:

```
01_apex_bolts_email.txt: already processed, using saved result (reader: offline)
```

Why: the LLM may read the same file differently next time, and the vendor or purchase order records may have changed. A decision that was already made, and maybe paid, must not change because someone ran the program twice.

If a file could not be processed because of an error, nothing is saved for it, so the next run tries it again.

**To start fresh**, delete the database file:

```sh
rm -f invoices.db
```

Do this after changing a rule, or to read the files with a different reader (Gemini instead of offline). Otherwise you keep seeing the old results. This also deletes the record of what was paid, so only do it with test data.

## Test

```sh
npm test                 # type check + all tests, no API key needed
```
