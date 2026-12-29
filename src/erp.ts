import { readFileSync } from "node:fs";
import { z } from "zod";
import type { InvoiceItem, InvoiceRead } from "./invoice.ts";
import { toPaise } from "./money.ts";

const Money = z.number().transform((rupees, check) => {
  const paise = toPaise(String(rupees));
  if (paise !== null) return paise;
  check.addIssue(`${rupees} is not a valid amount`);
  return z.NEVER;
});

// Status is plain text: a new status must not stop the run, the rules decide which ones are allowed.
const Vendor = z.object({
  vendor_id: z.string(),
  name: z.string(),
  status: z.string(),
  bank_account: z.string(),
  ifsc: z.string(),
  email_domain: z.string(),
});

const PurchaseOrder = z.object({
  po_number: z.string(),
  vendor_id: z.string(),
  status: z.string(),
  gst_rate: z.number().min(0).max(1),
  items: z.array(
    z.object({ sku: z.string(), description: z.string(), qty: z.int().positive(), unit_price: Money }),
  ),
  total: Money,
}).transform(({ gst_rate, ...po }) => ({
  ...po,
  gstRateInHundredthsOfPercent: Math.round(gst_rate * 10_000), // 18% is 0.18 in the file, 1800 here
}));

const PastPayout = z.object({
  vendor_id: z.string(),
  invoice_number: z.string(),
  po_number: z.string(),
  amount: Money,
});

export type Vendor = z.infer<typeof Vendor>;
export type PurchaseOrder = z.infer<typeof PurchaseOrder>;
export type PurchaseOrderItem = PurchaseOrder["items"][number];
export type PastPayout = z.infer<typeof PastPayout>;
export type Erp = { vendors: Vendor[]; purchaseOrders: PurchaseOrder[]; pastPayouts: PastPayout[] };

// Throws on a broken file and stops the run: no invoice can be judged without these records.
export function loadErp(folder = "data"): Erp {
  const readJson = (name: string) => JSON.parse(readFileSync(`${folder}/${name}`, "utf8"));
  return {
    vendors: z.array(Vendor).parse(readJson("vendors.json")),
    purchaseOrders: z.array(PurchaseOrder).parse(readJson("purchase_orders.json")),
    pastPayouts: z.array(PastPayout).parse(readJson("past_payouts.json")),
  };
}

export type VendorMatch = { vendor: Vendor; foundBy: "name" | "email" } | null;

export function findVendor(invoice: InvoiceRead, vendors: Vendor[]): VendorMatch {
  // A name we don't know is an unknown vendor. Only a missing name may fall back to the email.
  if (invoice.vendorName) {
    const name = simplifyName(invoice.vendorName.value);
    const vendor = vendors.find((v) => simplifyName(v.name) === name);
    return vendor ? { vendor, foundBy: "name" } : null;
  }
  const vendor = findVendorByEmail(invoice, vendors);
  return vendor ? { vendor, foundBy: "email" } : null;
}

export function findVendorByEmail(invoice: InvoiceRead, vendors: Vendor[]): Vendor | undefined {
  const domain = invoice.senderEmail?.value.split("@").at(-1)?.toLowerCase();
  return vendors.find((v) => v.email_domain.toLowerCase() === domain);
}

export function findPurchaseOrder(invoice: InvoiceRead, purchaseOrders: PurchaseOrder[]): PurchaseOrder | null {
  return purchaseOrders.find((po) => po.po_number === invoice.poNumber?.value) ?? null;
}

export function findPurchaseOrderItem(item: InvoiceItem, po: PurchaseOrder): PurchaseOrderItem | undefined {
  const { sku, description } = item;
  if (sku) return po.items.find((poItem) => poItem.sku === sku.value);
  if (!description) return undefined;
  return po.items.find((poItem) => simplifyName(poItem.description) === simplifyName(description.value));
}

export type Quantities = Record<string, number>; // SKU on the PO -> quantity

// null = at least one item could not be counted, so the quantities are not known.
export function purchaseOrderQuantities(invoice: InvoiceRead, po: PurchaseOrder): Quantities | null {
  if (invoice.items.length === 0) return null;
  const quantities: Quantities = {};
  for (const item of invoice.items) {
    const poItem = findPurchaseOrderItem(item, po);
    if (!poItem || !item.qty) return null;
    quantities[poItem.sku] = (quantities[poItem.sku] ?? 0) + item.qty.value;
  }
  return quantities;
}

// The same bill gets the same key, also when it is typed differently: "bp-2026 0519" -> "VND-103:BP20260519"
export function makeKey(vendorId: string, invoiceNumber: string): string | null {
  const cleaned = invoiceNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned ? `${vendorId}:${cleaned}` : null;
}

export function invoiceKey(invoice: InvoiceRead, vendors: Vendor[]): string | null {
  const match = findVendor(invoice, vendors);
  return match && invoice.invoiceNumber ? makeKey(match.vendor.vendor_id, invoice.invoiceNumber.value) : null;
}

export function simplifyName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
