import type { Field, InvoiceItem, InvoiceRead } from "./invoice.ts";
import { formatPaise } from "./money.ts";
import type { EarlierInvoice } from "./database.ts";
import {
  findPurchaseOrder,
  findPurchaseOrderItem,
  findVendor,
  findVendorByEmail,
  invoiceKey,
  makeKey,
  purchaseOrderQuantities,
  type Erp,
  type PurchaseOrderItem,
} from "./erp.ts";

export type RuleInput = {
  invoice: InvoiceRead;
  erp: Erp;
  earlierInvoices: EarlierInvoice[]; // recorded before this one, oldest first
};

export type RuleResult = {
  rule: string;
  result: "pass" | "human" | "reject";
  reasonCode: string | null; // null on a pass
  explanation: string;
};

export type Rule = (input: RuleInput) => RuleResult;

const APPROVAL_CAP = 50_000_00; // Rs 50,000 in paise
const ROUNDING_TOLERANCE = 50_00; // Rs 50 in paise

function pass(rule: string, explanation: string): RuleResult {
  return { rule, result: "pass", reasonCode: null, explanation };
}
function human(
  rule: string,
  reasonCode: string,
  explanation: string,
): RuleResult {
  return { rule, result: "human", reasonCode, explanation };
}
function reject(
  rule: string,
  reasonCode: string,
  explanation: string,
): RuleResult {
  return { rule, result: "reject", reasonCode, explanation };
}

function moneyOrMissing(field: Field<number>): string {
  return field ? formatPaise(field.value) : "missing";
}
function itemName(item: InvoiceItem): string {
  return item.sku?.value ?? item.description?.value ?? "without a name";
}
function quantityAndPrice(item: InvoiceItem): string {
  return `Item ${itemName(item)}: quantity is ${item.qty?.value ?? "missing"}, unit price is ${moneyOrMissing(item.unitPrice)}`;
}

export function isUnderApprovalCap({ invoice }: RuleInput): RuleResult {
  const rule = "isUnderApprovalCap";
  const cap = formatPaise(APPROVAL_CAP);
  if (!invoice.total)
    return human(
      rule,
      "TOTAL_MISSING",
      `No total to compare with the approval cap of ${cap}`,
    );
  const total = formatPaise(invoice.total.value);
  if (invoice.total.value > APPROVAL_CAP)
    return human(
      rule,
      "OVER_APPROVAL_CAP",
      `Total ${total} is over the approval cap of ${cap}`,
    );
  return pass(rule, `Total ${total} is within the approval cap of ${cap}`);
}

export function isCurrencyInr({ invoice }: RuleInput): RuleResult {
  const rule = "isCurrencyInr";
  if (!invoice.currency) {
    return human(rule, "CURRENCY_MISSING", "Currency is missing");
  }
  if (invoice.currency.value !== "INR") {
    return human(
      rule,
      "NOT_INR",
      `Currency is ${invoice.currency.value}, not INR`,
    );
  }
  return pass(rule, "Currency is INR");
}

export function isVendorAllowed({ invoice, erp }: RuleInput): RuleResult {
  const rule = "isVendorAllowed";
  const match = findVendor(invoice, erp.vendors);
  if (match == null) {
    if (!invoice.vendorName) {
      return human(rule, "VENDOR_MISSING", "Vendor is missing");
    }
    const sender = findVendorByEmail(invoice, erp.vendors);
    if (sender) {
      return human(
        rule,
        "VENDOR_NAME_DIFFERENT",
        `Vendor "${invoice.vendorName.value}" is not in our records, but the sender's email ${invoice.senderEmail?.value} belongs to ${sender.name} (${sender.status})`,
      );
    }
    return reject(
      rule,
      "UNKNOWN_VENDOR",
      `Vendor "${invoice.vendorName.value}" is not in our records`,
    );
  }
  if (match.vendor.status !== "active") {
    return reject(
      rule,
      "VENDOR_NOT_ACTIVE",
      `Vendor ${match.vendor.name} is ${match.vendor.status}`,
    );
  }
  if (match.foundBy === "email") {
    return human(
      rule,
      "VENDOR_FROM_EMAIL_ONLY",
      `No vendor name on the invoice, ${match.vendor.name} was found from the sender's email ${invoice.senderEmail?.value}`,
    );
  }
  return pass(
    rule,
    `Vendor ${match.vendor.name} is ${match.vendor.status} and allowed`,
  );
}

