import { describe, expect, it } from "vitest";
import {
  dataDomains,
  daysBetween,
  israelDate,
  runStatusLabel,
  summarizeDataStatus,
  type DataStatusInput,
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
