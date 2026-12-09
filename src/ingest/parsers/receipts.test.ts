import { describe, expect, it } from "vitest";
import { dailyBuyRow, file, receiptLineRow, returnHeaderRow, returnLineRow } from "../test-fixtures";
import { parseDailyBuy, parseReceiptLines, parseSupplierReturnHeaders, parseSupplierReturnLines } from "./receipts";

const DAY = "2026-11-08";

describe("parseReceiptLines (Doc270_Lines)", () => {
  it("קורא תעודה, שורה, פריט, כמות, סכום נטו ומזהה פנימי; מספר התעודה מרופד ברווחים", () => {
    const parsed = parseReceiptLines(
      file(
        receiptLineRow(2709001, 2, 1001, "12.0", "65.0000", "780.0000", 152714),
        receiptLineRow(2709001, 1, 1002, "2.0", "40.5000", "81.0000", 152714),
      ),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { lineNo: 1, docNumber: 2709001, docLineNo: 2, comaxItemId: 1001, qty: 12, lineTotal: 780, comaxDocId: 152714 },
      { lineNo: 2, docNumber: 2709001, docLineNo: 1, comaxItemId: 1002, qty: 2, lineTotal: 81, comaxDocId: 152714 },
    ]);
  });

  it("כשיש מע\"מ בשורה, נקרא הסכום נטו ולא המחיר שהוקלד", () => {
    const parsed = parseReceiptLines(file(receiptLineRow(2709002, 1, 1001, "1.0", "118.0000", "100.0000", 152720, "18.0000")));
    expect(parsed.rows[0]).toMatchObject({ qty: 1, lineTotal: 100 });
  });

  it("שורה פגומה נדחית עם מספר השורה והסיבה, והשאר נקרא", () => {
    const parsed = parseReceiptLines(
      file(
        receiptLineRow(2709001, 1, 1001, "1.0", "5.0000", "5.0000", 152714),
        receiptLineRow(2709001, 2, 1002, "שתיים", "5.0000", "10.0000", 152714),
        receiptLineRow(2709001, 3, "", "1.0", "5.0000", "5.0000", 152714),
        receiptLineRow(2709001, 4, 1002, "1.0", "5.0000", "5.0000", ""),
        ["2709001", "5", "1002"],
      ),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
      [5, "rejected"],
    ]);
    expect(parsed.issues[0]?.reason).toContain("כמות");
    expect(parsed.issues[3]?.reason).toContain("שדות");
  });

  it("אותה שורה באותה תעודה פעמיים: השנייה נדחית", () => {
    const row = receiptLineRow(2709001, 1, 1001, "1.0", "5.0000", "5.0000", 152714);
    const parsed = parseReceiptLines(file(row, row));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues[0]).toMatchObject({ lineNo: 2, severity: "rejected" });
  });

  it("שורת סיכום ושורה ריקה מסוננות בשקט; קובץ ריק אינו שגיאה", () => {
    const parsed = parseReceiptLines(
      file(receiptLineRow(2709001, 1, 1001, "1.0", "5.0000", "5.0000", 152714), ['סה"כ', "", "", "1.0"], ["", "", ""]),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues).toEqual([]);
    expect(parsed.skipped).toBe(2);
    expect(parseReceiptLines("")).toMatchObject({ rows: [], issues: [], lineCount: 0 });
  });

  it("מספר עמודות שונה מהמתועד: אזהרה אחת, והשורות נקראות", () => {
    const parsed = parseReceiptLines(file([...receiptLineRow(2709001, 1, 1001, "1.0", "5.0000", "5.0000", 152714), "עוד"]));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.issues[0]?.severity).toBe("warning");
  });
});

