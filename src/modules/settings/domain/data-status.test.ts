import { describe, expect, it } from "vitest";
import {
  dataDomains,
  daysBetween,
  israelDate,
  runStatusLabel,
  summarizeDataStatus,
  type DataStatusInput,
  describeIngestRun,
  durationText,
  type IngestRunInput,
} from "./data-status";

// 10.12.2026, 08:00 בישראל
const NOW = new Date("2026-12-10T06:00:00Z");

const status = (over: Partial<DataStatusInput> = {}): DataStatusInput => ({
  last_run_at: "2026-12-10T01:00:00Z",
  last_run_status: "success",
  last_success_at: "2026-12-10T01:10:00Z",
  sales_through: "2026-12-09",
  agent_sales_through: "2026-12-09",
  stock_through: "2026-12-09",
  receipts_through: "2026-12-07",
  unclassified_stores: 0,
  ...over,
});

describe("israelDate, daysBetween", () => {
  it("התאריך לפי שעון ישראל, לא UTC", () => {
    expect(israelDate(new Date("2026-12-09T22:30:00Z"))).toBe("2026-12-10");
    expect(israelDate(new Date("2026-12-09T21:30:00Z"))).toBe("2026-12-09");
  });

  it("ימים בין תאריכים, גם מעבר לחודש", () => {
    expect(daysBetween("2026-12-09", "2026-12-10")).toBe(1);
    expect(daysBetween("2026-11-28", "2026-12-02")).toBe(4);
    expect(daysBetween("2026-12-10", "2026-12-09")).toBe(-1);
  });
});

describe("summarizeDataStatus", () => {
  it("אין שורה או עוד לא רץ: לא ממציאים תאריך", () => {
    expect(summarizeDataStatus(null, NOW)).toMatchObject({ tone: "neutral", dataThrough: null, lagDays: null });
    expect(summarizeDataStatus(status({ last_run_at: null, last_run_status: null, sales_through: null }), NOW).headline).toContain("עוד לא רץ");
  });

  it("הצליח והנתונים עד אתמול: תקין", () => {
    expect(summarizeDataStatus(status(), NOW)).toMatchObject({
      tone: "positive",
      headline: "הנתונים מעודכנים",
      dataThrough: "2026-12-09",
      lagDays: 1,
    });
  });

  it("פיגור של יומיים עדיין תקין, שלושה כבר אזהרה", () => {
    expect(summarizeDataStatus(status({ sales_through: "2026-12-08" }), NOW).tone).toBe("positive");
    const late = summarizeDataStatus(status({ sales_through: "2026-12-07" }), NOW);
    expect(late.tone).toBe("warning");
    expect(late.detail).toContain("3 ימים");
  });

  it("נכשל: אדום, והתאריך האחרון נשמר", () => {
    const failed = summarizeDataStatus(status({ last_run_status: "failed", sales_through: "2026-12-08" }), NOW);
    expect(failed).toMatchObject({ tone: "danger", dataThrough: "2026-12-08", lagDays: 2 });
    expect(summarizeDataStatus(status({ last_run_status: "failed", sales_through: null }), NOW).detail).toContain("אין נתונים");
  });

  it("חלקי, רץ, ומצב לא מוכר", () => {
    expect(summarizeDataStatus(status({ last_run_status: "partial" }), NOW).tone).toBe("warning");
    expect(summarizeDataStatus(status({ last_run_status: "running" }), NOW).tone).toBe("neutral");
    expect(summarizeDataStatus(status({ last_run_status: "weird" }), NOW).tone).toBe("warning");
  });

  it("הצליח אבל לא רץ יותר מ-36 שעות", () => {
    const stale = summarizeDataStatus(status({ last_run_at: "2026-12-08T01:00:00Z" }), NOW);
    expect(stale).toMatchObject({ tone: "warning", headline: "הצינור לא רץ בלילה האחרון" });
  });

  it("הצליח בלי נתוני מכירות", () => {
    expect(summarizeDataStatus(status({ sales_through: null }), NOW)).toMatchObject({ tone: "warning", lagDays: null });
  });

  it("תאריך עתידי לא נותן פיגור שלילי", () => {
    expect(summarizeDataStatus(status({ sales_through: "2026-12-11" }), NOW).lagDays).toBe(0);
  });
});

