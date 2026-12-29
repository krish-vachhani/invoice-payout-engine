import { readFileSync } from "node:fs";
import { z } from "zod";

const OcrFile = z.object({ raw_text: z.string() });

// The reader and the text check must both use this text, or their evidence would not match.
export function invoiceText(path: string): string {
  const content = readFileSync(path, "utf8");
  const text = path.endsWith(".json") ? OcrFile.parse(JSON.parse(content)).raw_text : content;
  return text.replaceAll("\r\n", "\n");
}
