# Vendor invoice → payout decision engine

> **Needs Node 22.18 or newer in the 22 line, or Node 24+.** Check with `node -v`.
> With nvm: `nvm install` picks the right version from `.nvmrc`.
>
> Why: the code uses Node's built-in SQLite and runs TypeScript files directly, with no build step. Older versions cannot do both without extra flags.

**Status:** the rules, the decision and the database work and are tested. `npm start` does not run the batch yet.

The original task is in [ASSIGNMENT.md](ASSIGNMENT.md). The expected decision for every file is in [cases.md](cases.md).

## Install

```sh
npm install
```

## Run

```sh
npm start                # reads invoices with Gemini, needs GEMINI_API_KEY in .env
npm start -- --offline   # no API key needed
```

For now both only print a "not built yet" message.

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