describe("parseDailyBuy", () => {
  it("קורא מחסן, תאריך, פריט, כמות ושווי עם סימן, וספק; ספק 0 נשמר כ-0", () => {
    const parsed = parseDailyBuy(
      file(
        dailyBuyRow(3, DAY, 1001, "12.0", "780.0000", 151),
        dailyBuyRow(12, DAY, 1001, "-1.0", "-65.0000", 151),
        dailyBuyRow(3, DAY, 1002, "19.0", ".0000", 0),
      ),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { lineNo: 1, comaxStoreId: 3, buyDate: DAY, comaxItemId: 1001, qty: 12, value: 780, comaxSupplierId: 151 },
      { lineNo: 2, comaxStoreId: 12, buyDate: DAY, comaxItemId: 1001, qty: -1, value: -65, comaxSupplierId: 151 },
      { lineNo: 3, comaxStoreId: 3, buyDate: DAY, comaxItemId: 1002, qty: 19, value: 0, comaxSupplierId: 0 },
    ]);
  });

  it("שורות פגומות נדחות: תאריך, מחסן, ספק שאינו מספר, וצירוף מחסן ופריט שחוזר", () => {
    const parsed = parseDailyBuy(
      file(
        dailyBuyRow(3, "אתמול", 1001, "1.0", "5.0000", 151),
        dailyBuyRow(0, DAY, 1001, "1.0", "5.0000", 151),
        dailyBuyRow(3, DAY, 1001, "1.0", "5.0000", "ספק"),
        dailyBuyRow(3, DAY, 1002, "1.0", "5.0000", 151),
        dailyBuyRow(3, DAY, 1002, "2.0", "10.0000", 151),
      ),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues.filter((i) => i.severity === "rejected").map((i) => i.lineNo)).toEqual([1, 2, 3, 5]);
  });

  it("קובץ ריק", () => {
    expect(parseDailyBuy("\r\n")).toMatchObject({ rows: [], issues: [] });
  });
});

describe("parseSupplierReturnHeaders / parseSupplierReturnLines (HechzerSpk)", () => {
  it("כותרת: תעודה, תאריך מתוך תאריך ושעה עם אלפיות, ספק ומחסן", () => {
    const parsed = parseSupplierReturnHeaders(file(returnHeaderRow(2719001, DAY, 151, 12, "65.0000")));
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([{ lineNo: 1, docNumber: 2719001, docDate: DAY, comaxSupplierId: 151, comaxStoreId: 12 }]);
  });

  it("כותרת בלי ספק או עם תאריך פגום נדחית; תעודה שחוזרת פעמיים נדחית", () => {
    const parsed = parseSupplierReturnHeaders(
      file(
        returnHeaderRow(2719001, DAY, 0, 12),
        [...returnHeaderRow(2719002, DAY, 151, 12)].map((v, i) => (i === 1 ? "לא תאריך" : v)),
        returnHeaderRow(2719003, DAY, 151, 12),
        returnHeaderRow(2719003, DAY, 151, 12),
      ),
    );
    expect(parsed.rows.map((r) => r.docNumber)).toEqual([2719003]);
    expect(parsed.issues.map((i) => i.lineNo)).toEqual([1, 2, 4]);
  });

  it("שורות: הכמות והסכום נשמרים עם הסימן שבקובץ", () => {
    const parsed = parseSupplierReturnLines(
      file(returnLineRow(2719001, 1, 1001, "-1.0", "65.0000", "-65.0000"), returnLineRow(2719002, 1, 1001, "1.0", ".0000", ".0000")),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { lineNo: 1, docNumber: 2719001, docLineNo: 1, comaxItemId: 1001, qty: -1, lineTotal: -65 },
      { lineNo: 2, docNumber: 2719002, docLineNo: 1, comaxItemId: 1001, qty: 1, lineTotal: 0 },
    ]);
  });

  it("שורה פגומה, שורת סיכום וקובץ ריק", () => {
    const parsed = parseSupplierReturnLines(
      file(returnLineRow(2719001, 1, 1001, "x", "65.0000", "-65.0000"), ["סיכום", "", ""], returnLineRow(2719001, 2, 1002, "-2.0", "5.0000", "-10.0000")),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.skipped).toBe(1);
    expect(parseSupplierReturnLines("")).toMatchObject({ rows: [], issues: [] });
    expect(parseSupplierReturnHeaders("")).toMatchObject({ rows: [], issues: [] });
  });
});
