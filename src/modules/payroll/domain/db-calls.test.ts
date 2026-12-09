/**
 * האריזה לפונקציות השכר במסד מול ה-SQL עצמו. אין מסד שמחובר לאפליקציה, ולכן
 * הבדיקה קוראת את קובץ ההגירה ומשווה שמות: פרמטר בשם שגוי היה נכשל רק בייצור
 * ("function not found"), ומפתח jsonb בשם שגוי היה נשמר בשקט כ-NULL.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { closePeriodArgs, explainCloseError, explainOpenError, explainRuleError, openPeriodArgs, saveRuleArgs } from "./db-calls";
import { FROZEN_FORMAT } from "./frozen";
import { computePayroll, type BonusRule, type PayrollInput, type PayrollOutcome } from "./payroll";

const SQL = readFileSync(join(process.cwd(), "supabase/migrations/20261209000024_payroll_functions.sql"), "utf8");

/** גוף ההגדרה של פונקציה אחת: מ-create function ועד ה-$$ הסוגר. */
function functionSource(name: string): string {
  const start = SQL.indexOf(`create function app.${name}(`);
  if (start === -1) throw new Error(`הפונקציה ${name} לא נמצאה בקובץ ההגירה`);
  const bodyStart = SQL.indexOf("$$", start);
  const bodyEnd = SQL.indexOf("$$;", bodyStart + 2);
  return SQL.slice(start, bodyEnd);
}

/** שמות הפרמטרים, ואילו מהם חובה (בלי default). */
function parameters(name: string): { all: string[]; required: string[] } {
  const source = functionSource(name);
  const list = source.slice(source.indexOf("(") + 1, source.indexOf(")\nreturns"));
  const lines = list.split("\n").map((line) => line.trim()).filter(Boolean);
  return {
    all: lines.map((line) => line.split(/\s+/)[0] ?? ""),
    required: lines.filter((line) => !/\bdefault\b/.test(line)).map((line) => line.split(/\s+/)[0] ?? ""),
  };
}

/** שמות העמודות ש-jsonb_to_recordset של הפרמטר הזה קורא בפונקציה. */
function recordsetKeys(name: string, parameter: string): string[] {
  const source = functionSource(name);
  const marker = `jsonb_to_recordset(${parameter}) as x(`;
  const start = source.lastIndexOf(marker);
  if (start === -1) throw new Error(`אין jsonb_to_recordset(${parameter}) ב-${name}`);
  const columns = source.slice(start + marker.length, source.indexOf(")", start + marker.length));
  return columns.split(",").map((column) => column.trim().split(/\s+/)[0] ?? "");
}

const RULES: BonusRule[] = [
  {
    payScope: "agent", storeId: null, categoryKey: "mazor", label: "מחזור", metricKey: "mazor", unit: "nis",
    payout: "fixed", minProfitPct: 0, sortOrder: 10,
    tiers: [{ threshold: 100_000, payout: 500 }, { threshold: 200_000, payout: 1200 }],
  },
];

function outcome(overrides: Partial<PayrollInput> = {}): PayrollOutcome {
  return computePayroll({
    payScope: "agent",
    storeId: 1,
    period: { daysInMonth: 30, daysElapsed: 30, ratioYellow: null, ratioRed: null },
    rates: { hourlyRate: 40, baseAmount: null, capAmount: 4200 },
    rules: RULES,
    metrics: { h100: 100, mazor: 150_000, b_direct: 200 },
    personal: { hourlyRate: null, fixedBase: null },
    adjustments: [
      { kind: "travel", amount: 150, note: null },
      { kind: "fine", amount: 40, note: "דוגמה" },
    ],
    ...overrides,
  });
}

describe("פתיחת תקופה", () => {
  it("שמות הפרמטרים זהים לאלה של app.open_payroll_period", () => {
    const args = openPeriodArgs("2027-01", true);
    expect(Object.keys(args).sort()).toEqual(parameters("open_payroll_period").all.sort());
  });

  it("החודש נשלח כיום הראשון שלו, גם כשמגיע תאריך מלא", () => {
    expect(openPeriodArgs("2027-01", false)).toEqual({ p_month: "2027-01-01", p_copy_from_previous: false });
    expect(openPeriodArgs("2027-02-17", true).p_month).toBe("2027-02-01");
  });
});

describe("שמירת כלל בונוס", () => {
  const args = saveRuleArgs({
    periodId: 7,
    payScope: "manager",
    storeId: 2,
    categoryKey: "aviz",
    minProfitPct: 0.1,
    tiers: [{ threshold: 60_000, payout: 1000 }, { threshold: 90_000, payout: 2000 }],
  });

  it("כל פרמטר חובה של app.save_bonus_rule נשלח, ואין פרמטר שהפונקציה לא מכירה", () => {
    const expected = parameters("save_bonus_rule");
    for (const name of expected.required) expect(args).toHaveProperty(name);
    for (const name of Object.keys(args)) expect(expected.all).toContain(name);
  });

  it("p_sort_order לא נשלח, כדי שכלל קיים ישמור על הסדר שלו", () => {
    expect(args).not.toHaveProperty("p_sort_order");
    expect(parameters("save_bonus_rule").required).not.toContain("p_sort_order");
  });

  it("כל מדרגה נארזת בדיוק במפתחות שהפונקציה קוראת", () => {
    const keys = recordsetKeys("save_bonus_rule", "p_tiers").sort();
    expect(keys).toEqual(["payout", "threshold"]);
    for (const tier of args.p_tiers) expect(Object.keys(tier).sort()).toEqual(keys);
    expect(args.p_tiers).toEqual([{ threshold: 60_000, payout: 1000 }, { threshold: 90_000, payout: 2000 }]);
  });

  it("כלל כללי לסוכנים נשלח עם סניף ריק", () => {
    expect(saveRuleArgs({ periodId: 1, payScope: "agent", storeId: null, categoryKey: "mazor", minProfitPct: 0, tiers: [] }).p_store_id).toBeNull();
  });
});

