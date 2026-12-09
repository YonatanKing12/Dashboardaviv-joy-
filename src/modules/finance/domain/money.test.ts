import { describe, expect, it } from "vitest";
import { addDays, daysBetween, parseFileDate, todayInIsrael, weekStart } from "./dates";
import { parseFileAmount, sumAmounts, toAmount, toAmountOrNull } from "./money";

describe("toAmount", () => {
  it("ממיר מחרוזת ומספר לאותו ערך", () => {
    expect(toAmount("1234.50")).toBe(1234.5);
    expect(toAmount(1234.5)).toBe(1234.5);
  });
  it("ערך חסר או שבור הוא 0, ו-toAmountOrNull שומר על החוסר", () => {
    expect(toAmount(null)).toBe(0);
    expect(toAmount("abc")).toBe(0);
    expect(toAmountOrNull(null)).toBeNull();
    expect(toAmountOrNull("")).toBeNull();
    expect(toAmountOrNull("0")).toBe(0);
  });
});

describe("sumAmounts", () => {
  it("מדויק לאגורה", () => {
    expect(sumAmounts([0.1, 0.2])).toBe(0.3);
    expect(sumAmounts([1000.01, -0.02, 99.99])).toBe(1099.98);
    expect(sumAmounts([])).toBe(0);
  });
});

describe("parseFileAmount", () => {
  it("קורא מפריד אלפים, סימן שקל ורווחים", () => {
    expect(parseFileAmount("1,234.50")).toBe(1234.5);
    expect(parseFileAmount("₪ 12,000")).toBe(12000);
    expect(parseFileAmount(" 450 ")).toBe(450);
  });
  it("שלילי: מינוס, מינוס בסוף, סוגריים", () => {
    expect(parseFileAmount("-250")).toBe(-250);
    expect(parseFileAmount("250-")).toBe(-250);
    expect(parseFileAmount("(250.00)")).toBe(-250);
  });
  it("מה שאינו מספר הוא null ולא 0", () => {
    expect(parseFileAmount("")).toBeNull();
    expect(parseFileAmount("אין")).toBeNull();
    expect(parseFileAmount("12/03/2027")).toBeNull();
    expect(parseFileAmount("1,23")).toBeNull();
  });
});

describe("תאריכים", () => {
  it("קורא יום/חודש/שנה בכמה צורות", () => {
    expect(parseFileDate("05/03/2027")).toBe("2027-03-05");
    expect(parseFileDate("5.3.27")).toBe("2027-03-05");
    expect(parseFileDate("2027-03-05")).toBe("2027-03-05");
    expect(parseFileDate("05/03/2027 00:00")).toBe("2027-03-05");
  });
  it("דוחה תאריך שלא קיים וטקסט", () => {
    expect(parseFileDate("31/02/2027")).toBeNull();
    expect(parseFileDate("12345")).toBeNull();
    expect(parseFileDate("")).toBeNull();
  });
  it("חיבור ימים עובר חודש ושנה", () => {
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(daysBetween("2026-12-09", "2027-01-08")).toBe(30);
  });
  it("שבוע מתחיל ביום ראשון", () => {
    expect(weekStart("2026-12-09")).toBe("2026-12-06");
    expect(weekStart("2026-12-06")).toBe("2026-12-06");
  });
  it("היום נקבע לפי שעון ישראל", () => {
    expect(todayInIsrael(new Date("2026-12-09T22:30:00Z"))).toBe("2026-12-10");
    expect(todayInIsrael(new Date("2026-12-09T12:00:00Z"))).toBe("2026-12-09");
  });
});
