import { describe, expect, it } from "vitest";
import { buildCompass, latestMonth, monthNavigation, type SalesDay, type StoreSales } from "./compass";
import { dayKey } from "./dates";

function days(month: string, count: number, revenue: number, skip: number[] = []): SalesDay[] {
  return Array.from({ length: count }, (_, i) => i + 1)
    .filter((d) => !skip.includes(d))
    .map((d) => ({ date: dayKey(month, d), revenue, grossProfit: revenue * 0.1, costedRevenue: revenue }));
}

function store(id: number, name: string, revenue: number, previous: number, isSalesPoint = true): StoreSales {
  return {
    storeId: id,
    name,
    isSalesPoint,
    days: days("2026-12", 8, revenue),
    previousDays: days("2026-11", 30, previous),
  };
}

const network = {
  scope: { kind: "network" as const },
  month: "2026-12",
  dataThrough: "2026-12-08",
  days: days("2026-12", 8, 100_000),
  previousDays: days("2026-11", 30, 100_000),
  stores: [] as StoreSales[],
  cellcom: null,
};

describe("buildCompass: רשת", () => {
  it("חודש שרץ: צפי, השוואה לאותם ימים, היום האחרון", () => {
    const view = buildCompass(network);
    expect(view.asOf).toBe("2026-12-08");
    expect(view.forecast).toMatchObject({ status: "in_progress", revenue: 800_000, forecast: 3_100_000 });
    expect(view.comparison).toMatchObject({ previous: 800_000, change: 0 });
    expect(view.lastDay).toMatchObject({ date: "2026-12-08", revenue: 100_000 });
    expect(view.trend).toHaveLength(31);
    expect(view.trend[7]).toMatchObject({ day: 8, when: "past", revenue: 100_000 });
    expect(view.trend[8]).toMatchObject({ day: 9, when: "future", revenue: null });
    expect(view.anomalies).toEqual([]);
  });

  it("רק נקודות מכירה ברשימת הסניפים, ממוינות; השאר בשורת השלמה", () => {
    const view = buildCompass({
      ...network,
      stores: [
        store(1, "סניף א", 20_000, 20_000),
        store(2, "סניף ב", 50_000, 50_000),
        store(9, "אונליין", 5_000, 5_000, false),
        store(8, "מעבדה", 1_000, 1_000, false),
      ],
    });
    expect(view.branches.map((b) => b.name)).toEqual(["סניף ב", "סניף א"]);
    expect(view.branches[0]?.forecast).toMatchObject({ status: "in_progress", forecast: 50_000 * 31 });
    expect(view.otherStoresRevenue).toBe(48_000);
  });

  it("סניף בלי מכירות החודש מופיע בסוף, בלי אפס", () => {
    const empty: StoreSales = { ...store(3, "סניף ג", 1, 10_000), days: [] };
    const view = buildCompass({ ...network, stores: [empty, store(1, "סניף א", 20_000, 20_000)] });
    expect(view.branches.map((b) => b.revenue)).toEqual([160_000, null]);
    expect(view.branches[1]?.forecast.status).toBe("no_data");
  });

  it("יום בלי נתונים באמצע וסניף שיורד חד", () => {
    const view = buildCompass({
      ...network,
      days: days("2026-12", 8, 100_000, [4]),
      stores: [store(1, "סניף א", 20_000, 20_000), store(2, "סניף ב", 10_000, 30_000)],
    });
    expect(view.anomalies).toEqual([
      { kind: "missing_days", dates: ["2026-12-04"] },
      { kind: "branch_drop", storeId: 2, name: "סניף ב", change: expect.closeTo(-2 / 3) },
    ]);
    // הצפי עדיין לפי 8 ימי לוח
    expect(view.forecast).toMatchObject({ daysElapsed: 8, revenue: 700_000 });
    expect(view.trend[3]).toMatchObject({ day: 4, when: "past", revenue: null });
  });

  it("חודש שהסתיים: אין צפי, אין 'היום האחרון', השוואה לחודש הקודם כולו", () => {
    const view = buildCompass({
      ...network,
      month: "2026-11",
      days: days("2026-11", 30, 100_000),
      previousDays: days("2026-10", 31, 100_000),
      stores: [{ ...store(2, "סניף ב", 0, 0), days: days("2026-11", 30, 10), previousDays: days("2026-10", 31, 90) }],
    });
    expect(view.forecast.status).toBe("complete");
    expect(view.lastDay).toBeNull();
    expect(view.comparison).toMatchObject({ current: 3_000_000, previous: 3_100_000, dayCount: 31 });
    // בחודש סגור לא מתריעים על סניף שירד
    expect(view.anomalies).toEqual([]);
  });

  it("חודש בלי נתונים: הכול ריק, בלי אפסים", () => {
    const view = buildCompass({ ...network, days: [], stores: [] });
    expect(view.forecast.status).toBe("no_data");
    expect(view.comparison).toBeNull();
    expect(view.profit).toEqual({ status: "none" });
    expect(view.anomalies).toEqual([]);
  });

  it("מתעלם משורות אחרי התאריך האחרון ומחודשים אחרים", () => {
    const view = buildCompass({
      ...network,
      days: [...days("2026-12", 12, 100_000), ...days("2026-10", 3, 999)],
    });
    expect(view.forecast).toMatchObject({ revenue: 800_000 });
  });

  it("רווח: ריק נשאר ריק", () => {
    const noProfit = network.days.map((d) => ({ ...d, grossProfit: null, costedRevenue: 0 }));
    expect(buildCompass({ ...network, days: noProfit }).profit).toEqual({ status: "none" });
    expect(buildCompass(network).profit).toMatchObject({ status: "full", grossProfit: 80_000 });
  });

  it("סלקום: שורה נפרדת, לא נכנס למספר הראשי", () => {
    const view = buildCompass({ ...network, cellcom: { units: 12, amount: 50_000 } });
    expect(view.cellcom).toEqual({ units: 12, amount: 50_000 });
    expect(view.forecast).toMatchObject({ revenue: 800_000 });
    expect(buildCompass({ ...network, cellcom: { units: 0, amount: 0 } }).cellcom).toBeNull();
  });
});

