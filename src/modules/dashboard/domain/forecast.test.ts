import { describe, expect, it } from "vitest";
import { addMonths, daysInMonth, isDayKey, isMonthKey, monthLabel, weekdayLabel } from "./dates";
import { daysElapsedInMonth, forecastMonthEnd } from "./forecast";

describe("dates", () => {
  it("סופר ימים בחודש, כולל שנה מעוברת", () => {
    expect(daysInMonth("2026-12")).toBe(31);
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
  });
  it("עובר בין חודשים גם מעבר לשנה", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-06", -18)).toBe("2024-12");
  });
  it("מאמת מפתחות", () => {
    expect(isMonthKey("2026-12")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(isMonthKey(null)).toBe(false);
    expect(isDayKey("2026-02-28")).toBe(true);
    expect(isDayKey("2026-02-30")).toBe(false);
  });
  it("שמות בעברית", () => {
    expect(monthLabel("2026-12")).toBe("דצמבר 2026");
    expect(weekdayLabel("2026-12-08")).toBe("יום שלישי");
  });
});

describe("daysElapsedInMonth", () => {
  it("לפי התאריך האחרון שיש לו נתונים", () => {
    expect(daysElapsedInMonth("2026-12", "2026-12-08")).toBe(8);
    expect(daysElapsedInMonth("2026-12", "2026-12-01")).toBe(1);
  });
  it("0 כשהנתונים עוד לא הגיעו לחודש, מלא כשעברו אותו", () => {
    expect(daysElapsedInMonth("2026-12", "2026-11-30")).toBe(0);
    expect(daysElapsedInMonth("2026-12", null)).toBe(0);
    expect(daysElapsedInMonth("2026-11", "2026-12-08")).toBe(30);
    expect(daysElapsedInMonth("2026-11", "2026-11-30")).toBe(30);
  });
});

describe("forecastMonthEnd", () => {
  it("ימי לוח: מכירות חלקי ימים שעברו, כפול ימי החודש", () => {
    const f = forecastMonthEnd({ month: "2026-12", revenue: 800_000, dataThrough: "2026-12-08" });
    expect(f).toMatchObject({ status: "in_progress", daysElapsed: 8, daysInMonth: 31, dailyPace: 100_000 });
    expect(f.status === "in_progress" && f.forecast).toBeCloseTo(3_100_000);
    expect(f.status === "in_progress" && f.basedOnFewDays).toBe(false);
  });

  it("לפי התאריך האחרון עם נתונים, לא לפי היום: אין כאן 'היום' בכלל", () => {
    // הנתונים עד ה-8. גם אם היום ה-10, עברו 8 ימים.
    const f = forecastMonthEnd({ month: "2026-12", revenue: 800_000, dataThrough: "2026-12-08" });
    expect(f.status === "in_progress" && f.daysElapsed).toBe(8);
  });

  it("היום הראשון בחודש: יש צפי, והוא מסומן כמוקדם", () => {
    const f = forecastMonthEnd({ month: "2026-12", revenue: 90_000, dataThrough: "2026-12-01" });
    expect(f).toMatchObject({ status: "in_progress", daysElapsed: 1, forecast: 90_000 * 31, basedOnFewDays: true });
  });

  it("היום האחרון בחודש: החודש הסתיים, אין צפי", () => {
    const f = forecastMonthEnd({ month: "2026-11", revenue: 3_000_000, dataThrough: "2026-11-30" });
    expect(f).toEqual({ status: "complete", revenue: 3_000_000, daysInMonth: 30, dailyPace: 100_000 });
  });

  it("חודש שעבר: הסתיים, גם כשהמכירה האחרונה בו לא הייתה ביום האחרון", () => {
    const f = forecastMonthEnd({ month: "2026-10", revenue: 3_100_000, dataThrough: "2026-12-08" });
    expect(f).toMatchObject({ status: "complete", revenue: 3_100_000 });
  });

  it("ימים חסרים באמצע לא משנים את החישוב: הם נספרים כימי לוח", () => {
    // 6 ימים עם מכירות מתוך 8 ימי לוח. הקצב לפי 8.
    const f = forecastMonthEnd({ month: "2026-12", revenue: 600_000, dataThrough: "2026-12-08" });
    expect(f.status === "in_progress" && f.dailyPace).toBe(75_000);
  });

  it("חודש בלי נתונים: אין נתונים, לא אפס", () => {
    expect(forecastMonthEnd({ month: "2026-12", revenue: null, dataThrough: "2026-12-08" })).toEqual({
      status: "no_data",
      daysInMonth: 31,
    });
    expect(forecastMonthEnd({ month: "2026-12", revenue: null, dataThrough: null }).status).toBe("no_data");
  });

  it("חודש עתידי: אין נתונים גם אם הגיע סכום", () => {
    expect(forecastMonthEnd({ month: "2027-01", revenue: 5, dataThrough: "2026-12-08" }).status).toBe("no_data");
  });

  it("מכירות אפס הן נתון, לא חוסר נתון", () => {
    const f = forecastMonthEnd({ month: "2026-12", revenue: 0, dataThrough: "2026-12-08" });
    expect(f).toMatchObject({ status: "in_progress", forecast: 0 });
  });

  it("סכום שלילי (החזרות) נשאר שלילי", () => {
    const f = forecastMonthEnd({ month: "2026-12", revenue: -3_100, dataThrough: "2026-12-01" });
    expect(f.status === "in_progress" && f.forecast).toBe(-96_100);
  });

  it("לא מוסיף ולא מוריד מע\"מ", () => {
    const f = forecastMonthEnd({ month: "2026-04", revenue: 30_000, dataThrough: "2026-04-30" });
    expect(f.status === "complete" && f.revenue).toBe(30_000);
  });

  it("ערך לא מספרי נחשב אין נתונים", () => {
    expect(forecastMonthEnd({ month: "2026-12", revenue: Number.NaN, dataThrough: "2026-12-08" }).status).toBe(
      "no_data",
    );
  });
});