describe("dataDomains, runStatusLabel", () => {
  it("מסמן סוג נתונים שנשאר מאחורי המכירות, אבל לא תעודות כניסה", () => {
    const rows = dataDomains(status({ stock_through: "2026-12-06", agent_sales_through: null }));
    expect(rows.find((r) => r.key === "stock")?.behind).toBe(true);
    expect(rows.find((r) => r.key === "agent_sales")).toMatchObject({ through: null, behind: false });
    expect(rows.find((r) => r.key === "receipts")?.behind).toBe(false);
    expect(rows.find((r) => r.key === "sales")?.behind).toBe(false);
  });

  it("בלי שורה: ארבעה סוגים, כולם חסרים", () => {
    expect(dataDomains(null).map((r) => r.through)).toEqual([null, null, null, null]);
  });

  it("תוויות מצב", () => {
    expect(runStatusLabel("success")).toBe("הצליחה");
    expect(runStatusLabel("failed")).toBe("נכשלה");
    expect(runStatusLabel(null)).toBe("עוד לא רצה");
    expect(runStatusLabel("x")).toBe("מצב לא ידוע");
  });
});

describe("הריצות האחרונות", () => {
  const format = { day: (value: string) => value, count: (value: number) => String(value) };
  const run = (over: Partial<IngestRunInput> = {}): IngestRunInput => ({
    id: 7,
    trigger_source: "cron",
    status: "success",
    started_at: "2026-12-10T01:00:00Z",
    finished_at: "2026-12-10T01:12:00Z",
    duration_seconds: 720,
    business_date_from: "2026-12-09",
    business_date_to: "2026-12-09",
    failed_step: null,
    error_message: null,
    files_expected: 12,
    files_pulled: 12,
    rows_raw: 5200,
    rows_core: 4800,
    rows_failed: 0,
    ...over,
  });

  it("ריצה שהצליחה: מתי, הצליחה, כמה שורות", () => {
    const view = describeIngestRun(run(), format);
    expect(view).toMatchObject({ outcome: "הצליחה", tone: "positive", rows: 4800, rawError: null });
    expect(view.details.map((d) => d.label)).toEqual(["מה הפעיל אותה", "הימים שנטענו", "משך", "קבצים", "שורות שנקראו מהקבצים"]);
    expect(view.details.find((d) => d.label === "קבצים")?.value).toBe("12 מתוך 12");
  });

  it("ריצה שנכשלה: השלב במילים, והשגיאה הגולמית בנפרד", () => {
    const view = describeIngestRun(
      run({ status: "failed", failed_step: "pull", error_message: " connect ETIMEDOUT ", rows_core: 0, rows_failed: 3, files_pulled: 0 }),
      format,
    );
    expect(view).toMatchObject({ outcome: "נכשלה", tone: "danger", rows: 0, rawError: "connect ETIMEDOUT" });
    expect(view.details).toContainEqual({ label: "השלב שנכשל", value: "משיכת הקבצים מקומקס" });
    expect(view.details).toContainEqual({ label: "שורות שנדחו", value: "3" });
  });

  it("ריצה שעוד רצה: אין מספר שורות, לא אפס", () => {
    const view = describeIngestRun(run({ status: "running", finished_at: null, duration_seconds: null, rows_core: 0 }), format);
    expect(view.rows).toBeNull();
    expect(view.tone).toBe("neutral");
    expect(view.details.some((d) => d.label === "משך")).toBe(false);
  });

  it("כמה ימים, מצב לא מוכר ושלב לא מוכר", () => {
    const view = describeIngestRun(
      run({ status: "odd", business_date_from: "2026-12-01", trigger_source: "backfill", failed_step: "x" }),
      format,
    );
    expect(view.tone).toBe("warning");
    expect(view.details).toContainEqual({ label: "הימים שנטענו", value: "2026-12-01 עד 2026-12-09" });
    expect(view.details).toContainEqual({ label: "מה הפעיל אותה", value: "השלמת ימים קודמים" });
    expect(view.details).toContainEqual({ label: "השלב שנכשל", value: "x" });
  });

  it("משך במילים", () => {
    expect(durationText(null)).toBeNull();
    expect(durationText(40)).toBe("פחות מדקה");
    expect(durationText(60)).toBe("דקה");
    expect(durationText(720)).toBe("12 דקות");
    expect(durationText(3600)).toBe("שעה");
    expect(durationText(3900)).toBe("שעה ו-5 דקות");
    expect(durationText(7260)).toBe("2 שעות ו-דקה");
  });
});
