import { describe, expect, it } from "vitest";
import { addCellcomToTurnover, cellcomAmountFor, cellcomTotals, CELLCOM_TURNOVER_METRIC } from "./cellcom-turnover";
import { computePayroll, type BonusRule, type PayrollBreakdown, type PayrollInput } from "./payroll";

describe("סיכום מכירות הסלקום של חודש", () => {
  const rows = [
    { store_id: 1, employee_id: 11, amount: 4000 },
    { store_id: 2, employee_id: 11, amount: "1500.50" },
    { store_id: 1, employee_id: 12, amount: 2500 },
    { store_id: 1, employee_id: 13, amount: null },
    { store_id: 3, employee_id: 14, amount: 0 },
  ];
  const totals = cellcomTotals(rows);

  it("לסוכן: כל המכירות שלו, בכל הסניפים", () => {
    expect(totals.byEmployee.get(11)).toBe(5500.5);
    expect(totals.byEmployee.get(12)).toBe(2500);
    expect(totals.byEmployee.has(13)).toBe(false);
  });

  it("לסניף: המכירות של כל הסוכנים בו", () => {
    expect(totals.byStore.get(1)).toBe(6500);
    expect(totals.byStore.get(2)).toBe(1500.5);
    expect(totals.byStore.has(3)).toBe(false);
  });

  it("סוכן מקבל את שלו, מנהל את של הסניף שלו", () => {
    expect(cellcomAmountFor(totals, "agent", 11, 1)).toBe(5500.5);
    expect(cellcomAmountFor(totals, "agent", 99, 1)).toBe(0);
    expect(cellcomAmountFor(totals, "manager", 11, 1)).toBe(6500);
    expect(cellcomAmountFor(totals, "manager", 11, null)).toBe(0);
    expect(cellcomAmountFor(totals, "manager", 11, 7)).toBe(0);
  });
});

describe("צירוף סלקום למחזור", () => {
  it("סוכנים למחזור הכללי, מנהלים למחזור המכשירים", () => {
    expect(CELLCOM_TURNOVER_METRIC).toEqual({ agent: "mazor", manager: "mazor_brzl" });
  });

  it("סוכן: הסכום מצורף ל-mazor בלבד, והקלט לא משתנה", () => {
    const metrics = { mazor: 100_000, aviz: 5000 };
    const result = addCellcomToTurnover("agent", metrics, 8000);
    expect(result.metrics).toEqual({ mazor: 108_000, aviz: 5000 });
    expect(result.cellcom).toEqual({ metricKey: "mazor", amount: 8000, added: true });
    expect(metrics).toEqual({ mazor: 100_000, aviz: 5000 });
  });

  it("מנהל: הסכום מצורף ל-mazor_brzl בלבד, והמחזור הכללי של הסניף לא משתנה", () => {
    const result = addCellcomToTurnover("manager", { mazor: 900_000, mazor_brzl: 400_000 }, 12_345.67);
    expect(result.metrics).toEqual({ mazor: 900_000, mazor_brzl: 412_345.67 });
    expect(result.cellcom).toEqual({ metricKey: "mazor_brzl", amount: 12_345.67, added: true });
  });

  it("בלי מכירות סלקום: אותם מדדים בדיוק", () => {
    const metrics = { mazor: 100_000 };
    for (const amount of [0, -5, Number.NaN]) {
      const result = addCellcomToTurnover("agent", metrics, amount);
      expect(result.metrics).toBe(metrics);
      expect(result.cellcom).toBeNull();
    }
  });

  it("מדד שאין לו נתון נשאר בלי נתון: סלקום לבדו אינו מחזור", () => {
    const metrics = { aviz: 5000 };
    const result = addCellcomToTurnover("agent", metrics, 8000);
    expect(result.metrics).toBe(metrics);
    expect(result.cellcom).toEqual({ metricKey: "mazor", amount: 8000, added: false });
  });

  it("מחזור 0 הוא נתון, והסלקום מצורף אליו", () => {
    expect(addCellcomToTurnover("agent", { mazor: 0 }, 8000).metrics).toEqual({ mazor: 8000 });
  });
});

