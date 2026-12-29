// Each pattern has a real line from data/ above it. To support a new format, add a line and its pattern.

export const SENDER_EMAIL = [
  // From: accounts@bharatpack.com
  /^From: (\S+@\S+)\n/g,
];
export const VENDOR_NAME = [
  // Vendor: Apex Industrial Supplies Pvt Ltd (GSTIN: 29AABCA1234F1Z5)
  /^Vendor: ([^(\n]+)/gm,
  // TAX INVOICE
  // CloudScale Infra Solutions | GSTIN 27AADCC5678K1Z2
  /^TAX INVOICE\n(.+) \|/g,
  // Apex Industrial Supplies Pvt Ltd
  // Invoice No: APX-2026-912
  /^(.+)\nInvoice No:/g,
  // SwiftFreight Logistics LLP
  // GSTIN: 27AAFFS3321M1Z1
  /^(.+)\nGSTIN:/g,
];
export const INVOICE_NUMBER = [
  // Invoice No: APX-2026-901
  /Invoice No: ([A-Z]+-[\d-]+)/g,
  // Invoice #: CS-2026-4410
  /Invoice #: ([A-Z]+-[\d-]+)/g,
  // Invoice Number: BP-2026-0519
  /Invoice Number: ([A-Z]+-[\d-]+)/g,
  // Invoice: SF-2026-778
  /Invoice: ([A-Z]+-[\d-]+)/g,
  // Kindly release payment for Invoice BP-2026-0412
  /Invoice ([A-Z]+-[\d-]+)/g,
];
export const PO_NUMBER = [
  // PO Reference: PO-2026-001
  /(PO-\d+-\d+)/g,
];
export const CURRENCY = [
  // Total: Rs 26,560 INR
  /\b(INR|USD)\b/g,
];
export const SUBTOTAL = [
  // Subtotal: Rs 20,000
  /Subtotal: Rs ([\d,.]+)/g,
  // Subtotal: 32000
  /Subtotal: ([\d,.]+)/g,
];
export const GST = [
  // GST (18%): Rs 3,600
  /GST \(\d+%\): Rs ([\d,.]+)/g,
  // GST 18%: Rs 4,050
  /GST \d+%: Rs ([\d,.]+)/g,
  // GST 18%: INR 11,700
  /GST \d+%: INR ([\d,.]+)/g,
  // GST 18%: 5760
  /GST \d+%: ([\d,.]+)/g,
  // Tax: USD 0.00
  /Tax: USD ([\d,.]+)/g,
  // 1 x Archival Storage 1TB @ Rs 10,000 + GST Rs 1,800 = Rs 11,800 INR
  /\+ GST Rs ([\d,.]+)/g,
];
export const TOTAL = [
  // Grand Total: Rs 23,600
  /Grand Total: Rs ([\d,.]+)/g,
  // Grand Total Payable: Rs 22,700 INR
  /Grand Total Payable: Rs ([\d,.]+)/g,
  // Grand Total: 37760 INR
  /Grand Total: ([\d,.]+)/g,
  // Total Payable: INR 76,700
  /Total Payable: INR ([\d,.]+)/g,
  // Total: Rs 26,560 INR
  /^Total: Rs ([\d,.]+)/gm,
  // Total: USD 450.00
  /^Total: USD ([\d,.]+)/gm,
  // ... + GST Rs 3,240 = Total Rs 21,240 INR.
  /GST Rs [\d,.]+ = Total Rs ([\d,.]+)/g,
  // ... + GST Rs 1,800 = Rs 11,800 INR
  /GST Rs [\d,.]+ = Rs ([\d,.]+)/g,
];
export const BANK_ACCOUNT = [
  // Bank Details: A/C 004501029384 | IFSC: HDFC0000123
  /A\/C (\d+)/g,
  // Pay to: Account 918273645501, IFSC ICIC0000456
  /Account (\d+)/g,
  // Account Number: 999988887777 | IFSC: YESB0000111
  /Account Number: (\d+)/g,
  // Bank: 550011223344 / SBIN0004321
  /Bank: (\d+)/g,
  // Remit to: 778899001122 | IFSC: UTIB0000789
  /Remit to: (\d+)/g,
  // Wire: US-8844221100 / SWIFT-CHASUS33
  /Wire: (US-\d+)/g,
];
export const IFSC = [
  // Bank: 550011223344 | IFSC: SBIN0004321
  /IFSC: (\w+)/g,
  // Pay to: Account 918273645501, IFSC ICIC0000456
  /IFSC (\w+)/g,
  // Bank: 550011223344 / SBIN0004321
  /Bank: \d+ \/ (\w+)/g,
  // Wire: US-8844221100 / SWIFT-CHASUS33
  /Wire: US-\d+ \/ (SWIFT-\w+)/g,
];
export const ITEM = [
  // - BOLT-M8 | Stainless M8 Bolts (Box of 100) | Qty: 20 | Rate: Rs 800 | Amount: Rs 16,000
  /^- (?<sku>\S+) \| (?<description>.+) \| Qty: (?<qty>\d+) \| Rate: Rs (?<price>[\d,.]+)/gm,
  // Description: BLR to DEL Air Cargo (FRT-BLR-DEL) | Qty: 1 | Unit Price: 32000 INR
  /^Description: (?<description>.+) \((?<sku>\S+)\) \| Qty: (?<qty>\d+) \| Unit Price: (?<price>[\d,.]+)/gm,
  // Item: Dedicated Inference Node (Monthly) | SKU: GPU-NODE-M | Qty 1 x INR 65,000 = INR 65,000
  /^Item: (?<description>.+) \| SKU: (?<sku>\S+) \| Qty (?<qty>\d+) x INR (?<price>[\d,.]+)/gm,
  // 10 x 2-inch Industrial Ball Valve (VALVE-2IN) @ Rs 1,500 = Rs 15,000
  /(?<qty>\d+) x (?<description>.+) \((?<sku>[A-Z]+-\w+)\) @ Rs (?<price>[\d,.]+)/g,
  // 3 x Ergonomic Mesh Chair @ Rs 9,000 = Rs 27,000
  /(?<qty>\d+) x (?<description>.+) @ Rs (?<price>[\d,.]+)/g,
  // 1 x Strategy Advisory = Rs 18,000 + GST ...   (a line amount, not a unit price)
  /(?<qty>\d+) x (?<description>[^@=\n]+) = Rs/g,
  // 1 x MetricLab Team Plan (Quarterly) = USD 450.00
  /(?<qty>\d+) x (?<description>[^@=\n]+) = USD/g,
];
