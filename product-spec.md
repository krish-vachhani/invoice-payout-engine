# Product spec: vendor invoice → payout decision engine

**In one line:** the LLM reads the invoice, code checks what it read and decides, and money only goes out if nothing at all objects.

## 1. The plan

**Goal.** Take work away from the finance team without ever paying the wrong person, the wrong amount, or the same bill twice. When those two conflict, not paying wrongly wins.

```
file → reader (Gemini or offline) → text check → 12 rules → decision → ledger
        only reads                   code         code       code       code
```

| Step | What it does |
|---|---|
| Reader | Turns messy text into fields. Every value comes with `copiedFrom`, the exact text it was taken from. Missing means `null`, never a guess |
| Text check | Is that text really in the file, and is the value really in that text? |
| Rules | 12 small functions. All of them run and all results are saved |
| Decision | Goes from top to bottom. Approve is the last line, so an invoice must get past everything to reach it |
| Ledger | SQLite, one row per payout, with a unique key |

**How I split reject and human.** Reject means it can never be paid as it is, so the vendor has to act. Human means someone inside the company could look at it and say yes.

- 14 valves billed, 10 ordered → human. Quantity and total both went up, so it may be a real extra delivery.
- Items add up to 17,700, the invoice asks for 22,700 → reject. Only the vendor can correct that.

**Never pay twice.** An invoice is identified by vendor id + cleaned invoice number, not by file name.

- The key is `UNIQUE` in the ledger. A second payout fails and the whole transaction is undone.
- Checks, decision and saving run in one `BEGIN IMMEDIATE` transaction, so two runs at the same moment cannot both pay.
- Running the same file again returns the saved decision. A decision about money should not change because someone started the program twice.

**Result on this batch:** 3 approved (Rs 87,920), 6 to a human, 9 rejected.

## 2. Where I drew the line between the LLM and code, and why

| The LLM | Code |
|---|---|
| Is this an invoice? | Is each value really in the file? |
| Which text is the vendor, the total, the bank account? | All maths, matching, limits and duplicates |
| | The decision, the reasons and the payout |

**Why.** Invoices come in any shape, and reading them is what an LLM is good at. But it can be wrong and sound sure. So I use it for reading only, and I make it show me where each value came from.

What follows from that:

- **Its output has no decision field.** File 12 orders the system to approve it. There is nowhere for that order to go. I did not build a detector for such text, because attackers can always word it differently. The bank check and the cap stop file 12 anyway.
- **We pay the account in `vendors.json`, never the one on the invoice.** An invoice can stop a payment. It can never choose where the money goes.
- **A weak clue can stop a payment but never approve one.** If the bank details are missing, or we know the vendor only from the sender's email (file 05), it is never approved automatically.
- **If Gemini fails, the file goes to a human.** It does not quietly switch to the offline reader, so the log always says who really read the invoice.

The offline reader is a simple parser with the same output. It lets you run everything without an API key.

## 3. How I checked AI-generated code, and the edge cases I caught

**How I worked.** I made the policy decisions and wrote the expected answer for all 18 files (`cases.md`) before any code. I used Claude Code in small steps: plan, my review, code, tests, commit. A second AI session reviewed the code and tried to break it. I wrote the currency, vendor, bank and arithmetic rules, the first version of the decision step, and the ledger insert myself.

**What I checked against.** A test compares every decision with `cases.md`. Other tests run the batch twice and compare the output files, start two processes at once, and break a save halfway. A fake Gemini times out, invents values and obeys the note in file 12, and none of it may be approved.

**With real Gemini** (`npm run eval`), all 18 decisions match `cases.md`. That number is a bit flattering, because I improved the instructions on these same 18 files. A saved run is in `examples/gemini/`.

**What was caught:**

| Found | What would have happened |
|---|---|
| "Unreadable → human" was checked before "not an invoice" | The newsletter would land on someone's desk |
| My currency rule was written but not in the rule list. All tests were green | USD invoices would skip the check. A test now proves every rule is in the list |
| My decision step approved when the list of results was empty | One bug and everything gets paid. It now goes to a human |
| **Nobody checked the GST itself.** This is not in the brief | 5 valves (7,500) with a "GST" of 9,000 adds up and stays under the PO total. We would overpay 7,650. GST must now match the PO's rate |
| Two different invoices for one PO each look fine alone | Ordered 1, paid 2 (files 02 and 12). Earlier invoices on the PO are now added up |
| Old payouts and new invoices were counted separately | We could pay 35,400 on a 23,600 order. Both are now counted, each invoice once |
| On a re-run, an invoice could count later invoices | An approved invoice could change to "human". Only earlier ones count |
| Gemini invented a vendor name, "Bharatpack", from the email address in file 05 | A guess treated as a fact. **The text check caught it every time.** I also gave the model more thinking time, and it stopped |
| Attacking the finished system: an invoice for quantity 0 and total 0 was approved | A payout of Rs 0 in the ledger. Zeros now go to a human |
| Attacking it again: "Pvt. Ltd." with dots, from the vendor's real email domain, was rejected as unknown | An honest vendor turned away. A person could say yes, so by my own rule it now goes to a human |
| File 05 never names its vendor | It would go to a human instead of being caught as already paid |
| The first offline reader was correct, but built regexes out of other regexes | I could not explain it, so it was rewritten as plain patterns with an example line each. Same output |

## 4. The worst compromise, and what I'd fix first before a client VPC

**The worst one: nothing happens after "human".** The engine writes down why it stopped, but there is no place for a person to approve, reject or ask again. An escalated invoice keeps its share of the PO until someone deals with it outside the system.

**I'd fix that first:** a review queue where a person sees the invoice next to our records, decides, and is logged by name. Above a certain amount, two people. An approval would go through the same ledger and the same unique key.

**Then, in this order:**

1. **Read the ERP live** instead of from JSON files, inside the same check. Postgres instead of SQLite, locking the PO row.
2. **Keep the original PDF.** We trust the OCR text. If OCR misreads a digit, the text check cannot see it. The PO, bank and arithmetic checks catch many of these, but not all.
3. **Run the model inside the client's cloud,** so invoices and bank details do not leave it. This version calls Gemini with a free key, which is only fine because the data is made up.
4. **Measure it.** How often people overturn us, and how often each rule stops an honest invoice. I'd loosen a rule only with those numbers.

**Smaller limits I accepted:**

- Vendor names and item descriptions must match exactly, apart from case and spaces. A near match is never guessed. An unknown vendor name is rejected, unless the sender's email domain is one we know, then it goes to a human.
- `past_payouts.json` has no quantities, so old payments are compared by amount only.
- An invoice that was rejected and is sent again with the same number and total is a duplicate, even if the reason for the rejection is gone.
