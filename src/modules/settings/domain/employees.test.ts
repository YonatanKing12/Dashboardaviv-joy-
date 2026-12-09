import { describe, expect, it } from "vitest";
import {
  checkEmployeeDraft,
  cleanSearch,
  clearsStoredDate,
  dateOrNull,
  isFromComax,
  isJobRole,
  JOB_ROLES,
  jobRoleLabel,
  pageRange,
  parsePage,
  splitPage,
} from "./employees";

describe("תפקידי עבודה", () => {
  it("שנים-עשר תפקידים, כמו במסד", () => {
    expect(JOB_ROLES).toHaveLength(12);
    expect(new Set(JOB_ROLES.map((r) => r.value)).size).toBe(12);
  });

  it("תווית ובדיקה", () => {
    expect(jobRoleLabel("driver")).toBe("נהג");
    expect(isJobRole("cashier")).toBe(true);
    expect(isJobRole("ceo")).toBe(false);
  });
});

describe("checkEmployeeDraft", () => {
  const base = { fullName: "עובד 1", jobRole: "agent" as const, storeId: 1, isActive: true, hiredOn: null, leftOn: null };

  it("מאשר ומנקה רווחים", () => {
    const result = checkEmployeeDraft({ ...base, fullName: " עובד   1 " }, [1]);
    expect(result.ok && result.draft.fullName).toBe("עובד 1");
  });

  it("מותר עובד בלי סניף", () => {
    expect(checkEmployeeDraft({ ...base, storeId: null }, [1]).ok).toBe(true);
  });

  it("דוחה שם חסר, שם ארוך וסניף שלא קיים", () => {
    expect(checkEmployeeDraft({ ...base, fullName: " " }, [1]).ok).toBe(false);
    expect(checkEmployeeDraft({ ...base, fullName: "א".repeat(81) }, [1]).ok).toBe(false);
    expect(checkEmployeeDraft({ ...base, storeId: 5 }, [1]).ok).toBe(false);
  });

  it("תאריכים: ריק נשאר null, תאריך תקין עובר", () => {
    const result = checkEmployeeDraft({ ...base, hiredOn: "2024-03-01", leftOn: " " }, [1]);
    expect(result.ok && result.draft).toMatchObject({ hiredOn: "2024-03-01", leftOn: null });
    expect(checkEmployeeDraft({ ...base, hiredOn: "2024-03-01", leftOn: "2024-03-01" }, [1]).ok).toBe(true);
  });

  it("דוחה תאריך שאינו תאריך, וסיום לפני התחלה", () => {
    expect(checkEmployeeDraft({ ...base, hiredOn: "01/03/2024" }, [1]).ok).toBe(false);
    expect(checkEmployeeDraft({ ...base, leftOn: "2024-02-31" }, [1]).ok).toBe(false);
    expect(checkEmployeeDraft({ ...base, hiredOn: "2024-03-02", leftOn: "2024-03-01" }, [1]).ok).toBe(false);
  });

  it("אי אפשר לרוקן תאריך שכבר שמור", () => {
    expect(clearsStoredDate("2024-03-01", null)).toBe(true);
    expect(clearsStoredDate("2024-03-01", "2024-04-01")).toBe(false);
    expect(clearsStoredDate(null, null)).toBe(false);
    expect(dateOrNull("")).toBeNull();
    expect(dateOrNull(" 2024-03-01 ")).toBe("2024-03-01");
  });
});

describe("עזרי רשימה", () => {
  it("מקור העובד", () => {
    expect(isFromComax({ origin: "comax" })).toBe(true);
    expect(isFromComax({ origin: "manual" })).toBe(false);
  });

  it("חיפוש: בלי תווים מיוחדים, עד 40 תווים", () => {
    expect(cleanSearch("  עובד%_(1), ")).toBe("עובד 1");
    expect(cleanSearch(undefined)).toBe("");
    expect(cleanSearch("א".repeat(60))).toHaveLength(40);
  });

  it("מספר עמוד", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("1.5")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage(undefined)).toBe(1);
  });

  it("טווח ועמוד הבא", () => {
    expect(pageRange(1, 50)).toEqual({ from: 0, to: 50 });
    expect(pageRange(3, 50)).toEqual({ from: 100, to: 150 });
    expect(splitPage([1, 2, 3], 1, 2)).toEqual({ rows: [1, 2], page: 1, hasNext: true });
    expect(splitPage([1, 2], 2, 2)).toEqual({ rows: [1, 2], page: 2, hasNext: false });
    expect(splitPage([], 1, 2)).toEqual({ rows: [], page: 1, hasNext: false });
  });
});
