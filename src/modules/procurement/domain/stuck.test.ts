import { describe, expect, it } from "vitest";
import { byStuckValueDesc, classifyStuck, unitCostOf, type StuckInput } from "./stuck";

const base: StuckInput = {
  stockQty: 10,
  stockValue: 1000,
  lastUnitCost: 90,
  ratePerDay: 0,
  daysSinceLastSale: 200,
  daysSinceFirstReceipt: 400,
  overstockDays: 60,
  deadDays: 180,
  newProductGraceDays: 30,
};

describe("classifyStuck", () => {
  it("בלי מכירה מעבר לסף: לא זז, וכל שווי המלאי תקוע", () => {
    expect(classifyStuck(base)).toEqual({ kind: "not_moving", stuckQty: 10, stuckValue: 1000, coverDays: null });
  });

  it("בדיוק על הסף עוד לא נחשב לא זז", () => {
    expect(classifyStuck({ ...base, daysSinceLastSale: 180 })).toBeNull();
  });

  it("אין אף מכירה רשומה: לא זז", () => {
    expect(classifyStuck({ ...base, daysSinceLastSale: null })?.kind).toBe("not_moving");
  });

  it("פריט חדש בתקופת החסד לא נכנס", () => {
    expect(classifyStuck({ ...base, daysSinceLastSale: null, daysSinceFirstReceipt: 10 })).toBeNull();
  });

  it("תאריך קליטה לא ידוע: אין חסד", () => {
    expect(classifyStuck({ ...base, daysSinceLastSale: null, daysSinceFirstReceipt: null })?.kind).toBe("not_moving");
  });

  it("בלי מלאי או במלאי שלילי: לא נכנס", () => {
    expect(classifyStuck({ ...base, stockQty: 0 })).toBeNull();
    expect(classifyStuck({ ...base, stockQty: -2 })).toBeNull();
  });

  it("יתרה לא סבירה (פריט שירות עם מיליוני יחידות): לא נכנס, גם אם יש לו מחיר", () => {
    expect(classifyStuck({ ...base, stockQty: 110_120_057 })).toBeNull();
    expect(classifyStuck({ ...base, stockQty: 100_000 })).toBeNull();
    expect(classifyStuck({ ...base, stockQty: 99_999 })?.kind).toBe("not_moving");
  });

  it("עודף: רק היחידות שמעבר לימי העודף תקועות", () => {
    const r = classifyStuck({ ...base, stockQty: 100, stockValue: 5000, ratePerDay: 1, daysSinceLastSale: 1 });
    expect(r).toEqual({ kind: "overstock", stuckQty: 40, stuckValue: 2000, coverDays: 100 });
  });

  it("מלאי שמספיק לפחות מימי העודף: לא נכנס", () => {
    expect(classifyStuck({ ...base, stockQty: 50, ratePerDay: 1, daysSinceLastSale: 1 })).toBeNull();
  });

  it("נמכר לאחרונה אבל בלי קצב בחלון: לא נכנס עד שעובר סף הימים", () => {
    expect(classifyStuck({ ...base, ratePerDay: 0, daysSinceLastSale: 100 })).toBeNull();
  });

  it("בלי מחיר: הפריט נכנס, והסכום חסר ולא אפס", () => {
    expect(classifyStuck({ ...base, stockValue: null, lastUnitCost: null })?.stuckValue).toBeNull();
  });

  it("בלי שווי מקומקס: לפי מחיר הקנייה האחרון", () => {
    expect(classifyStuck({ ...base, stockValue: null })?.stuckValue).toBe(900);
    expect(unitCostOf({ stockQty: 4, stockValue: 0, lastUnitCost: 25 })).toBe(25);
  });
});

describe("byStuckValueDesc", () => {
  it("מהגדול לקטן, ובלי מחיר בסוף", () => {
    const rows = [{ stuckValue: 5 }, { stuckValue: null }, { stuckValue: 50 }];
    expect(rows.sort(byStuckValueDesc).map((r) => r.stuckValue)).toEqual([50, 5, null]);
  });
});
