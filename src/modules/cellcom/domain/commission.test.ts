import { describe, expect, it } from "vitest";
import {
  isMonthKey,
  monthLabel,
  monthOf,
  monthRange,
  rateForDate,
  recentMonths,
  summarizeSales,
  type CommissionRate,
  type DailySales,
} from "./commission";

// סכומים מומצאים. אינם התעריף האמיתי.
const rates: CommissionRate[] = [
  { valid_from: "2026-12-10", amount_per_unit: 120 },
  { valid_from: "2026-01-01", amount_per_unit: 100 },
];

const row = (sale_date: string, store_id: number, employee_id: number, units: number, amount: number): DailySales => ({
  sale_date,
  store_id,
  employee_id,
  units,
  amount,
});

describe("תעריף לפי תאריך", () => {
  it("התעריף האחרון שהתחיל עד יום המכירה, בלי תלות בסדר הרשימה", () => {
    expect(rateForDate(rates, "2026-12-09")).toBe(100);
    expect(rateForDate(rates, "2026-12-10")).toBe(120);
    expect(rateForDate(rates, "2027-03-01")).toBe(120);
  });

  it("לפני התעריף הראשון אין תעריף", () => {
    expect(rateForDate(rates, "2025-12-31")).toBeNull();
  });

  it("רשימה ריקה", () => {
    expect(rateForDate([], "2026-12-09")).toBeNull();
  });

  it("תעריף 0 הוא תעריף, לא חוסר", () => {
    expect(rateForDate([{ valid_from: "2026-01-01", amount_per_unit: 0 }], "2026-06-01")).toBe(0);
  });
});

describe("סיכום חודשי", () => {
  const rows = [
    row("2026-12-01", 1, 11, 2, 9000),
    row("2026-12-01", 2, 21, 1, 4200.5),
    row("2026-12-12", 1, 11, 1, 5000),
    row("2026-12-12", 1, 12, 3, 14000),
  ];

  it("יחידות, סכום ועמלה לפי התעריף של כל יום", () => {
    const s = summarizeSales(rows, rates);
    expect(s.units).toBe(7);
    expect(s.amount).toBe(32200.5);
    // 3 יחידות ב-100 ועוד 4 יחידות ב-120
    expect(s.commission).toBe(780);
    expect(s.commissionState).toBe("full");
    expect(s.unitsWithoutRate).toBe(0);
    expect(s.activeDays).toBe(2);
  });

  it("פירוט לפי סניף ולפי עובד, מהגדול לקטן", () => {
    const s = summarizeSales(rows, rates);
    expect(s.byStore).toEqual([
      { id: 1, units: 6, amount: 28000, commission: 680 },
      { id: 2, units: 1, amount: 4200.5, commission: 100 },
    ]);
    expect(s.byEmployee.map((e) => [e.id, e.units])).toEqual([
      [11, 3],
      [12, 3],
      [21, 1],
    ]);
  });

  it("מי שאינו בעלים: העמלה מוסתרת, לא אפס", () => {
    const s = summarizeSales(rows, null);
    expect(s.commission).toBeNull();
    expect(s.commissionState).toBe("hidden");
    expect(s.units).toBe(7);
    expect(s.byStore.every((g) => g.commission === null)).toBe(true);
  });

  it("לא הוגדר תעריף: העמלה חסרה, לא אפס", () => {
    const s = summarizeSales(rows, []);
    expect(s.commission).toBeNull();
    expect(s.commissionState).toBe("no_rate");
    expect(s.unitsWithoutRate).toBe(7);
  });

  it("לא הוגדר תעריף וגם אין מכירות: עדיין חסר תעריף", () => {
    expect(summarizeSales([], []).commissionState).toBe("no_rate");
  });

  it("תעריף שמתחיל באמצע החודש: עמלה חלקית, והיחידות שבלי תעריף נספרות", () => {
    const s = summarizeSales(rows, [{ valid_from: "2026-12-10", amount_per_unit: 120 }]);
    expect(s.commissionState).toBe("partial");
    expect(s.commission).toBe(480);
    expect(s.unitsWithoutRate).toBe(3);
    // סניף 2 מכר רק לפני התעריף: אין לו עמלה להציג
    expect(s.byStore.find((g) => g.id === 2)?.commission).toBeNull();
  });

  it("כל המכירות לפני התעריף הראשון: אין תעריף", () => {
    const s = summarizeSales(rows, [{ valid_from: "2027-01-01", amount_per_unit: 120 }]);
    expect(s.commissionState).toBe("no_rate");
    expect(s.commission).toBeNull();
  });

  it("חודש בלי מכירות עם תעריף מוגדר: אפס אמיתי", () => {
    const s = summarizeSales([], rates);
    expect(s).toMatchObject({ units: 0, amount: 0, commission: 0, commissionState: "full", activeDays: 0 });
    expect(s.byStore).toEqual([]);
  });

  it("שורה עם אפס יחידות לא נספרת", () => {
    expect(summarizeSales([row("2026-12-01", 1, 11, 0, 0)], rates).activeDays).toBe(0);
  });

  it("סכומים עם אגורות לא צוברים שגיאת עיגול", () => {
    const s = summarizeSales([row("2026-12-01", 1, 1, 1, 0.1), row("2026-12-02", 1, 1, 1, 0.2)], rates);
    expect(s.amount).toBe(0.3);
  });
});

describe("חודשים", () => {
  it("טווח חודש, כולל דצמבר שחוצה שנה", () => {
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", toExclusive: "2027-01-01" });
    expect(monthRange("2026-02")).toEqual({ from: "2026-02-01", toExclusive: "2026-03-01" });
  });

  it("תווית ומפתח", () => {
    expect(monthLabel("2026-12")).toBe("דצמבר 2026");
    expect(monthOf("2026-12-09")).toBe("2026-12");
    expect(isMonthKey("2026-12")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
  });

  it("חודשים אחרונים חוצים את תחילת השנה", () => {
    expect(recentMonths("2027-02", 4)).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
  });
});
