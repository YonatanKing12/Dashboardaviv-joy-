import { describe, expect, it } from "vitest";
import { freshnessNote, lagDays, unclassifiedStoresTitle } from "./data-gaps";

const day = (value: string) => new Date(`${value}T10:00:00Z`);

describe("lagDays", () => {
  it("סופר ימים לפי שעון ישראל, ולא מחזיר מספר שלילי", () => {
    expect(lagDays(day("2026-12-09"), day("2026-12-10"))).toBe(1);
    expect(lagDays(day("2026-12-10"), day("2026-12-09"))).toBe(0);
    // 22:30 UTC הוא כבר מחר בישראל.
    expect(lagDays(day("2026-12-09"), new Date("2026-12-09T22:30:00Z"))).toBe(1);
  });

  it("בלי תאריך אין פיגור ידוע", () => {
    expect(lagDays(null, day("2026-12-10"))).toBeNull();
  });
});

describe("freshnessNote", () => {
  const now = day("2026-12-10");

  it("שקט כשהטעינה הצליחה והנתונים מאתמול או משלשום", () => {
    expect(freshnessNote({ asOf: day("2026-12-09"), lastRunStatus: "success" }, now)).toBeNull();
    expect(freshnessNote({ asOf: day("2026-12-08"), lastRunStatus: "success" }, now)).toBeNull();
  });

  it("אומר שהטעינה נכשלה או חלקית, גם כשהתאריך נראה תקין", () => {
    expect(freshnessNote({ asOf: day("2026-12-09"), lastRunStatus: "failed" }, now)).toEqual({ tone: "danger", text: "הטעינה האחרונה נכשלה" });
    expect(freshnessNote({ asOf: day("2026-12-09"), lastRunStatus: "partial" }, now)).toEqual({ tone: "warning", text: "הטעינה האחרונה חלקית" });
  });

  it("מציג פיגור של יותר מיומיים", () => {
    expect(freshnessNote({ asOf: day("2026-12-06"), lastRunStatus: "success" }, now)).toEqual({ tone: "warning", text: "פיגור של 4 ימים" });
  });

  it("לא ממציא הערה כשאין נתונים או כשהמצב לא ידוע", () => {
    expect(freshnessNote({ asOf: null, lastRunStatus: null }, now)).toBeNull();
    expect(freshnessNote({ asOf: day("2026-12-09"), lastRunStatus: "running" }, now)).toBeNull();
  });
});

describe("unclassifiedStoresTitle", () => {
  it("יחיד ורבים", () => {
    expect(unclassifiedStoresTitle(1)).toBe("מחסן אחד עוד לא סווג");
    expect(unclassifiedStoresTitle(30)).toBe("30 מחסנים עוד לא סווגו");
  });

  it("בלי מחסנים כאלה, או כשהמספר לא ידוע, אין כותרת", () => {
    expect(unclassifiedStoresTitle(0)).toBeNull();
    expect(unclassifiedStoresTitle(null)).toBeNull();
    expect(unclassifiedStoresTitle(undefined)).toBeNull();
  });
});
