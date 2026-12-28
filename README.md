# Vendor invoice → payout decision engine

> **Needs Node 22.18 or newer in the 22 line, or Node 24+.** Check with `node -v`.
> With nvm: `nvm install` picks the right version from `.nvmrc`.
>
> Why: the code uses Node's built-in SQLite and runs TypeScript files directly, with no build step. Older versions cannot do both without extra flags.

**Status:** project setup only. The engine is not built yet.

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

## Test

```sh
npm test                 # type check + all tests, no API key needed
```