describe("סלקום בחישוב השכר", () => {
  const rule = (partial: Partial<BonusRule> & Pick<BonusRule, "payScope" | "categoryKey" | "metricKey">): BonusRule => ({
    storeId: null,
    label: partial.categoryKey,
    unit: "nis",
    payout: "fixed",
    minProfitPct: 0,
    sortOrder: 10,
    tiers: [{ threshold: 100_000, payout: 500 }],
    ...partial,
  });
  const RULES: BonusRule[] = [
    rule({ payScope: "agent", categoryKey: "mazor", metricKey: "mazor" }),
    rule({ payScope: "manager", storeId: 1, categoryKey: "mazor", metricKey: "mazor", sortOrder: 10 }),
    rule({ payScope: "manager", storeId: 1, categoryKey: "mazor_brzl", metricKey: "mazor_brzl", sortOrder: 20 }),
  ];
  const FULL = { daysInMonth: 30, daysElapsed: 30, ratioYellow: null, ratioRed: null };

  function run(payScope: "agent" | "manager", uploaded: Record<string, number>, cellcomAmount: number, rules = RULES): PayrollBreakdown {
    const { metrics, cellcom } = addCellcomToTurnover(payScope, uploaded, cellcomAmount);
    const input: PayrollInput = {
      payScope,
      storeId: 1,
      period: FULL,
      rates: { hourlyRate: 40, baseAmount: 6000, capAmount: null },
      rules,
      metrics,
      personal: { hourlyRate: null, fixedBase: null },
      adjustments: [],
      cellcom,
    };
    const result = computePayroll(input);
    if (!result.ok) throw new Error(result.message);
    return result;
  }
  const part = (r: PayrollBreakdown, key: string) => {
    const found = r.components.find((c) => c.categoryKey === key);
    if (!found) throw new Error(`אין רכיב ${key}`);
    return found;
  };

  it("סוכן: סלקום מעביר את המחזור מעל המדרגה, וההסבר אומר כמה סלקום בפנים", () => {
    const without = run("agent", { h100: 100, mazor: 95_000 }, 0);
    expect(part(without, "mazor").amount).toBe(0);
    expect(without.cellcom).toBeNull();

    const withCellcom = run("agent", { h100: 100, mazor: 95_000 }, 8000);
    expect(part(withCellcom, "mazor").value).toBe(103_000);
    expect(part(withCellcom, "mazor").amount).toBe(500);
    expect(part(withCellcom, "mazor").explain).toContain("ממכירות סלקום");
    expect(part(withCellcom, "mazor").explain).toContain("8,000");
    expect(withCellcom.cellcom).toEqual({ metricKey: "mazor", amount: 8000, added: true });
    expect(withCellcom.total).toBe(without.total + 500);
  });

  it("מנהל: סלקום נכנס למחזור המכשירים ולא למחזור הכללי", () => {
    const r = run("manager", { mazor: 95_000, mazor_brzl: 95_000 }, 8000);
    expect(part(r, "mazor").value).toBe(95_000);
    expect(part(r, "mazor").amount).toBe(0);
    expect(part(r, "mazor").explain).not.toContain("סלקום");
    expect(part(r, "mazor_brzl").value).toBe(103_000);
    expect(part(r, "mazor_brzl").amount).toBe(500);
    expect(part(r, "mazor_brzl").explain).toContain("ממכירות סלקום");
  });

  it("אין נתון מחזור: הרכיב נשאר 'אין נתון', ויש אזהרה שהסלקום לא צורף", () => {
    const r = run("agent", { h100: 100 }, 8000);
    expect(part(r, "mazor").value).toBeNull();
    expect(part(r, "mazor").amount).toBe(0);
    expect(r.cellcom).toEqual({ metricKey: "mazor", amount: 8000, added: false });
    expect(r.warnings.some((w) => w.includes("סלקום") && w.includes("לא צורפו"))).toBe(true);
  });

  it("שער הרווחיות נבדק מול המחזור בלי סלקום", () => {
    const gated = [rule({ payScope: "agent", categoryKey: "mazor", metricKey: "mazor", minProfitPct: 0.1 })];
    // רווח 10,000 על מחזור 100,000 = 10%: השער פתוח. עם 50,000 סלקום במכנה היה יורד ל-6.7%.
    const r = run("agent", { h100: 100, mazor: 100_000, profit: 10_000 }, 50_000, gated);
    expect(part(r, "mazor").value).toBe(150_000);
    expect(part(r, "mazor").blockedByGate).toBe(false);
    expect(part(r, "mazor").amount).toBe(500);
  });

  it("קטגוריית אחוז: האחוז מחושב על המחזור כולל סלקום", () => {
    const percent = [
      rule({ payScope: "agent", categoryKey: "mazor", metricKey: "mazor", payout: "percent", tiers: [{ threshold: 100_000, payout: 0.01 }] }),
    ];
    expect(part(run("agent", { h100: 100, mazor: 100_000 }, 20_000, percent), "mazor").amount).toBe(1200);
  });
});
