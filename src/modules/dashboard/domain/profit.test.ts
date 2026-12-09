import { describe, expect, it } from "vitest";
import { summarizeProfit } from "./profit";

describe("summarizeProfit", () => {
  it("אין רווח לאף יום: אין נתון, לא אפס", () => {
    expect(
      summarizeProfit([
        { revenue: 1000, grossProfit: null, costedRevenue: 0 },
        { revenue: 2000, grossProfit: null, costedRevenue: 0 },
      ]),
    ).toEqual({ status: "none" });
    expect(summarizeProfit([])).toEqual({ status: "none" });
  });

  it("רווח מלא: אחוז מתוך כל המכירות", () => {
    const result = summarizeProfit([
      { revenue: 1000, grossProfit: 130, costedRevenue: 1000 },
      { revenue: 3000, grossProfit: 350, costedRevenue: 3000 },
    ]);
    expect(result).toMatchObject({ status: "full", grossProfit: 480, coverage: 1 });
    expect(result.status !== "none" && result.margin).toBeCloseTo(0.12);
  });

  it("כיסוי חלקי: האחוז מתוך המכירות שיש להן עלות, והכיסוי מדווח", () => {
    const result = summarizeProfit([{ revenue: 1000, grossProfit: 96, costedRevenue: 800 }]);
    expect(result).toMatchObject({ status: "partial", grossProfit: 96 });
    expect(result.status !== "none" && result.margin).toBeCloseTo(0.12);
    expect(result.status !== "none" && result.coverage).toBeCloseTo(0.8);
  });

  it("ימים בלי רווח מורידים את הכיסוי ולא נכנסים לאחוז", () => {
    const result = summarizeProfit([
      { revenue: 1000, grossProfit: 100, costedRevenue: 1000 },
      { revenue: 1000, grossProfit: null, costedRevenue: 0 },
    ]);
    expect(result).toMatchObject({ status: "partial", coverage: 0.5 });
    expect(result.status !== "none" && result.margin).toBeCloseTo(0.1);
  });

  it("רווח אפס אמיתי הוא נתון", () => {
    expect(summarizeProfit([{ revenue: 1000, grossProfit: 0, costedRevenue: 1000 }])).toMatchObject({
      status: "full",
      grossProfit: 0,
      margin: 0,
    });
  });

  it("רווח שלילי נשאר שלילי", () => {
    const result = summarizeProfit([{ revenue: 1000, grossProfit: -50, costedRevenue: 1000 }]);
    expect(result.status !== "none" && result.margin).toBeCloseTo(-0.05);
  });

  it("אין על מה לחלק: יש רווח, אין אחוז", () => {
    const result = summarizeProfit([{ revenue: 0, grossProfit: 10, costedRevenue: 0 }]);
    expect(result).toMatchObject({ status: "partial", margin: null, coverage: 0 });
  });
});