export function bankMatchesVendor({ invoice, erp }: RuleInput): RuleResult {
  const rule = "bankMatchesVendor";
  const match = findVendor(invoice, erp.vendors);
  if (match === null)
    return human(
      rule,
      "BANK_NOT_CHECKED",
      "Vendor not found, so the bank details can't be compared",
    );

  if (!invoice.bankAccount || !invoice.ifsc) {
    return human(
      rule,
      "BANK_DETAILS_MISSING",
      `Bank account is ${invoice.bankAccount?.value ?? "missing"}, IFSC is ${invoice.ifsc?.value ?? "missing"}`,
    );
  }
  if (
    invoice.bankAccount.value !== match.vendor.bank_account ||
    invoice.ifsc.value !== match.vendor.ifsc
  ) {
    return human(
      rule,
      "BANK_DETAILS_DIFFERENT",
      `Invoice says ${invoice.bankAccount.value} / ${invoice.ifsc.value}, our record is ${match.vendor.bank_account} / ${match.vendor.ifsc}`,
    );
  }
  return pass(rule, "Bank details match vendor details");
}

export function addsUpToTotal({ invoice }: RuleInput): RuleResult {
  const rule = "addsUpToTotal";

  if (invoice.items.length === 0 || !invoice.gst || !invoice.total) {
    return human(
      rule,
      "ARITHMETIC_NOT_CHECKED",
      `Items read: ${invoice.items.length}, GST is ${moneyOrMissing(invoice.gst)}, total is ${moneyOrMissing(invoice.total)}`,
    );
  }
  // 0 x 0 = 0 adds up, but nobody sends a bill for nothing: more likely a reading mistake.
  if (invoice.total.value === 0) {
    return human(rule, "ZERO_VALUE", "Total is 0");
  }
  let sum = 0;
  for (const item of invoice.items) {
    if (!item.qty || !item.unitPrice) {
      return human(
        rule,
        "ARITHMETIC_NOT_CHECKED",
        quantityAndPrice(item),
      );
    }
    if (item.qty.value === 0 || item.unitPrice.value === 0) {
      return human(rule, "ZERO_VALUE", quantityAndPrice(item));
    }
    sum += item.qty.value * item.unitPrice.value;
  }
  sum += invoice.gst.value;
  if (Math.abs(invoice.total.value - sum) > ROUNDING_TOLERANCE) {
    return reject(
      rule,
      "DOES_NOT_ADD_UP",
      `Items and GST add up to ${formatPaise(sum)}, but the invoice says ${formatPaise(invoice.total.value)}`,
    );
  }
  return pass(
    rule,
    `Items and GST add up to ${formatPaise(sum)}, invoice total ${formatPaise(invoice.total.value)}`,
  );
}

export function isPurchaseOrderUsable({ invoice, erp }: RuleInput): RuleResult {
  const rule = "isPurchaseOrderUsable";
  if (!invoice.poNumber) {
    return human(rule, "PO_MISSING", "PO number is missing");
  }
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  if (po === null) {
    return reject(
      rule,
      "PO_NOT_FOUND",
      `${invoice.poNumber.value} is not in our records`,
    );
  }
  const match = findVendor(invoice, erp.vendors);
  if (match === null) {
    return human(
      rule,
      "PO_VENDOR_NOT_CHECKED",
      `Vendor not found, so we can't check that ${po.po_number} belongs to them`,
    );
  }
  if (po.vendor_id !== match.vendor.vendor_id) {
    return reject(
      rule,
      "PO_OF_ANOTHER_VENDOR",
      `${po.po_number} belongs to ${po.vendor_id}, but the invoice is from ${match.vendor.vendor_id}`,
    );
  }
  if (po.status !== "open" && po.status !== "partially_billed") {
    return reject(
      rule,
      "PO_NOT_OPEN",
      `${po.po_number} is ${po.status}`,
    );
  }
  return pass(
    rule,
    `${po.po_number} belongs to ${match.vendor.vendor_id} and is ${po.status}`,
  );
}

export function itemsAreWithinPurchaseOrder({
  invoice,
  erp,
}: RuleInput): RuleResult {
  const rule = "itemsAreWithinPurchaseOrder";
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  if (po === null) {
    return human(
      rule,
      "ITEMS_NOT_CHECKED",
      `${invoice.poNumber?.value ?? "PO"} not found, so the items can't be compared`,
    );
  }
  if (invoice.items.length === 0) {
    return human(
      rule,
      "ITEMS_MISSING",
      `Items read: 0, ${po.po_number} has ${po.items.length}`,
    );
  }

  const billed = new Map<PurchaseOrderItem, number>(); // PO item -> quantity on this invoice
  for (const item of invoice.items) {
    if (!item.qty || !item.unitPrice) {
      return human(rule, "ITEM_INCOMPLETE", quantityAndPrice(item));
    }
    const poItem = findPurchaseOrderItem(item, po);
    if (!poItem) {
      return human(
        rule,
        "ITEM_NOT_ON_PO",
        `${quantityAndPrice(item)}, but it is not on ${po.po_number}`,
      );
    }
    if (item.unitPrice.value > poItem.unit_price) {
      return human(
        rule,
        "PRICE_OVER_PO",
        `Item ${poItem.sku}: unit price ${formatPaise(item.unitPrice.value)} is over the PO price of ${formatPaise(poItem.unit_price)}`,
      );
    }
    billed.set(poItem, (billed.get(poItem) ?? 0) + item.qty.value);
  }

  for (const [poItem, quantity] of billed) {
    if (quantity > poItem.qty) {
      return human(
        rule,
        "QUANTITY_OVER_PO",
        `Item ${poItem.sku}: ${quantity} billed, ${poItem.qty} ordered on ${po.po_number}`,
      );
    }
  }
  const quantities = [...billed].map(
    ([poItem, quantity]) => `${poItem.sku} ${quantity} of ${poItem.qty}`,
  );
  return pass(
    rule,
    `Quantities and prices are within ${po.po_number}: ${quantities.join(", ")}`,
  );
}

