import { describe, expect, it } from "vitest";
import { EMPTY_VALUE, formatDate, formatNumber, formatPercent, formatShekel } from "./format";

/** Intl מוסיף תווי כיווניות ורווחים קשיחים; הבדיקות משוות את התוכן הנראה. */
const visible = (text: string) => text.replace(/[‎‏؜]/g, "").replace(/ /g, " ");

describe("format", () => {
  it("שקלים בלי אגורות כברירת מחדל, עם מפריד אלפים", () => {
    expect(visible(formatShekel(1234567))).toBe("1,234,567 ₪");
    expect(visible(formatShekel(980.5))).toBe("981 ₪");
  });

  it("שקלים עם אגורות לפי בקשה", () => {
    expect(visible(formatShekel(980.5, { agorot: true }))).toBe("980.50 ₪");
  });

  it("סכום שלילי נשאר שלילי", () => {
    expect(visible(formatShekel(-4200))).toContain("4,200");
    expect(visible(formatShekel(-4200))).toMatch(/-|−/);
  });

  it("אחוז מתוך שבר", () => {
    expect(visible(formatPercent(0.324))).toBe("32.4%");
    expect(visible(formatPercent(0.5, { digits: 0 }))).toBe("50%");
    expect(visible(formatPercent(0.05, { signed: true }))).toBe("+5.0%");
  });

  it("ערך חסר מוצג כמקף ולא כאפס", () => {
    for (const missing of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatShekel(missing)).toBe(EMPTY_VALUE);
      expect(formatPercent(missing)).toBe(EMPTY_VALUE);
      expect(formatNumber(missing)).toBe(EMPTY_VALUE);
    }
    expect(formatDate(null)).toBe(EMPTY_VALUE);
    expect(formatDate("not a date")).toBe(EMPTY_VALUE);
  });

  it("אפס הוא ערך, לא חסר", () => {
    expect(visible(formatShekel(0))).toBe("0 ₪");
  });

  it("תאריך לפי שעון ישראל, גם כשב-UTC עדיין אתמול", () => {
    expect(visible(formatDate("2026-12-08T22:30:00Z"))).toBe("9.12.2026");
  });
});
