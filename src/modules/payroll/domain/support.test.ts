/** בדיקות לקבצים שסביב החישוב: קיפאון תקופה, ייצוא, פורטל, אימות מדרגות והעלאת מדדים. */
import { describe, expect, it } from "vitest";
import { buildAccountantCsv, csvCell, exportCells, EXPORT_HEADERS, type ExportRow } from "./export";
import { fromFrozen, toResultColumns } from "./frozen";
import { matchUpload, parseAmount, parseMetricsTable, type MetricDef } from "./metrics-upload";
import { computePayroll, summarize, type BonusRule, type PayrollBreakdown, type PayrollInput } from "./payroll";
import { portalSummary } from "./portal";
import { checkTiers, monthLabel, nextMonth } from "./rules";

const RULES: BonusRule[] = [
  {
    payScope: "agent", storeId: null, categoryKey: "mazor", label: "מחזור", metricKey: "mazor", unit: "nis",
    payout: "fixed", minProfitPct: 0, sortOrder: 10,
    tiers: [{ threshold: 100_000, payout: 500 }, { threshold: 200_000, payout: 1200 }],
  },
  {
    payScope: "agent", storeId: null, categoryKey: "aviz", label: "אביזרים", metricKey: "aviz", unit: "nis",
    payout: "percent", minProfitPct: 0, sortOrder: 20,
    tiers: [{ threshold: 10_000, payout: 0.02 }],
  },
  {
    payScope: "agent", storeId: null, categoryKey: "mgn_msck", label: "מגני מסך", metricKey: "mgn_msck", unit: "units",
    payout: "fixed", minProfitPct: 0, sortOrder: 30,
    tiers: [{ threshold: 20, payout: 300 }],
  },
];

function input(overrides: Partial<PayrollInput> = {}): PayrollInput {
  return {
    payScope: "agent",
    storeId: 1,
    period: { daysInMonth: 30, daysElapsed: 30, ratioYellow: null, ratioRed: null },
    rates: { hourlyRate: 40, baseAmount: null, capAmount: 5000 },
    rules: RULES,
    metrics: { h100: 100, mazor: 150_000, aviz: 12_000, mgn_msck: 25, b_direct: 200 },
    personal: { hourlyRate: null, fixedBase: null },
    adjustments: [
      { kind: "travel", amount: 150, note: null },
      { kind: "fine", amount: 40, note: "דוגמה" },
    ],
    ...overrides,
  };
}

