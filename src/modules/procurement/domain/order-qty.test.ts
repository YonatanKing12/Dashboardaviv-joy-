import { describe, expect, it } from "vitest";
import { computeOrderQty, MIN_HISTORY_DAYS, type OrderQtyInput } from "./order-qty";

const base: OrderQtyInput = {
  soldInWindow: 30,
  windowDays: 30,
  daysSinceFirstReceipt: 400,
  stockQty: 5,
  onOrderQty: null,
  horizonDays: 14,
  reorderDays: 14,
  urgentDays: 7,
};

describe("computeOrderQty", () => {
  it("הכלל הבסיסי: קצב × אופק פחות המלאי", () => {
    const r = computeOrderQty(base);
    expect(r.ratePerDay).toBe(1);
    expect(r.coverDays).toBe(5);
    expect(r.qty).toBe(9);
    expect(r.urgency).toBe("urgent");
  });

  it("פריט בלי מכירות: לא מזמינים, גם כשאין מלאי", () => {
    const r = computeOrderQty({ ...base, soldInWindow: 0, stockQty: 0 });
    expect(r.qty).toBe(0);
    expect(r.urgency).toBe("none");
    expect(r.coverDays).toBeNull();
  });

  it("מכירות שליליות (החזרות) נחשבות אפס", () => {
    expect(computeOrderQty({ ...base, soldInWindow: -4, stockQty: 0 }).qty).toBe(0);
  });

  it("פריט חדש: הקצב מחושב על הימים שהוא קיים, לא על כל החלון", () => {
    const r = computeOrderQty({ ...base, soldInWindow: 10, daysSinceFirstReceipt: 10, stockQty: 2 });
    expect(r.shortHistory).toBe(true);
    expect(r.daysMeasured).toBe(10);
    expect(r.ratePerDay).toBe(1);
    expect(r.qty).toBe(12);
  });

  it("פריט חדש מאוד: לא מחלקים בפחות משבוע", () => {
    const r = computeOrderQty({ ...base, soldInWindow: 7, daysSinceFirstReceipt: 2, stockQty: 0 });
    expect(r.daysMeasured).toBe(MIN_HISTORY_DAYS);
    expect(r.ratePerDay).toBe(1);
    expect(r.qty).toBe(14);
  });

  it("תאריך קליטה לא ידוע: כל החלון", () => {
    const r = computeOrderQty({ ...base, daysSinceFirstReceipt: null });
    expect(r.shortHistory).toBe(false);
    expect(r.daysMeasured).toBe(30);
  });

  it("מלאי שלילי נחשב אפס", () => {
    const r = computeOrderQty({ ...base, stockQty: -3 });
    expect(r.stockUsed).toBe(0);
    expect(r.coverDays).toBe(0);
    expect(r.qty).toBe(14);
    expect(r.urgency).toBe("urgent");
  });

  it("מלאי שמספיק: לא מזמינים", () => {
    const r = computeOrderQty({ ...base, stockQty: 14 });
    expect(r.qty).toBe(0);
    expect(r.urgency).toBe("none");
    expect(r.coverDays).toBe(14);
  });

  it("בין ימי הדחיפות לימי ההזמנה: מזמינים, לא דחוף", () => {
    const r = computeOrderQty({ ...base, stockQty: 10 });
    expect(r.qty).toBe(4);
    expect(r.urgency).toBe("soon");
  });

  it("עיגול למעלה לכפולת אריזה", () => {
    expect(computeOrderQty({ ...base, packSize: 6 }).qty).toBe(12);
    expect(computeOrderQty({ ...base, packSize: 10 }).qty).toBe(10);
    expect(computeOrderQty({ ...base, packSize: 9 }).qty).toBe(9);
  });

  it("כפולת אריזה לא תקינה מתנהגת כמו 1", () => {
    expect(computeOrderQty({ ...base, packSize: 0 }).qty).toBe(9);
    expect(computeOrderQty({ ...base, packSize: null }).qty).toBe(9);
    expect(computeOrderQty({ ...base, packSize: -5 }).qty).toBe(9);
  });

  it("מה שכבר בדרך נחשב כמלאי", () => {
    const r = computeOrderQty({ ...base, onOrderQty: 4 });
    expect(r.coverDays).toBe(9);
    expect(r.qty).toBe(5);
    expect(r.urgency).toBe("soon");
    expect(computeOrderQty({ ...base, onOrderQty: 20 }).qty).toBe(0);
  });

  it("פריט איטי שאזל: לפחות יחידה אחת, גם כשהעיגול יוצא אפס", () => {
    const r = computeOrderQty({ ...base, soldInWindow: 1, stockQty: 0 });
    expect(r.qty).toBe(1);
    expect(r.urgency).toBe("urgent");
  });

  it("פריט איטי שאזל: לפחות אריזה אחת", () => {
    expect(computeOrderQty({ ...base, soldInWindow: 1, stockQty: 0, packSize: 4 }).qty).toBe(4);
  });

  it("פריט איטי שנשארה ממנו יחידה והעיגול יוצא אפס: לא מזמינים", () => {
    const r = computeOrderQty({ ...base, soldInWindow: 3, stockQty: 1 });
    expect(r.coverDays).toBe(10);
    expect(r.qty).toBe(0);
    expect(r.urgency).toBe("none");
  });

  it("מכפיל עונתי מגדיל את הכמות, וברירת המחדל היא בלי מכפיל", () => {
    expect(computeOrderQty({ ...base, seasonalFactor: 1.5 }).qty).toBe(16);
    expect(computeOrderQty({ ...base, seasonalFactor: null }).qty).toBe(9);
    expect(computeOrderQty({ ...base, seasonalFactor: 0 }).qty).toBe(9);
  });

  it("אופק ארוך מימי ההזמנה מגדיל את הכמות אבל לא את מי שנכנס לרשימה", () => {
    expect(computeOrderQty({ ...base, horizonDays: 30 }).qty).toBe(25);
    expect(computeOrderQty({ ...base, horizonDays: 30, stockQty: 20 }).qty).toBe(0);
  });
});
