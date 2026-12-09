import { describe, expect, it } from "vitest";
import {
  isMonthKey,
  monthLabel,
  monthOf,
  monthRange,
  rateForDate,
  recentMonths,
  summarizeMonthly,
  summarizeTotals,
  type CommissionRate,
  type MonthlyAgentSales,
  type SummedSales,
} from "./commission";

// סכומים מומצאים. אינם התעריף האמיתי.
const rates: CommissionRate[] = [
  { valid_from: "2026-12-10", amount_per_unit: 120 },
  { valid_from: "2026-01-01", amount_per_unit: 100 },
];

describe("תעריף לפי תאריך (מסך ההגדרות)", () => {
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

/** שורה כפי שהיא חוזרת מ-app.cellcom_monthly_by_agent לבעלים. */
const row = (
  store_id: number,
  employee_id: number,
  units: number,
  amount: number,
  commission: number | null,
  units_without_rate: number | null,
  sale_days: string[],
): MonthlyAgentSales => ({ store_id, employee_id, units, amount, commission, units_without_rate, sale_days });

describe("סיכום חודשי משורות המסד", () => {
  // אותו חודש כמו בבדיקות הישנות: 3 יחידות בתעריף 100 ועוד 4 בתעריף 120, כפי שהמסד היה מסכם.
  const rows = [
    row(1, 11, 3, 14000, 320, 0, ["2026-12-01", "2026-12-12"]),
    row(2, 21, 1, 4200.5, 100, 0, ["2026-12-01"]),
    row(1, 12, 3, 14000, 360, 0, ["2026-12-12"]),
  ];

  it("יחידות, סכום ועמלה הם חיבור של השורות", () => {
    const s = summarizeMonthly(rows, "rates");
    expect(s.units).toBe(7);
    expect(s.amount).toBe(32200.5);
    expect(s.commission).toBe(780);
    expect(s.commissionState).toBe("full");
    expect(s.unitsWithoutRate).toBe(0);
  });

  it("ימי מכירה: מספר הימים השונים באיחוד, לא חיבור של הימים של כל סוכן", () => {
    // 2 + 1 + 1 = 4 אם מחברים, אבל בפועל נמכר רק בשני ימים
    expect(summarizeMonthly(rows, "rates").activeDays).toBe(2);
  });

  it("פירוט לפי סניף ולפי עובד, מהגדול לקטן", () => {
    const s = summarizeMonthly(rows, "rates");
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

  it("מי שאינו בעלים: המסד מחזיר עמלה ריקה, והיא מוסתרת ולא אפס", () => {
    const hidden = rows.map((r) => ({ ...r, commission: null, units_without_rate: null }));
    const s = summarizeMonthly(hidden, "hidden");
    expect(s.commission).toBeNull();
    expect(s.commissionState).toBe("hidden");
    expect(s.units).toBe(7);
    expect(s.unitsWithoutRate).toBe(0);
    expect(s.activeDays).toBe(2);
    expect(s.byStore.every((g) => g.commission === null)).toBe(true);
  });

  it("לא הוגדר תעריף: העמלה חסרה, לא אפס", () => {
    const none = rows.map((r) => ({ ...r, commission: null, units_without_rate: r.units }));
    const s = summarizeMonthly(none, "no_rates");
    expect(s.commission).toBeNull();
    expect(s.commissionState).toBe("no_rate");
    expect(s.unitsWithoutRate).toBe(7);
  });

  it("לא הוגדר תעריף וגם אין מכירות: עדיין חסר תעריף", () => {
    expect(summarizeMonthly([], "no_rates").commissionState).toBe("no_rate");
  });

  it("תעריף שמתחיל באמצע החודש: עמלה חלקית, והיחידות שבלי תעריף נספרות", () => {
    const partial = [
      row(1, 11, 3, 14000, 120, 2, ["2026-12-01", "2026-12-12"]),
      row(2, 21, 1, 4200.5, null, 1, ["2026-12-01"]),
      row(1, 12, 3, 14000, 360, 0, ["2026-12-12"]),
    ];
    const s = summarizeMonthly(partial, "rates");
    expect(s.commissionState).toBe("partial");
    expect(s.commission).toBe(480);
    expect(s.unitsWithoutRate).toBe(3);
    // סניף 2 מכר רק לפני התעריף: אין לו עמלה להציג
    expect(s.byStore.find((g) => g.id === 2)?.commission).toBeNull();
    expect(s.byStore.find((g) => g.id === 1)?.commission).toBe(480);
  });

  it("כל המכירות לפני התעריף הראשון: אין תעריף", () => {
    const before = rows.map((r) => ({ ...r, commission: null, units_without_rate: r.units }));
    const s = summarizeMonthly(before, "rates");
    expect(s.commissionState).toBe("no_rate");
    expect(s.commission).toBeNull();
  });

  it("חודש בלי מכירות עם תעריף מוגדר: אפס אמיתי", () => {
    const s = summarizeMonthly([], "rates");
    expect(s).toMatchObject({ units: 0, amount: 0, commission: 0, commissionState: "full", activeDays: 0 });
    expect(s.byStore).toEqual([]);
  });

  it("תעריף 0: עמלה אפס היא עמלה מלאה, לא חסרה", () => {
    const s = summarizeMonthly([row(1, 11, 2, 9000, 0, 0, ["2026-12-01"])], "rates");
    expect(s).toMatchObject({ commission: 0, commissionState: "full" });
    expect(s.byStore[0]?.commission).toBe(0);
  });

  it("שורה עם אפס יחידות לא נספרת", () => {
    expect(summarizeMonthly([row(1, 11, 0, 0, null, 0, ["2026-12-01"])], "rates").activeDays).toBe(0);
  });

  it("סכומים עם אגורות לא צוברים שגיאת עיגול", () => {
    const s = summarizeMonthly([row(1, 1, 1, 0.1, 100, 0, ["2026-12-01"]), row(1, 2, 1, 0.2, 100, 0, ["2026-12-02"])], "rates");
    expect(s.amount).toBe(0.3);
  });
});

describe("סיכום שנתי משורות המסד (שורה לסניף)", () => {
  const year: SummedSales[] = [
    { store_id: 1, units: 120, amount: 520_000, commission: 36_000, units_without_rate: 0 },
    { store_id: 2, units: 92, amount: 398_400, commission: 27_600, units_without_rate: 0 },
  ];

  it("חיבור הסניפים", () => {
    expect(summarizeTotals(year, "rates")).toEqual({
      units: 212,
      amount: 918_400,
      commission: 63_600,
      commissionState: "full",
      unitsWithoutRate: 0,
    });
  });

  it("סניף אחד עם מכירות בלי תעריף: חלקי", () => {
    const s = summarizeTotals([year[0]!, { ...year[1]!, commission: 27_000, units_without_rate: 2 }], "rates");
    expect(s.commissionState).toBe("partial");
    expect(s.unitsWithoutRate).toBe(2);
  });

  it("שנה בלי מכירות ובלי תעריפים: חסר תעריף", () => {
    expect(summarizeTotals([], "no_rates")).toMatchObject({ units: 0, commission: null, commissionState: "no_rate" });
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