function ok(i: PayrollInput): PayrollBreakdown {
  const r = computePayroll(i);
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe("תקופה שנסגרה", () => {
  it("העמודות של השורה השמורה תואמות את הפירוט, כולל התקרה", () => {
    const result = ok(input());
    // 4000 + 500 + 240 + 300 + 200 = 5240, ועוד תוספת 150 = 5390, תקרה 5000, ואז קנס 40
    expect(toResultColumns(result)).toMatchObject({
      base_amount: 4000,
      bonus_amount: 1040,
      direct_bonus: 200,
      additions_amount: 150,
      fines_amount: 40,
      gross_amount: 4960,
      was_capped: true,
    });
  });

  it("הקריאה חזרה מחזירה בדיוק את מה שנשמר, אחרי מעבר ב-JSON", () => {
    const result = ok(input());
    const stored = JSON.parse(JSON.stringify(toResultColumns(result))) as { gross_amount: number; breakdown: unknown };
    expect(fromFrozen(stored)).toEqual(result);
  });

  it("שינוי כללים אחרי הסגירה לא משנה את התוצאה השמורה", () => {
    const frozen = toResultColumns(ok(input()));
    const recomputed = ok(input({ rules: RULES.map((r) => ({ ...r, tiers: r.tiers.map((t) => ({ ...t, payout: t.payout * 2 })) })) }));
    const read = fromFrozen(frozen);
    expect(read.ok && read.total).toBe(4960);
    expect(recomputed.bonusTotal).not.toBe(frozen.bonus_amount);
  });

  it("שורה שמורה פגומה, או שהעמודה שלה לא תואמת לפירוט: שגיאה ולא חישוב מחדש", () => {
    expect(fromFrozen({ gross_amount: 100, breakdown: {} }).ok).toBe(false);
    expect(fromFrozen({ gross_amount: 100, breakdown: { format: 99, result: {} } }).ok).toBe(false);
    const columns = toResultColumns(ok(input()));
    expect(fromFrozen({ ...columns, gross_amount: columns.gross_amount + 1 }).ok).toBe(false);
  });
});

describe("הקובץ לרואה החשבון", () => {
  const rows: ExportRow[] = [
    { code: "101", name: "עובד 1", storeName: "סניף א", payScope: "agent", outcome: computePayroll(input()) },
    { code: "102", name: 'עובד, עם "פסיק"', storeName: null, payScope: "agent", outcome: computePayroll(input({ rules: [] })) },
  ];

  it("הסכום בשורה הוא הסכום שהמנוע החזיר, אחרי תקרה", () => {
    const cells = exportCells(rows[0]!);
    expect(cells).toHaveLength(EXPORT_HEADERS.length);
    expect(cells[EXPORT_HEADERS.indexOf("סך הכול ברוטו")]).toBe(4960);
    expect(cells[EXPORT_HEADERS.indexOf("הופחת בגלל תקרה")]).toBe(390);
    expect(cells[EXPORT_HEADERS.indexOf("נסיעות")]).toBe(150);
    expect(cells[EXPORT_HEADERS.indexOf("קנסות")]).toBe(40);
    // השורה מסתכמת: בסיס + בונוסים + ישיר + תוספות − תקרה − קנסות = סך הכול.
    const cell = (h: (typeof EXPORT_HEADERS)[number]) => Number(cells[EXPORT_HEADERS.indexOf(h)]);
    expect(
      cell("בסיס") + cell("בונוס מיעדים") + cell("בונוס ישיר") + cell("אוכל") + cell("הבראה") + cell("נסיעות") + cell("שונות") - cell("הופחת בגלל תקרה") - cell("קנסות"),
    ).toBe(cell("סך הכול ברוטו"));
  });

  it("עובד שלא חושב מופיע עם הסבר ובלי סכום", () => {
    const cells = exportCells(rows[1]!);
    expect(cells[EXPORT_HEADERS.indexOf("סך הכול ברוטו")]).toBeNull();
    expect(String(cells.at(-1))).toContain("לא חושב");
  });

  it("שורת הסיכום שווה לסיכום של המסך", () => {
    const csv = buildAccountantCsv("שכר לדוגמה", rows);
    const lines = csv.trim().split("\r\n");
    expect(csv.startsWith("﻿")).toBe(true);
    expect(lines).toHaveLength(5);
    const total = summarize(rows.map((r) => r.outcome)).total;
    expect(lines.at(-1)).toContain(`,${total},`);
    expect(lines.at(-1)).toContain("1 עובדים לא חושבו");
  });

  it("תאים עם פסיק, מירכאות או תחילת נוסחה נכתבים בבטחה", () => {
    expect(csvCell('א, "ב"')).toBe('"א, ""ב"""');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(null)).toBe("");
    expect(csvCell(-12.5)).toBe("-12.5");
  });
});

describe("הפורטל", () => {
  it("המספר הגדול הוא הבונוס שהמנוע חישב, לא חישוב נפרד", () => {
    const result = ok(input({ period: { daysInMonth: 30, daysElapsed: 15, ratioYellow: null, ratioRed: null } }));
    const summary = portalSummary(result);
    expect(summary.earnedBonus).toBe(result.bonusTotal + result.directBonus);
    expect(summary.forecastBonus).toBe(result.forecast.bonusTotal + result.forecast.directBonus);
    expect(summary.goalsTotal).toBe(3);
    expect(summary.goalsReached).toBe(3);
  });

  it("היעד הראשי וההתקדמות אל המדרגה הבאה", () => {
    const summary = portalSummary(ok(input()));
    expect(summary.main?.component.categoryKey).toBe("mazor");
    expect(summary.main?.target).toBe(200_000);
    expect(summary.main?.progress).toBe(0.75);
    // רק ליעד אחד נשארה מדרגה לסגור.
    expect(summary.closest.map((g) => g.component.categoryKey)).toEqual(["mazor"]);
  });

  it("יעד שהושג עד הסוף מסומן כגמור; יעד בלי נתון עומד על אפס", () => {
    const summary = portalSummary(ok(input({ metrics: { h100: 10, mgn_msck: 25 } })));
    const mgn = summary.goals.find((g) => g.component.categoryKey === "mgn_msck");
    const mazor = summary.goals.find((g) => g.component.categoryKey === "mazor");
    expect(mgn).toMatchObject({ done: true, progress: 1 });
    expect(mazor).toMatchObject({ done: false, progress: 0, target: 100_000 });
  });
});

