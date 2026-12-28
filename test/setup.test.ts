import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { z } from "zod";

test("setup works: vendors.json loads as a list of vendors", () => {
  const Vendors = z.array(z.object({ vendor_id: z.string(), name: z.string() }));

  const vendors = Vendors.parse(JSON.parse(readFileSync("data/vendors.json", "utf8")));

  expect(vendors.length).toBeGreaterThan(0);
});