describe("buildCompass: סניף אחד", () => {
  const branch = { ...network, scope: { kind: "branch" as const, storeId: 4, name: "סניף ד" } };

  it("בלי רשימת סניפים, ויום סגור באמצע אינו חריג", () => {
    const view = buildCompass({ ...branch, days: days("2026-12", 8, 10_000, [3]) });
    expect(view.branches).toEqual([]);
    expect(view.otherStoresRevenue).toBeNull();
    expect(view.anomalies).toEqual([]);
  });

  it("יומיים אחרונים בלי מכירות: חריג", () => {
    const view = buildCompass({ ...branch, days: days("2026-12", 6, 10_000) });
    expect(view.anomalies).toEqual([{ kind: "no_recent_sales", since: "2026-12-07", days: 2 }]);
  });

  it("יום אחרון אחד בלי מכירות: עוד לא חריג", () => {
    expect(buildCompass({ ...branch, days: days("2026-12", 7, 10_000) }).anomalies).toEqual([]);
  });
});

describe("בחירת חודש", () => {
  it("ברירת המחדל: החודש של התאריך האחרון עם נתונים", () => {
    expect(latestMonth("2026-11-30")).toBe("2026-11");
  });
  it("אין מעבר לחודש שאין לו נתונים, קדימה או אחורה", () => {
    expect(monthNavigation("2026-11", "2026-12-08", "2026-01")).toEqual({ previous: "2026-10", next: "2026-12" });
    expect(monthNavigation("2026-12", "2026-12-08", "2026-12")).toEqual({ previous: null, next: null });
    expect(monthNavigation("2026-12", "2026-12-08", null)).toEqual({ previous: null, next: null });
  });
});
