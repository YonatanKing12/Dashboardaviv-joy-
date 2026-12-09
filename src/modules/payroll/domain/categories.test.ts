import { describe, expect, it } from "vitest";
import { checkCategoryLabel, checkPayoutChange, metricFitsScope, nextCategoryKey, nextSortOrder } from "./categories";

describe("קטגוריות בונוס", () => {
  it("סוכן לפי מדד של עובד, מנהל לפי מדד של סניף", () => {
    expect(metricFitsScope("employee", "agent")).toBe(true);
    expect(metricFitsScope("employee", "manager")).toBe(false);
    expect(metricFitsScope("store", "manager")).toBe(true);
    expect(metricFitsScope("store", "agent")).toBe(false);
    expect(metricFitsScope("both", "agent")).toBe(true);
    expect(metricFitsScope("both", "manager")).toBe(true);
  });

  it("שם: מנוקה מרווחים, לא ריק, לא ארוך, ולא כפול באותו סוג שכר", () => {
    expect(checkCategoryLabel("  מגני   מסך ", [])).toEqual({ ok: true, label: "מגני מסך" });
    expect(checkCategoryLabel(" ", []).ok).toBe(false);
    expect(checkCategoryLabel("א".repeat(41), []).ok).toBe(false);
    expect(checkCategoryLabel("מגני מסך", ["מחזור", "מגני  מסך"]).ok).toBe(false);
    expect(checkCategoryLabel("מגני מסך", ["מחזור"]).ok).toBe(true);
  });

  it("המפתח הוא מפתח המדד; קטגוריה נוספת על אותו מדד מקבלת סיומת", () => {
    expect(nextCategoryKey("aviz", [])).toBe("aviz");
    expect(nextCategoryKey("aviz", ["mazor"])).toBe("aviz");
    expect(nextCategoryKey("aviz", ["aviz"])).toBe("aviz_2");
    expect(nextCategoryKey("aviz", ["aviz", "aviz_2", "aviz_side"])).toBe("aviz_3");
    // המפתח חייב לעמוד באילוץ של הטבלה
    expect(nextCategoryKey("a99", ["a99"])).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it("אופן התשלום ננעל כשיש לקטגוריה כללים; שם אפשר לשנות תמיד", () => {
    expect(checkPayoutChange("fixed", "percent", 0).ok).toBe(true);
    expect(checkPayoutChange("fixed", "fixed", 5).ok).toBe(true);
    expect(checkPayoutChange("fixed", "percent", 1).ok).toBe(false);
    expect(checkPayoutChange("percent", "fixed", 3).ok).toBe(false);
  });

  it("קטגוריה חדשה מוצגת אחרי האחרונה", () => {
    expect(nextSortOrder([])).toBe(100);
    expect(nextSortOrder([100, 130, 110])).toBe(140);
  });
});
