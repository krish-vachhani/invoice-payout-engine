# Product spec: vendor invoice → payout decision engine

> Draft. Write each section in your own words this evening, using the notes at the bottom. Delete this line and the notes before submitting.

## 1. The plan

## 2. Where I drew the line between the LLM and code, and why

## 3. How I checked AI-generated code, and the edge cases I caught

## 4. The worst compromise, and what I'd fix first before a client VPC

---

## Notes (add one line whenever something happens)

**Decisions**
- The LLM only reads. Code checks, decides and pays. The reader's output has no decision field.
- Reject = cannot be processed as it is. Human = someone inside could look and say yes.
- A weak clue can stop a payment, never approve one: missing bank details, or a vendor known only from the sender's email (file 05).
- Always pay the account in vendors.json, never the one on the invoice.
- Two invoices for one PO are added up (files 02 and 12). Each looks fine alone.
- No detector for "approve me" text (file 12). The normal rules stop it.

**Caught while reviewing**
- Wrote the expected answer for all 18 files before any code (cases.md).
- Design review found: "unreadable → human" came first, so the newsletter would go to a human. "Not an invoice" is now checked first.
- Design review found: on a re-run, an approved invoice could count a later one on the same PO and change its decision. Now only earlier invoices count.
- Planning the reader found: file 05 never names its vendor.

**Compromises**
- We trust the OCR text. If OCR misreads a number, the text check cannot see it. In production: keep the original PDF and compare.
- past_payouts.json has no quantities, so old payments are compared by amount only.
- There is no screen for the human to approve an escalated invoice.
