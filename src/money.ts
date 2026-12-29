// "23,600" -> 2360000. Built from the digits, because 0.1 + 0.2 style float errors must not reach money.
export function toPaise(amount: string): number | null {
  const parts = amount.replaceAll(",", "").match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!parts) return null;
  const [, rupees = "", paise = ""] = parts;
  return Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
}
