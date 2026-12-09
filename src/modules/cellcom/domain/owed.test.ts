import { describe, expect, it } from "vitest";
import { summarizeOwed } from "./owed";

const base = { units: 10, salesAmount: 48000, commission: 1000, commissionPartial: false, creditsReceived: 30000 };

describe("מה המפיץ חייב", () => {
  it("צפוי = מחירי המכירה ועוד העמלה; היתרה = צפוי פחות מה שהתקבל", () => {
    expect(summarizeOwed(base)).toMatchObject({ expected: 49000, received: 30000, balance: 19000, state: "owed" });
  });

  it("התקבל יותר מהצפוי: יתרה שלילית", () => {
    expect(summarizeOwed({ ...base, creditsReceived: 50000.5 })).toMatchObject({ balance: -1000.5, state: "overpaid" });
  });

  it("התקבל בדיוק הצפוי", () => {
    expect(summarizeOwed({ ...base, creditsReceived: 49000 }).state).toBe("settled");
  });

  it("בלי תעריף עמלה אין יתרה, אבל מה שידוע נשאר", () => {
    const s = summarizeOwed({ ...base, commission: null });
    expect(s).toMatchObject({ expected: null, balance: null, state: "unknown", received: 30000, salesAmount: 48000 });
  });

  it("עמלה חלקית אינה מספיקה ליתרה", () => {
    const s = summarizeOwed({ ...base, commissionPartial: true });
    expect(s.balance).toBeNull();
    expect(s.commission).toBe(1000);
  });

  it("בלי מכירות ובלי זיכויים: מאוזן", () => {
    expect(summarizeOwed({ units: 0, salesAmount: 0, commission: 0, commissionPartial: false, creditsReceived: 0 }).state).toBe(
      "settled",
    );
  });

  it("אגורות לא יוצרות יתרה מדומה", () => {
    const s = summarizeOwed({ ...base, salesAmount: 0.1, commission: 0.2, creditsReceived: 0.3 });
    expect(s.balance).toBe(0);
    expect(s.state).toBe("settled");
  });
});