describe("אימות מדרגות", () => {
  it("ממיין, ודוחה רשימה ריקה, סף לא חיובי, סף כפול ובונוס שלילי", () => {
    expect(checkTiers([{ threshold: 200, payout: 2 }, { threshold: 100, payout: 1 }], "fixed")).toEqual({
      ok: true,
      tiers: [{ threshold: 100, payout: 1 }, { threshold: 200, payout: 2 }],
    });
    expect(checkTiers([], "fixed").ok).toBe(false);
    expect(checkTiers([{ threshold: 0, payout: 1 }], "fixed").ok).toBe(false);
    expect(checkTiers([{ threshold: 5, payout: 1 }, { threshold: 5, payout: 2 }], "fixed").ok).toBe(false);
    expect(checkTiers([{ threshold: 5, payout: -1 }], "fixed").ok).toBe(false);
  });

  it("שיעור אחוז חשוד נדחה ולא מתוקן בשקט", () => {
    expect(checkTiers([{ threshold: 1000, payout: 0.2 }], "percent").ok).toBe(true);
    expect(checkTiers([{ threshold: 1000, payout: 3 }], "percent").ok).toBe(false);
    expect(checkTiers([{ threshold: 1000, payout: 3 }], "fixed").ok).toBe(true);
  });
});

describe("תקופה חדשה", () => {
  it("החודש הבא, כולל מעבר שנה", () => {
    expect(nextMonth("2026-11-01")).toBe("2026-12-01");
    expect(nextMonth("2026-12-01")).toBe("2027-01-01");
    expect(monthLabel("2027-01-01")).toBe("ינואר 2027");
  });
});

describe("העלאת מדדים", () => {
  const defs: MetricDef[] = [
    { key: "mazor", label: "מחזור", appliesTo: "both" },
    { key: "h100", label: "שעות 100%", appliesTo: "employee" },
    { key: "mazor_brzl", label: "מחזור מכשירים", appliesTo: "store" },
  ];

  it("טבלה שהודבקה מגיליון: כותרות לפי מפתח או לפי שם", () => {
    const parsed = parseMetricsTable("מספר סוכן\tמחזור\th100\n101\t12,500.50 ₪\t80\n102\t\t42.5\n", defs, "employee");
    expect(parsed.errors).toEqual([]);
    expect(parsed.metricKeys).toEqual(["mazor", "h100"]);
    expect(parsed.rows).toEqual([
      { line: 2, code: "101", values: { mazor: 12500.5, h100: 80 } },
      { line: 3, code: "102", values: { h100: 42.5 } }, // תא ריק = אין נתון, לא אפס
    ]);
  });

  it("עמודה לא מוכרת, מדד של סניף אצל עובד, ערך שאינו מספר ומזהה כפול: שגיאות", () => {
    const parsed = parseMetricsTable("קוד,מחזור,mazor_brzl,משהו\n101,abc,5,1\n101,7,5,1\n,1,1,1", defs, "employee");
    expect(parsed.errors).toHaveLength(5);
    expect(parsed.errors.join(" ")).toContain('"abc" אינו מספר');
    expect(parsed.errors.join(" ")).toContain("מופיע פעמיים");
  });

  it("טבלה ריקה", () => {
    expect(parseMetricsTable("רק כותרת", defs, "employee").errors).toHaveLength(1);
  });

  it("מספרים: מפרידי אלפים, שלילי, וטקסט", () => {
    expect(parseAmount("1,234")).toBe(1234);
    expect(parseAmount("-50.5")).toBe(-50.5);
    expect(parseAmount("12a")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("התאמה לעובדים לפי המספר בקומקס; מזהה לא מוכר מדווח", () => {
    const parsed = parseMetricsTable("קוד,mazor\n101,5\n999,7", defs, "employee");
    const matched = matchUpload(parsed, [
      { id: 1, name: "עובד 1", code: "101" },
      { id: 2, name: "עובד 2", code: null },
    ]);
    expect(matched.matched).toEqual([{ id: 1, name: "עובד 1", code: "101", values: { mazor: 5 } }]);
    expect(matched.unknownCodes).toEqual(["999"]);
  });
});
