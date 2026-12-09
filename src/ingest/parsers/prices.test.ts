import { describe, expect, it } from "vitest";
import { file, priceRow } from "../test-fixtures";
import { LAST_PURCHASE_LIST_ID, parsePriceListItems } from "./prices";

const DAY = "2026-11-08";

describe("parsePriceListItems (PriceListsItems)", () => {
  it("מחזיר רק את מחירון העלות (5), עם פריט, תאריך ומחיר; שאר המחירונים נספרים בלבד", () => {
    const result = parsePriceListItems(
      file(
        priceRow(4, 1001, DAY, "199.0000"),
        priceRow(4, 1002, DAY, "89.9000"),
        priceRow(5, 1001, DAY, "112.5000"),
        priceRow(5, 1002, DAY, ".0000"),
        priceRow(91, 1001, DAY, "110.0000"),
      ),
    );
    expect(LAST_PURCHASE_LIST_ID).toBe(5);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      { lineNo: 3, listId: 5, comaxItemId: 1001, priceDate: DAY, price: 112.5 },
      { lineNo: 4, listId: 5, comaxItemId: 1002, priceDate: DAY, price: 0 },
    ]);
    expect(result).toMatchObject({ lists: 3, allRows: 5, lineCount: 5 });
  });

  it("שורות פגומות במחירון העלות נדחות: פריט אפס, תאריך שבור, מחיר שאינו מספר, מחיר שלילי, שתי עמודות מחיר שונות, שורה קצרה", () => {
    const result = parsePriceListItems(
      file(
        priceRow(5, 0, DAY, "10.0000"),
        priceRow(5, 1001, "08/11", "10.0000"),
        priceRow(5, 1002, DAY, "1,250.00"),
        priceRow(5, 1003, DAY, "-4.0000"),
        priceRow(5, 1004, DAY, "10.0000", "12.0000"),
        [5, 1005, DAY],
        priceRow(5, 1006, DAY, "7.2500"),
      ),
    );
    expect(result.rows).toEqual([{ lineNo: 7, listId: 5, comaxItemId: 1006, priceDate: DAY, price: 7.25 }]);
    expect(result.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
      [5, "rejected"],
      [6, "rejected"],
    ]);
  });

  it("בעיה בשורה של מחירון אחר אינה נבדקת ואינה מעכבת את העלות", () => {
    const result = parsePriceListItems(file(priceRow(4, 1001, DAY, "10.0000", "12.0000"), priceRow(5, 1001, DAY, "6.0000")));
    expect(result.issues).toEqual([]);
    expect(result.rows).toHaveLength(1);
  });

  it("פריט שמופיע פעמיים במחירון העלות: הראשון נשאר, השני נדחה", () => {
    const result = parsePriceListItems(file(priceRow(5, 1001, DAY, "6.0000"), priceRow(5, 1001, DAY, "7.0000")));
    expect(result.rows.map((r) => r.price)).toEqual([6]);
    expect(result.issues).toMatchObject([{ lineNo: 2, severity: "rejected" }]);
  });

  it("שורת כותרת או סיכום מסוננת, ומספר עמודות שונה מהמתועד נותן אזהרה אחת", () => {
    const result = parsePriceListItems(file(["מחירון", "פריט", "תאריך", "מחיר", "מחיר"], [5, 1001, DAY, "6.0000", "6.0000"]));
    expect(result.skipped).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.issues).toMatchObject([{ lineNo: 2, severity: "warning" }]);
  });

  it("קובץ ריק, וקובץ בלי מחירון העלות: אין שורות ואין שגיאות", () => {
    expect(parsePriceListItems("")).toMatchObject({ rows: [], issues: [], lists: 0, allRows: 0 });
    expect(parsePriceListItems(file(priceRow(4, 1001, DAY, "10.0000")))).toMatchObject({ rows: [], issues: [], lists: 1, allRows: 1 });
  });
});
