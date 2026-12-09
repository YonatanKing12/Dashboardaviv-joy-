import { describe, expect, it } from "vitest";
import { file, stockRow } from "../test-fixtures";
import { parseStockBalances } from "./stock";

const YM = "2026-11";

describe("parseStockBalances (Prt_ItrotStore)", () => {
  it("מפענח פריט, מחסן, שנה, חודש ויתרה עם סימן; העמודה הכספית והתנועות לא נקראות", () => {
    const result = parseStockBalances(
      file(
        stockRow(1001, 3, YM, "4.0", "-512.8200", "4.0"),
        stockRow(1002, 3, YM, "0.0", "48747.5200", "-120.0"),
        stockRow(1002, 12, YM, "-2.0", "-590.0000", "-4.0"),
        stockRow(1003, 12, YM, "1.5"),
      ),
    );
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxItemId: 1001, comaxStoreId: 3, year: 2026, month: 11, qty: 4 },
      { lineNo: 2, comaxItemId: 1002, comaxStoreId: 3, year: 2026, month: 11, qty: 0 },
      { lineNo: 3, comaxItemId: 1002, comaxStoreId: 12, year: 2026, month: 11, qty: -2 },
      { lineNo: 4, comaxItemId: 1003, comaxStoreId: 12, year: 2026, month: 11, qty: 1.5 },
    ]);
  });

  it("שורות פגומות נדחות: פריט אפס, מחסן חסר, חודש לא קיים, יתרה שאינה מספר, שורה קצרה", () => {
    const result = parseStockBalances(
      file(
        stockRow(0, 3, YM, "1.0"),
        stockRow(1001, "", YM, "1.0"),
        [1001, 3, "2026", "13", "1.0", ".0000", "0.0", "0", "2"],
        stockRow(1001, 3, YM, "1,000.0"),
        [1002, 3, "2026", "11"],
        stockRow(1002, 12, YM, "7.0"),
      ),
    );
    expect(result.rows).toEqual([{ lineNo: 6, comaxItemId: 1002, comaxStoreId: 12, year: 2026, month: 11, qty: 7 }]);
    expect(result.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
      [5, "rejected"],
    ]);
  });

  it("אותו פריט באותו מחסן פעמיים: הראשונה נשארת והשנייה נדחית", () => {
    const result = parseStockBalances(file(stockRow(1001, 3, YM, "4.0"), stockRow(1001, 12, YM, "1.0"), stockRow(1001, 3, YM, "9.0")));
    expect(result.rows.map((r) => [r.comaxStoreId, r.qty])).toEqual([
      [3, 4],
      [12, 1],
    ]);
    expect(result.issues).toEqual([{ lineNo: 3, severity: "rejected", reason: expect.stringContaining("פעמיים") }]);
  });

  it("שורת כותרת מסוננת בשקט, קובץ ריק מחזיר כלום, ומספר עמודות שונה מהמתועד הוא אזהרה אחת", () => {
    const withHeader = parseStockBalances(file(["פריט", "מחסן", "שנה", "חודש", "יתרה"], stockRow(1001, 3, YM, "4.0")));
    expect(withHeader.rows).toHaveLength(1);
    expect(withHeader.skipped).toBe(1);
    expect(withHeader.issues).toEqual([]);

    expect(parseStockBalances("")).toMatchObject({ rows: [], issues: [], lineCount: 0 });

    const narrow = parseStockBalances(file([1001, 3, "2026", "11", "4.0"], [1002, 3, "2026", "11", "1.0"]));
    expect(narrow.rows).toHaveLength(2);
    expect(narrow.issues).toEqual([{ lineNo: 1, severity: "warning", reason: expect.stringContaining("9") }]);
  });
});