describe("סגירת תקופה", () => {
  const rows = [
    { employeeId: 11, payScope: "agent" as const, outcome: outcome() },
    { employeeId: 12, payScope: "agent" as const, outcome: outcome({ metrics: { h100: 50 } }) },
  ];

  it("שמות הפרמטרים זהים לאלה של app.close_payroll_period", () => {
    const packed = closePeriodArgs(3, rows);
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    expect(Object.keys(packed.args).sort()).toEqual(parameters("close_payroll_period").all.sort());
    expect(packed.args.p_period_id).toBe(3);
  });

  it("כל תוצאה נארזת בדיוק במפתחות שהפונקציה קוראת: לא חסר ולא מיותר", () => {
    const packed = closePeriodArgs(3, rows);
    if (!packed.ok) throw new Error("האריזה נכשלה");
    const keys = recordsetKeys("close_payroll_period", "p_results").sort();
    expect(keys).toEqual(
      ["additions_amount", "base_amount", "bonus_amount", "breakdown", "direct_bonus", "employee_id", "fines_amount", "gross_amount", "pay_scope", "was_capped"],
    );
    expect(packed.args.p_results).toHaveLength(2);
    for (const result of packed.args.p_results) expect(Object.keys(result).sort()).toEqual(keys);
  });

  it("הסכומים הם אלה שהחישוב החזיר, והפירוט נשמר כאובייקט כמו שהמסד דורש", () => {
    const packed = closePeriodArgs(3, rows);
    if (!packed.ok) throw new Error("האריזה נכשלה");
    const computed = rows[0]!.outcome;
    if (!computed.ok) throw new Error(computed.message);
    const first = packed.args.p_results[0]!;
    // 4000 בסיס + 500 בונוס + 200 ישיר + 150 תוספת = 4850, תקרה 4200, ואז קנס 40
    expect(first).toMatchObject({
      employee_id: 11,
      pay_scope: "agent",
      base_amount: 4000,
      bonus_amount: 500,
      direct_bonus: 200,
      additions_amount: 150,
      fines_amount: 40,
      gross_amount: 4160,
      was_capped: true,
    });
    expect(first.gross_amount).toBe(computed.total);
    expect(first.breakdown).toEqual({ format: FROZEN_FORMAT, result: computed });
    // אחרי מעבר ב-JSON (כך זה נשלח) שום ערך לא נעלם: undefined היה נשמט ונשמר כ-NULL.
    const sent = JSON.parse(JSON.stringify(first)) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(Object.keys(first).sort());
    for (const value of Object.values(sent)) expect(value).not.toBeNull();
  });

  it("עובד אחד שלא חושב: אין חבילה בכלל, לא שולחים חלק מהעובדים", () => {
    const failed = outcome({ rates: null });
    expect(failed.ok).toBe(false);
    expect(closePeriodArgs(3, [...rows, { employeeId: 13, payScope: "agent", outcome: failed }])).toEqual({ ok: false, failed: 1 });
  });
});

describe("תרגום שגיאות המסד", () => {
  const codes = ["23505", "P0001", "P0002", "22023", "42501"];

  it("כל קוד שהפונקציות מחזירות מקבל הודעה בעברית, בלי טקסט גולמי מהמסד", () => {
    for (const code of codes) {
      for (const message of [
        explainOpenError({ code, message: "raw db text" }, "ינואר 2027"),
        explainRuleError({ code, message: "raw db text" }),
        explainCloseError({ code, message: "raw db text" }),
      ]) {
        expect(message).toMatch(/[א-ת]/);
        expect(message).not.toContain("raw db text");
        expect(message).not.toMatch(/[a-z]{4,}/i);
      }
    }
  });

  it("פתיחה: חודש שכבר קיים, ואין תקופה להעתיק ממנה", () => {
    expect(explainOpenError({ code: "23505" }, "ינואר 2027")).toBe("כבר קיימת תקופה לינואר 2027.");
    expect(explainOpenError({ code: "P0002" }, "ינואר 2027")).toContain("אין תקופה קודמת");
  });

  it("כלל: תקופה סגורה", () => {
    expect(explainRuleError({ code: "P0001" })).toContain("התקופה נסגרה");
  });

  it("סגירה: שתי הסיבות של P0001 מקבלות הודעות שונות, לפי הטקסט שבקובץ ההגירה", () => {
    const source = functionSource("close_payroll_period");
    const notActive = "only the active payroll period can be closed";
    const notFull = "the period data does not reach the end of the month yet";
    expect(source).toContain(notActive);
    expect(source).toContain(notFull);
    expect(explainCloseError({ code: "P0001", message: notFull })).toContain("סוף החודש");
    expect(explainCloseError({ code: "P0001", message: notActive })).toContain("התקופה הפעילה");
    expect(explainCloseError({ code: "P0001", message: "expected 4 payroll results, wrote 3" })).toContain("שום תוצאה לא נשמרה");
  });

  it("שגיאה לא מוכרת: אומרים שלא נשמר כלום", () => {
    expect(explainCloseError({ code: "XX000" })).toContain("שום תוצאה לא נשמרה");
    expect(explainRuleError({})).toContain("שום דבר לא נשמר");
    expect(explainOpenError({ code: null }, "ינואר 2027")).toContain("לא נפתחה");
  });
});
