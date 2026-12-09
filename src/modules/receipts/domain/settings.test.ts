import { describe, expect, it } from "vitest";
import { missingSettings, readSettings, validateDeadline, validateSettings } from "./settings";

const rows = [
  { key: "receipts.return_window_days", value_number: 14 },
  { key: "receipts.alert_days_before", value_number: 3 },
  { key: "receipts.min_unit_cost", value_number: 1000 },
  { key: "receipts.status_window_days", value_number: 120 },
];

describe("readSettings", () => {
  it("קורא את שלושת הערכים שאושרו; אחוז המכירה 100 כשאין לו שורה", () => {
    expect(readSettings(rows)).toEqual({
      returnWindowDays: 14,
      alertDaysBefore: 3,
      minUnitCost: 1000,
      minSoldPct: 100,
      minSoldPctStored: false,
    });
  });
  it("אחוז מכירה שנשמר במסד גובר על ברירת המחדל, גם כשהוא 0", () => {
    expect(readSettings([...rows, { key: "receipts.min_sold_pct", value_number: 50 }])).toMatchObject({ minSoldPct: 50, minSoldPctStored: true });
    expect(readSettings([...rows, { key: "receipts.min_sold_pct", value_number: 0 }])).toMatchObject({ minSoldPct: 0, minSoldPctStored: true });
  });
  it("הגדרה חסרה נשארת חסרה, בלי ערך חלופי", () => {
    const settings = readSettings(rows.slice(1));
    expect(settings.returnWindowDays).toBeNull();
    expect(missingSettings(settings)).toEqual(["חלון ההחזרה"]);
    expect(missingSettings(readSettings([]))).toHaveLength(3);
    expect(missingSettings(readSettings(rows))).toEqual([]);
  });
});

describe("validateSettings", () => {
  const ok = { returnWindowDays: 14, alertDaysBefore: 3, minUnitCost: 1000, minSoldPct: 100 };
  it("הערכים שאושרו תקינים", () => {
    expect(validateSettings(ok)).toEqual({ ok: true });
  });
  it("דוחה ערכים מחוץ לגבולות", () => {
    for (const bad of [
      { returnWindowDays: 0 },
      { returnWindowDays: 366 },
      { returnWindowDays: 7.5 },
      { alertDaysBefore: -1 },
      { alertDaysBefore: 61 },
      { minUnitCost: -1 },
      { minUnitCost: Number.NaN },
      { minSoldPct: 101 },
      { minSoldPct: -1 },
    ]) {
      expect(validateSettings({ ...ok, ...bad }).ok).toBe(false);
    }
  });
  it("ימי ההתראה חייבים להיות קצרים מהחלון", () => {
    expect(validateSettings({ ...ok, returnWindowDays: 3, alertDaysBefore: 3 }).ok).toBe(false);
    expect(validateSettings({ ...ok, returnWindowDays: 4, alertDaysBefore: 3 }).ok).toBe(true);
  });
});

describe("validateDeadline", () => {
  it("תאריך מיום הכניסה ועד שנה אחריו, עם סיבה", () => {
    expect(validateDeadline("2026-12-01", "2026-12-01", "סוכם עם הספק")).toEqual({ ok: true });
    expect(validateDeadline("2026-12-01", "2027-01-15", "סוכם עם הספק")).toEqual({ ok: true });
  });
  it("דוחה תאריך לפני יום הכניסה, רחוק מדי, או לא תאריך", () => {
    expect(validateDeadline("2026-12-01", "2026-11-30", "סיבה").ok).toBe(false);
    expect(validateDeadline("2026-12-01", "2028-01-01", "סיבה").ok).toBe(false);
    expect(validateDeadline("2026-12-01", "", "סיבה").ok).toBe(false);
    expect(validateDeadline("2026-12-01", "2026-13-45", "סיבה").ok).toBe(false);
  });
  it("דורש סיבה, ולא ארוכה מדי", () => {
    expect(validateDeadline("2026-12-01", "2026-12-20", "  ").ok).toBe(false);
    expect(validateDeadline("2026-12-01", "2026-12-20", "א".repeat(201)).ok).toBe(false);
  });
});