export function totalIsWithinPurchaseOrder({
  invoice,
  erp,
}: RuleInput): RuleResult {
  const rule = "totalIsWithinPurchaseOrder";
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  if (po === null || !invoice.total) {
    return human(
      rule,
      "PO_TOTAL_NOT_CHECKED",
      `Invoice total is ${moneyOrMissing(invoice.total)}, PO total is ${po ? formatPaise(po.total) : "missing"}`,
    );
  }
  const total = formatPaise(invoice.total.value);
  const poTotal = formatPaise(po.total);
  const tolerance = formatPaise(ROUNDING_TOLERANCE);
  if (invoice.total.value - po.total > ROUNDING_TOLERANCE) {
    return human(
      rule,
      "TOTAL_OVER_PO",
      `Total ${total} is over the PO total of ${poTotal} by more than ${tolerance}`,
    );
  }
  return pass(
    rule,
    `Total ${total} is within the PO total of ${poTotal} (${tolerance} tolerance)`,
  );
}

export function gstMatchesPurchaseOrder({
  invoice,
  erp,
}: RuleInput): RuleResult {
  const rule = "gstMatchesPurchaseOrder";
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  if (po === null || !invoice.gst || invoice.items.length === 0) {
    return human(
      rule,
      "GST_NOT_CHECKED",
      `${invoice.poNumber?.value ?? "PO"} is ${po ? "found" : "not found"}, GST is ${moneyOrMissing(invoice.gst)}, items read: ${invoice.items.length}`,
    );
  }
  let itemsTotal = 0;
  for (const item of invoice.items) {
    if (!item.qty || !item.unitPrice) {
      return human(rule, "GST_NOT_CHECKED", quantityAndPrice(item));
    }
    itemsTotal += item.qty.value * item.unitPrice.value;
  }
  const rate = po.gstRateInHundredthsOfPercent;
  const expectedGst = Math.round((itemsTotal * rate) / 10_000);
  const calculation = `${rate / 100}% of ${formatPaise(itemsTotal)} is ${formatPaise(expectedGst)}`;
  if (Math.abs(invoice.gst.value - expectedGst) > ROUNDING_TOLERANCE) {
    return human(
      rule,
      "GST_DIFFERENT",
      `GST is ${formatPaise(invoice.gst.value)}, but ${calculation}`,
    );
  }
  return pass(rule, `GST is ${formatPaise(invoice.gst.value)}, ${calculation}`);
}

export function isNotDuplicate({
  invoice,
  erp,
  earlierInvoices,
}: RuleInput): RuleResult {
  const rule = "isNotDuplicate";
  const key = invoiceKey(invoice, erp.vendors);
  if (!key || !invoice.total) {
    return human(
      rule,
      "DUPLICATE_NOT_CHECKED",
      `Vendor and invoice number: ${key ?? "not known"}, total is ${moneyOrMissing(invoice.total)}`,
    );
  }
  const seenBefore: { place: string; total: number | null }[] = [];
  for (const past of erp.pastPayouts) {
    if (makeKey(past.vendor_id, past.invoice_number) === key)
      seenBefore.push({ place: "past_payouts.json", total: past.amount });
  }
  for (const earlier of earlierInvoices) {
    if (earlier.invoiceKey === key)
      seenBefore.push({ place: earlier.fileName, total: earlier.total });
  }

  const total = invoice.total.value;
  const sameTotal = seenBefore.find((seen) => seen.total === total);
  if (sameTotal) {
    return reject(
      rule,
      "DUPLICATE_INVOICE",
      `${key} with total ${formatPaise(total)} is already in ${sameTotal.place}`,
    );
  }
  const differentTotal = seenBefore[0];
  if (differentTotal) {
    const seenTotal = differentTotal.total;
    return human(
      rule,
      "SAME_NUMBER_DIFFERENT_TOTAL",
      `${key} is already in ${differentTotal.place} with total ${seenTotal === null ? "missing" : formatPaise(seenTotal)}, this one says ${formatPaise(total)}`,
    );
  }
  return pass(rule, `${key} has not been seen before`);
}

