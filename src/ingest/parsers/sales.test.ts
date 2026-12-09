import { describe, expect, it } from "vitest";
import { file, headerRow, lineRow, salesRow } from "../test-fixtures";
import { parseDailySales, parseKupaHeaders, parseKupaLines } from "./sales";

describe("parseDailySales", () => {
  it("מפענח מחסן, תאריך, פריט, כמות וסכום", () => {
    const result = parseDailySales(file(salesRow(3, "2026-11-08", 1001, "1.00", "180.00"), salesRow(12, "2026-11-08", 1002, "2.00", "70.50")));
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 1, comaxStoreId: 3, saleDate: "2026-11-08", comaxItemId: 1001, qty: 1, revenue: 180 },
      { lineNo: 2, comaxStoreId: 12, saleDate: "2026-11-08", comaxItemId: 1002, qty: 2, revenue: 70.5 },
    ]);
  });

  it("החזרה נשמרת עם הסימן", () => {
    const result = parseDailySales(file(salesRow(3, "2026-11-08", 1001, "-1.00", "-180.00")));
    expect(result.rows[0]).toMatchObject({ qty: -1, revenue: -180 });
  });

  it("שורה עם סכום .00 תקינה (אפס אמיתי), ועמודות 6 עד 8 לא נקראות כעלות", () => {
    const result = parseDailySales(file(salesRow(3, "2026-11-08", 1001, "1.00", ".00")));
    expect(result.rows[0]).toEqual({ lineNo: 1, comaxStoreId: 3, saleDate: "2026-11-08", comaxItemId: 1001, qty: 1, revenue: 0 });
  });

  it("שורות פגומות נדחות עם מספר השורה והסיבה, והשאר נקלטות", () => {
    const result = parseDailySales(
      file(
        salesRow(3, "2026-11-08", 1001, "1.00", "180.00"),
        salesRow(3, "08-11-2026x", 1001, "1.00", "180.00"),
        salesRow(3, "2026-11-08", "", "1.00", "180.00"),
        salesRow(3, "2026-11-08", 1001, "אחד", "180.00"),
        salesRow(3, "2026-11-08", 1001, "1.00", "1,180.00"),
        salesRow(0, "2026-11-08", 1001, "1.00", "180.00"),
        [3, "2026-11-08", 1001],
      ),
    );
    expect(result.rows).toHaveLength(1);
    expect(result.issues.map((i) => i.lineNo)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(result.issues.every((i) => i.severity === "rejected")).toBe(true);
    expect(result.issues[0]?.reason).toContain("תאריך");
  });

  it("שורת סיכום מסוננת ואינה נספרת כשגיאה", () => {
    const result = parseDailySales(file(salesRow(3, "2026-11-08", 1001, "1.00", "180.00"), ['סה"כ', "", "", "1.00", "180.00"]));
    expect(result.rows).toHaveLength(1);
    expect(result.skipped).toBe(1);
    expect(result.issues).toEqual([]);
  });

  it("מספר עמודות שונה מהמתועד מדווח כאזהרה אחת", () => {
    const result = parseDailySales(file([3, "2026-11-08", 1001, "1.00", "180.00", "x"], [3, "2026-11-08", 1002, "1.00", "70.00", "x"]));
    expect(result.rows).toHaveLength(2);
    expect(result.issues).toEqual([{ lineNo: 1, severity: "warning", reason: expect.stringContaining("6 עמודות") }]);
  });

  it("קובץ ריק", () => {
    expect(parseDailySales("")).toEqual({ rows: [], issues: [], skipped: 0, lineCount: 0 });
  });
});

describe("parseKupaHeaders", () => {
  it("מפענח מסמך, מחסן, תאריך, סכום וסוכן", () => {
    const result = parseKupaHeaders(file(headerRow(70001, 3, "2026-11-08", "250.00", 501)));
    expect(result.rows).toEqual([
      { lineNo: 1, docId: 70001, comaxStoreId: 3, saleDate: "2026-11-08", netAmount: 250, comaxAgentId: 501 },
    ]);
  });

  it("סוכן ריק או 0 הוא מסמך בלי סוכן, בלי שגיאה", () => {
    const result = parseKupaHeaders(file(headerRow(70001, 3, "2026-11-08", "1.00", ""), headerRow(70002, 3, "2026-11-08", "1.00", 0)));
    expect(result.rows.map((r) => r.comaxAgentId)).toEqual([null, null]);
    expect(result.issues).toEqual([]);
  });

  it("תאריך בפורמט מקומי מתקבל", () => {
    expect(parseKupaHeaders(file(headerRow(70001, 3, "08/11/2026", "1.00", 501))).rows[0]?.saleDate).toBe("2026-11-08");
  });

  it("פחות מ-13 עמודות, מחסן חסר ומסמך כפול נדחים", () => {
    const result = parseKupaHeaders(
      file(
        headerRow(70001, 3, "2026-11-08", "1.00", 501),
        [70002, 3, "2026-11-08", "", "", "1.00"],
        headerRow(70003, "", "2026-11-08", "1.00", 501),
        headerRow(70001, 3, "2026-11-08", "9.00", 502),
      ),
    );
    expect(result.rows.map((r) => r.docId)).toEqual([70001]);
    expect(result.issues.map((i) => i.lineNo)).toEqual([2, 3, 4]);
  });
});

describe("parseKupaLines", () => {
  it("מפענח שורה, מסמך, פריט, כמות, סכום, הנחה ומחירון", () => {
    const result = parseKupaLines(file(lineRow(1, 70001, 1001, "1.00", "180.00", "10.00", "200.00")));
    expect(result.rows).toEqual([
      { lineNo: 1, lineId: 1, docId: 70001, comaxItemId: 1001, qty: 1, revenue: 180, discountPct: 10, listPrice: 200 },
    ]);
  });

  it("שורות שליליות (החזרה) נשמרות, בניגוד למערכת הישנה", () => {
    const result = parseKupaLines(file(lineRow(2, 70001, 1001, "-1.00", "-180.00")));
    expect(result.rows[0]).toMatchObject({ qty: -1, revenue: -180 });
  });

  it("אותה שורה באותו מסמך פעמיים נדחית; אותו מספר שורה במסמך אחר תקין", () => {
    const result = parseKupaLines(
      file(lineRow(1, 70001, 1001, "1.00", "10.00"), lineRow(1, 70001, 1002, "1.00", "20.00"), lineRow(1, 70002, 1002, "1.00", "20.00")),
    );
    expect(result.rows.map((r) => `${r.docId}/${r.lineId}`)).toEqual(["70001/1", "70002/1"]);
    expect(result.issues).toHaveLength(1);
  });

  it("כמות או סכום שאינם מספר נדחים", () => {
    const result = parseKupaLines(file(lineRow(1, 70001, 1001, "", "10.00"), lineRow(2, 70001, 1001, "1.00", "עשר")));
    expect(result.rows).toEqual([]);
    expect(result.issues.map((i) => i.lineNo)).toEqual([1, 2]);
  });
});
