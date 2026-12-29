import { describe, expect, test } from "vitest";
import { loadErp } from "../src/erp.ts";
import { isUnderApprovalCap } from "../src/rules.ts";
import { blankInvoice, field } from "./blankInvoice.ts";

const erp = loadErp();

describe("isUnderApprovalCap", () => {
  const checkTotal = (paise: number) => isUnderApprovalCap({ invoice: { ...blankInvoice, total: field(paise) }, erp });

  test("exactly 50,000 passes", () => {
    expect(checkTotal(50_000_00)).toMatchObject({ result: "pass", reasonCode: null });
  });

  test("one paisa more goes to a human", () => {
    expect(checkTotal(50_000_01)).toEqual({
      rule: "isUnderApprovalCap",
      result: "human",
      reasonCode: "OVER_APPROVAL_CAP",
      explanation: "Total 50,000.01 is over the approval cap of 50,000.00",
    });
  });

  test("a missing total goes to a human", () => {
    expect(isUnderApprovalCap({ invoice: blankInvoice, erp })).toMatchObject({ result: "human", reasonCode: "TOTAL_MISSING" });
  });
});