function notRejectedOnPurchaseOrder(
  earlierInvoices: EarlierInvoice[],
  poNumber: string,
): EarlierInvoice[] {
  return earlierInvoices.filter(
    (earlier) =>
      earlier.poNumber === poNumber && earlier.decision !== "REJECT",
  );
}

export function purchaseOrderHasQuantityLeft({
  invoice,
  erp,
  earlierInvoices,
}: RuleInput): RuleResult {
  const rule = "purchaseOrderHasQuantityLeft";
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  const quantities = po && purchaseOrderQuantities(invoice, po);
  if (!po || !quantities) {
    return human(
      rule,
      "PO_QUANTITY_NOT_CHECKED",
      `${invoice.poNumber?.value ?? "PO"} is ${po ? "found, but not every item could be matched to it" : "not found"}`,
    );
  }
  const earlierOnPo = notRejectedOnPurchaseOrder(earlierInvoices, po.po_number);
  const unknown = earlierOnPo.find((earlier) => earlier.poQuantities === null);
  if (unknown) {
    return human(
      rule,
      "EARLIER_QUANTITY_UNKNOWN",
      `${unknown.fileName} is also on ${po.po_number}, but its quantities are not known`,
    );
  }

  for (const poItem of po.items) {
    const billedNow = quantities[poItem.sku] ?? 0;
    if (billedNow === 0) continue;
    let billedEarlier = 0;
    const files: string[] = [];
    for (const earlier of earlierOnPo) {
      const quantity = earlier.poQuantities?.[poItem.sku] ?? 0;
      if (quantity === 0) continue;
      billedEarlier += quantity;
      files.push(earlier.fileName);
    }
    if (billedNow + billedEarlier > poItem.qty) {
      return human(
        rule,
        "PO_QUANTITY_USED_UP",
        `Item ${poItem.sku}: ${billedNow} on this invoice + ${billedEarlier} on earlier invoices (${files.join(", ") || "none"}), ${poItem.qty} ordered on ${po.po_number}`,
      );
    }
  }
  return pass(
    rule,
    `${po.po_number} has enough quantity left, earlier invoices on it: ${earlierOnPo.length}`,
  );
}

export function purchaseOrderHasMoneyLeft({
  invoice,
  erp,
  earlierInvoices,
}: RuleInput): RuleResult {
  const rule = "purchaseOrderHasMoneyLeft";
  const po = findPurchaseOrder(invoice, erp.purchaseOrders);
  if (!po || !invoice.total) {
    return human(
      rule,
      "PO_MONEY_NOT_CHECKED",
      `Invoice total is ${moneyOrMissing(invoice.total)}, PO total is ${po ? formatPaise(po.total) : "missing"}`,
    );
  }

  // One amount per invoice key, so an invoice in both places counts once. If the amounts differ, the larger counts.
  const billed = new Map<string, number>();
  const addBill = (key: string, amount: number) =>
    billed.set(key, Math.max(billed.get(key) ?? 0, amount));

  for (const past of erp.pastPayouts) {
    if (past.po_number !== po.po_number) continue;
    const key = makeKey(past.vendor_id, past.invoice_number);
    addBill(key ?? past.invoice_number, past.amount);
  }
  for (const earlier of notRejectedOnPurchaseOrder(
    earlierInvoices,
    po.po_number,
  )) {
    if (earlier.total === null) {
      return human(
        rule,
        "EARLIER_TOTAL_UNKNOWN",
        `${earlier.fileName} is also on ${po.po_number}, but its total is not known`,
      );
    }
    addBill(earlier.invoiceKey ?? `row ${earlier.id}`, earlier.total);
  }

  let billedBefore = 0;
  for (const amount of billed.values()) billedBefore += amount;
  const sum = `${formatPaise(billedBefore)} billed before (${[...billed.keys()].join(", ") || "nothing"}) + ${formatPaise(invoice.total.value)} now, ${po.po_number} is worth ${formatPaise(po.total)}`;
  if (billedBefore + invoice.total.value - po.total > ROUNDING_TOLERANCE) {
    return human(rule, "PO_MONEY_USED_UP", sum);
  }
  return pass(rule, sum);
}

// To add a rule, add one line here.
export const RULES: Rule[] = [
  isUnderApprovalCap,
  isCurrencyInr,
  isVendorAllowed,
  bankMatchesVendor,
  addsUpToTotal,
  isPurchaseOrderUsable,
  itemsAreWithinPurchaseOrder,
  totalIsWithinPurchaseOrder,
  gstMatchesPurchaseOrder,
  isNotDuplicate,
  purchaseOrderHasQuantityLeft,
  purchaseOrderHasMoneyLeft,
];
