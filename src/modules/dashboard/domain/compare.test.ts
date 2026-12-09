import { describe, expect, it } from "vitest";
import { compareLastDay, compareSameDays, relativeChange, type DayRevenue } from "./compare";
import { dayKey } from "./dates";

const flat = (month: string, days: number, revenue: number): DayRevenue[] =>
  Array.from({ length: days }, (_, i) => ({ date: dayKey(month, i + 1), revenue }));

describe("relativeChange", () => {
  it("שבר מהבסיס", () => {
    expect(relativeChange(110, 100)).toBeCloseTo(0.1);
    expect(relativeChange(75, 100)).toBeCloseTo(-0.25);
  });
  it("אין בסיס: null, לא 0 ולא 100%", () => {
    expect(relativeChange(100, null)).toBeNull();
    expect(relativeChange(100, 0)).toBeNull();
    expect(relativeChange(100, -50)).toBeNull();
  });
});

describe("compareSameDays", () => {
  it("משווה לאותם ימים בפועל, לא לחלק יחסי של החודש הקודם", () => {
    // בחודש הקודם השבוע הראשון היה חלש (1,000 ליום) ושאר החודש חזק (10,000 ליום).
    const previous = [...flat("2026-11", 8, 1_000), ...flat("2026-11", 30, 10_000).slice(8)];
    const current = flat("2026-12", 8, 1_100);
    const result = compareSameDays(current, previous, 8);
    expect(result.previous).toBe(8_000);
    expect(result.change).toBeCloseTo(0.1);
  });

  it("חודש קודם קצר מ-N: נלקח כולו", () => {
    const result = compareSameDays(flat("2026-03", 31, 100), flat("2026-02", 28, 100), 31);
    expect(result.previous).toBe(2_800);
    expect(result.current).toBe(3_100);
  });

  it("אין נתונים בחודש הקודם: אין השוואה", () => {
    const result = compareSameDays(flat("2026-12", 8, 100), [], 8);
    expect(result).toMatchObject({ current: 800, previous: null, change: null });
  });

  it("יש חודש קודם, אבל לא בימים האלה: אין השוואה", () => {
    const previous = flat("2026-11", 30, 100).slice(10);
    expect(compareSameDays(flat("2026-12", 8, 100), previous, 8).previous).toBeNull();
  });

  it("סופר רק עד היום ה-N גם בחודש הנוכחי", () => {
    expect(compareSameDays(flat("2026-12", 20, 100), flat("2026-11", 30, 100), 8).current).toBe(800);
  });
});

describe("compareLastDay", () => {
  it("היום האחרון מול ממוצע ימי הלוח שלפניו", () => {
    const days = [...flat("2026-12", 7, 100), { date: "2026-12-08", revenue: 150 }];
    const result = compareLastDay(days, "2026-12-08");
    expect(result.revenue).toBe(150);
    expect(result.averageBefore).toBe(100);
    expect(result.change).toBeCloseTo(0.5);
  });

  it("ימים חסרים לפני כן נספרים בממוצע כימי לוח", () => {
    const days = [
      { date: "2026-12-01", revenue: 300 },
      { date: "2026-12-04", revenue: 90 },
    ];
    expect(compareLastDay(days, "2026-12-04").averageBefore).toBe(100);
  });

  it("היום הראשון בחודש: אין ממוצע", () => {
    const result = compareLastDay([{ date: "2026-12-01", revenue: 500 }], "2026-12-01");
    expect(result).toMatchObject({ revenue: 500, averageBefore: null, change: null });
  });

  it("אין שורה ליום האחרון: אין נתון, לא אפס", () => {
    const result = compareLastDay(flat("2026-12", 7, 100), "2026-12-08");
    expect(result.revenue).toBeNull();
    expect(result.change).toBeNull();
  });
});
