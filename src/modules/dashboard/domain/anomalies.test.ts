import { describe, expect, it } from "vitest";
import { findAnomalies, findMissingDays } from "./anomalies";

describe("findMissingDays", () => {
  it("מוצא ימי לוח שעברו ואין להם שורה", () => {
    expect(findMissingDays("2026-12", 5, ["2026-12-01", "2026-12-02", "2026-12-05"])).toEqual([
      "2026-12-03",
      "2026-12-04",
    ]);
  });
  it("לא מסתכל על ימים שעוד לא הגיעו", () => {
    expect(findMissingDays("2026-12", 2, ["2026-12-01", "2026-12-02"])).toEqual([]);
    expect(findMissingDays("2026-12", 0, [])).toEqual([]);
  });
});

const calm = { missingDays: [], daysElapsed: 10, networkChange: 0.02 };

describe("findAnomalies", () => {
  it("אין חריג: רשימה ריקה", () => {
    expect(
      findAnomalies({
        ...calm,
        branches: [
          { storeId: 1, name: "סניף א", change: 0.05 },
          { storeId: 2, name: "סניף ב", change: -0.1 },
          { storeId: 3, name: "סניף ג", change: null },
        ],
      }),
    ).toEqual([]);
  });

  it("ימים בלי נתונים", () => {
    expect(findAnomalies({ ...calm, missingDays: ["2026-12-04"], branches: [] })).toEqual([
      { kind: "missing_days", dates: ["2026-12-04"] },
    ]);
  });

  it("סניף שיורד חד: רק הגרוע ביותר", () => {
    const result = findAnomalies({
      ...calm,
      branches: [
        { storeId: 1, name: "סניף א", change: -0.3 },
        { storeId: 2, name: "סניף ב", change: -0.45 },
      ],
    });
    expect(result).toEqual([{ kind: "branch_drop", storeId: 2, name: "סניף ב", change: -0.45 }]);
  });

  it("כשכל הרשת ירדה באותה מידה, הסניף אינו חריג", () => {
    expect(
      findAnomalies({ ...calm, networkChange: -0.28, branches: [{ storeId: 1, name: "סניף א", change: -0.3 }] }),
    ).toEqual([]);
  });

  it("בדיוק על הסף נחשב; קצת מעליו לא", () => {
    expect(findAnomalies({ ...calm, branches: [{ storeId: 1, name: "א", change: -0.25 }] })).toHaveLength(1);
    expect(findAnomalies({ ...calm, branches: [{ storeId: 1, name: "א", change: -0.24 }] })).toHaveLength(0);
  });

  it("בתחילת החודש לא מתריעים על סניף", () => {
    expect(
      findAnomalies({ ...calm, daysElapsed: 4, branches: [{ storeId: 1, name: "סניף א", change: -0.6 }] }),
    ).toEqual([]);
  });

  it("בלי בסיס להשוואה לרשת עדיין מתריעים על סניף", () => {
    expect(
      findAnomalies({ ...calm, networkChange: null, branches: [{ storeId: 1, name: "סניף א", change: -0.4 }] }),
    ).toHaveLength(1);
  });

  it("לכל היותר שתי שורות, ימים חסרים קודם", () => {
    const result = findAnomalies({
      ...calm,
      missingDays: ["2026-12-04"],
      branches: [
        { storeId: 1, name: "סניף א", change: -0.5 },
        { storeId: 2, name: "סניף ב", change: -0.6 },
      ],
    });
    expect(result.map((a) => a.kind)).toEqual(["missing_days", "branch_drop"]);
  });
});
