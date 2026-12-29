export type Field<T> = { value: T; copiedFrom: string } | null;

export type InvoiceItem = {
  sku: Field<string>;
  description: Field<string>;
  qty: Field<number>;
  unitPrice: Field<number>;
};

// All money is in whole paise (cents for USD).
export type InvoiceRead = {
  isInvoice: "yes" | "no" | "unsure";
  senderEmail: Field<string>;
  vendorName: Field<string>;
  invoiceNumber: Field<string>;
  poNumber: Field<string>;
  currency: Field<string>;
  items: InvoiceItem[];
  subtotal: Field<number>;
  gst: Field<number>;
  total: Field<number>;
  bankAccount: Field<string>;
  ifsc: Field<string>;
};
